"""Shared goal-conditioned UAF policy initialized from a mean-score checkpoint."""
import numpy as np
import torch
from torch import nn

from lineups import cutoffs, repeat
from search_distill import SearchDistillBranches
from train import play
from transformer import UafTransformer
from upper import LEVELS


class GoalPolicy(UafTransformer):
    def __init__(self, width, layers):
        super().__init__(width, layers)
        d = width // 2
        self.adapter = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, d), nn.GELU(),
                                     nn.Linear(d, len(LEVELS), bias=False))
        nn.init.zeros_(self.adapter[-1].weight)
        self.register_buffer("goal", torch.zeros(len(LEVELS)))

    def select(self, percent):
        if percent not in LEVELS:
            raise ValueError(f"Choose one of {LEVELS}")
        # CUDA graphs capture the address. Change its contents in place.
        self.goal.zero_()
        self.goal[LEVELS.index(percent)] = 1.
        return self

    def _policy(self, x):
        # Mixed training batches carry one goal per career in reserved input
        # slots. Inference can also select one goal for an untagged batch.
        tag = x[:, 1:6]
        goal = torch.where(tag.any(1, keepdim=True), tag, self.goal)
        board = x.clone()
        board[:, 1:6] = goal
        logits, options, state = super()._policy(board)
        delta = (self.adapter(options).float() * goal[:, None]).sum(-1)
        return logits + delta, options, state


def policy(checkpoint, device):
    data = checkpoint["data"]
    model = GoalPolicy(data["width"], data["layers"])
    state = checkpoint["model"]
    if "goal" not in state:
        state = dict(state, **{k: v for k, v in model.state_dict().items()
                               if k == "goal" or k.startswith("adapter.")})
        # These five input channels were always zero in the mean policy.
        # Start with exact identity, then train goal features in the trunk too.
        state["career.weight"] = state["career.weight"].clone()
        state["career.weight"][:, 1:6] = 0.
    model.load_state_dict(state)
    return model.select(100).to(device).eval()


class Payoff:
    """Upper-tail objective q + E[(S-q)+]/p, minus its action-independent q."""
    def __init__(self, floors, device, factors=1.):
        self.floors = torch.as_tensor(floors, dtype=torch.float32, device=device)
        self.factors = torch.as_tensor(factors, dtype=torch.float32, device=device)

    def terminal(self, score):
        return (score - self.floors).relu() * self.factors

    def baseline(self, output):
        # State-only control variate. With lambda=1 the returns are still
        # measured at the real terminal, even if this approximation is poor.
        gap = output[:, 53] * 300 + 38000 - self.floors
        sigma = (output[:, 54] * 150).abs().clamp_min(1.e-6)
        z = gap / sigma
        estimated = gap * torch.special.ndtr(z) + sigma * .39894228 * (-.5 * z.square()).exp()
        return estimated.relu() * self.factors


class GoalBranches(SearchDistillBranches):
    def __init__(self, *args, floors, factors, **kwargs):
        super().__init__(*args, **kwargs)
        self.floors = np.asarray(floors, dtype=np.float64)
        self.factors = np.asarray(factors, dtype=np.float64)

    def utility(self, scores, selected):
        # A captured snapshot is indexed by capture order, not career row.
        # Supplemental blocks repeat a subset of those snapshots out of order.
        rows = np.asarray([record[1] for record in self.records])[selected]
        gain = np.maximum(scores - self.floors[rows, None, None], 0.)
        return gain * self.factors[rows, None, None]

    def targets(self, base, groups, extra, refined, outsiders, center, scale):
        super().targets(base, groups, extra, refined, outsiders, center, scale)
        # A board where no action cleared the cutoff carries no evidence for
        # training a uniform teacher. Exclude it from the auxiliary gradient.
        informative = base.any(axis=(1, 2))
        np.logical_or.at(informative, np.repeat(np.arange(len(extra)), extra),
                         refined.any(axis=(1, 2)))
        self.informative = torch.as_tensor(informative, device=self.device)
        self.distill_stats["informative_fraction"] = float(informative.mean())

    def surrogate(self, new, idx):
        return -((self.target[idx] * new).sum(1) * self.informative[idx]).mean()


def training_rows(lineups, games):
    """Share the initial board across all five goals, sampling actions independently."""
    tagged = [dict(deck, goal=g+1) for g in range(len(LEVELS)) for deck in lineups]
    group = games * len(lineups)
    decks = [dict(deck, seed_offset=i % group) for i, deck in enumerate(repeat(tagged, games))]
    percents = np.repeat(LEVELS, len(lineups))
    return tagged, decks, percents


def calibrate(env, model, lineups, count, seed, percent, *, sample):
    """Prior to play, draw independent outcomes with exactly the same resources."""
    if np.isscalar(percent) and percent == 100:
        return np.zeros(len(lineups))
    generator = None
    if sample:
        generator = torch.Generator(device=next(model.parameters()).device).manual_seed(seed)
    decks = repeat(lineups, count)
    scores = []
    for i in range(0, len(decks), 1024):
        group = decks[i:i+1024]
        scores.append(play(env, model, len(group), seed+i, decks=group, bf16=sample,
                           eval_generator=generator)[:, 0])
    matrix = np.concatenate(scores).reshape(len(lineups), count)
    if np.isscalar(percent):
        return cutoffs(matrix, percent)
    return np.asarray([cutoffs(row[None], p)[0] for row, p in zip(matrix, percent, strict=True)])
