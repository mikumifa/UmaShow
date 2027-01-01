"""Pair independent scratch runs by training seed and aggregate their fresh panels."""
import argparse
import json
from pathlib import Path
from statistics import mean
import time


def runs(paths):
    """Compare widths at identical rollout budgets, with disjoint training streams."""
    groups = {256: {}, 512: {}}
    protocol = None
    for path in paths:
        config = json.loads((path / "config.json").read_bytes())
        width, seed = config["width"], config["seed"]
        if (width not in groups or seed in groups[width] or config["offset"] or config["resume"]
                or config["first_seed"] != seed or config.get("fresh_seed") is None):
            raise ValueError(f"Expected a unique scratch run: {path}")
        settings = {k: v for k, v in config.items() if k not in
                    ("out", "width", "parameters", "seed", "first_seed", "gpu_fraction")}
        if protocol is not None and settings != protocol:
            raise ValueError(f"Mismatched protocols: {path}")
        protocol = settings
        groups[width][seed] = path
    seeds = sorted(groups[256])
    if len(seeds) < 2 or seeds != sorted(groups[512]):
        raise ValueError("Expected two or more matched pairs of training seeds")
    if any(b - a < protocol["games"] * protocol["updates"] for a, b in zip(seeds, seeds[1:])):
        raise ValueError("Training seed ranges overlap")
    return [groups[w][s] for w in (256, 512) for s in seeds], protocol["updates"]


def panels(path):
    file = path / "fresh.jsonl"
    records = {}
    if file.is_file():
        with file.open(encoding="utf-8") as log:
            # The trainer may be in the middle of writing the last row.
            for line in log:
                if line.endswith("\n"):
                    row = json.loads(line)
                    records[row["update"]] = row
    return records


def summarize(rows):
    n = len(rows) // 2
    if n < 2 or len(rows) % 2 or len({"vs_half" in r for r in rows}) != 1:
        raise ValueError("Expected complete paired panels")
    if len({(r["update"], r["first_seed"], r["games"], r["v1"], r.get("mean")) for r in rows}) != 1:
        raise ValueError("Mismatched evaluation panels or controls")
    stats = {}
    for width, group in ((256, rows[:n]), (512, rows[n:])):
        for key in ("score", "vs_v1", "vs_mean", "vs_half"):
            if key in group[0]:
                stats[f"{key}/d{width}"] = mean(r[key] for r in group)
        if "vs_half" in group[0]:
            stats[f"improved_seeds/d{width}"] = sum(r["vs_half"] > 0 for r in group)
        stats[f"worst_seed/d{width}"] = min(r["score"] for r in group)
        stats[f"best_seed/d{width}"] = max(r["score"] for r in group)
    # All runs use the same fresh seeds. Count training replicates, not
    # thousands of correlated eval games, when checking consistency.
    gaps = [wide["score"] - small["score"] for small, wide in zip(rows[:n], rows[n:])]
    stats["width/d512_minus_d256"] = mean(gaps)
    stats["width/d512_wins"] = sum(gap > 0 for gap in gaps)
    return stats


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("paths", nargs="+", type=Path)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--watch", action="store_true", help="Follow all runs until their last common evaluation")
    args = p.parse_args()
    paths, final = runs(args.paths)
    from torch.utils.tensorboard import SummaryWriter

    args.out.mkdir(parents=True, exist_ok=True)
    log = args.out / "summary.jsonl"
    last = -1
    if log.exists():
        last = max((json.loads(line)["update"] for line in log.read_text(encoding="utf-8").splitlines()),
                   default=-1)
    with SummaryWriter(str(args.out / "tensorboard")) as writer:
        while last < final:
            results = [panels(path) for path in paths]
            for update in sorted(set.intersection(*(set(r) for r in results))):
                if update <= last:
                    continue
                stats = summarize([r[update] for r in results])
                for tag, value in stats.items():
                    writer.add_scalar(tag, value, update)
                writer.flush()
                with log.open("a", encoding="utf-8") as output:
                    print(json.dumps(dict(update=update, pairs=len(paths)//2, **stats),
                                     allow_nan=False), file=output)
                last = update
            if not args.watch or last == final:
                break
            time.sleep(15)


if __name__ == "__main__":
    main()
