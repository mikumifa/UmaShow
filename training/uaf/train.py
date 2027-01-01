"""Synchronous PPO on complete UAF careers. Run from the repository root."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from env import Careers, ROOT
from model import UafBoard, UafModel


def legal_logits(x, output):
    # Including masking in the behavior distribution is essential for PPO.
    return output[:, :53].masked_fill(x[:, 6:59] == 0, -1e9)


def raw_advantages(values, valid, final, gae_lambda=.95, continuation=None):
    """Undiscounted GAE. Invalid rows are terminal padding, never decisions."""
    if not 0. <= gae_lambda <= 1.:
        raise ValueError("GAE lambda must be in [0, 1]")
    advantage = torch.zeros_like(values)
    following = final
    running = torch.zeros_like(final)
    for t in reversed(range(len(values))):
        running = (following - values[t] + gae_lambda * running) * valid[t]
        advantage[t] = running
        if continuation is not None:
            # At a fork V_branch averages over the current action. Only the
            # *preceding* decisions may use it in place of a sampled suffix.
            turns, estimates, mix = continuation
            running = torch.where(turns == t, running.lerp(estimates - values[t], mix), running)
        following = torch.where(valid[t], values[t], final)
    return advantage


def advantages(values, valid, final, gae_lambda=.95):
    a = raw_advantages(values, valid, final, gae_lambda)[valid]
    return (a - a.mean()) / a.std(unbiased=False).clamp_min(1e-5)


@torch.no_grad()
def play(env, model, count, seed, temperature=None, *, center=38000, scale=2000, bf16=False,
         gae_lambda=.95, branches=None, eval_generator=None, decks=None, payoff=None):
    if temperature and eval_generator is not None:
        raise ValueError("The evaluation generator cannot be used during training")
    if branches is not None and temperature != 1.:
        raise ValueError("Paired rollouts use the untempered behavior policy")
    if decks is None:
        env.reset(count, seed)
    else:
        env.reset(count, seed, decks=decks)
    device = next(model.parameters()).device
    trajectory = []
    errors = []
    for turn in range(78):
        x = torch.from_numpy(env.observe()).to(device)
        with torch.autocast(device.type, dtype=torch.bfloat16, enabled=bf16):
            output = model(x)
        logits = legal_logits(x, output)
        if temperature:
            logp = (logits / temperature).log_softmax(1)
            if branches is not None:
                branches.capture(turn, x, logp)
            action = torch.multinomial(logp.exp(), 1)
            value = (output[:, 53] * 300 + (38000 - center)) / scale
            if payoff is not None:
                value = payoff.baseline(output) / scale
            trajectory.append((x, action, logp.gather(1, action).squeeze(1), value))
        else:
            action = (logits.argmax(1) if eval_generator is None else
                      torch.multinomial(logits.softmax(1), 1, generator=eval_generator).flatten())
            errors.append((x[:, 6:59].any(1), output[:, 53] * 300 + 38000))
        metrics = env.step(action.flatten().int().cpu().numpy())
        if (metrics[:, 0] > 0).all():
            break
    else:
        raise RuntimeError("Career failed to finish")
    if not temperature:
        active, predicted = (torch.stack(col) for col in zip(*errors))
        score = torch.as_tensor(metrics[:, 0], device=device)
        mse = ((predicted - score).square() * active).sum(0) / active.sum(0)
        return np.column_stack((metrics, mse.cpu().numpy()))

    states, actions, old_logp, values = (torch.stack(col) for col in zip(*trajectory))
    valid = states[:, :, 6:59].any(2)
    score = torch.as_tensor(metrics[:, 0], device=device, dtype=torch.float32)
    final = (score - center) / scale
    continuation = branches.finish(count, center, scale) if branches is not None else None
    if payoff is not None and continuation is not None:
        raise ValueError("Cannot combine a transformed payoff with raw branch values")
    if continuation is not None:
        raw = raw_advantages(values, valid, final, gae_lambda, continuation)[valid]
        branches.adv_scale = raw.std(unbiased=False).clamp_min(1e-5)
        adv = (raw - raw.mean()) / branches.adv_scale
        turns, estimates, mix = continuation
        prefix = torch.arange(len(valid), device=device)[:, None] <= turns
        mean_target = torch.where(prefix, final.lerp(estimates, mix), final)
        branches.stats["prefix_fraction"] = (prefix & valid).sum().item() / len(raw)
        return metrics, (states[valid], actions[valid], old_logp[valid], adv,
                         final.expand_as(values)[valid], mean_target[valid])
    # The simulator already awarded all meet bonuses. Wins are diagnostics only.
    return metrics, (
        states[valid], actions[valid], old_logp[valid],
        advantages(values, valid, final if payoff is None else payoff.terminal(score) / scale, gae_lambda),
        final.expand_as(values)[valid],
    )


def update(model, optimizer, batch, args):
    states = batch[0]
    for _ in range(2):
        stats = []
        for idx in torch.randperm(len(states), device=states.device).split(args.batch_size):
            x, action, old_logp, advantage, final = (t[idx] for t in batch)
            output, base = model.predict(x)
            logp = (legal_logits(x, output) / args.temperature).log_softmax(1)
            # A colder rollout distribution is closer to greedy deployment.
            # Anchor the update to the frozen policy to protect rare decisions.
            anchor = 0.
            if args.anchor:
                teacher = (legal_logits(x, base) / args.temperature).log_softmax(1)
                anchor = (teacher.exp() * (teacher - logp)).sum(1).mean()
            log_ratio = logp.gather(1, action).squeeze(1) - old_logp
            ratio = log_ratio.exp()
            policy = -torch.minimum(ratio * advantage, ratio.clamp(0.8, 1.2) * advantage).mean()
            entropy = -(logp * logp.exp()).sum(1).mean()
            # Runtime uses mean and standard deviation to reconstruct the score
            # distribution. Fit the second moment with the mean detached.
            error = output[:, 53] * 0.15 - final
            sigma = output[:, 54] * 0.075
            spread = F.mse_loss(sigma.clamp_min(0).square(), error.detach().square())
            spread = spread + F.relu(-sigma).mean()
            optimistic = final - output[:, 55] * 0.15
            upper = torch.maximum(0.84 * optimistic, -0.16 * optimistic).mean()
            loss = (policy + args.anchor * anchor - args.entropy * entropy + 0.5 * error.square().mean()
                    + 0.1 * spread + 0.05 * upper)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1, error_if_nonfinite=True)
            optimizer.step()
            stats.append(torch.stack([
                (ratio - 1 - log_ratio).mean(), entropy, error.square().mean(),
            ]).detach())
        kl, entropy, mse = torch.stack(stats).mean(0).tolist()
        if kl > 0.03:
            break
    return dict(kl=kl, entropy=entropy, score_rmse=2000 * mse ** 0.5)


def evaluate(env, net, count, seed):
    return np.concatenate([
        play(env, net, min(512, count - i), seed + i)
        for i in range(0, count, 512)
    ])


def compare_scores(score, baseline, label):
    delta = score.astype(np.float64) - baseline
    mean = delta.mean()
    ci = 1.96 * delta.std(ddof=1) / np.sqrt(len(delta))
    return {label: baseline.mean(), f"vs_{label}": mean,
            f"vs_{label}_low95": mean - ci, f"vs_{label}_high95": mean + ci,
            f"vs_{label}_half95": ci}


def paired(env, before, model, count, seed, path):
    after = evaluate(env, model, count, seed)
    delta = after[:, 0] - before[:, 0]
    seeds = np.arange(count, dtype=np.uint64) + np.uint64(seed)
    deck_count = len(env.pool.templates)
    deck_ids = seeds % deck_count
    lineups = [env.pool.draw(int(seed)) for seed in seeds]
    np.savez(path, seeds=seeds, baseline=before, candidate=after, deck_ids=deck_ids,
             uma=[d["uma"] for d in lineups], cards=[d["cards"] for d in lineups])
    return dict(
        games=count, first_seed=seed,
        baseline=before[:, 0].mean(), candidate=after[:, 0].mean(),
        delta=delta.mean(), ci95_half_width=1.96 * delta.std(ddof=1) / np.sqrt(count),
        perfect_before=(before[:, 1] == 75).mean(), perfect_after=(after[:, 1] == 75).mean(),
        wins_before=before[:, 1].mean(), wins_after=after[:, 1].mean(),
        rmse_before=np.sqrt(before[:, 3].mean()), rmse_after=np.sqrt(after[:, 3].mean()),
        delta_by_deck=[
            delta[deck_ids == i].mean() if i in deck_ids else None for i in range(deck_count)
        ],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path, help="Directory with pinned database, calendar, planner and model")
    parser.add_argument("--library", type=Path, default=ROOT / "tmp/uaf-build/libuaf_env.so")
    parser.add_argument("--decks", type=Path, default=Path(__file__).with_name("decks.json"))
    parser.add_argument("--swap-rate", type=float, default=0.35)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--updates", type=int, default=32)
    parser.add_argument("--games", type=int, default=256)
    parser.add_argument("--batch-size", type=int, default=2048)
    parser.add_argument("--eval-games", type=int, default=2048)
    parser.add_argument("--seed", type=int, default=12000)
    parser.add_argument("--eval-seed", type=int, default=1000000000)
    parser.add_argument("--lr", type=float, default=1.5e-4)
    parser.add_argument("--trunk-lr", type=float, default=0, help="0 freezes the original UmaAi layers")
    parser.add_argument("--entropy", type=float, default=0.005)
    parser.add_argument("--snapshot-every", type=int, default=0)
    parser.add_argument("--gpu-fraction", type=float, default=0.1)
    parser.add_argument("--temperature", type=float, default=0.21)
    parser.add_argument("--anchor", type=float, default=0.08)
    parser.add_argument("--resume", type=Path)
    args = parser.parse_args()
    if args.trunk_lr and args.anchor:
        parser.error("For end-to-end exploration use --anchor 0")
    if args.trunk_lr < 0 or args.entropy < 0 or args.snapshot_every < 0:
        parser.error("Invalid optimizer or snapshot settings")
    if not 0 < args.temperature <= 5 or not 0 <= args.anchor <= 10:
        parser.error("Invalid rollout temperature or anchor coefficient")
    if min(args.games, args.batch_size, args.eval_games - 1) < 1 or args.updates < 0:
        parser.error("Invalid training or evaluation count")
    if not 0 <= args.seed < args.eval_seed or args.eval_seed + args.eval_games >= 2**64:
        parser.error("Invalid seed range")
    torch.manual_seed(args.seed)
    torch.set_num_threads(2)
    torch.cuda.set_per_process_memory_fraction(args.gpu_fraction)
    env = Careers(args.library, args.decks, args.inputs, args.swap_rate)
    source = (args.inputs or ROOT / "assets/native") / "UmaShowMonteCarloUAF.onnx"
    fingerprint = hashlib.sha256(source.read_bytes() + env.database.read_bytes()).hexdigest()
    baseline = UafModel(source).cuda().eval()
    model = UafBoard(source).cuda()
    groups = [dict(params=[p for p in model.parameters() if p.requires_grad], lr=args.lr)]
    if args.trunk_lr:
        model.weights.requires_grad_(True)
        groups.append(dict(params=list(model.weights.parameters()), lr=args.trunk_lr))
    optimizer = torch.optim.Adam(groups, eps=1e-5)
    env.reset(32, args.seed)
    probe = torch.from_numpy(env.observe()).cuda()
    baseline.verify(source.read_bytes(), probe[:, :1121])
    torch.testing.assert_close(model(probe), baseline(probe))
    first = args.seed
    if args.resume:
        saved = torch.load(args.resume, map_location="cpu", weights_only=True)
        if saved["fingerprint"] != fingerprint:
            raise ValueError("Baseline model or database changed since checkpoint")
        model.load_state_dict(saved["model"])
        if args.updates:
            optimizer.load_state_dict(saved["optimizer"])
            torch.cuda.set_rng_state(saved["rng"])
        first = saved["next_seed"]
    if first + args.updates * args.games > args.eval_seed:
        parser.error("Training and evaluation seeds must not overlap")
    args.out.mkdir(parents=True, exist_ok=False)
    config = dict(vars(args), fingerprint=fingerprint, first_seed=first)
    (args.out / "config.json").write_text(json.dumps(config, default=str, indent=2))
    (args.out / "decks.json").write_bytes(args.decks.read_bytes())
    for i in range(args.updates):
        metrics, batch = play(env, model, args.games, first, args.temperature)
        first += args.games
        stats = update(model, optimizer, batch, args)
        print(json.dumps(dict(update=i + 1, steps=len(batch[0]), score=metrics[:, 0].mean(),
                              perfect=(metrics[:, 1] == 75).mean(), **stats)), flush=True)
        snapshot = args.snapshot_every and (i + 1) % args.snapshot_every == 0
        if (i + 1) % 8 == 0 or i + 1 == args.updates or snapshot:
            torch.save(dict(model=model.state_dict(), optimizer=optimizer.state_dict(), fingerprint=fingerprint,
                            rng=torch.cuda.get_rng_state(), next_seed=first), args.out / "latest.tmp")
            (args.out / "latest.tmp").replace(args.out / "latest.pt")
            if snapshot:
                (args.out / f"update-{i+1}.pt").hardlink_to(args.out / "latest.pt")
    model.eval()
    model.export(args.out / "candidate.onnx", probe)
    before = evaluate(env, baseline, args.eval_games, args.eval_seed)
    report = paired(env, before, model, args.eval_games, args.eval_seed, args.out / "pairs.npz")
    (args.out / "metrics.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
