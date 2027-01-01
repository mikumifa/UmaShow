"""Search invariants against the training environment, without any optimizer."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import numpy as np
import torch

from env import Careers, ROOT
from train import legal_logits
from transformer import UafTransformer
from tree import Tree, mixture
from tree_eval import record


class TestSearch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        library = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-tree-build/libuaf_env.so"))
        cls.env = Careers(library, Path(__file__).with_name("decks.json"), source)
        torch.manual_seed(8282)
        cls.net = UafTransformer(64, 1).eval()
        cls.tree = Tree(cls.env, cls.net)

    def setUp(self):
        self.env.reset(4, 6622)
        self.seeds = np.arange(4) + 37202

    @torch.no_grad()
    def test_prior_and_balanced_finalists(self):
        x = torch.from_numpy(self.env.observe())
        p = legal_logits(x, self.net(x)).softmax(1).numpy()
        for budget, candidates in [(64, 16), (96, 8), (192, 8), (65, 2)]:
            stats, values = self.tree.run(self.seeds, budget, candidates)
            visits, mean, sigma, prior, finalist = values.transpose(2, 0, 1)
            np.testing.assert_allclose(prior, p, atol=1e-6)
            np.testing.assert_array_equal(visits > 0, x[:, 6:59].bool().numpy())
            np.testing.assert_array_equal(visits.sum(1), stats[:, 1])
            self.assertTrue(((stats[:, 1] <= budget) & (stats[:, 1] >= budget - 1)).all())
            self.assertTrue((sigma >= 0).all())
            np.testing.assert_array_equal(finalist.sum(1), 2)
            np.testing.assert_array_equal(np.where(finalist, mean, -np.inf).argmax(1), stats[:, 0])
            self.assertTrue((stats[:, 3] >= 2).all())
            self.assertFalse(stats[:, 4].any())

    def test_reproducible_and_no_future_leak(self):
        x = self.env.observe()
        a, v = self.tree.run(self.seeds)
        b, w = self.tree.run(self.seeds)
        np.testing.assert_array_equal(a, b)
        np.testing.assert_array_equal(v, w)
        self.assertFalse(np.array_equal(v, self.tree.run(self.seeds + 1)[1]))
        np.testing.assert_array_equal(self.env.observe(), x)
        action = a[:, 0].copy()
        self.env.step(action)
        after = self.env.observe()
        self.env.reset(4, 6622)
        self.env.step(action)
        np.testing.assert_array_equal(self.env.observe(), after)

    def test_tail_and_padded_rows(self):
        for first_end in range(78):
            if self.env.step(np.full(4, 50, np.int32))[:, 0].any():
                break
        self.env.reset(4, 6622)
        for _ in range(first_end - 2):
            self.env.step(np.full(4, 50, np.int32))
        for i in range(20):
            stats, values = self.tree.run(self.seeds, 64, depth=1)
            live = stats[:, 1] > 0
            self.assertFalse(values[~live].any())
            if not live.any():
                self.assertGreater(i, 2)
                return
            self.assertTrue(((stats[live, 1] == stats[live, 4]) & (stats[live, 3] <= 4)).any())
            self.env.step(stats[:, 0].copy())
        self.fail("Career did not end")

    def test_held_out_rollouts(self):
        x = self.env.observe()
        actions = np.array([[50, 51], [51, 50], [50, 50], [0, 50]])
        a, states = self.tree.compare(self.seeds, actions, 2)
        b, reverse = self.tree.compare(self.seeds, actions[:, ::-1], 2)
        np.testing.assert_array_equal(a, b[:, :, ::-1])
        np.testing.assert_array_equal(states, reverse[:, :, ::-1])
        self.assertFalse(a[2].any())
        self.assertTrue((a[[0, 1, 3]] > 0).all())
        self.assertTrue(states[0, :, :, 6:59].any(2).all())
        np.testing.assert_array_equal(x, self.env.observe())
        with self.assertRaisesRegex(RuntimeError, "Illegal comparison"):
            self.tree.compare(self.seeds, actions + 10)

    def test_failed_callback(self):
        with patch.object(self.tree, "predict", side_effect=ValueError("test callback")):
            with self.assertRaisesRegex(ValueError, "test callback"):
                self.tree.run(self.seeds)
        with self.assertRaisesRegex(RuntimeError, "settings"):
            self.tree.run(self.seeds, 63)
        self.assertTrue(self.tree.run(self.seeds, 64)[0][:, 1].all())

    def test_mixture(self):
        x = torch.from_numpy(self.env.observe())
        a, b = torch.randn(4, 56), torch.randn(4, 56)
        a[:, 53:55], b[:, 53:55] = 1, 3
        y = mixture(x, [a, b])
        torch.testing.assert_close(legal_logits(x, y).softmax(1),
                                   (legal_logits(x, a).softmax(1) + legal_logits(x, b).softmax(1)) / 2)
        torch.testing.assert_close(y[:, 53], torch.full((4,), 2.))
        torch.testing.assert_close(y[:, 54], torch.full((4,), 3.))

    def test_paired_score_and_safe_checkpoint_metadata(self):
        # Wide variation between careers should cancel when both policies
        # improve by exactly 100 points in every matched career.
        before = np.array([[20000, 68, 2000], [40000, 75, 4400]], dtype=np.int32)
        after = before.copy()
        after[:, 0] += 100
        writer = Mock()
        with TemporaryDirectory() as temp, patch("tree_eval.append"):
            best = record(self.env, writer, Path(temp), "tree", 4, 1202, after, {"greedy": before})
            writer.add_scalar.assert_any_call("tree/vs_greedy", 100., 4)
            writer.add_scalar.assert_any_call("tree/vs_greedy_half95", 0., 4)
            self.assertIs(type(best), float)
            path = Path(temp) / "meta.pt"
            torch.save({"best_score": best}, path)
            self.assertEqual(torch.load(path, weights_only=True)["best_score"], 30100.)


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
