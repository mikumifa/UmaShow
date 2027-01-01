"""Distill the decisions of the six-expert MCTS teacher into one D256 Transformer."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional as F

from backward_mcts import EXPERTS, record
from goal_eval import environment, inputs, reference
from scale import score_loss
from train import legal_logits, play
from tree_scale import digest, load


def validate_shard(states, labels, candidates, careers, scores):
    n = len(states)
    if (not n or states.shape != (n, 2249) or labels.shape != (n,) or careers.shape != (n,)
            or candidates.shape != (n, 53) or candidates.dtype != np.bool_
            or labels.dtype.kind not in "iu" or careers.dtype.kind not in "iu"
            or not np.isfinite(states).all() or not np.isfinite(scores).all()
            or (scores <= 0).any() or (labels < 0).any() or (labels >= 53).any()
            or not np.array_equal(np.unique(careers), np.arange(len(scores)))):
        raise ValueError("Incomplete teacher shard or invalid career IDs")
    if (candidates & (states[:, 6:59] == 0)).any() or not candidates[np.arange(n), labels].all():
        raise ValueError("Teacher must choose a legal nominated action")


def dataset(paths, holdout, hashes, validation_seed, validation_games, train_only=()):
    """Keep a fixed career holdout as more teacher shards enter training."""
    if not paths or holdout < 1:
        raise ValueError("At least one original shard with a nonempty holdout is required")
    train, test, sources = [], [], []
    recipe = None
    seen = set()
    groups = [(path, holdout) for path in paths] + [(path, 0) for path in train_only]
    for path, reserve in groups:
        with np.load(path, allow_pickle=False) as z:
            seed, budget, depth = (int(z[k]) for k in ("seed", "budget", "depth"))
            if json.loads(str(z["weights"])) != hashes or recipe not in (None, (budget, depth)):
                raise ValueError("Inconsistent teacher weights or search settings")
            recipe = budget, depth
            x, y, proposals, ids = (z[k] for k in ("states", "labels", "candidates", "careers"))
            scores = z["metrics"][:, 0]
        validate_shard(x, y, proposals, ids, scores)
        block = range(seed, seed + len(scores))
        if (reserve >= len(scores) or not seen.isdisjoint(block)
                or (seed < validation_seed + validation_games and block.stop > validation_seed)):
            raise ValueError("Duplicate careers, overlapping validation, or invalid holdout size")
        seen.update(block)
        sources.append(dict(first=seed, games=len(scores), holdout=reserve, sha256=digest(path)))
        row = (x, y.astype(np.int64), (scores[ids].astype(np.float32) - 30000.) / 5000.,
               proposals.sum(1) > 1)
        if reserve:
            mask = ids >= len(scores) - reserve
            train.append(tuple(a[~mask] for a in row))
            test.append(tuple(a[mask] for a in row))
        else:
            train.append(row)

    def merge(parts):
        return tuple(torch.from_numpy(np.concatenate(arrays)) for arrays in zip(*parts))

    return merge(train), merge(test), dict(shards=sources, budget=recipe[0], depth=recipe[1], weights=hashes)


def objective(net, x, y, final):
    # The student will not have access to expert nominations at inference.
    # Train against the entire legal action space, including on agreement boards.
    logits, values, histogram = net.predict(x)
    policy = F.cross_entropy(legal_logits(x, logits), y)
    critic, _, _ = score_loss(values, histogram, final)
    return policy + critic


def epoch_indices(size, count, batch_size, device):
    """Match an expanded dataset's update count by reshuffling a smaller training split."""
    if size < 1 or count < size or batch_size < 1:
        raise ValueError("An epoch must visit the full training set at least once")
    order = torch.randperm(size, device=device)
    if count > size:
        repeats = [torch.randperm(size, device=device) for _ in range(math.ceil(count / size) - 1)]
        order = torch.cat([order, *repeats])[:count]
    return order.tensor_split(math.ceil(count / batch_size))


@torch.no_grad()
def agreement(net, dataset):
    x, y, _, conflict = dataset
    net.eval()
    picks = torch.cat([legal_logits(part, net.rollout_policy(part)).argmax(1)
                       for part in x.split(512)])
    hit = picks == y
    return dict(boards=len(x), conflicts=int(conflict.sum()), accuracy=float(hit.float().mean()),
                on_conflicts=float(hit[conflict].float().mean()) if conflict.any() else None,
                on_consensus=float(hit[~conflict].float().mean()) if (~conflict).any() else None)


@torch.no_grad()
def validate(env, pool, net, seed, count):
    net.eval()
    scores = []
    for first in range(0, count, 512):
        n = min(512, count - first)
        decks = pool.sample(seed + first, n)
        scores.append(play(env, net, n, seed + first, decks=decks)[:, 0])
    return np.concatenate(scores)


def run(args):
    torch.set_num_threads(2)
    torch.manual_seed(args.seed)
    paths = {name: args.inputs / "UmaShowMonteCarloUAF.onnx" if name == "UmaAi"
             else args.weights / (name + ".pt") for name in EXPERTS}
    hashes = {k: digest(path) for k, path in paths.items()}
    source = load(paths[args.start])
    teacher = load(paths["scratch"])["data"]
    data = dict(source["data"], matched_catalog=digest(args.catalog))
    if (data["width"] != 256 or data["matched_catalog"] != teacher["matched_catalog"]
            or data["hashes"] != teacher["hashes"] or data["swap_rate"] != teacher["swap_rate"]):
        raise ValueError("A compatible D256 initialization and matched catalog are required")
    env, pool = environment(args, data)
    train, test, metadata = dataset(args.shards, args.holdout, hashes, args.val_seed, args.val_games,
                                    args.train_only_shards)
    n_train = sum(s["games"] - s["holdout"] for s in metadata["shards"])
    if args.expect_games is not None and args.expect_games != n_train:
        raise ValueError(f"Expected {args.expect_games} training careers, found {n_train}")
    epoch_size = args.epoch_boards if args.epoch_boards is not None else len(train[0])
    if epoch_size < len(train[0]):
        raise ValueError("--epoch-boards cannot be smaller than the training set")
    train, test = [tuple(t.to(args.device) for t in batch) for batch in (train, test)]
    metadata.update(start=args.start, seed=args.seed, batch_size=args.batch_size, lr=args.lr,
                    epochs=args.epochs, epoch_boards=epoch_size, updates_per_epoch=math.ceil(epoch_size / args.batch_size),
                    val_seed=args.val_seed, val_games=args.val_games, simulator=digest(args.library))
    args.out.mkdir(exist_ok=False, parents=True)
    (args.out / "config.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    net = reference(source, args.device).requires_grad_(True)
    optimizer = torch.optim.AdamW(net.parameters(), lr=args.lr)
    x, y, final, conflict = train
    record(args.out, train_games=n_train, train_boards=len(x), train_conflicts=int(conflict.sum()),
           start=args.start, holdout_start=agreement(net, test))
    best = -math.inf
    for epoch in range(1, args.epochs + 1):
        net.train()
        total = torch.zeros((), device=args.device)
        for idx in epoch_indices(len(x), epoch_size, args.batch_size, args.device):
            optimizer.zero_grad(set_to_none=True)
            loss = objective(net, x[idx], y[idx], final[idx])
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1., error_if_nonfinite=True)
            optimizer.step()
            total += loss.detach() * len(idx)
        scores = validate(env, pool, net, args.val_seed, args.val_games)
        mean = float(scores.mean())
        record(args.out, epoch=epoch, loss=float(total / epoch_size), val_score=mean)
        # Keep the final checkpoint for equal-update comparisons, even when
        # validation selected a different epoch for standalone inference.
        if mean > best or epoch == args.epochs:
            checkpoint = dict(model=net.state_dict(), data=data, epoch=epoch, val_score=mean,
                              distillation=metadata)
            for name, save in (("best", mean > best), ("last", epoch == args.epochs)):
                if save:
                    tmp = args.out / (name + ".tmp")
                    torch.save(checkpoint, tmp)
                    tmp.replace(args.out / (name + ".pt"))
        if mean > best:
            best = mean
            np.save(args.out / "validation.npy", scores)
    ck = load(args.out / "best.pt")
    net.load_state_dict(ck["model"])
    net.eval()
    record(args.out, best_epoch=ck["epoch"], val_score=best, holdout_student=agreement(net, test))
    net.cpu().export(args.out / "best.onnx", test[0][:32].cpu())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    inputs(p)
    p.add_argument("--weights", type=Path, required=True)
    p.add_argument("--shards", type=Path, nargs="+", required=True)
    p.add_argument("--train-only-shards", type=Path, nargs="+", default=[],
                   help="Additional non-overlapping teacher shards used entirely for training")
    p.add_argument("--expect-games", type=int, help="Verify the number of complete training careers")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--start", choices=("distillPPO", "mean", "scratch"), default="distillPPO")
    p.add_argument("--holdout", type=int, default=16, help="Last N careers from each --shards file")
    p.add_argument("--val-seed", type=int, default=9070000000)
    p.add_argument("--val-games", type=int, default=3072)
    p.add_argument("--seed", type=int, default=7788)
    p.add_argument("--epochs", type=int, default=4)
    p.add_argument("--epoch-boards", type=int, help="Reshuffle training data to match a larger epoch size")
    p.add_argument("--batch-size", type=int, default=512)
    p.add_argument("--lr", type=float, default=1e-5)
    p.add_argument("--device", default="cuda")
    args = p.parse_args()
    if (min(args.epochs, args.batch_size, args.val_games, args.holdout) < 1
            or not 0 < args.lr <= 1 or not 0 <= args.val_seed < 2**40 - args.val_games):
        p.error("Invalid training parameters")
    run(args)


if __name__ == "__main__":
    main()
