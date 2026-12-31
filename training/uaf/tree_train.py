"""Paired search improvement and value correction on counterfactual boards."""
import numpy as np
import torch
import torch.nn.functional as F

from train import legal_logits
from transformer import histogram_loss
from tree import Tree


@torch.no_grad()
def collect(env, net, seed, count, probes, repeats, budget):
    # Never replace a sampled PPO action with a search action. These careers
    # are a separate dataset for paired comparisons and critic calibration.
    env.reset(count, seed)
    tree = Tree(env, net)
    rng = np.random.default_rng([seed, 0x54524545])
    turns = {int(rng.choice(group)) for group in np.array_split(np.arange(68), probes)}
    pairs, examples, visits, forecast = [], [], [], []
    for t in range(78):
        x = torch.from_numpy(env.observe()).cuda()
        logits = legal_logits(x, net(x))
        choice = logits.argmax(1).int().cpu().numpy()
        if t in turns:
            stats, estimates = tree.run(rng.bit_generator.random_raw(count), budget)
            live = stats[:, 1] > 0
            visits.append(stats[live])
            duel = np.column_stack((choice, stats[:, 0]))
            changed = live & (duel[:, 0] != duel[:, 1])
            if changed.any():
                # The independent continuations cannot influence the search.
                finals, after = tree.compare(rng.bit_generator.random_raw(count), duel, repeats)
                rows = np.flatnonzero(changed)
                diff = (finals[rows, :, 1] - finals[rows, :, 0]).mean(1)
                winner = rows[diff > 0]
                choice[winner] = duel[winner, 1]
                actions = torch.as_tensor(duel[rows], device=x.device, dtype=torch.long)
                old_gap = logits[rows].gather(1, actions).diff(dim=1).flatten()
                pairs.append((x[rows], actions, old_gap, torch.as_tensor(diff, device=x.device,
                                                                       dtype=torch.float32)))
                scores = estimates[rows[:, None], duel[rows], 1]
                forecast.append(np.column_stack((scores[:, 1] - scores[:, 0], diff)))
                # Each forced move now has an observed terminal score. Feed
                # the resulting off-policy boards back to the value head.
                valid = after[:, :, :, 6:59].any(3)
                if valid.any():
                    examples.append((torch.from_numpy(after[valid]).cuda(),
                                     (torch.from_numpy(finals[valid]).cuda().float() - 30000.) / 5000.))
        metrics = env.step(choice)
        if metrics[:, 0].all():
            break
    else:
        raise RuntimeError("Search careers did not finish")
    visits = np.concatenate(visits)
    stats = dict(boards=len(visits), budget=budget, simulations=int(visits[:, 1].sum()),
                 mean_depth=visits[:, 3].mean(), max_depth=int(visits[:, 3].max()),
                 terminal_rate=visits[:, 4].sum() / visits[:, 1].sum(),
                 paired_career_score=metrics[:, 0].mean(), change_rate=0.)
    if forecast:
        expected, observed = np.concatenate(forecast).T
        stats.update(change_rate=len(observed) / len(visits), proposal_delta=observed.mean(),
                     predicted_delta=expected.mean(), overestimate=(expected - observed).mean(),
                     gap_rmse=np.sqrt(np.square(expected - observed).mean()),
                     positive_fraction=(observed > 0).mean(), comparisons=len(observed) * repeats)
    return stats, [torch.cat(fields) for fields in zip(*pairs)], [
        torch.cat(fields) for fields in zip(*examples)]


def correct(net, optimizer, pairs, examples, micro_batch):
    """Prefer higher realized scores. A visit count or an optimistic Q is never a label."""
    if not pairs:
        return {}
    optimizer.zero_grad(set_to_none=True)
    boards, actions, old_gap, delta = pairs
    pair_loss, errors = [], []
    for idx in torch.arange(len(boards), device=boards.device).split(micro_batch):
        logits = legal_logits(boards[idx], net(boards[idx]))
        gap = logits.gather(1, actions[idx]).diff(dim=1).flatten()
        # Relative to the behavior policy, so an initially unlikely action
        # and a favorite have the same local update per point of advantage.
        loss = (F.softplus(-delta[idx].sign() * (gap - old_gap[idx])) *
                (delta[idx].abs() / 1000.)).sum() / len(boards)
        loss.backward()
        pair_loss.append(loss.detach())
    if examples:
        x, target = examples
        for idx in torch.arange(len(x), device=x.device).split(micro_batch):
            with torch.autocast("cuda", dtype=torch.bfloat16):
                _, value, hist = net.predict(x[idx])
            mean, sigma, upper = value.unbind(1)
            final = target[idx]
            error = (mean - final).square()
            spread = F.mse_loss(F.softplus(sigma).square(), error.detach())
            gap = final - upper
            quantile = torch.maximum(.84 * gap, -.16 * gap).mean()
            loss = (.5 * error.mean() + .1 * histogram_loss(hist, final)
                    + .1 * spread + .05 * quantile)
            (loss * (len(idx) / len(x))).backward()
            errors.append(error.detach())
    norm = torch.nn.utils.clip_grad_norm_(net.parameters(), 2., error_if_nonfinite=True)
    optimizer.step()
    report = dict(pair_loss=torch.stack(pair_loss).sum().item(), correction_norm=norm.item())
    if errors:
        report["afterstate_rmse"] = torch.cat(errors).mean().sqrt().item() * 5000
    return report
