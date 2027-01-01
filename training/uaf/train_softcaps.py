"""Short policy distillation on new boards, followed by unanchored PPO."""
import argparse
import hashlib
import json
import os
import time
from pathlib import Path

import numpy as np
import torch
import torch.distributed as dist
import torch.nn.functional as F
from torch.nn.parallel import DistributedDataParallel
from torch.utils.tensorboard import SummaryWriter

from env import ROOT
from model import UafBoard
from softcaps import Calibrated, Student, WIDTH
from train import legal_logits, play
from tree import Tree


class Teacher(UafBoard):
    def forward(self, x):
        return super().forward(x[:, :2249])


class Blind(torch.nn.Module):
    """Same student and same simulator reward, but hide user preferences."""
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, x):
        x = x.clone()
        caps = x[:, 2249:2279].reshape(-1, 5, 6)
        caps[:, :, [0, 1, 3, 5]] = 0.
        caps[:, :, 4] = 1.
        return self.model(x)


class TrainHeads(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, x):
        return self.model.conditioned(x)


def optimize(model, optimizer, batch, discounts, teacher, temperature, chunks):
    xs = batch[0]
    losses = []
    for _ in range(2):
        epoch = []
        for idx in torch.randperm(len(xs), device=xs.device).chunk(chunks):
            x, action, lp, advantage, reward = (v[idx] for v in batch)
            y, predicted = model(x)
            policy = (legal_logits(x, y) / temperature).log_softmax(1)
            ratio_log = policy.gather(1, action).flatten() - lp
            ratio = ratio_log.exp()
            entropy = -(policy.exp() * policy).sum(1).mean()
            kl = (ratio - 1 - ratio_log).mean()
            if teacher is not None:
                # Distill a sharpened distribution over legal actions on
                # student trajectories. These samples are never reused by PPO.
                with torch.no_grad():
                    target = (legal_logits(x, teacher(x[:, :2249])) / .15).softmax(1)
                actor = -(target * policy).sum(1).mean()
            else:
                actor = -torch.minimum(ratio * advantage, ratio.clamp(.8, 1.2) * advantage).mean()
                actor = actor - .004 * entropy
            err = .15 * y[:, 53] - reward
            loss_value = F.smooth_l1_loss(err, torch.zeros_like(err))
            loss_caps = F.smooth_l1_loss(predicted, discounts[idx], reduction="none").sum(1).mean()
            sigma = y[:, 54] * .075
            spread = F.smooth_l1_loss(sigma.clamp_min(0).square(), err.detach().square()) + F.relu(-sigma).mean()
            diff = reward - .15 * y[:, 55]
            upper = torch.maximum(.84 * diff, -.16 * diff).mean()
            loss = actor + .35 * loss_value + loss_caps + .06 * spread + .04 * upper
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            optimizer.step()
            epoch.append(torch.stack((kl, entropy, err.square().mean(), loss_caps, actor)).detach())
        stats = torch.stack(epoch).mean(0)
        if dist.is_initialized():
            dist.all_reduce(stats, op=dist.ReduceOp.AVG)
        losses.append(stats)
        if teacher is None and stats[0].item() > .03:
            break
    kl, entropy, mse, cap_loss, actor = torch.stack(losses).mean(0).tolist()
    return dict(kl=kl, entropy=entropy, rmse=2000 * mse ** .5, cap_loss=cap_loss,
                policy_loss=actor, epochs=len(losses))


def gather(rows, world):
    if world == 1:
        return rows
    x = torch.as_tensor(rows, device='cuda', dtype=torch.float64).contiguous()
    out = torch.empty((len(x) * world, x.shape[1]), device='cuda', dtype=x.dtype)
    dist.all_gather_into_tensor(out, x)
    return out.cpu().numpy()


@torch.no_grad()
def validate(env, student, teacher, n, first, rank, world, mode='mixed'):
    seed = first + rank * n
    decks = env.sample(n, seed, mode)
    ref = play(env, teacher, n, seed, decks=decks)
    got = play(env, student, n, seed, decks=decks)
    rows = gather(np.column_stack((ref[:, 0], got[:, 0], got[:, 3],
                                  env.discounts().sum(1), got[:, 2])), world)
    diff = rows[:, 1] - rows[:, 0]
    result = dict(score=rows[:, 1].mean(), teacher=rows[:, 0].mean(), vs_v1=diff.mean(),
                half95=1.96 * diff.std(ddof=1) / len(diff)**.5, rmse=rows[:, 2].mean()**.5,
                raw_score=(rows[:, 1] + rows[:, 3]).mean(), skill_pt=rows[:, 4].mean())
    if mode == 'typical':
        blind = play(env, Blind(student), n, seed, decks=decks)
        paired = gather(got[:, :1] - blind[:, :1], world)
        result.update(vs_blind=paired.mean(), blind_half95=1.96 * paired.std(ddof=1) / len(paired)**.5)
    return result


def main():
    parser = argparse.ArgumentParser()
    for k in ('inputs', 'forecasts', 'library', 'teacher', 'out'):
        parser.add_argument('--' + k, type=Path, required=True)
    parser.add_argument('--updates', type=int, default=1024)
    parser.add_argument('--distill', type=int, default=16)
    parser.add_argument('--games', type=int, default=128, help='Per GPU')
    parser.add_argument('--eval-games', type=int, default=256, help='Per GPU')
    parser.add_argument('--interval', type=int, default=64)
    parser.add_argument('--seed', type=int, default=9000000000)
    parser.add_argument('--resume', type=Path)
    parser.add_argument('--transfer', type=Path, help='Start a new PPO stage from a calibrated V3 checkpoint')
    args = parser.parse_args()
    if args.transfer and (args.distill or args.resume):
        parser.error('Transfer requires --distill 0 and starts a new run')
    rank = int(os.environ.get('LOCAL_RANK', '0'))
    world = int(os.environ.get('WORLD_SIZE', '1'))
    if min(args.games, args.eval_games, args.interval, args.updates) < 2 or not 0 <= args.distill < args.updates:
        parser.error("Invalid training schedule")
    torch.cuda.set_device(rank)
    if world > 1:
        dist.init_process_group('nccl', device_id=torch.device('cuda', rank))
    torch.manual_seed(args.seed)
    torch.backends.cuda.matmul.allow_tf32 = False
    env = Calibrated(args.library, args.inputs, args.forecasts)
    source = args.inputs / 'UmaShowMonteCarloUAF.onnx'
    state = torch.load(args.teacher, map_location='cpu', weights_only=True)['model']
    teacher = Teacher(source)
    teacher.load_state_dict(state)
    teacher.requires_grad_(False).cuda().eval()
    student = Student(source, state).cuda()
    assert all(p.requires_grad for p in student.parameters())
    params = dict(student.named_parameters())
    old = [p for k, p in params.items() if k in state and not k.startswith('weights.')]
    new = [p for k, p in params.items() if k not in state]
    optimizer = torch.optim.Adam([dict(params=student.weights.parameters(), lr=3e-6),
                                  dict(params=old, lr=7e-5), dict(params=new, lr=8e-4)], fused=True)
    wrapper = TrainHeads(student)
    if world > 1:
        wrapper = DistributedDataParallel(wrapper, device_ids=[rank], static_graph=True)
    out = args.out
    hashes = {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in
              [args.library, args.forecasts, args.teacher, *args.inputs.glob('*.*'),
               ROOT / 'training/uaf/decks.json', ROOT / 'assets/data/auto_research_catalog.json']}
    config = dict(width=WIDTH, targets='stamina-guts', world=world, hashes=hashes, games=args.games, seed=args.seed,
                  distill=args.distill, parameters=sum(p.numel() for p in student.parameters()))
    start, best = 0, -float('inf')
    if args.transfer:
        ck = torch.load(args.transfer, map_location='cpu', weights_only=True)
        if any(ck['config']['hashes'].get(k) != v for k, v in hashes.items() if k != args.library.name):
            raise ValueError("Mismatched training inputs")
        student.load_state_dict(ck['model'])
        optimizer.load_state_dict(ck['optimizer'])
        config.update(source_step=ck['step'], source_hash=hashlib.sha256(args.transfer.read_bytes()).hexdigest())
    if args.resume:
        ck = torch.load(args.resume, map_location='cpu', weights_only=True)
        for key in ('source_step', 'source_hash'):
            if key in ck['config']:
                config[key] = ck['config'][key]
        if config != ck['config']:
            raise ValueError("Cannot change environment, seed, batch or teacher on resume")
        student.load_state_dict(ck['model'])
        optimizer.load_state_dict(ck['optimizer'])
        start = ck['step']
    if not rank:
        out.mkdir(parents=True, exist_ok=False)
        (out / 'config.json').write_text(json.dumps(dict(vars(args), **config), default=str, indent=2),
                                         encoding='utf-8')
        writer = SummaryWriter(str(out / 'tensorboard'), flush_secs=5)
    env.reset(12, args.seed, decks=env.sample(12, args.seed))
    probe = torch.from_numpy(env.observe()).cuda()
    student.eval()
    if not start and not args.transfer:
        with torch.no_grad():
            torch.testing.assert_close(student(probe)[:, :53], teacher(probe[:, :2249])[:, :53])
    if not rank:
        print(json.dumps(config), flush=True)
        stats, _ = Tree(env, student).run(np.arange(12), budget=64, candidates=4, depth=3)
        assert (probe[torch.arange(12), 6 + torch.tensor(stats[:, 0]).long()] > 0).all()
    def log(group, step, values):
        if rank:
            return
        row = json.dumps(dict(group=group, step=step, **values), allow_nan=False)
        print(row, flush=True)
        with (out / 'progress.jsonl').open('a', encoding='utf8') as f:
            print(row, file=f)
        for key, v in values.items():
            writer.add_scalar(group + '/' + key, v, step)

    for step in range(start + 1, args.updates + 1):
        t = time.monotonic()
        first = args.seed + ((step - 1) * world + rank) * args.games
        torch.cuda.manual_seed(first)
        decks = env.sample(args.games, first)
        metrics, batch = play(env, student.eval(), args.games, first, .21, decks=decks)
        discounts = torch.from_numpy(env.discounts()).cuda() / 2000.
        # play() flattens time-major live rows. Replay the episode index mask
        # recorded during observation, not a fixed career length.
        labels = discounts[torch.as_tensor(np.concatenate(env.live), device='cuda')]
        assert len(labels) == len(batch[0])
        warm = step <= args.distill
        optimizer.param_groups[-1]['lr'] = 1.5e-3 if warm else 4e-4
        stats = optimize(wrapper.train(), optimizer, batch, labels, teacher if warm else None,
                         .21, max(1, args.games // 16))
        all_scores = gather(np.column_stack((metrics[:, 0], env.discounts().sum(1), metrics[:, 2])), world)
        stats.update(score=all_scores[:, 0].mean(), raw_score=all_scores[:, :2].sum(1).mean(),
                     skill_pt=all_scores[:, 2].mean(), seconds=time.monotonic()-t, distill=int(warm))
        log('train', step, stats)
        validate_now = step in (args.distill, args.updates) or step % args.interval == 0
        if not rank and (step % 16 == 0 or validate_now):
            torch.save(dict(model=student.state_dict(), optimizer=optimizer.state_dict(), config=config,
                            step=step), out / 'latest.tmp')
            (out / 'latest.tmp').replace(out / 'latest.pt')
            if step % 256 == 0 or step == args.distill:
                os.link(out / 'latest.pt', out / f'update-{step}.pt')
        if not validate_now:
            continue
        student.eval()
        fixed = validate(env, student, teacher, args.eval_games, 11000000000, rank, world)
        log('fixed', step, fixed)
        fresh = validate(env, student, teacher, args.eval_games, 12000000000 + step*world*args.eval_games,
                         rank, world)
        log('fresh', step, fresh)
        for mode in ('off', 'typical'):
            log(mode, step, validate(env, student, teacher, args.eval_games,
                                     13000000000 + step*world*args.eval_games, rank, world, mode))
        if not rank:
            if fixed['score'] > best:
                student.export(out / 'candidate.onnx', probe)
                (out / 'candidate.onnx').replace(out / 'best.onnx')
                os.link(out / 'latest.pt', out / 'candidate.pt')
                (out / 'candidate.pt').replace(out / 'best.pt')
                best = fixed['score']
            writer.flush()
    if not rank:
        writer.close()
    if world > 1:
        dist.destroy_process_group()


if __name__ == '__main__':
    main()
