"""Show UAF training progress and paired validation results for one or more runs."""
import argparse
import json
import sys
from datetime import timedelta
from pathlib import Path


def records(path):
    if not path.is_file():
        return
    with path.open("rb") as log:
        for number, line in enumerate(log, 1):
            if not line.strip():
                continue
            try:
                yield json.loads(line)
            except (json.JSONDecodeError, UnicodeDecodeError):
                # A writer may still be flushing the last record.
                if line.endswith(b"\n"):
                    print(f"Skipping malformed record at {path}:{number}", file=sys.stderr)


def training(directory, config):
    steps = 0
    last = None
    for last in records(directory / "progress.jsonl"):
        steps += last["steps"]
    if last is None:
        print("No completed training updates logged.")
        return

    done, total = last["update"], config.get("updates")
    games = done * config["games"] if "games" in config else None
    elapsed = last["elapsed_seconds"]
    print(f"Updates {done}/{total if total is not None else '?'}  "
          f"games {games if games is not None else '?'}  decision steps {steps}")
    if games is not None and "first_seed" in config and "seed" in config:
        previous = config["first_seed"] - config["seed"]
        if previous > 0:
            print(f"Games including previous runs {previous + games}")
    if elapsed > 0 and done > 0:
        rate = f"{games / elapsed:.2f} games/s  " if games is not None else ""
        eta = "?"
        if total is not None:
            eta = timedelta(seconds=round(elapsed * max(0, total - done) / done))
        print(f"Elapsed {timedelta(seconds=round(elapsed))}  {rate}"
              f"{steps / elapsed:.1f} steps/s  training ETA {eta}")
    print(f"Latest score {last['score']:.2f}  entropy {last['entropy']:.4f}  "
          f"KL {last['kl']:.6f}  score RMSE {last['score_rmse']:.2f}")


def validation(directory):
    count = 0
    for count, row in enumerate(records(directory / "validation.jsonl"), 1):
        if count == 1:
            print("Validation")
            print(" update   games   baseline  candidate     delta  +/-95% CI      RMSE  deck deltas (in order)")
        decks = " ".join("-" if v is None else f"{v:+.1f}" for v in row["delta_by_deck"])
        print(f"{row['update']:7d} {row['games']:7d} {row['baseline']:10.2f} "
              f"{row['candidate']:10.2f} {row['delta']:+9.2f} {row['ci95_half_width']:10.2f} "
              f"{row['rmse_after']:9.2f}  {decks}")
    if not count:
        print("No validation results logged.")


def tree_progress(directory, config):
    last = None
    simulations = comparisons = 0
    for last in records(directory / "progress.jsonl"):
        simulations += last["search"].get("simulations", 0)
        comparisons += last["search"].get("comparisons", 0)
    if last:
        train, search = last["train"], last["search"]
        steps = last.get("total_steps", last.get("ppo_steps"))
        print(f"Additional updates {last['iteration']}/{config['updates']}  "
              f"total updates {last['update']}  decisions {steps:,}")
        if search:
            print(f"Search budget {search['budget']}  simulations in this run {simulations:,}  "
                  f"paired continuations {comparisons:,}")
        elif "paired" in last:
            p = last["paired"]
            print(f"Paired PPO  lambda {config['gae_lambda']}  roots {p['roots']}  "
                  f"rollouts {p.get('rollouts', 0)}  optimizer steps {p['optimizer_steps']}")
        else:
            print(f"Phase {last['phase']}  distillation updates {config['distill_updates']}")
        print(f"Training score {train['score']:.2f}  entropy {train['entropy']:.4f}  "
              f"score RMSE {train['score_rmse']:.2f}")
    progress = None
    for progress in records(directory / "evaluation-progress.jsonl"):
        pass
    if progress and progress["completed"] < progress["games"]:
        print(f"Evaluating {progress['split']} update {progress['update']}  "
              f"{progress['completed']}/{progress['games']} full careers")
    print(" split           update   games     score       vs V1    paired delta (+/-95% CI)")
    for row in records(directory / "validation.jsonl"):
        key = "greedy" if "greedy" in row else "distilled" if "distilled" in row else "start"
        print(f" {row['split']:15s} {row['update']:5d} {row['games']:7d} {row['score']:9.2f} "
              f"{row['vs_v1']:+10.2f}    {row['vs_'+key]:+8.2f} +/- "
              f"{row['vs_'+key+'_half95']:.2f} vs {key}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directories", type=Path, nargs="*")
    parser.add_argument("--run", type=Path, action="append", default=[], help="Run directory (repeatable)")
    args = parser.parse_args()
    if not args.run and not args.directories:
        parser.error("Specify at least one training directory")
    for directory in args.run + args.directories:
        print(f"\n[{directory}]")
        try:
            config = json.loads((directory / "config.json").read_bytes())
        except (FileNotFoundError, json.JSONDecodeError, UnicodeDecodeError):
            print("Waiting for config.json.")
            config = {}
        if "search_games" in config:
            tree_progress(directory, config)
        elif config:
            training(directory, config)
            validation(directory)


if __name__ == "__main__":
    main()
