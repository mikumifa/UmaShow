"""Batched public-state search. The only state shared with live careers is read-only."""
import ctypes as ct

import numpy as np
from numpy.ctypeslib import as_array, ndpointer
import torch

from train import legal_logits


_floats = ct.POINTER(ct.c_float)
_Predict = ct.CFUNCTYPE(ct.c_int, _floats, _floats, ct.c_int)


def mixture(x, outputs):
    """Equal probability mixture, with both within- and between-model variance."""
    if len(outputs) == 1:
        return outputs[0]
    policy = torch.stack([legal_logits(x, y).softmax(1) for y in outputs]).mean(0)
    scores = torch.stack([y[:, 53:] for y in outputs])
    # Convert all moments to units of 300 points about 38000.
    means = scores[:, :, 0]
    variance = (scores[:, :, 1] / 2).square().mean(0) + means.var(0, unbiased=False)
    # The legacy upper estimate is unused by the search.
    return torch.cat((policy.clamp_min(1e-30).log(), means.mean(0)[:, None],
                      2 * variance.sqrt()[:, None], scores[:, :, 2].mean(0)[:, None]), 1)


class Tree:
    def __init__(self, env, *models):
        self.env = env
        self.models = models
        self.device = next(models[0].parameters()).device
        self.width = getattr(env, 'input_width', 2249)
        self.fn = env.native.uaf_search_tree_v3 if self.width == 2289 else env.native.uaf_search_tree
        self.fn.restype = ct.c_char_p
        self.fn.argtypes = [
            ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"), *([ct.c_int] * 4),
            _Predict, ndpointer(np.int32, flags="C_CONTIGUOUS"),
            ndpointer(np.float32, flags="C_CONTIGUOUS"),
        ]
        self.compare_fn = env.native.uaf_compare
        self.compare_fn.restype = ct.c_char_p
        self.compare_fn.argtypes = [
            ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"),
            ndpointer(np.int32, flags="C_CONTIGUOUS"), ct.c_int, _Predict,
            ndpointer(np.int32, flags="C_CONTIGUOUS"), ndpointer(np.float32, flags="C_CONTIGUOUS"),
        ]

    @torch.no_grad()
    def predict(self, src, dst):
        for i in range(0, len(src), 512):
            x = torch.from_numpy(src[i:i+512]).to(self.device)
            y = mixture(x, [model(x) for model in self.models])
            dst[i:i+512] = y.cpu().numpy()

    def _call(self, fn, seeds, *args, count=None, outputs=2, predict=None):
        if self.width == 2289 and fn is not self.fn:
            raise ValueError("V3 uses the target-conditioned tree entry point only")
        count = self.env.count if count is None else count
        seeds = np.ascontiguousarray(seeds, dtype=np.uint64)
        if seeds.shape != (count,):
            raise ValueError("Expected one search seed per career")
        errors = []
        predict = self.predict if predict is None else predict

        @_Predict
        def callback(src, dst, n):
            try:
                predict(as_array(src, shape=(n, self.width)), as_array(dst, shape=(n, 56)))
                return 0
            except BaseException as exc:
                errors.append(exc)
                return 1

        error = fn(count, seeds, *args[:-outputs], callback, *args[-outputs:])
        if errors:
            raise errors[0]
        self.env.check(error)

    def compare(self, seeds, actions, repeats=4):
        count = self.env.count
        actions = np.ascontiguousarray(actions, dtype=np.int32)
        if actions.shape != (count, 2) or not 1 <= repeats <= 32 or count * repeats > 8192:
            raise ValueError("Expected two actions per career and a bounded rollout batch")
        finals = np.empty((count, repeats, 2), np.int32)
        after = np.empty((*finals.shape, 2249), np.float32)
        self._call(self.compare_fn, seeds, actions, repeats, finals, after)
        return finals, after

    def capture(self, rows):
        """Append live boards in row order. The next environment reset clears them."""
        indices = np.ascontiguousarray(rows, dtype=np.int32)
        if indices.ndim != 1 or not len(indices):
            raise ValueError("Expected non-empty snapshot indices")
        save = self.env.native.uaf_capture
        save.argtypes = [ct.c_int, ndpointer(np.int32, flags="C_CONTIGUOUS")]
        save.restype = ct.c_char_p
        self.env.check(save(len(indices), indices))

    def search_captured(self, indices, seeds, budget, depth):
        """Search snapshots with proposal masks from predict(), including at child nodes."""
        indices = np.ascontiguousarray(indices, dtype=np.int32)
        if indices.ndim != 1 or not 1 <= len(indices) <= 8192:
            raise ValueError("Expected 1..8192 snapshot indices")
        fn = self.env.native.uaf_search_captured
        fn.restype = ct.c_char_p
        ints = ndpointer(np.int32, flags="C_CONTIGUOUS")
        fn.argtypes = [ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"),
                       ints, ct.c_int, ct.c_int, _Predict, ints,
                       ndpointer(np.float32, flags="C_CONTIGUOUS")]
        stats = np.empty((len(indices), 5), np.int32)
        estimates = np.empty((len(indices), 53, 5), np.float32)
        self._call(fn, seeds, indices, budget, depth, stats, estimates, count=len(indices))
        return stats, estimates

    def run(self, seeds, budget=192, candidates=8, depth=8, finish=4, *, floors=None):
        stats = np.empty((self.env.count, 5), np.int32)
        estimates = np.empty((self.env.count, 53, 5), np.float32)
        if floors is None:
            self._call(self.fn, seeds, budget, candidates, depth, finish, stats, estimates)
        else:
            floors = np.ascontiguousarray(floors, dtype=np.float32)
            if floors.shape != (self.env.count,) or not np.isfinite(floors).all() or (floors < 0).any():
                raise ValueError("Expected one finite nonnegative threshold per career")
            fn = self.env.native.uaf_search_tree_goal
            fn.restype = ct.c_char_p
            fn.argtypes = [*self.fn.argtypes[:6], ndpointer(np.float32, flags="C_CONTIGUOUS"),
                           *self.fn.argtypes[6:]]
            self._call(fn, seeds, budget, candidates, depth, finish, floors, stats, estimates)
        # stats = (best, simulations, nodes, max depth, terminal simulations)
        # Moments refer to score above the floor when supplied, raw score otherwise.
        # estimates = (visits, mean, standard deviation, policy prior, finalist)
        return stats, estimates
