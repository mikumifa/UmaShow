"""Common-random-number continuations for the current PPO policy."""
import ctypes as ct

import numpy as np
from numpy.ctypeslib import ndpointer
import torch

from train import legal_logits
from tree import Tree, _Predict


def stratify(logp, generator):
    """Enumerate the top two actions and sample one conditional tail action.

    The importance mass of the third stratum is the entire remaining probability.
    Its PPO ratio still uses the chosen action's original, unconditional logp.
    """
    p = logp.exp()
    top = p.topk(2, dim=1).indices
    top[:, 1] = torch.where(p.gather(1, top)[:, 1] > 0, top[:, 1], top[:, 0])
    head = p.gather(1, top)
    head[:, 1].masked_fill_(top[:, 1] == top[:, 0], 0.)
    tail = p.scatter(1, top, 0.)
    mass = tail.sum(1, keepdim=True)
    # Zero-mass padding must still contain a legal move in the native simulator.
    tail.scatter_(1, top[:, :1], (mass == 0).to(p.dtype))
    extra = torch.multinomial(tail, 1, generator=generator)
    return torch.cat((top, extra), 1), torch.cat((head, mass), 1)


def paired_targets(scores, mass):
    """[board, resample, action] -> value and signed action advantages.

    A common baseline for each resample cancels shared luck. Use only the
    enumerated actions for this baseline, so it is independent of which tail
    action was sampled. No max over noisy outcomes enters the critic target.
    """
    head = mass[:, None, :2]
    baseline = (scores[:, :, :2] * head).sum(2, keepdim=True) / head.sum(2, keepdim=True)
    advantages = (scores - baseline).mean(1)
    mean = (scores.mean(1) * mass).sum(1)
    return mean, advantages


def clipped_loss(new, old, mass, advantage):
    ratio = (new - old).exp()
    surrogate = torch.minimum(ratio * advantage, ratio.clamp(.8, 1.2) * advantage)
    return -(mass * surrogate).sum(1).mean()


class Branches(Tree):
    """One rollout batch. Fork locations and RNG are independent of main actions."""

    def __init__(self, env, model, games, seed, roots, repeats, bf16):
        super().__init__(env, model)
        if not 1 <= roots <= games or not 2 <= repeats <= 32 or roots * repeats > 8192:
            raise ValueError("Invalid paired sampling budget")
        ints = ndpointer(np.int32, flags="C_CONTIGUOUS")
        self.save = env.native.uaf_capture
        self.save.restype = ct.c_char_p
        self.save.argtypes = [ct.c_int, ints]
        self.roll = env.native.uaf_paired
        self.roll.restype = ct.c_char_p
        self.roll.argtypes = [ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"),
                              ints, ct.c_int, _Predict, ints]
        self.repeats, self.bf16 = repeats, bf16
        self.rng = np.random.default_rng([seed, 0x55414642])
        self.generator = torch.Generator(device=self.device)
        self.generator.manual_seed(int(self.rng.integers(2**63)))
        # Uniform over possible decisions, stratified across the trajectory.
        # Skip ended careers instead of concentrating their mass at the end.
        turns = ((np.arange(roots) + self.rng.random(roots)) * 78 / roots).astype(int)
        self.schedule = {}
        for t, row in zip(turns, self.rng.permutation(games)[:roots]):
            self.schedule.setdefault(int(t), []).append(int(row))
        self.records = []
        self.stats = {}
        self.decisions = 0

    @torch.no_grad()
    def predict(self, src, dst):
        self.decisions += len(src)
        with torch.autocast(self.device.type, dtype=torch.bfloat16, enabled=self.bf16):
            super().predict(src, dst)

    def capture(self, turn, x, logp):
        if turn not in self.schedule:
            return
        rows = np.asarray(self.schedule[turn], dtype=np.int32)
        live = x[rows, 6:59].any(1).cpu().numpy()
        rows = rows[live]
        if len(rows):
            self.env.check(self.save(len(rows), rows))
            self.records.extend((turn, int(i), x[i], logp[i]) for i in rows)

    def simulate(self, seeds, actions):
        n = len(actions)
        actions = np.ascontiguousarray(actions, dtype=np.int32)
        if actions.shape != (n, 3):
            raise ValueError("Three actions are required per root")
        out = np.empty((n, self.repeats, 3), dtype=np.int32)
        self._call(self.roll, seeds, actions, self.repeats, out, count=n, outputs=1)
        if (out <= 0).any():
            raise RuntimeError("Unfinished paired continuation")
        return out

    def finish(self, games, center, scale):
        turns = torch.full((games,), -1, device=self.device, dtype=torch.long)
        estimates = torch.zeros(games, device=self.device)
        n = len(self.records)
        self.stats["roots"] = n
        if not n:
            return turns, estimates, 0.
        times, rows, xs, old = zip(*self.records)
        self.states = torch.stack(xs)
        logp = torch.stack(old)
        self.actions, self.mass = stratify(logp, self.generator)
        self.old = logp.gather(1, self.actions)
        seeds = self.rng.bit_generator.random_raw(n)
        results = self.simulate(seeds, self.actions.cpu().numpy())
        scores = torch.from_numpy(results).to(self.device, dtype=torch.float32)
        means, self.advantage = paired_targets((scores - center) / scale, self.mass)
        turns[list(rows)] = torch.as_tensor(times, device=self.device)
        estimates[list(rows)] = means
        gap = results[:, :, 1] - results[:, :, 0]
        paired_var = gap.var(1, ddof=1).mean()
        independent_var = results[:, :, :2].var(1, ddof=1).sum(1).mean()
        self.stats.update(rollouts=results.size, decisions=self.decisions + results.size,
                          tail_mass=self.mass[:, 2].mean().item(),
                          second_vs_first=float(gap.mean()),
                          gap_se=float(np.sqrt(paired_var / self.repeats)),
                          independent_gap_se=float(np.sqrt(independent_var / self.repeats)),
                          variance_ratio=float(paired_var / max(1e-8, independent_var)))
        # Keep some of the original suffix as well. The blend is used only
        # through the root for V, and strictly before the root for GAE.
        return turns, estimates, .75

    def partitions(self, count):
        order = torch.randperm(len(self.records), generator=self.generator, device=self.device)
        return order.tensor_split(count)

    def policy_loss(self, model, idx):
        x = self.states[idx]
        with torch.autocast(self.device.type, dtype=torch.bfloat16, enabled=self.bf16):
            output = model(x)
        new = legal_logits(x, output).log_softmax(1).gather(1, self.actions[idx])
        return clipped_loss(new, self.old[idx], self.mass[idx], self.advantage[idx] / self.adv_scale)
