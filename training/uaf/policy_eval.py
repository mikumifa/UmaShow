"""Audit a saved checkpoint under both sampling and greedy action selection."""
import argparse
import json
from pathlib import Path

import numpy as np
import torch

from env import Careers
from train import legal_logits, play
from transformer import UafTransformer
from tree_eval import compare_scores
from tree_scale import digest, load


GAMES = 12288
CALIBRATION_GAMES = 1536


def panel_seed(step):
    # Separate from fixed/fresh, the final holdout and the decision benchmark.
    if not 0 < step <= 40960 or step % 32:
        raise ValueError("Choose a saved milestone divisible by 32")
    return 3800000000 + (step // 32) * GAMES


def measure(env, model, count, seed, sample):
    device = next(model.parameters()).device
    rows = []
    for i in range(0, count, 512):
        # Reset action draws by batch so that early finishes cannot shift
        # the next batch's stream. Do not touch training RNG state.
        generator = None
        if sample:
            generator = torch.Generator(device=device).manual_seed((seed + i) ^ 0x55414653)
        rows.append(play(env, model, min(512, count-i), seed+i, eval_generator=generator))
    result = np.concatenate(rows)
    if not np.isfinite(result).all() or not (result[:, 0] > 0).all():
        raise RuntimeError("Incomplete policy evaluation")
    return result


def summarize(score, start):
    if len(score) < 2 or score.shape != start.shape or score.ndim != 1:
        raise ValueError("Expected paired one-dimensional scores")
    return dict(games=len(score), score=score.mean(), win_rate=(score > start).mean(),
                tie_rate=(score == start).mean(), p10=np.quantile(score, .1),
                p90=np.quantile(score, .9), start_p10=np.quantile(start, .1),
                start_p90=np.quantile(start, .9), **compare_scores(score, start, "start"))


def entropy(logits, temperature):
    logp = (logits / temperature).log_softmax(1)
    return -(logp.exp() * logp).sum(1).mean().item()


def match_temperature(logits, target):
    low, high = .05, 5.
    if not entropy(logits, low) <= target <= entropy(logits, high):
        raise ValueError("Cannot match entropy within temperature bounds")
    for _ in range(20):
        mid = (low + high) / 2
        if entropy(logits, mid) < target:
            low = mid
        else:
            high = mid
    return (low + high) / 2


class TemperaturePolicy(torch.nn.Module):
    """Change the sampling temperature without changing any action ranking."""
    def __init__(self, net, temperature):
        super().__init__()
        self.net, self.temperature = net, temperature

    def forward(self, x):
        out = self.net(x)
        return torch.cat((out[:, :53] / self.temperature, out[:, 53:]), 1)


@torch.no_grad()
def temperature_control(env, model, baseline, saved, seed):
    # Calibrate both distributions on the exact same states, drawn from
    # the starting policy on separate careers. Never fit on audit scores.
    cal_seed = 3900000000 + (saved["iteration"] // 32) * CALIBRATION_GAMES
    model.load_state_dict(baseline["model"])
    candidate = UafTransformer(saved["data"]["width"], saved["data"]["layers"]).cuda().eval()
    candidate.load_state_dict(saved["model"])
    original, current = [], []
    for i in range(0, CALIBRATION_GAMES, 192):
        torch.cuda.manual_seed(cal_seed + i)
        _, batch = play(env, model, 192, cal_seed+i, temperature=1.)
        for x in batch[0].split(512):
            original.append(legal_logits(x, model(x)))
            current.append(legal_logits(x, candidate(x)))
    original = torch.cat(original)
    target = entropy(torch.cat(current), 1.)
    temperature = match_temperature(original, target)
    info = dict(first_seed=cal_seed, games=CALIBRATION_GAMES, decisions=len(original),
                start_entropy=entropy(original, 1.), candidate_entropy=target,
                calibrated_entropy=entropy(original, temperature), temperature=temperature)
    return info, measure(env, TemperaturePolicy(model, temperature), GAMES, seed, True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    torch.set_num_threads(2)
    args.out.mkdir(parents=True, exist_ok=False)
    config = json.loads((args.checkpoint.parent / "config.json").read_text(encoding="utf-8"))
    saved = load(args.checkpoint)
    data, sig = saved["data"], saved["signature"]
    step = saved["iteration"]
    seed = panel_seed(step)
    lib, decks, inputs, start = (Path(config[key]) for key in ("library", "decks", "inputs", "start"))
    if (sig != config["signature"] or sig["smoke"] or not sig.get("pair_roots")
            or digest(lib) != sig["environment"] or digest(start) != sig["start"]
            or config["test_seed"] + config["test_games"] + config["tree_test_games"] > seed):
        raise ValueError("Expected a matching production run and disjoint panel")
    for name, expected in data["hashes"].items():
        if digest(decks if name == decks.name else inputs / name) != expected:
            raise ValueError(f"Input changed: {name}")
    env = Careers(lib, decks, inputs, data["swap_rate"])
    seeds = np.arange(seed, seed + GAMES, dtype=np.uint64)
    ids = seeds % len(env.pool.templates)
    lineups = [env.pool.draw(int(s)) for s in seeds]
    cards = np.array([row["cards"] for row in lineups])
    replaced = (cards // 10 != np.array([d["cards"] for d in env.pool.templates])[ids]).any(1)
    groups = {d["name"]: ids == i for i, d in enumerate(env.pool.templates)}
    groups.update(swapped=replaced, original=~replaced)
    arrays = dict(seeds=seeds, deck_ids=ids, cards=cards, uma=[row["uma"] for row in lineups])
    report = dict(step=step, first_seed=seed, checkpoint=str(args.checkpoint),
                  sha256=digest(args.checkpoint), start_sha256=sig["start"],
                  distinct_umas=len(set(arrays["uma"])))
    model = UafTransformer(data["width"], data["layers"]).cuda().eval()
    baseline = load(start)
    for mode in ("greedy", "sample"):
        for name, state in [("start", baseline), ("candidate", saved)]:
            model.load_state_dict(state["model"])
            arrays[f"{mode}_{name}"] = measure(env, model, GAMES, seed, mode == "sample")
        score = arrays[f"{mode}_candidate"][:, 0]
        before = arrays[f"{mode}_start"][:, 0]
        result = summarize(score, before)
        print(mode, json.dumps(result), flush=True)
        result["groups"] = {k: summarize(score[m], before[m]) for k, m in groups.items() if m.sum() >= 2}
        report[mode] = result
    # Estimate the difference of the two improvements using paired careers.
    costs = {k: arrays[f"greedy_{k}"][:, 0] - arrays[f"sample_{k}"][:, 0]
             for k in ("start", "candidate")}
    report["greedy_minus_sample"] = summarize(costs["candidate"], costs["start"])
    calibration, control = temperature_control(env, model, baseline, saved, seed)
    arrays["sample_matched_start"] = control
    report["calibration"] = calibration
    report["sample_vs_matched"] = summarize(arrays["sample_candidate"][:, 0], control[:, 0])
    print("sample_vs_matched", json.dumps(report["sample_vs_matched"]), flush=True)
    np.savez_compressed(args.out / "pairs.npz", **arrays)
    (args.out / "metrics.json").write_text(json.dumps(report, indent=2, ensure_ascii=False,
                                                      allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main()
