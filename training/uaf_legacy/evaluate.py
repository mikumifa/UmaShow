"""Compare checkpoints on identical complete, greedy careers with fresh seeds."""
import argparse
import hashlib
import json
from pathlib import Path

import torch

from env import Careers, ROOT
from model import UafBoard, UafModel
from train import evaluate, paired


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints", nargs="+", type=Path)
    parser.add_argument("--inputs", type=Path)
    parser.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))
    parser.add_argument("--library", type=Path, default=ROOT / "tmp/uaf-build/libuaf_env.so")
    parser.add_argument("--swap-rate", type=float, default=0.35)
    parser.add_argument("--games", type=int, default=3072)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.games < 2 or args.seed < 0 or args.seed + args.games >= 2**64:
        parser.error("Invalid evaluation range")
    torch.set_num_threads(2)
    torch.cuda.set_per_process_memory_fraction(0.1)
    env = Careers(args.library, args.decks, args.inputs, args.swap_rate)
    source = (args.inputs or ROOT / "training/teachers") / "UmaShowMonteCarloUAF.onnx"
    fingerprint = hashlib.sha256(source.read_bytes() + env.database.read_bytes()).hexdigest()
    baseline = UafModel(source).cuda().eval()
    model = UafBoard(source).cuda().eval()
    args.out.mkdir(parents=True, exist_ok=False)
    before = evaluate(env, baseline, args.games, args.seed)
    with (args.out / "metrics.jsonl").open("w", encoding="utf-8") as log:
        for i, path in enumerate(args.checkpoints):
            saved = torch.load(path, map_location="cpu", weights_only=True)
            if saved["fingerprint"] != fingerprint or saved["next_seed"] > args.seed:
                raise ValueError("Input fingerprint mismatch or seed range overlap")
            model.load_state_dict(saved["model"])
            report = paired(env, before, model, args.games, args.seed, args.out / f"pairs-{i}.npz")
            line = json.dumps(dict(checkpoint=str(path), swap_rate=args.swap_rate, **report))
            print(line, file=log, flush=True)
            print(line, flush=True)


if __name__ == "__main__":
    main()
