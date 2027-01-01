"""Terminal-reward PPO and optional policy distillation on student rollouts."""
import torch
import torch.distributed as dist


def average(x):
    if dist.is_initialized():
        dist.all_reduce(x)
        x /= dist.get_world_size()
    return x


def masked(logits, legal):
    return logits.float().masked_fill(~legal, -1e9)


def advantages(values, live, final, lam=.95):
    # Padding follows the last decision. Its bootstrap value is the terminal reward.
    following = final
    running = torch.zeros_like(final)
    result = torch.zeros_like(values)
    for t in reversed(range(len(values))):
        running = (following - values[t] + lam * running) * live[t]
        result[t] = running
        following = torch.where(live[t], values[t], final)
    a = result[live]
    return (a - a.mean()) / a.std(unbiased=False).clamp_min(1e-5)


@torch.no_grad()
def rollout(env, model, games, seed, device, train=False, bf16=False):
    obs = env.reset(games, seed)
    history = []
    for _ in range(env.horizon):
        x = torch.as_tensor(obs, device=device)
        legal = env.mask(x)
        with torch.autocast(device.type, dtype=torch.bfloat16, enabled=bf16):
            if train:
                logits, value, _ = model(x)
            else:
                logits = model(x)[0]
        logits = masked(logits, legal)
        if train:
            logp = logits.log_softmax(1)
            action = torch.multinomial(logp.exp(), 1)
            history.append((x, action, logp.gather(1, action).flatten(), value.float(), legal.any(1)))
        else:
            action = logits.argmax(1)
        obs, scores = env.step(action.flatten().int().cpu().numpy())
        if obs is None:
            break
    else:
        raise RuntimeError("Unfinished rollout")
    scores = torch.as_tensor(scores, device=device, dtype=torch.float32)
    if not train:
        return scores
    x, actions, old, values, live = map(torch.stack, zip(*history))
    final = env.normalize(scores)
    batch = (x[live], actions[live], old[live], advantages(values, live, final),
             final.expand_as(values)[live])
    return scores, batch


def labels(logits, legal, temperature):
    target = masked(logits, legal)
    soft = (target / temperature).softmax(1)
    return (.75 * soft).scatter_add_(1, target.argmax(1, keepdim=True),
                                    torch.full_like(soft[:, :1], .25))


def update(env, model, optimizer, batch, teacher, args):
    x = batch[0]
    chunks = min(args.chunks, args.games)
    steps = []
    for _ in range(1 if teacher else 2):
        epoch = []
        for idx in torch.randperm(len(x), device=x.device).tensor_split(chunks):
            states, actions, old, advantage, final = (v[idx] for v in batch)
            with torch.autocast(x.device.type, dtype=torch.bfloat16, enabled=args.bf16):
                logits, _, aux = model(states)
            legal = env.mask(states)
            logp = masked(logits, legal).log_softmax(1)
            diff = logp.gather(1, actions).flatten() - old
            ratio = diff.exp()
            kl = (ratio - 1 - diff).mean()
            entropy = -(logp.exp() * logp).sum(1).mean()
            if teacher:
                target = labels(teacher(states), legal, args.temperature)
                actor = -(target * logp).sum(1).mean()
            else:
                actor = -torch.minimum(ratio * advantage, ratio.clamp(.8, 1.2) * advantage).mean()
                actor -= args.entropy * entropy
            critic, mse = env.critic(aux, final)
            optimizer.zero_grad(set_to_none=True)
            (actor + critic).backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            optimizer.step()
            epoch.append(torch.stack((actor, mse, entropy, kl)).detach())
        stats = average(torch.stack(epoch).mean(0))
        steps.append(stats)
        if stats[-1].item() > .03:
            break
    policy, mse, entropy, kl = torch.stack(steps).mean(0).tolist()
    return dict(policy_loss=policy, rmse=env.scale * mse**.5, entropy=entropy, kl=kl,
                epochs=len(steps), distill=int(teacher is not None))
