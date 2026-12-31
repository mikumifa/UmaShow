"""Matched UAF careers. Keep all six limit breaks and the inherited stats fixed."""
import json
from collections import Counter

import numpy as np

from upper import LEVELS, compare, upper


DISTANCE = {"英里": ("mile", 202), "中距离": ("middle", 203), "长距离": ("long", 204)}
STYLE = {"领头": ("nige", 101), "前列": ("senko", 102), "居中": ("sashi", 103)}


def compatible(catalog, card, distance, style):
    """Only constrain specialists. Generic training bonuses work across roles."""
    hints = catalog["support_hint_skills"].get(str(card), [])
    counts = Counter(tag for hint in hints for tag in catalog["skills"][str(hint)]["tags"])
    for tag, n in counts.items():
        if n >= 3 and 2 * n >= len(hints):
            if 101 <= tag <= 104 and tag != style or 201 <= tag <= 204 and tag != distance:
                return False
    return True


class Matched:
    """Opt-in sampler. Original checkpoints keep their original unrestricted pool."""

    def __init__(self, pool, planner, catalog):
        self.pool = pool
        data = json.loads(planner.read_text(encoding="utf-8"))
        skills = json.loads(catalog.read_text(encoding="utf-8"))
        self.aptitudes = {c["id"]: c["aptitudes"] for c in data["characters"]}
        self.templates, self.trainees = [], []
        for deck in pool.templates:
            d, s = deck["name"].split("·")
            distance, dt = DISTANCE[d]
            style, st = STYLE[s]
            allowed = {card for card in pool.chara if compatible(skills, card, dt, st)}
            if not set(deck["cards"]) <= allowed:
                raise ValueError(f"Incompatible main cards in {deck['name']}")
            swaps = {key: [c for c in cards if c in allowed]
                     for key, cards in deck.get("swaps", {}).items()}
            self.templates.append(dict(deck, swaps={k: v for k, v in swaps.items() if v}))
            required = ("turf", distance, style)
            self.trainees.append([u for u in pool.umas
                                  if min(self.aptitudes[u // 100][a] for a in required) >= 6])

    def draw(self, seed):
        return self.pool.draw(seed, templates=self.templates,
                              trainees=self.trainees[seed % len(self.templates)])

    def sample(self, seed, count):
        return [self.draw(seed + i) for i in range(count)]


def repeat(lineups, count):
    return [deck for deck in lineups for _ in range(count)]


def cutoffs(scores, percent):
    """One independent calibration sample per lineup. No cross-lineup ranking."""
    if percent not in LEVELS or np.ndim(scores) != 2:
        raise ValueError("Expected a matrix of careers by lineup and a supported goal")
    return np.asarray([upper(row, percent)[0] if percent < 100 else 0. for row in scores])


def summarize(scores, baseline, percent):
    """Each row pairs identical lineup and career seeds, including weak lineups."""
    if scores.shape != baseline.shape or scores.ndim != 2 or not len(scores):
        raise ValueError("Expected matched lineup matrices")
    rows = [compare(after, before, percent) for after, before in zip(scores, baseline)]
    metrics = {key: float(np.mean([r[key] for r in rows]))
               for key in ("score", "start", "vs_start", "cutoff", "start_cutoff")}
    metrics.update(mean=float(scores.mean()), mean_delta=float((scores - baseline).mean()),
                   lineups=len(rows), games=scores.size)
    if percent < 100:
        share = percent / 100.
        metrics["discarded_mean"] = (metrics["mean"] - share * metrics["score"]) / (1. - share)
        metrics["discarded_delta"] = (metrics["mean_delta"] - share * metrics["vs_start"]) / (1. - share)
    if len(rows) > 1:
        # Cluster by lineup, preserving all within-lineup correlations.
        metrics["half95"] = float(1.96 * np.std([r["vs_start"] for r in rows], ddof=1)
                                  / np.sqrt(len(rows)))
    return metrics, rows
