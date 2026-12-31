"""Retained-share PPO and search distillation on identical trainee/support lineups."""
import argparse
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch.utils.tensorboard import SummaryWriter

from goal_eval import environment, evaluate, inputs, reference
from goals import GoalBranches, Payoff, calibrate, policy, training_rows
from rollout_pool import RolloutPool
from scale import append, link_checkpoint, optimize
from train import play
from tree_scale import digest, load
from upper import LEVELS, upper


def options():
    p = argparse.ArgumentParser(description=__doc__)
    inputs(p)
    p.add_argument("--start", type=Path, required=True, help="Mean initialization and evaluation reference")
    p.add_argument("--resume", type=Path)
    p.add_argument("--out", type=Path, required=True, help="New run directory")
    p.add_argument("--updates", type=int, default=32768)
    p.add_argument("--lineups", type=int, default=6)
    p.add_argument("--games", type=int, default=8, help="PPO careers per lineup per trained goal")
    p.add_argument("--calibration", type=int, default=128, help="Independent careers per lineup")
    p.add_argument("--roots", type=int, default=128)
    p.add_argument("--repeats", type=int, default=1024)
    p.add_argument("--batch-size", type=int, default=2048)
    p.add_argument("--micro-batch", type=int, default=256)
    p.add_argument("--lr", type=float, default=.000015)
    p.add_argument("--adapter-lr", type=float, default=.0003)
    p.add_argument("--entropy", type=float, default=0.)
    p.add_argument("--pair-weight", type=float, default=.1)
    p.add_argument("--temperature", type=float, default=20.)
    p.add_argument("--penalty", type=float, default=2.)
    p.add_argument("--gpus", type=int, default=8)
    p.add_argument("--streams", type=int, default=4)
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--cpu-sets")
    p.add_argument("--validate-every", type=int, default=128)
    p.add_argument("--eval-lineups", type=int, default=48)
    p.add_argument("--eval-games", type=int, default=128)
    p.add_argument("--smoke", action="store_true", help="Use isolated seeds for short tests")
    a = p.parse_args()
    a.bf16 = True
    if not (1 <= a.roots <= 256 and a.roots < a.lineups * a.games * len(LEVELS) <= 8192
            and 1024 <= a.repeats <= 2048 and a.repeats % 32 == 0
            and 1 <= a.gpus <= torch.cuda.device_count() and 1 <= a.threads <= 256
            and min(a.streams, a.updates, a.validate_every, a.lineups, a.eval_lineups,
                    a.micro_batch, a.batch_size, a.lr, a.adapter_lr, a.temperature) > 0
            and a.eval_games >= 2 and a.calibration >= 16 and 0 <= a.pair_weight < 1
            and min(a.entropy, a.penalty) >= 0):
        p.error("Invalid training parameters")
    return a


def main():
    a = options()
    torch.set_num_threads(2)
    torch.manual_seed(4412)
    start = load(a.start)
    if "goal" in start["model"]:
        raise ValueError("Expected an unmodified mean policy for --start")
    env, sampler = environment(a, start["data"])
    signature = {k: v for k, v in vars(a).items() if not isinstance(v, Path)
                 and k not in ("updates", "resume", "cpu_sets", "gpus", "streams", "threads")}
    signature.update(start=digest(a.start), catalog=digest(a.catalog), library=digest(a.library),
                     goals=LEVELS)
    saved = load(a.resume) if a.resume else start
    if a.resume and saved["signature"] != signature:
        raise ValueError("Mismatched goal checkpoint")
    net = policy(saved, "cuda")
    baseline = reference(start, "cuda")
    trunk = [param for name, param in net.named_parameters() if not name.startswith("adapter.")]
    optimizer = torch.optim.Adam([dict(params=trunk),
                                  dict(params=net.adapter.parameters(), lr_scale=a.adapter_lr/a.lr)],
                                 lr=a.lr, eps=1.e-5, fused=True)
    offset = saved["iteration"] if a.resume else 0
    if a.resume:
        optimizer.load_state_dict(saved["optimizer"])
        torch.cuda.set_rng_state(saved["cuda_rng"])
        torch.set_rng_state(saved["cpu_rng"])
    games = a.lineups * a.games * len(LEVELS)
    calibration = a.lineups * a.calibration * (len(LEVELS)-1)
    panel = a.eval_lineups * a.eval_games
    # Disjoint streams for training, calibration and fresh paired evaluation.
    base = 5100000000 if a.smoke else 6100000000
    if not (0 <= offset < a.updates and a.updates * max(games, calibration) < 300000000
            and (a.updates // a.validate_every + 2) * panel < 300000000):
        raise ValueError("Invalid update count or overlapping seed ranges")
    out = a.out
    out.mkdir(parents=True, exist_ok=False)
    (out / "config.json").write_text(json.dumps(dict(vars(a), signature=signature,
        base_seed=base, offset=offset), indent=2, default=str), encoding="utf-8")
    pool = RolloutPool(env, net, a.gpus, a.threads, 1024, a.streams, fast=True, affinity=a.cpu_sets)

    def save(i):
        torch.save(dict(data=start["data"], start=str(a.start), signature=signature, iteration=i,
                        next_seed=base + i * games, model=net.state_dict(),
                        optimizer=optimizer.state_dict(), cuda_rng=torch.cuda.get_rng_state(),
                        cpu_rng=torch.get_rng_state()), out / "latest.tmp")
        (out / "latest.tmp").replace(out / "latest.pt")
        if i % 512 == 0 or i in (4, 32, 128, a.updates):
            link_checkpoint(out / "latest.pt", out / f"update-{i}.pt")

    with SummaryWriter(str(out / "tensorboard"), flush_secs=10) as writer:
        save(offset)
        for i in range(offset+1, a.updates+1):
            tic = time.monotonic()
            net.select(100).train()
            lineups = sampler.sample(base + (i-1) * a.lineups, a.lineups)
            tagged, decks, levels = training_rows(lineups, a.games)
            seed = base + (i - 1) * games
            # A zero threshold gives the 100% policy its exact unmodified score.
            q = np.zeros(len(tagged))
            q[a.lineups:] = calibrate(env, net, tagged[a.lineups:], a.calibration,
                                      base + 300000000 + (i - 1) * calibration,
                                      levels[a.lineups:], sample=True)
            floors = np.repeat(q, a.games)
            factors = np.repeat(100. / levels, a.games)
            calibration_seconds = time.monotonic() - tic
            branches = GoalBranches(env, net, games, seed, a.roots, a.repeats, a.bf16,
                                    candidates=4, pool=pool, floors=floors, factors=factors,
                                    temperature=a.temperature, penalty=a.penalty)
            metrics, batch = play(env, net, games, seed, temperature=1., center=30000,
                                  scale=5000, bf16=a.bf16, gae_lambda=1., branches=branches,
                                  decks=decks, payoff=Payoff(floors, "cuda", factors))
            stats = optimize(net, optimizer, batch, a, a.lr, branches=branches)
            scores = metrics[:, 0].reshape(len(tagged), a.games)
            stats.update(score=float(scores.mean()), calibration_seconds=calibration_seconds,
                         seconds=time.monotonic() - tic)
            groups = dict(train=stats, search=branches.stats, teacher=branches.distill_stats)
            for p in LEVELS:
                s, threshold = scores[levels == p], q[levels == p]
                groups[f"train_{p}"] = dict(score=float(s.mean()), cutoff=float(threshold.mean()),
                    retained_score=float(np.mean([upper(row, p)[1].mean() for row in s])),
                    above_cutoff=float((s > threshold[:, None]).mean()))
            for name, group in groups.items():
                for key, value in group.items():
                    writer.add_scalar(f"{name}/{key}", value, i)
            append(out / "progress.jsonl", dict(iteration=i, seed=seed, **groups))
            save(i)
            if i % a.validate_every == 0 or i in (4, a.updates):
                first = base + 600000000 + (0 if i == 4 else 1 + (i-1) // a.validate_every) * panel
                report = evaluate(env, net, baseline, sampler.sample(first, a.eval_lineups), a.eval_games,
                                  first, out / f"matched-{i}")
                for p, group in report.items():
                    for key, value in group.items():
                        writer.add_scalar(f"matched_{p}/{key}", value, i)
                writer.flush()
                append(out / "validation.jsonl", dict(iteration=i, results=report))
    pool.close()


if __name__ == "__main__":
    main()
