"""UAF-specific model, action mask, score units and lineup sampler."""
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from torch import nn

from .env import Careers
from .model import UafTransformer, score_loss


def arguments(parser):
    parser.add_argument("--library", type=Path, default=Path("tmp/build/libuaf_env.so"))
    parser.add_argument("--forecasts", type=Path, default=Path("tmp/uaf-forecasts.json"))
    parser.add_argument("--targets", default="grid", help="grid, off, or e.g. 800/1200,1300/1400")
    parser.add_argument("--grid-share", type=float, default=0., help="Fraction sampled from all target pairs")
    parser.add_argument("--width", type=int, default=256)
    parser.add_argument("--layers", type=int, default=6)
    parser.add_argument("--target-lr", type=float, help="Override the learning rate for new target inputs")


def profiles(spec):
    stamina = [0, *range(600, 1401, 100)]
    guts = [0, *range(1000, 1501, 100)]
    if spec == "grid":
        pairs = [(s, g) for s in stamina for g in guts]
    elif spec == "off":
        pairs = [(0, 0)]
    else:
        pairs = [tuple(map(int, item.split("/"))) for item in spec.split(",")]
    if any(s not in stamina or g not in guts for s, g in pairs):
        raise ValueError("Unsupported stamina/guts target")
    return np.array([[0, s, 0, g, 0] for s, g in pairs])


def sample(grid, count, seed):
    rng = np.random.default_rng(seed ^ 0x43415053)
    full, extra = divmod(count, len(grid))
    rows = np.vstack((np.tile(grid, (full, 1)), rng.permutation(grid)[:extra]))
    return rng.permutation(rows).tolist()


class Network(nn.Module):
    def __init__(self, args):
        super().__init__()
        self.net = UafTransformer(args.width, args.layers)

    def forward(self, x):
        logits, values, hist = self.net.predict(x)
        return logits, values[:, 0], (values, hist)

    def transfer(self, state):
        # V2 checkpoints have exactly two fewer tensors. Both start at zero.
        missing, extra = self.net.load_state_dict(state, strict=False)
        if extra or (missing and set(missing) != {"preference.weight", "discount.weight"}):
            raise ValueError(f"Incompatible checkpoint: {missing=}, {extra=}")

    def parameters_for(self, args, lr):
        if args.target_lr is None:
            return self.parameters()
        new = [self.net.preference.weight, self.net.discount.weight]
        old = [p for p in self.parameters() if all(p is not q for q in new)]
        return [dict(params=old, lr=lr), dict(params=new, lr=args.target_lr)]


class Teacher:
    def __init__(self, path):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        self.session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
        self.input, = self.session.get_inputs()
        if self.input.shape[1] not in (1121, 2249, 2289):
            raise ValueError("Expected UAF V1, V2 or V3 features")

    def __call__(self, x):
        rows = x[:, :self.input.shape[1]].cpu().numpy()
        result = self.session.run(None, {self.input.name: rows})[0]
        if result.shape != (len(rows), 56) or not np.isfinite(result).all():
            raise ValueError("Invalid UAF teacher predictions")
        return torch.from_numpy(result[:, :53]).to(x.device)


class Environment:
    horizon = 78
    scale = 5000

    def __init__(self, args):
        self.grid = profiles(args.targets)
        self.share = args.grid_share
        if not 0 <= self.share <= 1:
            raise ValueError("grid-share must be in [0, 1]")
        self.env = Careers(args.library, args.forecasts)
        self.files = self.env.files

    def reset(self, count, seed):
        extra = round(self.share * count)
        rows = sample(self.grid, count - extra, seed) + sample(profiles("grid"), extra, seed ^ 91)
        np.random.default_rng(seed ^ 73).shuffle(rows)
        self.env.reset(count, seed, rows)
        return self.env.observe()

    def step(self, actions):
        score = self.env.step(actions)[:, 0]
        return (None if score.all() else self.env.observe()), score

    @staticmethod
    def mask(x):
        return x[:, 6:59] > 0

    @staticmethod
    def normalize(score):
        return (score - 30000.) / 5000.

    @staticmethod
    def critic(aux, final):
        return score_loss(*aux, final)
