"""Full legal-action coverage with independent screening and PPO estimation."""
import time

import numpy as np
import torch

from paired import Branches, clipped_loss


BLOCK = 32


def legal_groups(logp, legal):
    """Pack each legal action exactly once. Padding is never counted as coverage."""
    order, boards, actions = [], [], []
    for i, valid in enumerate(legal):
        ids = np.flatnonzero(valid)
        if not len(ids):
            raise ValueError("No legal move on a captured board")
        ids = ids[np.argsort(-logp[i, ids], kind="stable")]
        order.append(ids)
        for j in range(0, len(ids), 4):
            group = ids[j:j+4]
            actions.append(np.pad(group, (0, 4-len(group)), constant_values=ids[0]))
            boards.append(i)
    return order, np.asarray(boards), np.asarray(actions, dtype=np.int32)


def unpack(order, scores, width):
    """Undo legal_groups. Each board's groups share the same chance draws."""
    result = np.zeros((len(order), width, BLOCK), dtype=np.int32)
    pos = 0
    for i, ids in enumerate(order):
        end = pos + (len(ids) + 3)//4
        result[i, ids] = scores[pos:end].transpose(0, 2, 1).reshape(-1, BLOCK)[:len(ids)]
        pos = end
    if pos != len(scores) or np.count_nonzero(result) != BLOCK * sum(map(len, order)):
        raise RuntimeError("Incomplete legal-action coverage")
    return result


def allocate(order, pilot, remaining):
    """Allocate whole blocks by the paired uncertainty of a close decision.

    Hold the policy's top two, a challenger from below its top three, and
    the best other probe. For every selection use only the discarded pilot.
    """
    groups, difficulty, outsiders = [], [], []
    for ids, scores in zip(order, pilot):
        means = scores.mean(1)
        keep = list(ids[:2])
        outsiders.append(len(ids) > 3)
        if len(ids) > 3:
            keep.append(ids[3:][means[ids[3:]].argmax()])
        if len(ids) > 2:
            keep.append(max((a for a in ids[2:] if a not in keep), key=means.__getitem__))
        groups.append(keep + [ids[0]] * (4-len(keep)))
        if len(keep) < 2:
            difficulty.append(-1.)
            continue
        a, b = sorted(keep, key=means.__getitem__, reverse=True)[:2]
        gap = scores[a] - scores[b]
        se = gap.std(ddof=1) / np.sqrt(BLOCK)
        # A deterministic tie needs no further sampling.
        difficulty.append(se / (se + gap.mean() + 1e-6))
    hard = np.asarray(difficulty)
    eligible = np.flatnonzero(hard >= 0)
    if not len(eligible) or remaining < 4 * len(eligible):
        raise ValueError("Insufficient adaptive budget or no alternative actions")
    # Give every real comparison a minimum of four additional blocks.
    # Rank weighting bounds how much of a noisy pilot can affect allocation.
    ranked = eligible[np.argsort(hard[eligible], kind="stable")]
    weights = np.arange(1, len(ranked)+1, dtype=float)
    quota = (remaining - 4*len(ranked)) * weights / weights.sum()
    extra = np.zeros(len(order), dtype=np.int32)
    extra[ranked] = 4 + np.floor(quota).astype(np.int32)
    residual = remaining - extra.sum()
    extra[ranked[np.argsort(-(quota % 1), kind="stable")[:residual]]] += 1
    return np.asarray(groups, dtype=np.int32), extra, np.asarray(outsiders)


def confirmed_scores(base, groups, extra, refined):
    """Estimate gaps and their uncertainty against the same paired favourite.

    Only fresh draws enter these estimates. Each action uses the draws it
    actually shares with the favourite, including any refinement blocks.
    """
    q = base.mean(2)
    paired = base - base[np.arange(len(q)), groups[:, 0], None, :]
    delta = paired.mean(2)
    se = paired.std(2, ddof=1) / np.sqrt(base.shape[2])
    head_gap, paired_var, independent_var = [], [], []
    pos = 0
    for i, (ids, count) in enumerate(zip(groups, extra)):
        more = refined[pos:pos+count].reshape(-1, 4)
        pos += count
        y = np.concatenate([base[i, ids].T, more])
        diff = y - y[:, :1]
        q[i, ids] = y.mean(0)
        delta[i, ids] = diff.mean(0)
        se[i, ids] = diff.std(0, ddof=1) / np.sqrt(len(y))
        head_gap.append(diff[:, 1].mean())
        paired_var.append(diff[:, 1].var(ddof=1) / len(y))
        independent_var.append(y[:, :2].var(0, ddof=1).sum() / len(y))
    if pos != len(refined):
        raise RuntimeError("Wrong number of refinement blocks")
    stats = dict(second_vs_first=float(np.mean(head_gap)), gap_se=float(np.sqrt(np.mean(paired_var))),
                 independent_gap_se=float(np.sqrt(np.mean(independent_var))),
                 variance_ratio=float(np.mean(paired_var) / max(1e-8, np.mean(independent_var))))
    return q, delta, se, stats


def confirmed_targets(base, groups, extra, refined, mass):
    """Probability-weighted targets for the adaptive PPO control experiment."""
    q, delta, se, stats = confirmed_scores(base, groups, extra, refined)
    value = (mass * q).sum(1)
    adv = delta - (mass * delta).sum(1, keepdims=True)
    challenger = (np.arange(len(groups)), groups[:, 2])
    lower = delta[challenger] - 2.58 * se[challenger]
    return value, adv, lower, stats


class AdaptiveBranches(Branches):
    """Screen all actions, then independently evaluate all and refine finalists."""

    def utility(self, scores, selected):
        return scores

    def _groups(self, seeds, actions, snapshots):
        # Mix early and late boards within each worker. Restore the logical
        # ordering after execution so the result is independent of GPU count.
        perm = self.rng.permutation(len(seeds))
        scores = np.zeros((len(seeds), BLOCK, 4), dtype=np.int32)
        stats = self.pool.simulate(self, seeds[perm], actions[perm],
                                   np.asarray(snapshots[perm], dtype=np.int32), scores, grouped=True)
        if (scores <= 0).any():
            raise RuntimeError("Unfinished adaptive continuations")
        self.decisions += stats.pop("predicted_rows")
        for key, value in stats.items():
            if key.startswith("mean_worker_"):
                self.stats[key] = self.stats.get(key, 0.) + value
            elif key in ("gpu_count", "streams_per_gpu", "threads_per_stream"):
                self.stats[key] = value
        return scores[perm.argsort()]

    def estimate(self, logp, selected, center, scale):
        started = time.perf_counter()
        n, width = logp.shape
        legal = self.states[:, 6:59].bool().cpu().numpy()
        order, boards, actions = legal_groups(logp.cpu().numpy(), legal)
        raw = self.rng.bit_generator.random_raw
        pilot_seeds = raw(n)
        pilot = unpack(order, self._groups(pilot_seeds[boards], actions, selected[boards]), width)
        budget = n * self.repeats // BLOCK
        groups, extra, outsiders = allocate(order, self.utility(pilot, selected), budget - 2*len(boards))
        ids = np.repeat(np.arange(n), extra)
        # A fresh common stream across all legal moves, plus independent
        # streams for extra comparisons. None of the pilot scores is reused.
        seeds = np.concatenate([raw(n)[boards], raw(len(ids))])
        final = self._groups(seeds, np.concatenate([actions, groups[ids]]),
                             selected[np.concatenate([boards, ids])])
        base = unpack(order, final[:len(boards)], width)
        self.actions = torch.arange(width, device=self.device).expand(n, -1)
        self.old, self.mass = logp, logp.exp()
        mass = self.mass.cpu().numpy()
        estimates = self.targets(self.utility(base, selected), groups, extra,
                                 self.utility(final[len(boards):], selected[ids]), outsiders, center, scale)
        elapsed = time.perf_counter() - started
        total = int(pilot.shape[2] * len(actions) * 4 + final.size)
        if total != 4 * n * self.repeats:
            raise RuntimeError("Adaptive rollout budget mismatch")
        head_mass = sum(mass[i, a[:3]].sum() for i, a in enumerate(order))
        self.stats.update(rollouts=total, decisions=self.decisions + total,
                          rollout_seconds=elapsed, rollouts_per_second=total/elapsed,
                          legal_actions=int(legal.sum()), mean_legal_actions=float(legal.sum()/n),
                          screened_fraction=float((pilot > 0).all(2).sum()/legal.sum()),
                          confirmed_fraction=float((base > 0).all(2).sum()/legal.sum()),
                          screen_rollouts=len(actions)*4*BLOCK, refine_rollouts=len(ids)*4*BLOCK,
                          tail_mass=float(1-head_mass/n), outsider_boards=int(outsiders.sum()),
                          min_final_repeats=int((extra.min()+1)*BLOCK),
                          max_final_repeats=int((extra.max()+1)*BLOCK))
        return estimates

    def targets(self, base, groups, extra, refined, outsiders, center, scale):
        value, adv, lower, stats = confirmed_targets(base, groups, extra, refined, self.mass.cpu().numpy())
        self.advantage = torch.as_tensor(adv / scale, device=self.device, dtype=torch.float32)
        self.duel = torch.as_tensor(groups[:, [0, 2]], dtype=torch.long, device=self.device)
        gain = np.where(outsiders, np.maximum(lower, 0.), 0.)
        self.gain = torch.as_tensor(gain / scale, dtype=torch.float32, device=self.device)
        self.stats.update(stats, outsider_confirmed=int((gain > 0).sum()),
                          outsider_confirmed_rate=float((gain > 0).sum()/max(1, outsiders.sum())))
        return torch.as_tensor((value-center)/scale, dtype=torch.float32, device=self.device)

    def surrogate(self, new, idx):
        loss = super().surrogate(new, idx)
        # A tiny prior can make an independently verified improvement invisible.
        # Add a bounded, clipped preference only within the paired auxiliary
        # loss. The on-policy actions, probabilities and critic stay unchanged.
        ids = self.duel[idx]
        strength = (self.gain[idx] / self.adv_scale).clamp(max=1.)
        signed = torch.stack((-strength, strength), dim=1)
        bonus = clipped_loss(new.gather(1, ids), self.old[idx].gather(1, ids),
                             torch.full_like(signed, .5), signed)
        return loss + .25 * bonus
