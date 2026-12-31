"""Evaluate retained shares on matched lineups, with optional depth-limited search."""
import argparse
import json
from pathlib import Path

import numpy as np
import torch

from env import Careers, ROOT
from goals import GoalPolicy, calibrate, policy
from lineups import Matched, repeat, summarize
from train import play
from transformer import UafTransformer
from tree import Tree
from tree_scale import digest, load
from upper import LEVELS


def inputs(parser):
    parser.add_argument("--inputs", type=Path, default=Path("tmp/uaf-input"))
    parser.add_argument("--library", type=Path, default=Path("tmp/uaf-goals-build/libuaf_env.so"))
    parser.add_argument("--catalog", type=Path, default=ROOT / "assets/data/auto_research_catalog.json")
    parser.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))


def environment(args, data):
    env = Careers(args.library, args.decks, args.inputs, data["swap_rate"])
    for name, expected in data["hashes"].items():
        path = args.decks if name == args.decks.name else args.inputs / name
        if digest(path) != expected:
            raise ValueError(f"Changed input: {name}")
    return env, Matched(env.pool, args.inputs / "race_planner_data.json", args.catalog)


def reference(start, device):
    net = UafTransformer(start["data"]["width"], start["data"]["layers"])
    net.load_state_dict(start["model"])
    return net.to(device).requires_grad_(False).eval()


def careers(env, net, lineups, count, seed, percent, depth, budget):
    if isinstance(net, GoalPolicy):
        net.select(percent)
    net.eval()
    decks = repeat(lineups, count)
    if depth:
        # Use a separate set of direct-policy games to approximate the cutoff.
        floors = calibrate(env, net, lineups, 128, seed + 2**40, percent, sample=False)
        floors = np.repeat(floors, count)
        tree = Tree(env, net)
    results = []
    batch = min(48, 8192 // budget) if depth else 512
    for i in range(0, len(decks), batch):
        group = decks[i:i+batch]
        n = len(group)
        if not depth:
            results.append(play(env, net, n, seed + i, decks=group)[:, 0])
            continue
        env.reset(n, seed + i, decks=group)
        rng = np.random.default_rng([0xC011, seed, i])
        for _ in range(78):
            stats, _ = tree.run(rng.bit_generator.random_raw(n), budget, depth=depth, finish=0,
                                floors=floors[i:i+n] if percent < 100 else None)
            metrics = env.step(stats[:, 0].copy())
            if metrics[:, 0].all():
                results.append(metrics[:, 0])
                break
        else:
            raise RuntimeError("Search failed to finish")
    return np.concatenate(results).reshape(len(lineups), count)


def evaluate(env, model, start, lineups, count, seed, out, levels=LEVELS, depth=0, budget=96):
    """Compare to both the frozen start and the updated 100% policy at equal depth."""
    baseline = careers(env, start, lineups, count, seed, 100, depth, budget)
    mean = careers(env, model, lineups, count, seed, 100, depth, budget)
    arrays = dict(seeds=np.arange(baseline.size).reshape(baseline.shape) + seed,
                  start=baseline, top100=mean)
    rows = [dict(uma=d["uma"], cards=d["cards"], blue=d["blue"], extra=d["extra"])
            for d in lineups]
    report = {}
    for percent in levels:
        scores = mean if percent == 100 else careers(
            env, model, lineups, count, seed, percent, depth, budget)
        metrics, details = summarize(scores, baseline, percent)
        contrast, paired = summarize(scores, mean, percent)
        metrics.update(vs_top100=contrast["vs_start"], top100_score=contrast["start"])
        if "half95" in contrast:
            metrics["vs_top100_half95"] = contrast["half95"]
        for row, result, other in zip(rows, details, paired):
            result["vs_top100"] = other["vs_start"]
            row[str(percent)] = result
        report[percent] = metrics
        arrays[f"top{percent}"] = scores
    np.savez_compressed(out.with_suffix(".npz"), **arrays)
    out.with_suffix(".json").write_text(json.dumps(
        dict(depth=depth, budget=budget, seed=seed, results=report, lineups=rows),
        indent=2, allow_nan=False), encoding="utf-8")
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    inputs(p)
    p.add_argument("--checkpoint", type=Path, required=True)
    p.add_argument("--start", type=Path, help="Override recorded path to the frozen starting checkpoint")
    p.add_argument("--out", type=Path, required=True, help="New evaluation directory")
    p.add_argument("--top-percent", type=int, choices=LEVELS, help="Omit to run all five goals")
    p.add_argument("--depth", type=int, choices=range(17), default=0, help="0 for direct policy")
    p.add_argument("--budget", type=int, default=96)
    p.add_argument("--seed", type=int, default=4100000000)
    p.add_argument("--lineups", type=int, default=24)
    p.add_argument("--games", type=int, default=128, help="Careers per lineup")
    args = p.parse_args()
    if not (1 <= args.lineups and 2 <= args.games and 64 <= args.budget <= 4096
            and 0 <= args.seed < 2**40 and max(args.games, 128) * args.lineups < 2**40):
        p.error("Invalid evaluation settings")
    saved = load(args.checkpoint)
    if "goal" not in saved["model"]:
        p.error("Use a goal-conditioned checkpoint")
    env, sampler = environment(args, saved["data"])
    if saved["signature"]["catalog"] != digest(args.catalog):
        p.error("Changed support hint catalog")
    path = args.start or Path(saved["start"])
    if digest(path) != saved["signature"]["start"]:
        p.error("Changed evaluation reference")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = policy(saved, device)
    start = reference(load(path), device)
    args.out.mkdir(parents=True, exist_ok=False)
    levels = LEVELS if args.top_percent is None else [args.top_percent]
    report = evaluate(env, model, start, sampler.sample(args.seed, args.lineups), args.games,
                      args.seed, args.out / "matched", levels, args.depth, args.budget)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
