"""Fit a fresh search policy alongside PPO on unmodified complete careers."""
import torch

from adaptive import AdaptiveBranches, confirmed_scores


@torch.no_grad()
def search_policy(delta, se, legal, temperature, penalty):
    """Soft policy over legal moves, with scores and uncertainty in terminal points."""
    if not legal.any(1).all() or temperature <= 0 or penalty < 0:
        raise ValueError("Invalid search policy inputs")
    score = (delta - penalty * se) / temperature
    target = score.masked_fill(~legal, -torch.inf).softmax(1)
    if not torch.isfinite(target).all():
        raise RuntimeError("Non-finite search teacher")
    return target


class SearchDistillBranches(AdaptiveBranches):
    def __init__(self, *args, temperature, penalty, **kwargs):
        super().__init__(*args, **kwargs)
        self.temperature = temperature
        self.penalty = penalty

    def targets(self, base, groups, extra, refined, outsiders, center, scale):
        # Neither pilot scores nor the starter's weights enter the teacher.
        # The rollout policy stays frozen until all labels have been formed.
        _, delta, se, stats = confirmed_scores(base, groups, extra, refined)
        delta = torch.as_tensor(delta, device=self.device, dtype=torch.float32)
        se = torch.as_tensor(se, device=self.device, dtype=torch.float32)
        legal = self.states[:, 6:59].bool()
        target = search_policy(delta, se, legal, self.temperature, self.penalty)
        self.target = target
        entropy = -torch.special.xlogy(target, target).sum(1)
        favourite = self.old.argmax(1)
        winner = target.argmax(1)
        top = self.old.topk(3, dim=1).indices
        outside = (winner[:, None] != top).all(1)
        self.stats.update(stats)
        self.distill_stats = dict(
            teacher_entropy=entropy.mean().item(),
            teacher_kl=(-(target * self.old).sum(1) - entropy).mean().item(),
            change_rate=(winner != favourite).float().mean().item(),
            outside_top3_rate=outside.float().mean().item(),
            outside_top3_mass=(1. - target.gather(1, top).sum(1)).clamp_min(0).mean().item(),
            temperature=self.temperature, se_penalty=self.penalty)
        # Leave advantage estimation and the critic entirely on the main path.
        return None

    def surrogate(self, new, idx):
        # new is the current masked log-policy. No behavior-probability
        # multiplier: a low-prior move can receive a strong supervised gradient.
        return -(self.target[idx] * new).sum(1).mean()
