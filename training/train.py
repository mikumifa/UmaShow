"""Full-parameter PPO, optional teacher phase, then independent PPO."""
import argparse
import hashlib
import importlib
import json
import os
import time
from pathlib import Path

import torch
import torch.distributed as dist
from torch.nn.parallel import DistributedDataParallel
from torch.utils.tensorboard import SummaryWriter

from ppo import average, rollout, update


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--adapter", default="uaf.adapter")
    adapter = importlib.import_module(p.parse_known_args()[0].adapter)
    adapter.arguments(p)
    p.add_argument("--out", type=Path, required=True)
    start = p.add_mutually_exclusive_group()
    start.add_argument("--transfer", type=Path, help="New experiment, compatible weights only")
    start.add_argument("--resume", type=Path, help="Continue latest.pt in the same output directory")
    p.add_argument("--teacher", type=Path, help="ONNX policy for optional distillation")
    p.add_argument("--pretrain", type=int, default=0, help="PPO updates before distillation")
    p.add_argument("--updates", type=int, default=4096, help="Independent PPO updates after distillation")
    p.add_argument("--patience", type=int, default=5)
    p.add_argument("--min-gain", type=float, default=25.)
    p.add_argument("--temperature", type=float, default=.12)
    p.add_argument("--games", type=int, default=128, help="Per process")
    p.add_argument("--chunks", type=int, default=8, help="Minibatches per epoch")
    p.add_argument("--eval-games", type=int, default=256, help="Per process")
    p.add_argument("--interval", type=int, default=32)
    p.add_argument("--seed", type=int, default=1000000)
    p.add_argument("--pretrain-lr", type=float, default=1e-4)
    p.add_argument("--distill-lr", type=float, default=5e-5)
    p.add_argument("--lr", type=float, default=1.5e-5)
    p.add_argument("--entropy", type=float, default=.004)
    p.add_argument("--device", choices=["cpu", "cuda"], default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--bf16", action=argparse.BooleanOptionalAction, default=None)
    args = p.parse_args()
    if min(args.updates, args.patience, args.games, args.chunks, args.eval_games, args.interval,
           args.temperature, args.pretrain_lr, args.distill_lr, args.lr) <= 0:
        p.error("Training lengths, batches, temperature and learning rates must be positive")
    if min(args.pretrain, args.min_gain, args.seed, args.entropy) < 0 or args.eval_games < 2:
        p.error("Invalid schedule or validation size")
    if args.pretrain and not args.teacher:
        p.error("--pretrain requires --teacher. Use --updates for PPO alone")
    return args, adapter


def plateau(state, score, gain, patience):
    """Track the actual best separately from cumulative improvement for patience."""
    if score > state["peak"]:
        state["peak"] = score
        state["peak_step"] = state["step"]
    if score > state["anchor"] + gain:
        state["anchor"], state["stale"] = score, 0
    else:
        state["stale"] += 1
    return state["stale"] >= patience


def save(path, data):
    tmp = path.with_suffix(".tmp")
    torch.save(data, tmp)
    tmp.replace(path)


def main():
    args, adapter = arguments()
    rank = int(os.environ.get("RANK", 0))
    world = int(os.environ.get("WORLD_SIZE", 1))
    cuda = args.device == "cuda"
    local = int(os.environ.get("LOCAL_RANK", 0))
    device = torch.device("cuda", local) if cuda else torch.device("cpu")
    if cuda:
        torch.cuda.set_device(device)
    if args.bf16 is None:
        args.bf16 = cuda and torch.cuda.is_bf16_supported()
    if world > 1:
        dist.init_process_group("nccl" if cuda else "gloo")
    torch.manual_seed(args.seed)
    env = adapter.Environment(args)
    model = adapter.Network(args).to(device)
    out = args.out
    files = env.files + ([args.teacher] if args.teacher else [])
    config = {k: v for k, v in vars(args).items() if k not in ("out", "updates", "resume", "transfer")
              and not isinstance(v, Path)}
    config.update(world=world, hashes={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in files})
    state = dict(step=0, phase="pretrain" if args.pretrain else ("distill" if args.teacher else "ppo"),
                 phase_step=0, best=-float("inf"), peak=-float("inf"), anchor=-float("inf"),
                 peak_step=0, stale=0)
    if args.resume:
        if args.resume.resolve() != (out / "latest.pt").resolve():
            raise ValueError("Resume the current latest.pt in its own --out, or use --transfer")
        ck = torch.load(args.resume, weights_only=True, map_location="cpu")
        if config != ck["config"]:
            raise ValueError("Changed environment or training configuration. Use --transfer for a new run")
        state = ck["state"]
        model.net.load_state_dict(ck["model"])
    elif args.transfer:
        model.transfer(torch.load(args.transfer, weights_only=True, map_location="cpu")["model"])
    if not rank:
        out.mkdir(parents=True, exist_ok=bool(args.resume))
        if not args.resume:
            (out / "config.json").write_text(json.dumps({**vars(args), **config}, default=str, indent=2),
                                             encoding="utf-8")
        writer = SummaryWriter(str(out / "tensorboard"), flush_secs=5)
    train_model = model
    if world > 1:
        train_model = DistributedDataParallel(model, device_ids=[local] if cuda else None, static_graph=True)

    def log(group, **values):
        if rank:
            return
        record = dict(group=group, step=state["step"], **values)
        row = json.dumps(record, allow_nan=False)
        print(row, flush=True)
        with (out / "progress.jsonl").open("a", encoding="utf-8") as f:
            print(row, file=f)
        for tag, value in values.items():
            writer.add_scalar(f"{group}/{tag}", value, state["step"])

    def optimizer_for(phase):
        lr = {"pretrain": args.pretrain_lr, "distill": args.distill_lr, "ppo": args.lr}[phase]
        return torch.optim.Adam(model.parameters_for(args, lr), lr=lr, fused=cuda)

    optimizer = optimizer_for(state["phase"])
    if args.resume:
        optimizer.load_state_dict(ck["optimizer"])
        del ck
    reference = adapter.Teacher(args.teacher) if args.teacher else None
    probe = torch.as_tensor(env.reset(8, args.seed), device=device)
    while state["phase"] != "ppo" or state["phase_step"] < args.updates:
        t = time.monotonic()
        phase = state["phase"]
        teacher = reference if phase == "distill" else None
        state["step"] += 1
        state["phase_step"] += 1
        step, pos = state["step"], state["phase_step"]
        seed = args.seed + ((step - 1) * world + rank) * args.games
        if seed + args.games > args.seed + 2**40:
            raise ValueError("Training seeds overlap evaluation")
        torch.manual_seed(seed)
        scores, batch = rollout(env, model.eval(), args.games, seed, device, True, args.bf16)
        stats = update(env, train_model.train(), optimizer, batch, teacher, args)
        log("train", score=average(scores.mean()).item(), seconds=time.monotonic()-t,
            lr=optimizer.param_groups[0]["lr"], phase={"pretrain": 0, "distill": 1, "ppo": 2}[phase], **stats)
        del batch
        end_pre = phase == "pretrain" and pos == args.pretrain
        end_ppo = phase == "ppo" and pos == args.updates
        if not (pos % args.interval == 0 or end_pre or end_ppo):
            continue
        model.eval()
        for group, offset in [("fixed", 2**40), ("fresh", 2**41 + step * world * args.eval_games)]:
            first = args.seed + offset + rank * args.eval_games
            result = rollout(env, model, args.eval_games, first, device)
            score = average(result.mean()).item()
            values = dict(score=score)
            if reference:
                ref = rollout(env, lambda x: (reference(x),), args.eval_games, first, device)
                diff = result - ref
                delta, square = average(torch.stack((diff.mean(), diff.square().mean()))).tolist()
                values.update(vs_teacher=delta, teacher=score-delta,
                              half95=1.96*(max(0., square-delta**2)/(world*args.eval_games-1))**.5)
            log(group, **values)
            if group == "fixed":
                fixed = score
        snapshot = dict(model=model.net.state_dict(), step=step, config=config, phase=phase)
        if fixed > state["best"]:
            state["best"] = fixed
            if not rank:
                model.net.export(out / "candidate.onnx", probe)
                (out / "candidate.onnx").replace(out / "best.onnx")
                save(out / "best.pt", snapshot)
        if end_pre:
            if not rank:
                save(out / "pretrained.pt", snapshot)
            state.update(phase="distill", phase_step=0)
        if phase == "distill":
            stop = plateau(state, fixed, args.min_gain, args.patience)
            log("distill", stale=state["stale"], best=state["peak"])
            if not rank and state["peak_step"] == step:
                save(out / "distilled.pt", snapshot)
            if stop:
                if world > 1:
                    dist.barrier()
                best = torch.load(out / "distilled.pt", map_location="cpu", weights_only=True)
                model.net.load_state_dict(best["model"])
                state.update(phase="ppo", phase_step=0)
        if phase != state["phase"]:
            optimizer = optimizer_for(state["phase"])
        if not rank:
            save(out / "latest.pt", dict(config=config, state=state, model=model.net.state_dict(),
                                         optimizer=optimizer.state_dict()))
            writer.flush()
    if not rank:
        writer.close()
    if world > 1:
        dist.destroy_process_group()


if __name__ == "__main__":
    main()
