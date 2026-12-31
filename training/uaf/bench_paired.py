"""Measure strong scaling with frozen roots and bitwise checks of all final scores."""
import argparse
import hashlib
import json
from pathlib import Path
import time

import numpy as np
import torch

from env import Careers
from paired import Branches
from rollout_pool import RolloutPool
from train import play
from transformer import UafTransformer


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--start", type=Path,
                   default=Path("training/uaf/runs/tree-v1/distill-d256/update-3072.pt"))
    p.add_argument("--library", type=Path, default=Path("tmp/uaf-pair-four-build/libuaf_env.so"))
    p.add_argument("--inputs", type=Path, default=Path("tmp/uaf-input"))
    p.add_argument("--devices", type=int, nargs="+", default=[1, 2, 4, 8])
    p.add_argument("--threads", type=int, nargs="+", default=[6])
    p.add_argument("--streams", type=int, default=1)
    p.add_argument("--batch", type=int, default=1024)
    p.add_argument("--repeats", type=int, default=256)
    p.add_argument("--trials", type=int, default=2)
    args = p.parse_args()
    if (min(args.devices) < 1 or max(args.devices) > torch.cuda.device_count() or
            args.streams < 1 or args.repeats < 32 * max(args.devices) * args.streams or args.trials < 1 or
            not 1 <= args.batch <= 8192 or not 1 <= min(args.threads) <= max(args.threads) <= 256):
        p.error("Invalid hardware or benchmark budget")
    torch.set_num_threads(2)
    start = torch.load(args.start, weights_only=True, map_location="cpu")
    data = start["data"]
    env = Careers(args.library, Path(__file__).with_name("decks.json"), args.inputs, data["swap_rate"])
    net = UafTransformer(data["width"], data["layers"]).cuda()
    net.load_state_dict(start["model"])
    torch.cuda.set_rng_state(start["cuda_rng"])
    torch.set_rng_state(start["cpu_rng"])
    pool = RolloutPool(env, net, max(args.devices), args.threads[0], args.batch, args.streams)

    class Bench(Branches):
        def simulate(self, seeds, actions, selected=None):
            actions = np.ascontiguousarray(actions, dtype=np.int32)
            selected = np.ascontiguousarray(selected, dtype=np.int32)
            scores = np.empty((len(actions), self.repeats, 4), dtype=np.int32)
            expected = None
            baseline = None
            for threads in args.threads:
                pool.threads = threads
                for count in args.devices:
                    times = []
                    for trial in range(args.trials):
                        scores.fill(0)
                        t = time.perf_counter()
                        stats = pool.simulate(self, seeds, actions, selected, scores, devices=count)
                        times.append(time.perf_counter()-t)
                        if (scores <= 0).any():
                            raise RuntimeError("Incomplete score array")
                        if expected is None:
                            expected = scores.copy()
                        np.testing.assert_array_equal(scores, expected)
                        print(json.dumps(dict(trial=trial+1, rollouts=scores.size,
                                              sha256=hashlib.sha256(scores).hexdigest(), **stats)), flush=True)
                    median = float(np.median(times))
                    if baseline is None:
                        baseline = median
                    print(f"{count} GPU x {args.streams} streams x {threads} threads | {scores.size} rollouts | "
                          f"{median:.3f}s | {baseline/median:.2f}x | {scores.size/median:.0f}/s", flush=True)
            return scores

    try:
        branches = Bench(env, net, 192, 215648000, 64, args.repeats, True, candidates=4)
        play(env, net, 192, 215648000, temperature=1., center=30000, scale=5000, bf16=True,
             gae_lambda=.99, branches=branches)
    finally:
        pool.close()


if __name__ == "__main__":
    main()
