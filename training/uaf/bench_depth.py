"""Compare two tree depths by the first move's held-out terminal score."""
import argparse
import json
from pathlib import Path
import time

import numpy as np
import torch

from env import Careers
from train import legal_logits
from transformer import UafTransformer
from tree import Tree


@torch.no_grad()
def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--start", type=Path,
                   default=Path("training/uaf/runs/tree-v1/distill-d256/update-3072.pt"))
    p.add_argument("--library", type=Path, default=Path("tmp/uaf-pair-four-build/libuaf_env.so"))
    p.add_argument("--inputs", type=Path, default=Path("tmp/uaf-input"))
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--seed", type=int, default=4100000000)
    p.add_argument("--boards", type=int, default=768)
    p.add_argument("--budget", type=int, default=128)
    p.add_argument("--repeats", type=int, default=32)
    p.add_argument("--depths", type=int, nargs=2, default=[1, 2])
    args = p.parse_args()
    if (args.boards < 2 or not 1 <= args.repeats <= 32 or not 64 <= args.budget <= 4096 or
            not 1 <= args.depths[0] < args.depths[1] <= 16):
        p.error("Invalid search budget, board count or depths")
    torch.set_num_threads(2)
    start = torch.load(args.start, weights_only=True, map_location="cpu")
    data = start["data"]
    env = Careers(args.library, Path(__file__).with_name("decks.json"), args.inputs, data["swap_rate"])
    model = UafTransformer(data["width"], data["layers"]).cuda().eval()
    model.load_state_dict(start["model"])
    tree = Tree(env, model)
    args.out.mkdir(parents=True, exist_ok=False)
    (args.out / "config.json").write_text(json.dumps(vars(args), default=str, indent=2), encoding="utf-8")
    rng = np.random.default_rng([args.seed, 0x44455054])
    times = np.zeros(2)
    pairs, scores, actual, turns = [], [], [], []
    size = min(128, 8192 // args.budget)
    for first in range(0, args.boards, size):
        n = min(size, args.boards - first)
        env.reset(n, args.seed + first)
        # Disjoint careers, balanced across early, middle and late decisions.
        turn = (first // size % 3) * 20 + int(rng.integers(20))
        for _ in range(turn):
            x = torch.from_numpy(env.observe()).cuda()
            env.step(legal_logits(x, model(x)).argmax(1).int().cpu().numpy())
        seeds = rng.bit_generator.random_raw(n)
        stats = [None, None]
        # Alternate timing order. Disable automatic endgame extensions.
        for i in ((0, 1) if first // size % 2 == 0 else (1, 0)):
            t = time.perf_counter()
            stats[i], _ = tree.run(seeds, args.budget, candidates=4, depth=args.depths[i], finish=0)
            times[i] += time.perf_counter() - t
        if any((s[:, 1] <= 0).any() for s in stats):
            raise RuntimeError("Incomplete board batch")
        actions = np.column_stack([s[:, 0] for s in stats])
        # Use independent seeds for evaluation. Identical actions have zero delta.
        finals, _ = tree.compare(rng.bit_generator.random_raw(n), actions, args.repeats)
        if (finals[actions[:, 0] != actions[:, 1]] <= 0).any():
            raise RuntimeError("Incomplete paired comparison")
        pairs.append(actions)
        scores.append(finals)
        actual.append(np.column_stack([s[:, 3] for s in stats]))
        turns.extend([turn] * n)
        print(f"Evaluated {first+n}/{args.boards} boards", flush=True)
    pairs, scores, actual = map(np.concatenate, (pairs, scores, actual))
    np.savez_compressed(args.out / "pairs.npz", actions=pairs, scores=scores, depths=actual, turns=turns)
    delta = (scores[:, :, 1] - scores[:, :, 0]).mean(1)
    half = 1.96 * delta.std(ddof=1) / np.sqrt(len(delta))
    metrics = dict(boards=len(delta), depths=args.depths, mean_max_depth=actual.mean(0).tolist(),
                   changed=int((pairs[:, 0] != pairs[:, 1]).sum()), delta=float(delta.mean()),
                   ci95=[delta.mean()-half, delta.mean()+half], search_seconds=times.tolist())
    report = json.dumps(metrics, allow_nan=False)
    (args.out / "metrics.json").write_text(report + "\n", encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
