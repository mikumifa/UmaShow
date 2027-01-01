"""Full-career paired measurements. The unit of replication is one career."""
from pathlib import Path
import time

import numpy as np

from scale import append
from train import evaluate
from tree import Tree


def compare_scores(score, baseline, label):
    delta = score.astype(np.float64) - baseline
    mean = delta.mean()
    ci = 1.96 * delta.std(ddof=1) / np.sqrt(len(delta))
    return {label: baseline.mean(), f"vs_{label}": mean,
            f"vs_{label}_low95": mean - ci, f"vs_{label}_high95": mean + ci,
            f"vs_{label}_half95": ci}


def record(env, writer, out: Path, label, step, seed, candidate, controls, **details):
    count = len(candidate)
    seeds = np.arange(count, dtype=np.uint64) + np.uint64(seed)
    decks = [env.pool.draw(int(s)) for s in seeds]
    deck_ids = seeds % len(env.pool.templates)
    file = out / f"{label}-{step}.npz"
    np.savez_compressed(file, seeds=seeds, deck_ids=deck_ids,
                        uma=[d["uma"] for d in decks], cards=[d["cards"] for d in decks],
                        candidate=candidate, **controls)
    result = dict(score=candidate[:, 0].mean(), games=count, **details)
    if candidate.shape[1] == 4:
        result["value_rmse"] = np.sqrt(candidate[:, 3].mean())
    for name, baseline in controls.items():
        result.update(compare_scores(candidate[:, 0], baseline[:, 0], name))
    # Also expose deck-stratified paired differences. Do not use the best
    # stratum or any point on the fresh curve to select checkpoints.
    primary = "greedy" if "greedy" in controls else "start"
    for i in np.unique(deck_ids):
        mask = deck_ids == i
        result[f"deck_{int(i)+1}_vs_{primary}"] = (candidate[mask, 0] - controls[primary][mask, 0]).mean()
    append(out / "validation.jsonl", dict(split=label, update=step, first_seed=seed, **result))
    for key, value in result.items():
        writer.add_scalar(f"{label}/{key}", value, step)
    writer.flush()
    return float(result["score"])


def controls(env, ref, start, count, seed):
    return dict(v1=evaluate(env, ref, count, seed), start=evaluate(env, start, count, seed))


def greedy(env, net, writer, out, label, step, count, seed, before):
    result = evaluate(env, net, count, seed)
    return record(env, writer, out, label, step, seed, result, before)


def search(env, models, writer, out, label, step, count, seed, budget, before):
    """Play every decision with search, including the part beyond the first move."""
    tree = Tree(env, *models)
    direct = evaluate(env, models[0], count, seed)
    batch = min(48, 8192 // budget)
    careers, diagnostics = [], []
    started = time.monotonic()
    for first in range(0, count, batch):
        size = min(batch, count - first)
        env.reset(size, seed + first)
        rng = np.random.default_rng([0xCE11, seed, first])
        for _ in range(78):
            stats, _values = tree.run(rng.bit_generator.random_raw(size), budget)
            diagnostics.append(stats[stats[:, 1] != 0])
            metrics = env.step(stats[:, 0].copy())
            if metrics[:, 0].all():
                careers.append(metrics)
                break
        else:
            raise RuntimeError("Tree evaluation failed to terminate")
        append(out / "evaluation-progress.jsonl",
               dict(split=label, update=step, completed=first + size, games=count,
                    elapsed_seconds=time.monotonic() - started))
    stats = np.concatenate(diagnostics)
    elapsed = time.monotonic() - started
    return record(env, writer, out, label, step, seed, np.concatenate(careers),
                  {**before, "greedy": direct}, budget=budget, seconds=elapsed,
                  mean_depth=stats[:, 3].mean(), max_depth=int(stats[:, 3].max()),
                  mean_simulations=stats[:, 1].mean(),
                  terminal_rate=stats[:, 4].sum() / stats[:, 1].sum())
