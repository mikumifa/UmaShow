"""Full-parameter transfer from V1 to calibrated, target-conditioned UAF."""
import ctypes as ct
from pathlib import Path

import numpy as np
from numpy.ctypeslib import ndpointer
import torch
from torch import nn

from env import Careers, ROOT
from lineups import Matched
from model import UafBoard

WIDTH = 2289
OFF = [0] * 5
STAMINA = tuple(range(600, 1401, 100))
GUTS = tuple(range(1000, 1501, 100))
PROFILES = np.array([[0, s, 0, g, 0] for s in (0, *STAMINA) for g in (0, *GUTS)])


def sample_caps(count, seed, mode='mixed'):
    if mode == 'off':
        return np.tile(OFF, (count, 1))
    if mode == 'typical':
        return np.tile([0, 900, 0, 1200, 0], (count, 1))
    if mode != 'mixed':
        raise ValueError(mode)
    rng = np.random.default_rng(seed ^ 0x43415053)
    # Cover the entire grid, then oversample unconstrained and single-cap
    # careers. Shuffle independently of character and deck selection.
    caps = np.zeros((count, 5), dtype=int)
    for start in range(0, count, 128):
        block = caps[start:start + 128]
        n = min(len(PROFILES), len(block))
        block[:n] = rng.permutation(PROFILES)[:n]
        third = (len(block) - n) // 3
        block[n:n + third, 1] = rng.choice(STAMINA, third)
        block[n + third:n + 2 * third, 3] = rng.choice(GUTS, third)
        rng.shuffle(block)
    return caps


class Calibrated(Careers):
    input_width = WIDTH

    def __init__(self, library, inputs, forecasts):
        super().__init__(library, ROOT / 'training/uaf/decks.json', inputs)
        self.pool = Matched(self.pool, inputs / 'race_planner_data.json',
                            ROOT / 'assets/data/auto_research_catalog.json')
        for name in ('uaf_observe_v3', 'uaf_discounts'):
            fn = getattr(self.native, name)
            fn.argtypes = [ct.c_int, ndpointer(np.float32, flags="C_CONTIGUOUS")]
            fn.restype = ct.c_char_p
        fn = self.native.uaf_set_forecasts
        fn.argtypes, fn.restype = [ct.c_char_p], ct.c_char_p
        self.check(fn(Path(forecasts).read_bytes()))

    def reset(self, *args, **kwargs):
        self.live = []
        super().reset(*args, **kwargs)

    def observe(self):
        x = np.empty((self.count, WIDTH), np.float32)
        self.check(self.native.uaf_observe_v3(self.count, x))
        self.live.append(np.flatnonzero(x[:, 6:59].any(1)))
        return x

    def discounts(self):
        x = np.empty((self.count, 5), np.float32)
        self.check(self.native.uaf_discounts(self.count, x))
        return x

    def sample(self, count, seed, mode='mixed'):
        caps = sample_caps(count, seed, mode)
        return [dict(d, targets=c) for d, c in zip(self.pool.sample(seed, count), caps.tolist())]


class Student(UafBoard):
    """The old policy is exact at initialization. Every layer learns thereafter."""
    def __init__(self, source, state):
        super().__init__(source)
        self.load_state_dict(state)
        self.weights.requires_grad_(True)
        self.context = nn.Sequential(nn.Linear(40 + 32 + 5 + 1, 96), nn.SiLU(), nn.Linear(96, 64), nn.SiLU())
        self.move = nn.Sequential(nn.Linear(20 + 5 + 64, 48), nn.SiLU(), nn.Linear(48, 1))
        self.extra = nn.Linear(64, 6)
        self.penalty = nn.Sequential(nn.Linear(64 + 6 + 5, 48), nn.SiLU(), nn.Linear(48, 1))
        for layer in (self.move[-1], self.extra, self.penalty[-1]):
            nn.init.zeros_(layer.weight)
            nn.init.zeros_(layer.bias)

    def conditioned(self, x):
        old = super().predict(x[:, :2249])[0]
        targets = x[:, 2249:2279].reshape(-1, 5, 6)
        enabled = targets[:, :, 0]
        context = self.context(torch.cat((x[:, 2217:], x[:, 517:552].reshape(-1, 5, 7)[:, :, 0],
                                          old[:, 53:54].detach() * .05), 1))
        preview = x[:, 1121:2121].reshape(-1, 50, 20)
        lost = preview[:, :, :5] * (1. - targets[:, None, :, 4])
        adv = self.move(torch.cat((preview, lost, context[:, None, :].expand(-1, 50, -1)), 2)).squeeze(-1)
        extra = self.extra(context)
        # Predict the remaining loss per attribute, supervised by the actual
        # terminal score table. Include losses already incurred exactly once.
        slots = torch.eye(5, device=x.device, dtype=x.dtype)[None].expand(x.shape[0], -1, -1)
        future = self.penalty(torch.cat((context[:, None, :].expand(-1, 5, -1), targets, slots), 2))
        discount = enabled * (targets[:, :, 5] + future.squeeze(-1))
        adjustment = discount.sum(1, keepdim=True) * (2000. / 300.)
        delta = torch.cat((adv, extra[:, :3], extra[:, 3:4] - adjustment,
                           extra[:, 4:5], extra[:, 5:6] - adjustment), dim=1)
        return old + delta, discount

    def forward(self, x):
        return self.conditioned(x)[0]
