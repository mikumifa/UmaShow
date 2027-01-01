"""Offline, banded backward fitting with proposal-restricted PUCT at every depth."""
import argparse
import copy
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch.nn import functional as F

from goal_eval import environment, inputs, reference
from model import UafBoard, UafModel
from train import legal_logits, play
from tree import Tree
from tree_scale import digest, load


EXPERTS = ("frozen256", "frozen128", "UmaAi", "distillPPO", "mean", "scratch")
EXCLUDED = -1e9


def bands(text):
    ends = tuple(map(int, text.split(",")))
    if not ends or ends[0] < 1 or ends[-1] != 78 or tuple(sorted(set(ends))) != ends:
        raise ValueError("Band ends must increase strictly through 78")
    return ends


def decisions_left(states):
    """V2 career[10] counts future free turns divided by 78. Include today."""
    return np.rint(states[:, 2227] * 78).astype(np.int32) + 1


def proposals(models, x):
    allowed = torch.zeros((len(x), 53), dtype=torch.bool, device=x.device)
    first = None
    for model in models:
        logits = model.rollout_policy(x) if hasattr(model, "rollout_policy") else model(x)
        pick = legal_logits(x, logits).argmax(1, keepdim=True)
        allowed.scatter_(1, pick, True)
        if first is None:
            first = logits
    return allowed, first


def restrict(y, allowed):
    return torch.cat((y[:, :53].masked_fill(~allowed, EXCLUDED), y[:, 53:56]), 1)


class BackwardTree(Tree):
    """One frozen ensemble for nominations. Each fitted band supplies a prior and V."""

    def __init__(self, env, models, ends, graphs=False):
        super().__init__(env, *models)
        self.ends = ends
        self.fitted = {}
        self.hits = np.zeros(len(ends), dtype=np.int64)
        self.graphs = {} if graphs and self.device.type == "cuda" else None

    def forward(self, x, head=None):
        """Replay only frozen inference. Each replaced head invalidates its own graphs."""
        def run(batch):
            return proposals(self.models, batch) if head is None else (head(batch),)

        if self.graphs is None:
            return run(x)
        n = len(x)
        size = next(k for k in (32, 128, 512) if n <= k)
        key = head, size
        if key not in self.graphs:
            buf = x[:1].expand(size, -1).clone()
            stream = torch.cuda.Stream(device=self.device)
            stream.wait_stream(torch.cuda.current_stream(self.device))
            with torch.cuda.stream(stream):
                for _ in range(3):
                    run(buf)
                graph = torch.cuda.CUDAGraph()
                with torch.cuda.graph(graph, stream=stream):
                    outputs = run(buf)
            torch.cuda.current_stream(self.device).wait_stream(stream)
            self.graphs[key] = graph, buf, outputs
        graph, buf, outputs = self.graphs[key]
        buf[:n].copy_(x)
        graph.replay()
        return tuple(y[:n].clone() for y in outputs)

    def install(self, band, model):
        previous = self.fitted.get(band)
        if previous is not None and self.graphs is not None:
            for key in [k for k in self.graphs if k[0] is previous]:
                del self.graphs[key]
        self.fitted[band] = model.eval().requires_grad_(False)

    def guide(self, band):
        # Warm-start the next, earlier band even when depth is too short to
        # reach its fitted successor. Never update a previously fitted head in place.
        return max((i for i in self.fitted if i <= band), default=None)

    def band(self, states):
        return np.searchsorted(self.ends, decisions_left(states))

    @torch.no_grad()
    def predict(self, src, dst):
        for offset in range(0, len(src), 512):
            states = src[offset:offset + 512]
            x = torch.from_numpy(states).to(self.device)
            allowed, y = self.forward(x)
            index = self.band(states)
            sources = {i: self.guide(i) for i in np.unique(index)}
            for source in set(sources.values()):
                if source is not None:
                    bands = [i for i, value in sources.items() if value == source]
                    rows = np.flatnonzero(np.isin(index, bands))
                    self.hits[source] += len(rows)
                    if len(rows) == len(x):
                        y = self.forward(x, self.fitted[source])[0]
                    else:
                        idx = torch.from_numpy(rows).to(self.device)
                        y[idx] = self.forward(x[idx], self.fitted[source])[0]
            dst[offset:offset + len(x)] = restrict(y, allowed).cpu().numpy()

    def search(self, indices, seeds, budget, depth, expected):
        self.hits.fill(0)
        stats, scores = self.search_captured(indices, seeds, budget, depth)
        visits = scores[:, :, 0]
        if not np.isfinite(scores).all() or not np.array_equal(visits.sum(1), stats[:, 1]):
            raise RuntimeError("Invalid tree results")
        if (expected.sum(1) < 2).any() or not np.array_equal(visits > 0, expected):
            raise RuntimeError("Search did not visit exactly the nominated actions")
        return stats, scores

    @torch.no_grad()
    def inputs(self, states):
        x = torch.from_numpy(states).to(self.device)
        allowed, first = self.forward(x)
        pick = first[:, :53].masked_fill(~allowed, EXCLUDED).argmax(1)
        return pick.int().cpu().numpy(), allowed.cpu().numpy()


@torch.no_grad()
def collect(tree, pool, seed, count):
    """One prefix pass for every band. Record observations, never the future RNG as a label."""
    env = tree.env
    env.reset(count, seed, decks=pool.sample(seed, count))
    records, proposals = [], []
    for _ in range(78):
        obs = env.observe()
        active = obs[:, 6:59].any(1)
        action, allowed = tree.inputs(obs)
        rows = np.flatnonzero(active & (allowed.sum(1) > 1))
        if len(rows):
            tree.capture(rows)
            records.append(obs[rows])
            proposals.append(allowed[rows])
        result = env.step(action)
        if result[:, 0].all():
            break
    else:
        raise RuntimeError("Incomplete collection")
    if not records:
        raise RuntimeError("No disagreements in these careers")
    return np.concatenate(records), np.concatenate(proposals)


def adapt(tree, band, states, stats, scores, args):
    """Copy before fitting so the completed suffix stays fixed during each search."""
    net = copy.deepcopy(tree.fitted.get(tree.guide(band), tree.models[0])).train()
    params = [p.requires_grad_(True) for name, p in net.named_parameters() if not name.startswith("weights.")]
    optimizer = torch.optim.AdamW(params, lr=args.lr)
    best = stats[:, 0]
    target = scores[np.arange(len(best)), best, 1]
    targets = torch.from_numpy(target).to(tree.device)
    chosen = torch.as_tensor(best.copy(), dtype=torch.long, device=tree.device)
    mask = torch.from_numpy(scores[:, :, 0] > 0).to(tree.device)
    boards = torch.from_numpy(states).to(tree.device)
    losses = []
    for _ in range(args.epochs):
        for idx in torch.randperm(len(boards), device=tree.device).split(args.batch_size):
            y = net(boards[idx])
            policy = F.cross_entropy(y[:, :53].masked_fill(~mask[idx], EXCLUDED), chosen[idx])
            value = F.smooth_l1_loss(y[:, 53] * .15, (targets[idx] - 38000.) / 2000.)
            loss = policy + value
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1., error_if_nonfinite=True)
            optimizer.step()
            losses.append(loss.detach())
    tree.install(band, net)
    return float(torch.stack(losses).mean())


def save(tree, path, signature, cursor):
    heads = {int(i): {k: v.cpu() for k, v in model.state_dict().items() if not k.startswith("weights.")}
             for i, model in tree.fitted.items()}
    tmp = path.with_suffix(".tmp")
    torch.save(dict(signature=signature, cursor=cursor, heads=heads), tmp)
    tmp.replace(path)


def restore(tree, path, signature, *, evaluation=False):
    checkpoint = load(path)
    saved = checkpoint["signature"]
    keys = ("weights", "simulator", "catalog", "bands") if evaluation else signature
    if any(saved[k] != signature[k] for k in keys):
        raise ValueError("Training settings, source weights, or simulator changed")
    for i, state in checkpoint["heads"].items():
        net = copy.deepcopy(tree.models[0])
        expected = {k for k in net.state_dict() if not k.startswith("weights.")}
        if set(state) != expected:
            raise ValueError("Incompatible backward head")
        net.load_state_dict(state, strict=False)
        tree.install(int(i), net)
    cursor = checkpoint["cursor"]
    sweeps = (cursor + len(tree.ends) - 1) // len(tree.ends)
    return cursor, saved["seed"] + saved["games"] * sweeps


def record(out, **data):
    line = json.dumps(data, allow_nan=False)
    print(line, flush=True)
    with (out / "progress.jsonl").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def fit(tree, pool, args, signature, cursor):
    size = len(tree.ends)
    for sweep in range(cursor // size, args.sweeps):
        start = time.monotonic()
        seed = args.seed + sweep * args.games
        states, allowed = collect(tree, pool, seed, args.games)
        group = tree.band(states)
        for i, stop in enumerate(tree.ends):
            step = sweep * size + i
            if step < cursor:
                continue
            rng = np.random.default_rng([seed, i, 0x4241434B])
            torch.manual_seed(seed * 100 + i)
            ix = np.flatnonzero(group == i)
            if not len(ix):
                record(args.out, sweep=sweep, through=stop, boards=0)
            else:
                if args.roots and len(ix) > args.roots:
                    ix = rng.choice(ix, args.roots, replace=False)
                seeds = rng.bit_generator.random_raw(len(ix))
                stats, scores = tree.search(ix, seeds, args.budget, args.depth, allowed[ix])
                loss = adapt(tree, i, states[ix], stats, scores, args)
                record(args.out, sweep=sweep, through=stop, boards=len(ix),
                       simulations=int(stats[:, 1].sum()), terminal=int(stats[:, 4].sum()),
                       max_depth=int(stats[:, 3].max()), fitted_nodes=tree.hits.tolist(),
                       loss=loss, elapsed=round(time.monotonic() - start, 2))
            save(tree, args.out / "latest.pt", signature, step + 1)


def eval_seeds(first_seed, count):
    """A decision's simulation stream must not depend on other disagreements or sharding."""
    return np.stack([np.random.default_rng([seed, 0x4556414C]).bit_generator.random_raw(78)
                     for seed in range(first_seed, first_seed + count)])


@torch.no_grad()
def evaluate(tree, pool, args):
    """Always re-search a live disagreement, even in completed training bands."""
    env = tree.env
    results, baseline = [], []
    trajectories = []
    start = time.monotonic()
    detail = np.zeros((len(tree.ends), 5), dtype=np.int64)
    for first in range(0, args.eval_games, 96):
        count = min(96, args.eval_games - first)
        seed = args.eval_seed + first
        streams = eval_seeds(seed, count)
        decks = pool.sample(seed, count)
        baseline.append(play(env, tree.models[0], count, seed, decks=decks))
        env.reset(count, seed, decks=decks)
        captured = 0
        for turn in range(78):
            obs = env.observe()
            active = obs[:, 6:59].any(1)
            action, allowed = tree.inputs(obs)
            groups = tree.band(obs)
            np.add.at(detail[:, 0], groups[active], 1)
            rows = np.flatnonzero(active & (allowed.sum(1) > 1))
            if len(rows):
                tree.capture(rows)
                index = np.arange(captured, captured + len(rows))
                captured += len(rows)
                stats, _ = tree.search(index, streams[rows, turn], args.budget, args.depth, allowed[rows])
                action[rows] = stats[:, 0]
                np.add.at(detail[:, 1], groups[rows], 1)
                np.add.at(detail[:, 2], groups[rows], stats[:, 1])
                np.add.at(detail[:, 3], groups[rows], stats[:, 4])
                detail[:, 4] += tree.hits
            if args.save_trajectories:
                # Store only current public inputs and the action actually played.
                # Keep career IDs so validation never splits a career across sets.
                trajectories.append((obs[active], action[active], allowed[active],
                                     first + np.flatnonzero(active)))
                if (turn + 1) % 12 == 0:
                    print(f"Batch {first}, decision {turn + 1}, searches {detail[:, 1].sum()}", flush=True)
            result = env.step(action)
            if result[:, 0].all():
                results.append(result.copy())
                break
        else:
            raise RuntimeError("Incomplete evaluation")
    metrics = np.concatenate(results)
    base = np.concatenate(baseline)
    if trajectories:
        states, labels, candidates, careers = map(np.concatenate, zip(*trajectories))
        tmp = args.out / "teacher.tmp.npz"
        np.savez_compressed(tmp, states=states, labels=labels, candidates=candidates, careers=careers,
                            metrics=metrics, seed=args.eval_seed, budget=args.budget, depth=args.depth,
                            weights=json.dumps(tree.source_hashes, sort_keys=True))
        tmp.replace(args.out / "teacher.npz")
    filename = "unfitted.npz" if args.unfitted else "eval.npz"
    np.savez_compressed(args.out / filename, metrics=metrics, detail=detail,
                        frozen256=base, seed=args.eval_seed, ends=tree.ends,
                        depth=args.depth, budget=args.budget)
    record(args.out, games=len(metrics), eval_seed=args.eval_seed, depth=args.depth,
           fitted_bands=len(tree.fitted),
           budget=args.budget, eval_score=float(metrics[:, 0].mean()),
           vs_frozen256=float((metrics[:, 0] - base[:, 0]).mean()),
           elapsed=round(time.monotonic() - start, 2),
           columns=["decisions", "disagreements", "simulations", "terminals", "fitted_nodes"],
           bands=detail.tolist())
    return metrics, detail


def build(args):
    folder = args.weights
    source = args.inputs / "UmaShowMonteCarloUAF.onnx"
    paths = [source if n == "UmaAi" else folder / (n + ".pt") for n in EXPERTS]
    hashes = {n: digest(p) for n, p in zip(EXPERTS, paths)}
    data = load(paths[-1])["data"]
    env, pool = environment(args, data)
    if digest(args.catalog) != data["matched_catalog"]:
        raise ValueError("Changed matched catalog")
    models = []
    for i, path in enumerate(paths):
        if i == 2:
            model = UafModel(source)
        else:
            ck = load(path)
            if i < 2:
                model = UafBoard(source)
                model.load_state_dict(ck["model"])
            else:
                if ck["data"]["hashes"] != data["hashes"]:
                    raise ValueError("Expert input mismatch")
                model = reference(ck, args.device)
        models.append(model.requires_grad_(False).eval().to(args.device))
    settings = ("bands", "seed", "games", "roots", "budget", "depth", "batch_size", "epochs", "lr")
    signature = dict(weights=hashes, simulator=digest(args.library), catalog=digest(args.catalog),
                     **{k: getattr(args, k) for k in settings})
    tree = BackwardTree(env, models, args.bands, graphs=not args.eager)
    tree.source_hashes = hashes
    return tree, pool, signature


def main():
    p = argparse.ArgumentParser(description=__doc__)
    inputs(p)
    p.add_argument("--weights", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--device", default="cuda")
    p.add_argument("--eager", action="store_true", help="Disable CUDA graph replay")
    p.add_argument("--bands", type=bands, default="3,6,12,24,48,78")
    p.add_argument("--sweeps", type=int, default=1)
    p.add_argument("--games", type=int, default=64)
    p.add_argument("--roots", type=int, default=0, help="Sample up to N disagreements per band (0 = all)")
    p.add_argument("--budget", type=int, default=64, help="Total PUCT simulations per disagreement")
    p.add_argument("--depth", type=int, default=6)
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--batch-size", type=int, default=256)
    p.add_argument("--lr", type=float, default=.0001)
    p.add_argument("--seed", type=int, default=8800000000)
    p.add_argument("--eval-seed", type=int, default=8900000000)
    p.add_argument("--eval-games", type=int, default=0)
    p.add_argument("--save-trajectories", action="store_true",
                   help="Save an unfitted search teacher shard for mcts_distill.py")
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--resume", action="store_true")
    mode.add_argument("--eval-only", action="store_true")
    mode.add_argument("--unfitted", action="store_true",
                      help="Evaluate the same search with frozen256 priors and values only")
    args = p.parse_args()
    if not (1 <= args.games <= 104 and 1 <= args.depth <= 16 and 64 <= args.budget <= 4096
            and 0 <= args.seed < args.seed + args.sweeps * args.games <= args.eval_seed
            and args.eval_seed + args.eval_games < 2**40 and args.eval_games >= 0 and args.roots >= 0
            and args.epochs >= 1 and args.batch_size >= 1 and 0 < args.lr <= 1):
        p.error("Invalid budget, seed range or batch size")
    if (args.eval_only or args.unfitted) and not args.eval_games:
        p.error("Evaluation needs --eval-games")
    if args.save_trajectories and (not args.unfitted or args.eval_games > 96 or
                                   (args.out / "teacher.npz").exists()):
        p.error("Use --unfitted with up to 96 games and a new teacher shard directory")
    path = args.out / "latest.pt"
    if path.exists() and not (args.resume or args.eval_only or args.unfitted):
        p.error("Checkpoint exists. Use --resume or a new output directory.")
    if not path.is_file() and (args.resume or args.eval_only):
        p.error("Missing checkpoint in --out")
    torch.set_num_threads(2)
    tree, pool, signature = build(args)
    args.out.mkdir(exist_ok=True, parents=True)
    cursor = 0
    if args.resume or args.eval_only:
        cursor, train_end = restore(tree, path, signature, evaluation=args.eval_only)
        if args.eval_games and args.eval_seed < train_end:
            p.error("Evaluation must start after all checkpoint training seeds")
        if args.resume and cursor > args.sweeps * len(tree.ends):
            p.error("--sweeps is the total and cannot precede the checkpoint")
    if not (args.eval_only or args.unfitted):
        fit(tree, pool, args, signature, cursor)
    if args.eval_games:
        evaluate(tree, pool, args)


if __name__ == "__main__":
    main()
