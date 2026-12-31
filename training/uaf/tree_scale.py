"""Continue a trained UAF Transformer with on-policy PPO and paired search improvement."""
import argparse
import copy
from functools import partial
import hashlib
import json
from pathlib import Path
import time

import torch
from torch.utils.tensorboard import SummaryWriter

from env import Careers, ROOT
from model import UafModel
from scale import append, link_checkpoint, optimize
from train import evaluate, play
from transformer import UafTransformer
import distill
from paired import Branches
import tree_eval
from tree_train import collect, correct


def options():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--inputs", type=Path, default=Path("tmp/uaf-input"))
    p.add_argument("--library", type=Path, default=ROOT / "tmp/uaf-tree-build/libuaf_env.so")
    p.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--start", type=Path, required=True, help="Original PPO checkpoint")
    p.add_argument("--resume", type=Path, help="Tree checkpoint. Use a new output directory")
    p.add_argument("--tensorboard", type=Path, help="Append to the original run's event directory on resume")
    p.add_argument("--updates", type=int, default=40960, help="Total additional updates after --start")
    p.add_argument("--games", type=int, default=192)
    p.add_argument("--search-games", type=int, default=48)
    p.add_argument("--probes", type=int, default=4)
    p.add_argument("--repeats", type=int, default=4)
    p.add_argument("--batch-size", type=int, default=2048)
    p.add_argument("--micro-batch", type=int, default=256)
    p.add_argument("--lr", type=float, default=5e-5)
    p.add_argument("--distill-updates", type=int, default=0,
                   help="First N updates distill UmaAi, then run PPO without tree corrections")
    p.add_argument("--distill-lr", type=float, default=5e-5)
    p.add_argument("--teacher-temp", type=float, default=.12)
    p.add_argument("--pair-roots", type=int, default=0, help="Sample up to this many PPO forks per round")
    p.add_argument("--pair-candidates", type=int, choices=(3, 4), default=3,
                   help="Top actions plus one conditional tail draw. Four enables chunked continuations")
    p.add_argument("--pair-weight", type=float, default=.05)
    p.add_argument("--pair-gpus", type=int, default=0,
                   help="CUDA graph workers for four-action rollouts. Zero uses eager inference")
    p.add_argument("--pair-threads", type=int, default=1, help="CPU simulation threads per stream")
    p.add_argument("--pair-streams", type=int, default=1, help="Overlapping rollout batches per GPU")
    p.add_argument("--pair-batch", type=int, default=1024, help="Rows per CUDA graph replay")
    p.add_argument("--fast-rollouts", action="store_true",
                   help="Share one policy-only BF16 inference replica per GPU")
    p.add_argument("--pair-cpu-sets", help="Semicolon-separated Linux CPU lists, one per visible GPU")
    p.add_argument("--adaptive-pairs", action="store_true",
                   help="Screen and independently confirm all legal actions within the four-slot budget")
    p.add_argument("--search-distill", action="store_true",
                   help="Combine ordinary PPO with cross-entropy on independently confirmed search returns")
    p.add_argument("--search-temperature", type=float, default=50., help="Soft target temperature in points")
    p.add_argument("--search-se-penalty", type=float, default=2., help="Penalty in paired standard errors")
    p.add_argument("--distilled-anchor", type=Path, help="Frozen reference checkpoint for paired PPO")
    p.add_argument("--distilled-eval-only", action="store_true",
                   help="Keep the distilled baseline for evaluation but disable its KL loss throughout PPO")
    p.add_argument("--gae-lambda", type=float, default=.95)
    p.add_argument("--entropy", type=float, default=.005)
    p.add_argument("--seed", type=int, default=100000000)
    p.add_argument("--eval-games", type=int, default=3072)
    p.add_argument("--test-games", type=int, default=12288)
    p.add_argument("--tree-games", type=int, default=384)
    p.add_argument("--tree-test-games", type=int, default=1536)
    p.add_argument("--tree-budget", type=int, default=96, help="Fixed validation budget")
    p.add_argument("--validate-every", type=int, default=256)
    p.add_argument("--tree-every", type=int, default=1024)
    p.add_argument("--snapshot-every", type=int, default=1024)
    p.add_argument("--smoke", action="store_true", help="Isolated ranges, no final test")
    args = p.parse_args()
    if args.tensorboard and (not args.resume or not args.tensorboard.is_dir()):
        p.error("--tensorboard requires --resume and an existing event directory")
    if args.distilled_eval_only and not (args.pair_roots or args.distill_updates):
        p.error("--distilled-eval-only requires paired PPO or a distillation stage")
    args.bf16 = True
    if not 0. <= args.gae_lambda <= 1. or not 0. < args.pair_weight < 1.:
        p.error("Invalid GAE or paired loss settings")
    four = args.pair_candidates == 4
    if (args.fast_rollouts or args.pair_cpu_sets) and not args.pair_gpus:
        p.error("Fast rollouts and worker affinity require GPU workers")
    if args.search_distill and (not args.adaptive_pairs or not args.distilled_eval_only or
                                not 0 < args.search_temperature < float("inf") or
                                not 0 <= args.search_se_penalty < float("inf")):
        p.error("Search distillation requires adaptive pairs, eval-only reference and valid score settings")
    if args.adaptive_pairs and (not four or not args.pair_gpus or args.repeats < 1024 or args.repeats % 32):
        p.error("Adaptive pairs need four slots, CUDA graph workers and a multiple of 32 >= 1024 repeats")
    if (args.pair_gpus < 0 or not 1 <= args.pair_threads <= 256 or
            not 1 <= args.pair_batch <= 8192 or args.pair_streams < 1 or
            (args.pair_threads * args.pair_streams > 1 and not args.pair_gpus) or
            args.pair_gpus and (not four or args.pair_gpus * args.pair_streams > (args.repeats + 31) // 32
                                or args.pair_gpus > torch.cuda.device_count())):
        p.error("Invalid GPU, thread or batch count for paired rollouts")
    if four and not args.pair_roots:
        p.error("--pair-candidates 4 requires --pair-roots")
    if (not 0 <= args.pair_roots <= args.games or bool(args.pair_roots) != bool(args.distilled_anchor)
            or args.pair_roots and (args.distill_updates or args.repeats < 2 or args.games > 8192
                                   or args.pair_roots * min(args.repeats, 32) > 8192)):
        p.error("Paired PPO requires a distilled reference, 2+ repeats and no new distillation")
    if (not 0 <= args.distill_updates < args.updates or not 0 < args.distill_lr < 1 or
            not .01 <= args.teacher_temp <= 2.):
        p.error("Invalid distillation schedule")
    if min(args.games, args.search_games, args.updates, args.probes, args.repeats,
           args.micro_batch, args.batch_size, args.validate_every, args.tree_every, args.snapshot_every,
           args.eval_games-1, args.test_games-1, args.tree_games-1, args.tree_test_games-1) < 1:
        p.error("Invalid counts")
    if (args.probes > 68 or args.repeats > (2048 if four else 32) or
            (not args.pair_roots and args.search_games * args.repeats > 8192) or
            not 64 <= args.tree_budget <= 4096 or not 0 < args.lr < 1 or not 0 <= args.entropy <= 1):
        p.error("Invalid search or optimization parameters")
    return args


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return torch.load(path, map_location="cpu", weights_only=True)


def ppo_anchor(distilled, completed, eval_only):
    if eval_only or distilled is None or completed >= 4096:
        return None, 0.
    return distilled, .1 * (1. - completed / 4096)


def main():
    args = options()
    torch.set_num_threads(2)
    torch.cuda.set_per_process_memory_fraction(.10)
    initial = load(args.start)
    data = initial["data"]
    env = Careers(args.library, args.decks, args.inputs, data["swap_rate"])
    source = args.inputs / "UmaShowMonteCarloUAF.onnx"
    files = [args.decks, env.database, args.inputs / "raceGradeCalendar.json",
             args.inputs / "race_planner_data.json", source]
    if data["hashes"] != {f.name: digest(f) for f in files}:
        raise ValueError("The PPO data snapshot changed")
    signature = dict(start=digest(args.start), environment=digest(args.library), smoke=args.smoke,
                     games=args.games, search_games=args.search_games, probes=args.probes,
                     repeats=args.repeats, eval_games=args.eval_games, tree_budget=args.tree_budget)
    duration = args.distill_updates
    paired = bool(args.pair_roots)
    prior_ppo = 0
    if paired:
        frozen = load(args.distilled_anchor)
        prior_ppo = initial["iteration"] - initial["signature"]["distill_updates"]
        if (prior_ppo < 1 or frozen["data"] != data or frozen["signature"] != initial["signature"]
                or frozen["iteration"] != initial["distilled_step"]):
            raise ValueError("Expected the PPO checkpoint and its matching distilled anchor")
        signature.update(pair_roots=args.pair_roots, pair_weight=args.pair_weight,
                         distilled_anchor=digest(args.distilled_anchor), gae_lambda=args.gae_lambda)
        if args.pair_candidates == 4:
            signature["pair_candidates"] = args.pair_candidates
            if args.pair_gpus:
                signature["pair_batch"] = args.pair_batch
            if args.adaptive_pairs:
                signature["adaptive_pairs"] = 1
            if args.search_distill:
                signature.update(search_distill=1, search_temperature=args.search_temperature,
                                 search_se_penalty=args.search_se_penalty)
    if duration or paired:
        signature.update(distill_updates=duration, distill_lr=args.distill_lr, teacher_temp=args.teacher_temp,
                         lr=args.lr, entropy=args.entropy, batch_size=args.batch_size, micro_batch=args.micro_batch)
    # Keep existing anchored checkpoints resumable, but never silently switch the objective.
    if args.distilled_eval_only:
        signature["distilled_eval_only"] = True
    saved = load(args.resume) if args.resume else initial
    if args.resume and (saved.get("signature") != signature or saved["data"] != data):
        raise ValueError("Mismatched resume state")
    fixed_seed, fresh_seed, tree_seed, test_seed = (
        (1800000000, 1810000000, 1820000000, 1830000000) if args.smoke
        else (2200000000, 2300000000, 2800000000, 3500000000))
    if duration and not args.smoke:
        # Share the fixed panels with the tree experiment. Keep independent
        # draws and the final holdout disjoint from that run.
        fresh_seed, test_seed = 2500000000, 3600000000
    if paired and not args.smoke:
        fresh_seed, test_seed = 2650000000, 3700000000
    offset = saved["iteration"] if args.resume else 0
    steps = saved["total_steps"]
    first = saved["next_seed"] if args.resume else args.seed
    if paired and not args.resume and not args.smoke:
        first = initial["next_seed"]
    best_score = saved["best_score"] if args.resume else -float("inf")
    best_step = saved["best_step"] if args.resume else -1
    distilled_step = saved.get("distilled_step", -1) if args.resume else -1
    distilled_score = saved.get("distilled_score", -1.) if args.resume else -1.
    games_per_update = args.games if duration or paired else args.games + args.search_games
    if not (0 <= offset <= args.updates and initial["next_seed"] <= first
            and first + games_per_update * (args.updates-offset) <= fixed_seed
            and fixed_seed + args.eval_games <= fresh_seed
            and fresh_seed + (args.updates+1) * args.eval_games <= tree_seed
            and tree_seed + args.tree_games <= test_seed
            and test_seed + args.test_games + args.tree_test_games < 2**64):
        raise ValueError("Overlapping evaluation or training ranges")
    net = UafTransformer(data["width"], data["layers"]).cuda()
    net.load_state_dict(saved["model"])

    def make_optimizer(lr):
        return torch.optim.Adam(net.parameters(), lr=lr, eps=1e-5, fused=True)

    optimizer = make_optimizer(args.distill_lr if duration else args.lr)
    if args.resume or not duration:
        optimizer.load_state_dict(saved["optimizer"])
    start = UafTransformer(data["width"], data["layers"]).cuda().eval()
    start.load_state_dict(initial["model"])
    ref = UafModel(source).cuda().requires_grad_(False).eval()
    torch.cuda.set_rng_state(saved["cuda_rng"])
    torch.set_rng_state(saved["cpu_rng"])
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    config = dict(vars(args), signature=signature, data=data, first_seed=first, offset=offset,
                  start_update=initial["update"], start_steps=initial["total_steps"],
                  fixed_seed=fixed_seed, fresh_seed=fresh_seed, tree_seed=tree_seed, test_seed=test_seed,
                  prior_ppo=prior_ppo)
    (out / "config.json").write_text(json.dumps(config, default=str, indent=2), encoding="utf-8")
    (out / "decks.json").write_bytes(args.decks.read_bytes())
    writer = SummaryWriter(str(args.tensorboard or out / "tensorboard"), flush_secs=10)
    print(f"Starting from {initial['update']} + {offset}, {steps:,} prior decisions", flush=True)
    env.reset(16, first)
    probe = torch.from_numpy(env.observe()).cuda()
    ref.verify(source.read_bytes(), probe[:, :1121])
    before = tree_eval.controls(env, ref, start, args.eval_games, fixed_seed)
    distilled = None

    def with_distilled(controls, count, seed):
        if distilled is not None:
            controls["distilled"] = evaluate(env, distilled, count, seed)
        return controls

    if paired:
        distilled = copy.deepcopy(net).requires_grad_(False).eval()
        distilled.load_state_dict(frozen["model"])
        with_distilled(before, args.eval_games, fixed_seed)

    def checkpoint(i, improved=False, keep_distilled=False):
        torch.save(dict(data=data, signature=signature, iteration=i, update=initial["update"]+i,
                        model=net.state_dict(), optimizer=optimizer.state_dict(),
                        best_step=best_step, best_score=float(best_score), total_steps=steps, next_seed=first,
                        distilled_step=distilled_step, distilled_score=float(distilled_score),
                        cuda_rng=torch.cuda.get_rng_state(), cpu_rng=torch.get_rng_state()), out / "latest.tmp")
        (out / "latest.tmp").replace(out / "latest.pt")
        if i == offset:
            # Fail early if metadata ever breaks PyTorch weights-only loading.
            if load(out / "latest.pt")["iteration"] != i:
                raise RuntimeError("Tree checkpoint did not round-trip")
        if i % args.snapshot_every == 0 or i in (1, 32, 64, 256, 512, duration):
            link_checkpoint(out / "latest.pt", out / f"update-{i}.pt")
        if keep_distilled:
            link_checkpoint(out / "latest.pt", out / "distilled.pt")
        if improved:
            link_checkpoint(out / "latest.pt", out / "best.pt")
            try:
                net.eval().export(out / "export.onnx", probe)
                (out / "export.onnx").replace(out / "best.onnx")
                (out / "export-update.txt").write_text(str(i), encoding="utf-8")
            except (AssertionError, RuntimeError, ValueError, FloatingPointError) as e:
                append(out / "export-errors.jsonl", dict(update=i, error=str(e)))

    def validate(i):
        nonlocal best_score, best_step, distilled_score, distilled_step
        net.eval()
        score = tree_eval.greedy(env, net, writer, out, "fixed", i, args.eval_games, fixed_seed, before)
        improved = score > best_score
        if improved:
            best_score, best_step = score, i
        keep_distilled = 0 < i <= duration and score > distilled_score
        if keep_distilled:
            distilled_score, distilled_step = score, i
        checkpoint(i, improved, keep_distilled)
        seed = fresh_seed + i * args.eval_games
        fresh = with_distilled(tree_eval.controls(env, ref, start, args.eval_games, seed),
                               args.eval_games, seed)
        tree_eval.greedy(env, net, writer, out, "fresh", i, args.eval_games, seed, fresh)

    if args.resume:
        prior = args.resume.parent
        prev_best = prior / "best.pt"
        if best_step == offset:
            prev_best = args.resume
        if load(prev_best)["iteration"] != best_step:
            raise RuntimeError("The matching best checkpoint is missing")
        link_checkpoint(prev_best, out / "best.pt")
        if distilled_step >= 0:
            frozen = args.resume if distilled_step == offset else prior / "distilled.pt"
            if load(frozen)["iteration"] != distilled_step:
                raise RuntimeError("The matching distillation checkpoint is missing")
            link_checkpoint(frozen, out / "distilled.pt")
        for file in ["best.onnx", "export-update.txt"]:
            if (prior / file).exists():
                link_checkpoint(prior / file, out / file)
        checkpoint(offset)
    else:
        validate(0)

    def load_distilled():
        # Reuse the selected weights as a frozen comparison. Do not rewind
        # career seeds, RNG state or update counters when PPO begins.
        model = copy.deepcopy(net).requires_grad_(False).eval()
        model.load_state_dict(load(out / "distilled.pt")["model"])
        return model

    if duration and offset > duration:
        distilled = load_distilled()
        with_distilled(before, args.eval_games, fixed_seed)
    pool = None
    branch_type = Branches
    if args.search_distill:
        from search_distill import SearchDistillBranches
        branch_type = partial(SearchDistillBranches, temperature=args.search_temperature,
                              penalty=args.search_se_penalty)
    elif args.adaptive_pairs:
        from adaptive import AdaptiveBranches
        branch_type = AdaptiveBranches
    if args.pair_gpus:
        from rollout_pool import RolloutPool
        pool = RolloutPool(env, net, args.pair_gpus, args.pair_threads, args.pair_batch, args.pair_streams,
                           fast=args.fast_rollouts, affinity=args.pair_cpu_sets)
    started = time.monotonic()
    for i in range(offset+1, args.updates+1):
        branches = None
        if duration and i == duration + 1:
            distilled = load_distilled()
            net.load_state_dict(distilled.state_dict())
            optimizer = make_optimizer(args.lr)
            with_distilled(before, args.eval_games, fixed_seed)
            print(f"Starting on-policy PPO from distilled step {distilled_step}", flush=True)
        if i <= duration:
            # Greedy decisions are invariant to this positive rescaling.
            # Reduce the old, highly peaked PPO logits before fitting soft labels.
            if i == 1:
                with torch.no_grad():
                    net.policy[-1].weight.mul_(.2)
                    net.policy[-1].bias.mul_(.2)
            rate = distill.teacher_rate(i, duration)
            metrics, batch = distill.collect(env, net.eval(), ref, args.games, first, rate, args.teacher_temp)
            train = distill.optimize(net.train(), optimizer, batch, args)
            train.update(teacher_rate=rate)
        else:
            net.train()
            if paired:
                branches = branch_type(env, net, args.games, first, args.pair_roots, args.repeats,
                                       args.bf16, candidates=args.pair_candidates, pool=pool)
            metrics, batch = play(env, net, args.games, first, temperature=1., center=30000,
                                  scale=5000, bf16=args.bf16, gae_lambda=args.gae_lambda, branches=branches)
            anchor, weight = ppo_anchor(distilled, prior_ppo + i - duration - 1, args.distilled_eval_only)
            train = optimize(net, optimizer, batch, args, args.lr, anchor=anchor,
                             anchor_weight=weight, branches=branches)
            if duration or paired:
                train.update(anchor_weight=weight, gae_lambda=args.gae_lambda)
        first += args.games
        steps += len(batch[0])
        if branches is not None:
            branches.stats["decision_coverage"] = branches.stats["roots"] / len(batch[0])
        del batch
        search = {}
        if not duration and not paired:
            net.eval()
            budget = 96 if i <= 2048 else 128 if i <= 8192 else 192
            search, pairs, examples = collect(env, net, first, args.search_games, args.probes,
                                             args.repeats, budget)
            first += args.search_games
            net.train()
            search.update(correct(net, optimizer, pairs, examples, args.micro_batch))
            del pairs, examples
        train.update(score=metrics[:, 0].mean(), memory_mib=torch.cuda.max_memory_reserved()/1024**2)
        phase = "paired_ppo" if paired else "distill" if i <= duration else "ppo"
        decision_count = {"total_steps": steps} if duration or paired else {"ppo_steps": steps}
        if args.search_distill:
            phase = "ppo_search_distill"
            labels = dict(branches.distill_stats, weight=args.pair_weight,
                          cross_entropy=branches.stats["policy_loss"])
            decision_count["search_distill"] = labels
            for key, value in labels.items():
                writer.add_scalar(f"search_distill/{key}", value, i)
        if branches is not None:
            decision_count["paired"] = branches.stats
            for key, value in branches.stats.items():
                writer.add_scalar(f"paired/{key}", value, i)
            del branches
        append(out / "progress.jsonl", dict(iteration=i, update=initial["update"]+i, **decision_count,
               next_seed=first, elapsed_seconds=time.monotonic()-started, phase=phase, train=train, search=search))
        for group, values in (("distill" if i <= duration else "train", train), ("search", search)):
            for key, value in values.items():
                writer.add_scalar(f"{group}/{key}", value, i)
        if i in (args.updates, 32, 64, duration, duration + 32) or i % args.validate_every == 0:
            validate(i)
        elif args.repeats >= 128 or i in (1, 8) or i % 16 == 0 or i % args.snapshot_every == 0:
            checkpoint(i)
        if (not paired and i == (1 if args.smoke else 8)) or i % args.tree_every == 0:
            step = i if i % args.tree_every == 0 else 0
            model = net.eval() if step else start
            controls = tree_eval.controls(env, ref, start, args.tree_games, tree_seed)
            tree_eval.search(env, [model], writer, out, "tree", step, args.tree_games, tree_seed,
                             args.tree_budget, controls)
    if pool is not None:
        pool.close()
    if not args.smoke:
        net.load_state_dict(load(out / "best.pt")["model"])
        net.eval()
        held = with_distilled(tree_eval.controls(env, ref, start, args.test_games, test_seed),
                              args.test_games, test_seed)
        tree_eval.greedy(env, net, writer, out, "test", best_step, args.test_games, test_seed, held)
        seed = test_seed + args.test_games
        held = tree_eval.controls(env, ref, start, args.tree_test_games, seed)
        for label, models in [("test_tree", [net]), ("test_ensemble", [net, start])]:
            tree_eval.search(env, models, writer, out, label, best_step, args.tree_test_games,
                             seed, args.tree_budget, held)
    writer.close()
    append(out / "complete.jsonl", dict(iteration=args.updates, best_step=best_step, best_score=best_score))


if __name__ == "__main__":
    main()
