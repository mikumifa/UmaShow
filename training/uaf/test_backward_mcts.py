"""Exercise backward search with the native simulator and small CPU policies."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
import torch

from backward_mcts import BackwardTree, bands, decisions_left, eval_seeds, fit, restore, save
from env import Careers, ROOT


class Expert(torch.nn.Module):
    """Pick either the smallest or the largest legal action, with a very sharp prior."""

    def __init__(self, sign):
        super().__init__()
        scores = torch.arange(53).float() * sign * 20
        self.row = torch.nn.Parameter(torch.cat((scores, torch.tensor([0., 1., 0.]))))

    def forward(self, x):
        return self.row.expand(len(x), -1).clone()


class TestBackward(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inputs = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        library = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-tree-build/libuaf_env.so"))
        cls.env = Careers(library, Path(__file__).with_name("decks.json"), inputs)

    def setUp(self):
        self.env.reset(4, 6622)
        self.ends = bands("3,6,12,24,48,78")
        self.tree = BackwardTree(self.env, [Expert(-1), Expert(1), Expert(-1)], self.ends)
        self.seeds = np.arange(4) + 78091

    def test_proposals_only_and_reproducible(self):
        obs = self.env.observe()
        actions, allowed = self.tree.inputs(obs)
        self.assertTrue((allowed.sum(1) == 2).all())
        self.tree.capture([3, 0, 2, 1])
        self.env.step(actions)
        after = self.env.observe()
        indices = [1, 3, 2, 0]
        a, v = self.tree.search_captured(indices, self.seeds, 64, 3)
        b, w = self.tree.search_captured(indices, self.seeds, 64, 3)
        np.testing.assert_array_equal(a, b)
        np.testing.assert_array_equal(v, w)
        np.testing.assert_array_equal(v[:, :, 0] > 0, allowed)
        np.testing.assert_array_equal(v[:, :, 0][allowed], 32)
        np.testing.assert_array_equal(a[:, 1], 64)
        np.testing.assert_array_equal(a[:, 3], 3)
        np.testing.assert_array_equal(a[:, 4], 0)
        self.assertTrue((a[:, 2] > 3).all())
        np.testing.assert_array_equal(after, self.env.observe())
        self.env.reset(4, 6622)
        self.env.step(actions)
        np.testing.assert_array_equal(after, self.env.observe())

    def test_fitted_suffix_reaches_real_terminal(self):
        self.tree.install(0, Expert(1))
        captured, masks = [], []
        for _ in range(78):
            obs = self.env.observe()
            live = obs[:, 6:59].any(1)
            left = decisions_left(obs)
            rows = np.flatnonzero(live & (left <= 3))
            if len(rows):
                self.tree.capture(rows)
                captured.extend(left[rows])
                masks.extend(self.tree.inputs(obs[rows])[1])
            if self.env.step(np.full(4, 50, np.int32))[:, 0].all():
                break
        np.testing.assert_array_equal(sorted(captured), [1] * 4 + [2] * 4 + [3] * 4)
        stats, values = self.tree.search(np.arange(12), np.arange(12) + 6622,
                                         64, 6, np.asarray(masks))
        np.testing.assert_array_equal(stats[:, 3], captured)
        np.testing.assert_array_equal(stats[:, 4], 64)
        self.assertGreater(self.tree.hits[0], 12)
        # A terminal score has no outgoing edges, so it is sampled afresh.
        np.testing.assert_array_equal(stats[np.array(captured) == 1, 2], 1)
        self.assertTrue((values[:, :, 1][np.asarray(masks)] > 0).all())

    def test_evaluation_streams_ignore_shards_and_other_disagreements(self):
        streams = eval_seeds(8900000000, 8)
        pieces = np.concatenate([eval_seeds(8900000000, 3), eval_seeds(8900000003, 5)])
        np.testing.assert_array_equal(streams, pieces)
        self.assertEqual(len(np.unique(streams)), 8 * 78)
        self.assertEqual(streams[[1, 5], 10][1], eval_seeds(8900000005, 1)[0, 10])

    def test_routing_and_checkpoint(self):
        for text in ("1,1,78", "3,6", "0,78", "6,3,78"):
            with self.assertRaises(ValueError):
                bands(text)
        self.assertIsNone(self.tree.guide(3))
        self.tree.install(0, Expert(1))
        self.tree.install(2, Expert(-1))
        self.assertEqual([self.tree.guide(i) for i in range(6)], [0, 0, 2, 2, 2, 2])
        signature = dict(seed=5, games=8, budget=64, bands=self.ends)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "latest.pt"
            save(self.tree, path, signature, 3)
            self.tree.fitted.clear()
            self.assertEqual(restore(self.tree, path, signature), (3, 13))
            torch.testing.assert_close(self.tree.fitted[0].row, Expert(1).row)
            self.assertFalse(self.tree.fitted[0].row.requires_grad)
            with self.assertRaisesRegex(ValueError, "settings"):
                restore(self.tree, path, dict(signature, budget=256))

    @patch("backward_mcts.record")
    def test_resume_halfway_through_a_sweep(self, record):
        def stop_after_three(tree, path, signature, cursor):
            save(tree, path, signature, cursor)
            if cursor == 3:
                raise InterruptedError()

        pool = SimpleNamespace(sample=lambda seed, n: [self.env.pool.draw(seed + i) for i in range(n)])
        signature = dict(seed=6622, games=4, budget=64, bands=self.ends)
        with TemporaryDirectory() as folder:
            args = SimpleNamespace(out=Path(folder), roots=2, sweeps=1, epochs=1,
                                   lr=.0001, batch_size=2, depth=2, **signature)
            with patch("backward_mcts.save", stop_after_three), self.assertRaises(InterruptedError):
                fit(self.tree, pool, args, signature, 0)
            resumed = BackwardTree(self.env, self.tree.models, self.ends)
            cursor, _ = restore(resumed, args.out / "latest.pt", signature)
            self.assertEqual(cursor, 3)
            fit(resumed, pool, args, signature, cursor)
            self.assertEqual([c.kwargs["through"] for c in record.call_args_list], list(self.ends))
            self.assertEqual(set(resumed.fitted), set(range(len(self.ends))))
            continuous = BackwardTree(self.env, self.tree.models, self.ends)
            fit(continuous, pool, args, signature, 0)
            for i, net in resumed.fitted.items():
                torch.testing.assert_close(net.row, continuous.fitted[i].row, atol=0, rtol=0)

    def test_agreement_and_invalid_snapshots(self):
        tree = BackwardTree(self.env, [Expert(-1), Expert(-1)], self.ends)
        _, mask = tree.inputs(self.env.observe())
        self.assertTrue((mask.sum(1) == 1).all())
        with self.assertRaisesRegex(RuntimeError, "snapshot"):
            tree.capture([0, 4])
        tree.capture([0])
        for index in ([1], [-1]):
            with self.assertRaisesRegex(RuntimeError, "snapshot"):
                tree.search_captured(index, [84], 64, 3)
        for budget, depth in ((63, 3), (4097, 1), (128, 0), (64, 17)):
            with self.assertRaisesRegex(RuntimeError, "settings"):
                tree.search_captured([0], [84], budget, depth)
        with self.assertRaises(ValueError):
            tree.search_captured([0], [], 64, 3)
        self.env.reset(4, 6622)
        with self.assertRaisesRegex(RuntimeError, "snapshot"):
            tree.search_captured([0], [84], 64, 3)


if __name__ == "__main__":
    unittest.main()
