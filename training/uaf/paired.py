"""Common-random-number continuations for the current PPO policy."""
import ctypes as ct
import time

import numpy as np
from numpy.ctypeslib import ndpointer
import torch

from train import legal_logits
from tree import Tree, _Predict


def stratify(logp, generator, candidates=3):
    """Enumerate the head of the policy and sample one conditional tail action.

    The importance mass of the last stratum is the entire remaining probability.
    Its PPO ratio still uses the chosen action's original, unconditional logp.
    """
    p = logp.exp()
    top = p.topk(candidates - 1, dim=1).indices
    head = p.gather(1, top)
    top = torch.where(head > 0, top, top[:, :1])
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
    head = mass[:, None, :-1]
    baseline = (scores[:, :, :-1] * head).sum(2, keepdim=True) / head.sum(2, keepdim=True)
    advantages = (scores - baseline).mean(1)
    mean = (scores.mean(1) * mass).sum(1)
    return mean, advantages


def clipped_loss(new, old, mass, advantage):
    ratio = (new - old).exp()
    surrogate = torch.minimum(ratio * advantage, ratio.clamp(.8, 1.2) * advantage)
    return -(mass * surrogate).sum(1).mean()


class Branches(Tree):
    """One rollout batch. Fork locations and RNG are independent of main actions."""

    def __init__(self, env, model, games, seed, roots, repeats, bf16, candidates=3, pool=None):
        super().__init__(env, model)
        if (candidates not in (3, 4) or not 1 <= roots <= games or
                not 2 <= repeats <= (2048 if candidates == 4 else 32) or
                roots * min(repeats, 32) > 8192 or games > 8192):
            raise ValueError("Invalid paired sampling budget")
        self.candidates, self.roots = candidates, roots
        if pool is not None and (candidates != 4 or not bf16):
            raise ValueError("CUDA rollout pool requires four BF16 candidates")
        self.pool = pool
        ints = ndpointer(np.int32, flags="C_CONTIGUOUS")
        self.save = env.native.uaf_capture
        self.save.restype = ct.c_char_p
        self.save.argtypes = [ct.c_int, ints]
        self.roll = env.native.uaf_paired4 if candidates == 4 else env.native.uaf_paired
        self.roll.restype = ct.c_char_p
        selection = [ints, ct.c_int] if candidates == 4 else []
        self.roll.argtypes = [ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"),
                              ints, ct.c_int, *selection, _Predict, ints]
        self.repeats, self.bf16 = repeats, bf16
        self.rng = np.random.default_rng([seed, 0x55414642])
        self.generator = torch.Generator(device=self.device)
        self.generator.manual_seed(int(self.rng.integers(2**63)))
        # Uniform over possible decisions, stratified across the trajectory.
        # Skip ended careers instead of concentrating their mass at the end.
        # In the four-action run, oversample one potential decision per career.
        # Choose the requested subset from live snapshots without reading returns.
        pool = games if candidates == 4 else roots
        turns = ((np.arange(pool) + self.rng.random(pool)) * 78 / pool).astype(int)
        self.schedule = {}
        for t, row in zip(turns, self.rng.permutation(games)[:pool]):
            self.schedule.setdefault(int(t), []).append(int(row))
        self.records = []
        self.stats = {}
        self.decisions = 0
        self.predict_seconds = 0.
        self.transfer_seconds = 0.
        self.inference_seconds = 0.
        self.timed_parts = 0
        self.parts = 0

    @torch.no_grad()
    def predict(self, src, dst):
        self.decisions += len(src)
        start = time.perf_counter()
        with torch.autocast(self.device.type, dtype=torch.bfloat16, enabled=self.bf16):
            if self.candidates == 4 and self.device.type == "cuda":
                # Sample one in 32 mini-batches with a synchronization at the
                # inference boundary. D2H already synchronizes every prediction.
                for i in range(0, len(src), 512):
                    timed = self.parts % 32 == 0
                    self.parts += 1
                    if timed:
                        t0 = time.perf_counter()
                    x = torch.from_numpy(src[i:i+512]).to(self.device)
                    if timed:
                        t1 = time.perf_counter()
                    y = self.models[0](x)
                    if timed:
                        torch.cuda.current_stream(self.device).synchronize()
                        t2 = time.perf_counter()
                    dst[i:i+512] = y.cpu().numpy()
                    if timed:
                        self.transfer_seconds += t1 - t0 + time.perf_counter() - t2
                        self.inference_seconds += t2 - t1
                        self.timed_parts += 1
            else:
                super().predict(src, dst)
        self.predict_seconds += time.perf_counter() - start

    def capture(self, turn, x, logp):
        if turn not in self.schedule:
            return
        rows = np.asarray(self.schedule[turn], dtype=np.int32)
        live = x[rows, 6:59].any(1).cpu().numpy()
        rows = rows[live]
        if len(rows):
            self.env.check(self.save(len(rows), rows))
            self.records.extend((turn, int(i), x[i], logp[i]) for i in rows)

    def simulate(self, seeds, actions, selected=None):
        n = len(actions)
        actions = np.ascontiguousarray(actions, dtype=np.int32)
        if actions.shape != (n, self.candidates):
            raise ValueError("Wrong number of actions per root")
        out = np.empty((n, self.repeats, self.candidates), dtype=np.int32)
        if self.candidates == 3:
            self._call(self.roll, seeds, actions, self.repeats, out, count=n, outputs=1)
        else:
            selected = np.ascontiguousarray(np.arange(n) if selected is None else selected, dtype=np.int32)
            if selected.shape != (n,):
                raise ValueError("One snapshot index per root is required")
            if self.pool is not None:
                stats = self.pool.simulate(self, seeds, actions, selected, out)
                self.decisions += stats.pop("predicted_rows")
                self.stats.update(stats)
                if (out <= 0).any():
                    raise RuntimeError("Unfinished paired continuation")
                return out
            started = time.perf_counter()
            before = self.predict_seconds
            for offset in range(0, self.repeats, 32):
                size = min(32, self.repeats - offset)
                block = np.empty((n, size, 4), dtype=np.int32)
                self._call(self.roll, seeds, actions, size, selected, offset, block, count=n, outputs=1)
                out[:, offset:offset+size] = block
                done = offset + size
                if self.repeats >= 128 and (offset == 0 or done % 256 == 0 or done == self.repeats):
                    elapsed = time.perf_counter() - started
                    print(f"Paired {done}/{self.repeats} x {n} x 4 in {elapsed:.2f}s, "
                          f"prediction {self.predict_seconds-before:.2f}s", flush=True)
            elapsed = time.perf_counter() - started
            self.stats.update(rollout_seconds=elapsed, prediction_seconds=self.predict_seconds-before,
                              simulator_seconds=elapsed-(self.predict_seconds-before))
            if self.timed_parts:
                self.stats.update(timed_batches=self.timed_parts,
                                  transfer_ms=1000*self.transfer_seconds/self.timed_parts,
                                  inference_ms=1000*self.inference_seconds/self.timed_parts)
        if (out <= 0).any():
            raise RuntimeError("Unfinished paired continuation")
        return out

    def finish(self, games, center, scale):
        turns = torch.full((games,), -1, device=self.device, dtype=torch.long)
        estimates = torch.zeros(games, device=self.device)
        records = self.records
        selected = None
        if self.candidates == 4:
            if len(records) < self.roots:
                raise RuntimeError("Not enough live careers for the requested four-action roots")
            selected = self.rng.choice(len(records), self.roots, replace=False)
            records = [records[i] for i in selected]
        n = len(records)
        self.stats["roots"] = n
        if not n:
            return turns, estimates, 0.
        times, rows, xs, old = zip(*records)
        self.states = torch.stack(xs)
        logp = torch.stack(old)
        means = self.estimate(logp, selected, center, scale)
        if means is None:
            # Search distillation contributes policy labels only.
            return None
        turns[list(rows)] = torch.as_tensor(times, device=self.device)
        estimates[list(rows)] = means
        # Keep some of the original suffix as well. The blend is used only
        # through the root for V, and strictly before the root for GAE.
        return turns, estimates, .75

    def estimate(self, logp, selected, center, scale):
        n = len(logp)
        self.actions, self.mass = stratify(logp, self.generator, self.candidates)
        self.old = logp.gather(1, self.actions)
        seeds = self.rng.bit_generator.random_raw(n)
        results = self.simulate(seeds, self.actions.cpu().numpy(), selected)
        scores = torch.from_numpy(results).to(self.device, dtype=torch.float32)
        means, self.advantage = paired_targets((scores - center) / scale, self.mass)
        gap = results[:, :, 1] - results[:, :, 0]
        paired_var = gap.var(1, ddof=1).mean()
        independent_var = results[:, :, :2].var(1, ddof=1).sum(1).mean()
        self.stats.update(rollouts=results.size, decisions=self.decisions + results.size,
                          tail_mass=self.mass[:, -1].mean().item(),
                          second_vs_first=float(gap.mean()),
                          gap_se=float(np.sqrt(paired_var / self.repeats)),
                          independent_gap_se=float(np.sqrt(independent_var / self.repeats)),
                          variance_ratio=float(paired_var / max(1e-8, independent_var)))
        return means

    def partitions(self, count):
        order = torch.randperm(self.stats["roots"], generator=self.generator, device=self.device)
        return order.tensor_split(count)

    def policy_loss(self, model, idx):
        x = self.states[idx]
        with torch.autocast(self.device.type, dtype=torch.bfloat16, enabled=self.bf16):
            output = model(x)
        new = legal_logits(x, output).log_softmax(1).gather(1, self.actions[idx])
        return self.surrogate(new, idx)

    def surrogate(self, new, idx):
        return clipped_loss(new, self.old[idx], self.mass[idx], self.advantage[idx] / self.adv_scale)
