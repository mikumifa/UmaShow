"""Distill the frozen UmaAi policy on boards visited by the teacher and student."""
import math

import torch

from scale import score_loss
from train import legal_logits


def teacher_rate(step, duration):
    """Move from teacher trajectories to the student's own states (DAgger)."""
    if not 1 <= step <= duration:
        raise ValueError("Step outside distillation")
    return 1. - (step - 1) / max(1, duration - 1)


def targets(x, output, temperature):
    """Only policy logits are transferable. Never copy UmaAi's value estimates."""
    logits = legal_logits(x, output)
    soft = (logits / temperature).softmax(1)
    top = logits.argmax(1, keepdim=True)
    labels = (.75 * soft).scatter_add_(1, top, torch.full_like(soft[:, :1], .25))
    return labels.masked_fill(x[:, 6:59] == 0, 0.)


@torch.no_grad()
def collect(env, student, teacher, games, seed, rate, temperature):
    """Query the teacher even after a student mistake. No PPO ratios for mixed data."""
    env.reset(games, seed)
    device = next(student.parameters()).device
    history = []
    for _ in range(78):
        x = torch.from_numpy(env.observe()).to(device)
        output = teacher(x[:, :1121])
        labels = targets(x, output, temperature)
        direct = labels.argmax(1)
        if rate < 1.:
            selected = legal_logits(x, student(x)).argmax(1)
            direct = torch.where(torch.rand(games, device=device) < rate, direct, selected)
        history.append((x, labels))
        metrics = env.step(direct.int().cpu().numpy())
        if metrics[:, 0].all():
            break
    else:
        raise RuntimeError("Distillation career did not finish")
    states, labels = (torch.stack(col) for col in zip(*history))
    live = states[:, :, 6:59].any(2)
    scores = torch.as_tensor(metrics[:, 0], dtype=torch.float32, device=device)
    final = (scores - 30000.) / 5000.
    return metrics, (states[live], labels[live], final.expand_as(live)[live])


def objective(x, logits, labels):
    logp = legal_logits(x, logits).log_softmax(1)
    loss = -(labels * logp).sum(1).mean()
    kl = loss + torch.special.xlogy(labels, labels).sum(1).mean()
    entropy = -(logp.exp() * logp).sum(1).mean()
    agree = (logp.argmax(1) == labels.argmax(1)).float().mean()
    return loss, kl, entropy, agree


def optimize(net, optimizer, batch, args):
    n = len(batch[0])
    order = torch.randperm(n, device=batch[0].device)
    stats, norms = [], []
    for part in order.tensor_split(math.ceil(n / args.batch_size)):
        optimizer.zero_grad(set_to_none=True)
        for idx in part.split(args.micro_batch):
            x, labels, final = (t[idx] for t in batch)
            with torch.autocast("cuda", dtype=torch.bfloat16, enabled=args.bf16):
                logits, values, hist = net.predict(x)
            policy, kl, entropy, agreement = objective(x, logits, labels)
            critic, mse, _ = score_loss(values, hist, final)
            ((policy + critic) * (len(idx) / len(part))).backward()
            stats.append(torch.stack((kl, entropy, agreement, mse, policy)).detach() * len(idx))
        norms.append(torch.nn.utils.clip_grad_norm_(net.parameters(), 2., error_if_nonfinite=True))
        optimizer.step()
    kl, entropy, agreement, mse, policy = (torch.stack(stats).sum(0) / n).tolist()
    return dict(teacher_kl=kl, entropy=entropy, agreement=agreement,
                score_rmse=5000 * math.sqrt(mse), policy_loss=policy, lr=args.distill_lr,
                grad_norm=torch.stack(norms).mean().item())
