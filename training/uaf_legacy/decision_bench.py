"""Compare V1 Search against V1 or V2 with paired V1-greedy continuations."""
import argparse
import json
import math
import statistics
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from env import DeckPool, ROOT


def summarize(rows):
    # The sampling unit is the board, not a continuation. Agreements are exact
    # zeros. Dropping them would report the effect conditional on a changed move.
    before = [statistics.mean(r["v1_scores"]) for r in rows]
    after = [statistics.mean(r["v2_scores"]) for r in rows]
    delta = [y - x for x, y in zip(before, after)]
    n = len(rows)
    changed = sum(r["v1_action"] != r["v2_action"] for r in rows)
    se = statistics.stdev(delta) / math.sqrt(n) if n > 1 else None
    return dict(
        boards=n, changed=changed, change_rate=changed / n,
        baseline=statistics.mean(before), candidate=statistics.mean(after),
        delta=statistics.mean(delta), standard_error=se,
        ci95_half_width=1.96 * se if se is not None else None,
        **{f"mean_{key}": statistics.mean(r[key] for r in rows)
           for key in ("v1_ms", "v2_ms", "v1_samples", "v2_samples", "elapsed_ms")},
    )


def check_settings(rows, args, baseline):
    # Catch stale executables, ignored CLI settings and a non-deterministic
    # control run. Same V1 file at radical=3 must match on every board.
    settings = rows[0].get("settings")
    if not settings or any(row.get("settings") != settings for row in rows):
        raise RuntimeError("Missing or inconsistent native search settings, rebuild decision_bench")
    for arm, radical in (("baseline", 3.0), ("candidate", args.candidate_radical)):
        actual = settings[arm]
        if (actual["radical_factor"], actual["group_size"], actual["budget"]) != (
            radical, args.group_size, args.budget
        ):
            raise RuntimeError(f"Unexpected {arm} search settings: {actual}")
    if settings["greedy"] != {"model_version": 1, "radical_factor": 3.0}:
        raise RuntimeError("Prefix and continuation must use V1 at radical=3")
    if args.candidate_radical == 3 and baseline.samefile(args.candidate):
        if any(r["v1_action"] != r["v2_action"] for r in rows):
            raise RuntimeError("Identical V1 searches gave different actions")
    return settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, default=ROOT / "tmp/uaf-decision/decision_bench")
    parser.add_argument("--inputs", type=Path, help="Pinned model, database, calendar and planner directory")
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--candidate", type=Path, required=True, help="V1 (including baseline) or V2 ONNX")
    parser.add_argument("--candidate-radical", type=float, default=3.0,
                        help="Candidate search only. Zero optimizes the unweighted mean.")
    parser.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))
    parser.add_argument("--out", type=Path, required=True, help="New directory for inputs, pairs and metrics")
    parser.add_argument("--boards", type=int, default=512)
    parser.add_argument("--budget", type=int, default=512,
                        help="Samples per search, rounded up to groups with at least one per legal action")
    parser.add_argument("--group-size", type=int, default=8, help="Samples per group for both searches")
    parser.add_argument("--rollouts", type=int, default=16, help="Paired continuations per board")
    parser.add_argument("--seed", type=int, default=4_000_000_000)
    parser.add_argument("--swap-rate", type=float, default=0.35)
    parser.add_argument("--workers", type=int, default=1, help="Independent processes, each Search uses one thread")
    args = parser.parse_args()
    if args.boards < 2 or not 1 <= args.workers <= args.boards:
        parser.error("Need at least two boards and 1..boards workers")
    if not 1 <= args.rollouts <= 4096 or not 8 <= args.budget <= 10_000_000 or args.budget % 8:
        parser.error("Use 1..4096 rollouts and a positive multiple of 8 as budget (up to 10 million)")
    if not 8 <= args.group_size <= min(4096, args.budget) or args.group_size % 8:
        parser.error("Use a multiple of 8 as group size, up to 4096 and within budget")
    if not 0 <= args.candidate_radical <= 20:
        parser.error("Candidate radical factor must be in [0, 20]")
    if args.seed < 0 or args.seed + args.boards > 2**64:
        parser.error("Board seeds must fit in uint64")
    database = (args.inputs or ROOT / "assets/data") / "monte_carlo.json"
    baseline = args.baseline or (args.inputs or ROOT / "training/teachers") / "UmaShowMonteCarloUAF.onnx"
    for path in (args.binary, database, baseline, args.candidate):
        if not path.is_file():
            parser.error(f"Missing file {path}")
    pool = DeckPool(
        args.decks, database, (args.inputs or ROOT / "src/constant") / "raceGradeCalendar.json",
        (args.inputs or ROOT / "src/renderer/data") / "race_planner_data.json", args.swap_rate,
    )
    args.out.mkdir(parents=True, exist_ok=False)
    (args.out / "config.json").write_text(json.dumps(vars(args), default=str, indent=2), encoding="utf-8")

    def shard(index):
        start = args.seed + args.boards * index // args.workers
        stop = args.seed + args.boards * (index + 1) // args.workers
        boards = []
        for seed in range(start, stop):
            # Rotate each lineup across the three stages, independent of sharding.
            cycle, slot = divmod(seed, len(pool.templates))
            boards.append(dict(seed=seed, stage=(slot + cycle) % 3, deck=pool.draw(seed)))
        request = args.out / f"boards-{index}.json"
        output = args.out / f"pairs-{index}.jsonl"
        request.write_text(json.dumps(dict(
            boards=boards, budget=args.budget, rollouts=args.rollouts,
            group_size=args.group_size, candidate_radical=args.candidate_radical,
        )), encoding="utf-8")
        subprocess.run([args.binary.resolve(), database, baseline, args.candidate, request, output], check=True)
        rows = [json.loads(line) for line in output.read_text(encoding="utf-8").splitlines()]
        if [r["seed"] for r in rows] != list(range(start, stop)):
            raise RuntimeError(f"Incomplete decision benchmark in {output}")
        return rows

    start = time.monotonic()
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        rows = [row for batch in executor.map(shard, range(args.workers)) for row in batch]
    settings = check_settings(rows, args, baseline)
    reference = settings["baseline"]
    report = dict(
        elapsed_seconds=time.monotonic() - start, first_seed=args.seed, budget=args.budget,
        rollouts=args.rollouts, batch_size=reference["batch_size"], depth=reference["depth"],
        radical_factor=reference["radical_factor"], group_size=reference["group_size"],
        candidate_radical=settings["candidate"]["radical_factor"], settings=settings,
        **summarize(rows),
    )
    report["by_stage"] = {}
    for stage, name in enumerate(("early", "middle", "late")):
        sample = [r for r in rows if r["stage"] == stage]
        if sample:
            report["by_stage"][name] = summarize(sample)
    text = json.dumps(report, indent=2, allow_nan=False)
    (args.out / "metrics.json").write_text(text + "\n", encoding="utf-8")
    print(text, flush=True)


if __name__ == "__main__":
    main()
