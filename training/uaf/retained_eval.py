"""Separate changing the goal from ranking the best careers of a fixed policy."""
import argparse
import csv
import json
from pathlib import Path

import numpy as np
import torch

from goal_eval import careers, environment, inputs, reference
from goals import policy
from lineups import repeat
from train import legal_logits
from tree_scale import digest, load
from upper import LEVELS, upper


def retained(scores, percent):
    """Rank careers within each training seed and lineup before averaging seeds."""
    scores = np.asarray(scores)
    if scores.ndim != 3 or min(scores.shape) < 1:
        raise ValueError("Expected model x lineup x career scores")
    return np.mean([[upper(row, percent)[1].mean() for row in model] for model in scores], axis=0)


def contrast(label, scores, baseline, percent):
    if np.shape(scores)[1:] != np.shape(baseline)[1:] or np.shape(scores)[1] < 2:
        raise ValueError("Expected matching panels with at least two lineups")
    after = retained(scores, percent)
    before = retained(baseline, percent)
    delta = after - before
    return dict(policy=label, percent=percent, score=after.mean(), baseline=before.mean(),
                delta=delta.mean(), half95=1.96 * delta.std(ddof=1) / np.sqrt(len(delta)),
                lineups_won=int((delta > 0).sum()), lineups=len(delta))


@torch.inference_mode()
def choice_changes(env, model, lineups, count, seed):
    """Ask all goals about the same boards, then advance only the 100% trajectory."""
    decks = repeat(lineups, count)
    device = next(model.parameters()).device
    changes = torch.zeros(len(LEVELS), dtype=torch.long, device=device)
    decisions = torch.zeros((), dtype=torch.long, device=device)
    for i in range(0, len(decks), 512):
        batch = decks[i:i+512]
        env.reset(len(batch), seed+i, decks=batch)
        for _ in range(78):
            x = torch.from_numpy(env.observe()).to(device)
            valid = x[:, 6:59].sum(1) >= 2
            actions = torch.stack([legal_logits(x, model.select(p)(x)).argmax(1) for p in LEVELS])
            changes += ((actions != actions[0]) & valid).sum(1)
            decisions += valid.sum()
            if env.step(actions[0].int().cpu().numpy())[:, 0].all():
                break
        else:
            raise RuntimeError("Career failed to finish")
    model.select(100)
    return dict(seed=seed, decisions=int(decisions), changed=dict(zip(LEVELS, changes.tolist())))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    inputs(p)
    p.add_argument("--goal", type=Path, required=True)
    p.add_argument("--start", type=Path, help="Override the original mean-policy checkpoint path")
    p.add_argument("--group", action="append", nargs="+", default=[], metavar="NAME_OR_PATH",
                   help="Group name followed by one or more pure PPO checkpoints")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--lineups", type=int, default=60)
    p.add_argument("--games", type=int, default=160)
    p.add_argument("--seed", type=int, default=7840000000)
    p.add_argument("--choice-games", type=int, default=8)
    p.add_argument("--choice-seed", type=int, default=7850000000)
    a = p.parse_args()
    if (min(a.lineups, a.games) < 2 or a.choice_games < 1 or
            not 0 <= a.seed < a.seed + a.lineups*a.games <= a.choice_seed
            or a.choice_seed + a.choice_games*a.lineups >= 2**64):
        p.error("Invalid or overlapping evaluation ranges")
    names = [g[0] for g in a.group]
    if (len(set(names)) != len(names) or any(len(g) < 2 for g in a.group)
            or any(n in ("goal", "start") for n in names)):
        p.error("Supply distinct group names and at least one checkpoint per group")
    saved = load(a.goal)
    start = a.start or Path(saved["start"])
    catalog = digest(a.catalog)
    if (saved["signature"]["catalog"] != catalog or saved["signature"]["start"] != digest(start)
            or saved["signature"]["library"] != digest(a.library)):
        p.error("Simulator, support catalog or original reference changed")
    env, sampler = environment(a, saved["data"])
    lineups = sampler.sample(a.seed, a.lineups)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = policy(saved, device)
    a.out.mkdir(parents=True, exist_ok=False)
    config = dict(vars(a), start=start, decks_used=lineups)
    (a.out / "config.json").write_text(json.dumps(config, default=str), encoding="utf-8")

    def evaluate(net, level=100):
        return careers(env, net, lineups, a.games, a.seed, level, 0, 96)

    changes = choice_changes(env, model, lineups, a.choice_games, a.choice_seed)
    (a.out / "choices.json").write_text(json.dumps(changes), encoding="utf-8")
    top100 = evaluate(model)
    baseline = evaluate(reference(load(start), device))
    arrays = dict(goal100=top100, start=baseline)
    rows = []
    for level in LEVELS:
        scores = top100 if level == 100 else evaluate(model, level)
        arrays[f"goal{level}"] = scores
        rows.append(contrast("goal", [scores], [top100], level))
    for i, (name, *paths) in enumerate(a.group):
        results = []
        for path in paths:
            ckpt = load(Path(path))
            data = ckpt["data"]
            if (data["hashes"] != saved["data"]["hashes"] or data.get("matched_catalog") != catalog
                    or data["swap_rate"] != saved["data"]["swap_rate"] or "goal" in ckpt["model"]):
                p.error(f"Incompatible matched PPO checkpoint: {path}")
            results.append(evaluate(reference(ckpt, device)))
        arrays[f"group{i}"] = np.stack(results)
        rows.extend(contrast(name, results, [baseline], level) for level in LEVELS)
    np.savez_compressed(a.out / "scores.npz", **arrays)
    with (a.out / "results.csv").open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
