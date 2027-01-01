"""Paired UAF evaluation in the training environment, with optional desktop search."""
import argparse
import ctypes as ct
import hashlib
import json
from pathlib import Path
from time import perf_counter

import numpy as np
import onnxruntime as ort

from uaf import adapter


def tree_policy(env, session, args, width, budget):
    f32 = ct.POINTER(ct.c_float)
    predict = ct.CFUNCTYPE(ct.c_int, f32, f32, ct.c_int)
    search = env.env.native.uaf_benchmark_tree
    search.argtypes = [ct.c_int, ct.c_uint64, ct.c_int, ct.c_int, ct.c_int, predict,
                       np.ctypeslib.ndpointer(np.int32, flags="C_CONTIGUOUS")]
    search.restype = ct.c_char_p
    feature, = session.get_inputs()

    @predict
    def infer(x, y, n):
        try:
            rows = np.ctypeslib.as_array(x, shape=(n, width))
            out = np.ctypeslib.as_array(y, shape=(n, 56))
            for i in range(0, n, args.batch):
                out[i:i + args.batch] = session.run(None, {feature.name: rows[i:i + args.batch]})[0]
            return 0
        except Exception as error:
            print(error, flush=True)
            return 1

    def choose(turn, actions):
        seed = (args.seed ^ 0x54524545) + turn * args.count
        env.env.check(search(args.count, seed, budget, width, args.last, infer, actions))
    return choose


def play(env, session, args, budget):
    feature, = session.get_inputs()
    width = feature.shape[1]
    if width not in (1121, 2249, 2289):
        raise ValueError(f"Unsupported UAF input width {width}")
    x = env.reset(args.count, args.seed)
    # Each of the five V3 stat blocks starts with enabled, target / 1000.
    targets = np.rint(x[:, [2256, 2268]] * 1000).astype(np.int32)
    active = np.arange(args.count)
    tree = tree_policy(env, session, args, width, budget) if budget else None
    for turn in range(env.horizon):
        actions = np.zeros(args.count, np.int32)
        if tree:
            tree(turn, actions)
            active = np.flatnonzero(actions < 0)
        for start in range(0, len(active), args.batch):
            idx = active[start:start + args.batch]
            rows = x[idx, :width]
            y = session.run(None, {feature.name: rows})[0]
            legal = env.mask(rows)
            if y.shape != (len(idx), 56) or not np.isfinite(y).all() or not legal.any(1).all():
                raise ValueError("Invalid UAF output or empty action mask")
            actions[idx] = np.where(legal, y[:, :53], -np.inf).argmax(1)
        metrics = env.env.step(actions)
        active = np.flatnonzero(metrics[:, 0] == 0)
        if not len(active):
            return targets, np.column_stack((metrics, env.env.final_stats()))
        x = env.env.observe()
    raise RuntimeError("UAF career exceeded the horizon")


COLUMNS = ("score", "wins", "pt", "speed", "stamina", "power", "guts", "wisdom", "raw_score")


def summary(rows, baseline):
    delta = rows[:, 0] - baseline[:, 0]
    return dict(zip(COLUMNS, rows.mean(0).tolist()), count=len(rows),
                all_wins=float((rows[:, 1] == 75).mean()), delta=float(delta.mean()),
                paired_win=float((delta > 0).mean()),
                ci95_half=1.96 * float(delta.std(ddof=1)) / np.sqrt(len(rows)) if len(rows) > 1 else None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    adapter.arguments(parser)
    parser.set_defaults(targets="800/1200,800/1400,1300/1200,1300/1400,0/0", grid_share=.25)
    parser.add_argument("--count", type=int, default=2048)
    parser.add_argument("--seed", type=int, default=87_123_000_000)
    parser.add_argument("--batch", type=int, default=512)
    parser.add_argument("--tree-budget", type=int, default=0, help="0 for direct policy, 64..4096 for tree search")
    parser.add_argument("--last", type=int, choices=range(8), default=0, help="Limit search to final decisions")
    parser.add_argument("--cuda", action="store_true")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("models", metavar="name=path", nargs="+", help="First model is the baseline")
    args = parser.parse_args()
    if args.count < 1 or args.batch < 1:
        parser.error("count and batch must be positive")
    if (args.last or args.tree_budget) and not 64 <= args.tree_budget <= 4096:
        parser.error("tree budget must be 64..4096 for search")
    provider = "CUDAExecutionProvider" if args.cuda else "CPUExecutionProvider"
    if args.cuda and hasattr(ort, "preload_dlls"):
        ort.preload_dlls()
    env = adapter.Environment(args)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.log_severity_level = 3
    args.out.mkdir(exist_ok=True, parents=True)
    report = dict(seed=args.seed, count=args.count, targets=args.targets, grid_share=args.grid_share,
                  tree_budget=args.tree_budget, last=args.last,
                  provider=provider, ort=ort.__version__, batch=args.batch, models={})
    baseline = None
    for item in args.models:
        name, path = item.split("=", 1)
        if not name or Path(name).name != name or name in report["models"]:
            parser.error(f"Expected a unique model name, got {name!r}")
        session = ort.InferenceSession(path, opts, providers=[provider])
        if session.get_providers()[0] != provider:
            raise RuntimeError(f"Could not initialize {provider}")
        start = perf_counter()
        targets, rows = play(env, session, args, args.tree_budget)
        elapsed = perf_counter() - start
        if baseline is None:
            baseline, pairs = rows, targets
            report["baseline"] = name
        np.testing.assert_array_equal(pairs, targets)
        np.testing.assert_array_equal(rows[~targets.any(1), 0], rows[~targets.any(1), -1])
        groups = {}
        for s, g in np.unique(targets, axis=0):
            select = (targets == (s, g)).all(1)
            groups[f"{s}/{g}"] = summary(rows[select], baseline[select])
        data = summary(rows, baseline)
        report["models"][name] = dict(sha256=hashlib.sha256(Path(path).read_bytes()).hexdigest(),
                                      width=session.get_inputs()[0].shape[1], seconds=elapsed,
                                      overall=data, by_target=groups)
        table = np.column_stack((args.seed + np.arange(args.count, dtype=np.int64), targets, rows))
        np.savetxt(args.out / f"{name}.csv", table, delimiter=",", fmt="%d", comments="",
                   header="seed,stamina_target,guts_target," + ",".join(COLUMNS))
        (args.out / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"{name}  score={data['score']:.2f}  delta={data['delta']:+.2f}  "
              f"PT={data['pt']:.1f}  75wins={data['all_wins']:.2%}  {elapsed:.1f}s", flush=True)
        del session


if __name__ == "__main__":
    main()
