"""Long-running, from-scratch UAF PPO. Run on the training host."""
import argparse
import hashlib
import json
import math
import os
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.tensorboard import SummaryWriter

from env import Careers, ROOT
from lineups import Matched
from model import UafModel
from train import compare_scores, evaluate, legal_logits, paired, play
from transformer import UafTransformer, histogram_loss


def score_loss(values, histogram, final, mean_target=None):
    """Only the mean may use averaged returns. Preserve actual score dispersion."""
    mean, sigma, upper = values.unbind(1)
    mse = (mean - final).square().mean()
    regression = mse if mean_target is None else (mean - mean_target).square().mean()
    spread = F.mse_loss(F.softplus(sigma).square(), (mean.detach() - final).square())
    residual = final - upper
    quantile = torch.maximum(0.84 * residual, -0.16 * residual).mean()
    categorical = histogram_loss(histogram, final)
    return .5 * regression + .1 * categorical + .1 * spread + .05 * quantile, mse, categorical


def optimize(net, optimizer, batch, args, lr, *, anchor=None, anchor_weight=0., branches=None):
    # Split each shuffled epoch evenly. A tiny final minibatch otherwise gets
    # the same optimizer step as thousands of decisions from a full batch.
    for group in optimizer.param_groups:
        group["lr"] = lr * group.get("lr_scale", 1.)
    n = len(batch[0])
    norms = []
    pair_losses = []
    num_parts = math.ceil(n / args.batch_size)
    for epoch in range(2):
        stats = []
        order = torch.randperm(n, device=batch[0].device)
        seen = 0
        paired = branches.partitions(num_parts) if branches is not None else None
        for j, part in enumerate(order.tensor_split(num_parts)):
            optimizer.zero_grad(set_to_none=True)
            mix = args.pair_weight if paired is not None and len(paired[j]) else 0.
            for idx in part.split(args.micro_batch):
                x, action, old, advantage, final = (v[idx] for v in batch[:5])
                with torch.autocast("cuda", dtype=torch.bfloat16, enabled=args.bf16):
                    logits, values, histogram = net.predict(x)
                logp = legal_logits(x, logits).log_softmax(1)
                diff = logp.gather(1, action).squeeze(1) - old
                ratio = diff.exp()
                policy = -torch.minimum(ratio * advantage, ratio.clamp(0.8, 1.2) * advantage).mean()
                entropy = -(logp.exp() * logp).sum(1).mean()
                mean_target = batch[5][idx] if len(batch) > 5 else None
                critic, mse, categorical = score_loss(values, histogram, final, mean_target)
                loss = (1. - mix) * policy - args.entropy * entropy + critic
                if anchor is not None and anchor_weight > 0.:
                    with torch.no_grad():
                        frozen = legal_logits(x, anchor(x)).log_softmax(1)
                    loss = loss + anchor_weight * (frozen.exp() * (frozen - logp)).sum(1).mean()
                (loss * (len(idx) / len(part))).backward()
                stats.append(torch.stack((
                    (ratio - 1 - diff).mean(), entropy, mse, categorical, policy,
                    ((ratio - 1).abs() > 0.2).float().mean(),
                )).detach() * len(idx))
            seen += len(part)
            if sum(r[0] for r in stats[-math.ceil(len(part) / args.micro_batch):]).item() / len(part) > 0.03:
                optimizer.zero_grad(set_to_none=True)
                break
            if mix:
                # Share the PPO step, KL early stop and gradient clip. Never
                # apply an extra optimizer step after the trust region fails.
                pair_loss = branches.policy_loss(net, paired[j])
                (mix * pair_loss).backward()
                pair_losses.append(pair_loss.detach())
            norms.append(torch.nn.utils.clip_grad_norm_(net.parameters(), 2., error_if_nonfinite=True))
            optimizer.step()
        kl, entropy, mse, categorical, policy, clipped = (torch.stack(stats).sum(0) / seen).tolist()
        if seen < n or kl > 0.03:
            break
    if not norms:
        raise RuntimeError("PPO behavior probabilities did not match the current model")
    if branches is not None:
        branches.stats.update(optimizer_steps=len(norms), paired_steps=len(pair_losses),
                              policy_loss=torch.stack(pair_losses).mean().item() if pair_losses else 0.)
    return dict(kl=kl, entropy=entropy, score_rmse=5000 * math.sqrt(mse),
                histogram_loss=categorical, policy_loss=policy, clip_fraction=clipped,
                grad_norm=torch.stack(norms).mean().item(), epochs=epoch + 1, lr=lr)


def options():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path, required=True)
    parser.add_argument("--library", type=Path, default=ROOT / "tmp/uaf-build/libuaf_env.so")
    parser.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--width", type=int, default=512)
    parser.add_argument("--layers", type=int, default=6)
    parser.add_argument("--updates", type=int, default=40960, help="Additional PPO updates")
    parser.add_argument("--games", type=int, default=384)
    parser.add_argument("--batch-size", type=int, default=2048)
    parser.add_argument("--micro-batch", type=int, default=256)
    parser.add_argument("--lr", type=float, default=0.0001)
    parser.add_argument("--entropy", type=float, default=0.005)
    parser.add_argument("--gpu-fraction", type=float, default=0.1)
    parser.add_argument("--bf16", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--seed", type=int, default=12000000)
    parser.add_argument("--swap-rate", type=float, default=0.35)
    parser.add_argument("--eval-games", type=int, default=3072)
    parser.add_argument("--eval-seed", type=int, default=2200000000)
    parser.add_argument("--matched-catalog", type=Path, help="Match trainee and support aptitudes")
    parser.add_argument("--fresh-seed", type=int, help="Also measure learning on disjoint panels")
    parser.add_argument("--mean-reference", type=Path, help="Frozen Transformer for fresh evaluation only")
    parser.add_argument("--test-games", type=int, default=12288)
    parser.add_argument("--test-seed", type=int, default=3300000000)
    parser.add_argument("--validate-every", type=int, default=256)
    parser.add_argument("--snapshot-every", type=int, default=1024)
    parser.add_argument("--resume", type=Path, help="Full training state; write into a new --out")
    args = parser.parse_args()
    if min(args.updates, args.games, args.batch_size, args.micro_batch, args.validate_every,
           args.snapshot_every, args.eval_games - 1, args.test_games - 1) <= 0:
        parser.error("Invalid batch, interval or evaluation size")
    if not (0 < args.gpu_fraction <= 1 and 0 < args.lr < 1 and 0 <= args.entropy <= 1):
        parser.error("Invalid GPU fraction, learning rate or entropy")
    if not (0 <= args.seed < args.eval_seed and args.eval_seed + args.eval_games <= args.test_seed
            and args.test_seed + args.test_games < 2**64):
        parser.error("Invalid train/validation/test ranges")
    if args.mean_reference and args.fresh_seed is None:
        parser.error("--mean-reference requires --fresh-seed")
    return args


def append(path, data):
    line = json.dumps(data, allow_nan=False)
    with path.open("a", encoding="utf-8") as log:
        print(line, file=log)
    print(line, flush=True)


def link_checkpoint(source, dest):
    # latest.pt is replaced atomically, never modified through existing links.
    temp = dest.with_suffix(".link")
    os.link(source, temp)
    temp.replace(dest)


def fresh_seed(args, update):
    seed = args.fresh_seed + update * args.eval_games
    if args.eval_seed + args.eval_games > args.fresh_seed or seed + args.eval_games > args.test_seed:
        raise ValueError("Fresh evaluations overlap fixed validation or final test")
    return seed


def milestone(update):
    return update >= 16 and update & (update - 1) == 0


def frozen_policy(path, device):
    saved = torch.load(path, map_location="cpu", weights_only=True)
    # Evaluations must not change the PPO initialization or sampling stream.
    with torch.random.fork_rng(devices=[]):
        model = UafTransformer(saved["data"]["width"], saved["data"]["layers"])
    model.load_state_dict(saved["model"])
    return model.to(device).requires_grad_(False).eval()


def fresh_panel(env, net, controls, writer, args, update, total_steps):
    seed = fresh_seed(args, update)
    candidate = evaluate(env, net, args.eval_games, seed)[:, 0]
    arrays = dict(candidate=candidate, seeds=np.arange(args.eval_games, dtype=np.uint64) + np.uint64(seed))
    stats = dict(score=candidate.mean())
    # Re-evaluate the half-budget checkpoint on today's games. Comparing
    # independently selected best scores would inflate the apparent gain.
    controls = controls.copy()
    half = args.out / f"update-{update // 2}.pt"
    if milestone(update) and half.exists():
        controls["half"] = frozen_policy(half, next(net.parameters()).device)
    for label, model in controls.items():
        scores = evaluate(env, model, args.eval_games, seed)[:, 0]
        arrays[label] = scores
        stats.update(compare_scores(candidate, scores, label))
    np.savez_compressed(args.out / f"fresh-{update}.npz", **arrays)
    append(args.out / "fresh.jsonl", dict(update=update, total_steps=total_steps,
           games=args.eval_games, first_seed=seed, **stats))
    for key, value in stats.items():
        writer.add_scalar("fresh/" + key, value, update)
    writer.add_scalar("scaling/score_by_decisions", stats["score"], total_steps)
    writer.flush()


def main():
    args = options()
    torch.set_num_threads(2)
    torch.cuda.set_per_process_memory_fraction(args.gpu_fraction)
    torch.manual_seed(args.seed)
    env = Careers(args.library, args.decks, args.inputs, args.swap_rate)
    source = args.inputs / "UmaShowMonteCarloUAF.onnx"
    files = [args.decks, env.database, args.inputs / "raceGradeCalendar.json",
             args.inputs / "race_planner_data.json", source]
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    data = dict(hashes=hashes, width=args.width, layers=args.layers, swap_rate=args.swap_rate)
    if args.matched_catalog:
        env.pool = Matched(env.pool, args.inputs / "race_planner_data.json", args.matched_catalog)
        data["matched_catalog"] = hashlib.sha256(args.matched_catalog.read_bytes()).hexdigest()
    # Only the evaluation code has access to UmaAi weights.
    net = UafTransformer(args.width, args.layers).cuda()
    optimizer = torch.optim.Adam(net.parameters(), lr=args.lr, eps=1e-5, fused=True)
    reference = UafModel(source).cuda().eval()
    first, offset, total_steps = args.seed, 0, 0
    if args.resume:
        saved = torch.load(args.resume, map_location="cpu", weights_only=True)
        if saved["data"] != data:
            raise ValueError("Model architecture or environment inputs changed")
        net.load_state_dict(saved["model"])
        optimizer.load_state_dict(saved["optimizer"])
        torch.cuda.set_rng_state(saved["cuda_rng"])
        torch.set_rng_state(saved["cpu_rng"])
        first, offset, total_steps = saved["next_seed"], saved["update"], saved["total_steps"]
        del saved
    if first + args.games * args.updates > args.eval_seed:
        raise ValueError("Training seeds overlap evaluation")
    fresh = args.fresh_seed is not None
    controls = {"v1": reference}
    if fresh:
        fresh_seed(args, offset + args.updates)
    if args.mean_reference:
        controls["mean"] = frozen_policy(args.mean_reference, "cuda")
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    parameters = sum(p.numel() for p in net.parameters())
    config = dict(vars(args), first_seed=first, parameters=parameters, hashes=hashes,
                  env_hash=hashlib.sha256(args.library.read_bytes()).hexdigest(), offset=offset)
    if args.matched_catalog:
        config["catalog_hash"] = data["matched_catalog"]
    if args.mean_reference:
        config["mean_hash"] = hashlib.sha256(args.mean_reference.read_bytes()).hexdigest()
    (out / "config.json").write_text(json.dumps(config, default=str, indent=2), encoding="utf-8")
    (out / "decks.json").write_bytes(args.decks.read_bytes())
    print(f"UAF d={args.width} layers={args.layers} parameters={parameters:,} first_seed={first}", flush=True)
    writer = SummaryWriter(str(out / "tensorboard"), flush_secs=15)
    env.reset(16, first)
    probe = torch.from_numpy(env.observe()).cuda()
    reference.verify(source.read_bytes(), probe[:, :1121])
    before = evaluate(env, reference, args.eval_games, args.eval_seed)
    best_score = -math.inf

    def checkpoint(update, snapshot):
        torch.save(dict(data=data, model=net.state_dict(), optimizer=optimizer.state_dict(),
                   cuda_rng=torch.cuda.get_rng_state(), cpu_rng=torch.get_rng_state(), next_seed=first,
                   update=update, total_steps=total_steps), out / "latest.tmp")
        (out / "latest.tmp").replace(out / "latest.pt")
        if snapshot:
            link_checkpoint(out / "latest.pt", out / f"update-{update}.pt")

    if fresh and not offset:
        checkpoint(0, True)
        net.eval()
        initial = paired(env, before, net, args.eval_games, args.eval_seed, out / "fixed-0.npz")
        writer.add_scalar("fixed/score", initial["candidate"], 0)
        fresh_panel(env, net, controls, writer, args, 0, 0)
    start = time.monotonic()
    for i in range(1, args.updates + 1):
        started = time.monotonic()
        update = offset + i
        net.train()
        metrics, batch = play(env, net, args.games, first, temperature=1., center=30000,
                              scale=5000, bf16=args.bf16)
        first += args.games
        steps = len(batch[0])
        total_steps += steps
        stats = optimize(net, optimizer, batch, args, args.lr * min(1., 0.1 + 0.9 * update / 50))
        actions = batch[1].view(-1)
        stats.update(training_rate=(actions < 50).float().mean().item(),
                     consultation_rate=((actions >= 5) & (actions < 50)).float().mean().item(),
                     race_rate=(actions == 52).float().mean().item(),
                     rest_rate=(actions == 50).float().mean().item(),
                     outing_rate=(actions == 51).float().mean().item())
        del batch, actions
        stats.update(score=metrics[:, 0].mean(), score_std=metrics[:, 0].std(),
                     simulated_skill_pt=metrics[:, 2].mean(), perfect=(metrics[:, 1] == 75).mean(),
                     memory_mib=torch.cuda.max_memory_reserved() / (1024**2))
        stats["seconds"] = time.monotonic() - started
        elapsed = time.monotonic() - start
        append(out / "progress.jsonl", dict(update=i, total_update=update, steps=steps,
               total_steps=total_steps, elapsed_seconds=elapsed, **stats))
        axis = update if fresh else total_steps
        for key, value in stats.items():
            writer.add_scalar("train/" + key, value, axis)
        validate = i in (1, args.updates) or update == 64 or update % args.validate_every == 0
        snapshot = update % args.snapshot_every == 0 or update in (1, 64, 256, 512)
        if fresh:
            writer.add_scalar("train/decisions", total_steps, update)
            validate = i == args.updates or milestone(update) or update % args.validate_every == 0
            snapshot = snapshot or milestone(update)
        if validate or snapshot or update % 32 == 0:
            checkpoint(update, snapshot)
        if validate:
            net.eval()
            report = paired(env, before, net, args.eval_games, args.eval_seed, out / "validation-new.npz")
            (out / "validation-new.npz").replace(out / "validation.npz")
            append(out / "validation.jsonl", dict(update=update, total_steps=total_steps, **report))
            for key in ("candidate", "baseline", "delta", "ci95_half_width", "rmse_after", "perfect_after"):
                writer.add_scalar("validation/" + key, report[key], axis)
            for k, delta in enumerate(report["delta_by_deck"]):
                if delta is not None:
                    writer.add_scalar(f"deck_{k+1}/delta", delta, axis)
            if report["candidate"] > best_score:
                best_score = report["candidate"]
                link_checkpoint(out / "latest.pt", out / "best.pt")
                link_checkpoint(out / "validation.npz", out / "best.npz")
                try:
                    net.export(out / "export.onnx", probe)
                    (out / "export.onnx").replace(out / "best.onnx")
                    (out / "export-update.txt").write_text(str(update), encoding="utf-8")
                except (AssertionError, RuntimeError, ValueError) as exc:
                    # A failed compatibility check must not cost days of PPO.
                    append(out / "export-errors.jsonl", dict(update=update, error=str(exc)))
            if fresh:
                writer.add_scalar("fixed/score", report["candidate"], update)
                fresh_panel(env, net, controls, writer, args, update, total_steps)
            writer.flush()
    # The test set is read only once, after selection on the validation set.
    best = torch.load(out / "best.pt", map_location="cpu", weights_only=True)
    net.load_state_dict(best["model"])
    before = evaluate(env, reference, args.test_games, args.test_seed)
    report = paired(env, before, net, args.test_games, args.test_seed, out / "test.npz")
    append(out / "test.jsonl", dict(update=best["update"], **report))
    writer.add_scalar("test/delta", report["delta"], best["update"] if fresh else best["total_steps"])
    writer.close()


if __name__ == "__main__":
    main()
