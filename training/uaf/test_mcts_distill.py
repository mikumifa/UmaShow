"""Tests for the offline MCTS trajectory format and single-network policy loss."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import torch

from mcts_distill import agreement, dataset, epoch_indices, objective
from transformer import UafTransformer


class TestMctsDistill(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "teacher.npz"
        x = np.zeros((6, 2249), np.float32)
        x[:, 6:9] = 1
        mask = np.zeros((6, 53), bool)
        mask[:, 0] = True
        mask[::2, 1] = True
        self.sample = dict(states=x, candidates=mask, labels=np.array([1, 0] * 3),
                           careers=np.array([0, 1, 2, 0, 1, 2]), seed=100, depth=6, budget=64,
                           metrics=np.array([[30000], [32500], [35000]]),
                           weights=json.dumps({"scratch": "test"}))
        np.savez(self.path, **self.sample)

    def read(self, paths=None, seed=200):
        return dataset(paths or [self.path], 1, {"scratch": "test"}, seed, 50)

    def test_interleaved_careers(self):
        train, test, meta = self.read()
        self.assertEqual(len(train[0]), 4)
        self.assertEqual(meta["depth"], 6)
        torch.testing.assert_close(train[2], torch.tensor([0., .5, 0., .5]))
        torch.testing.assert_close(test[2], torch.ones(2))
        self.assertEqual(test[3].tolist(), [True, False])
        self.assertEqual(test[1].tolist(), [1, 0])

    def test_no_split_leak_or_teacher_substitution(self):
        with self.assertRaises(ValueError):
            self.read([self.path, self.path])
        with self.assertRaises(ValueError):
            self.read(seed=102)
        with self.assertRaises(ValueError):
            dataset([self.path], 1, {"scratch": "another"}, 200, 50)

    def test_training_extension_preserves_original_holdout(self):
        train, test, _ = self.read()
        other = self.path.with_name("more.npz")
        np.savez(other, **dict(self.sample, seed=103))
        extended, held, meta = dataset([self.path], 1, {"scratch": "test"}, 200, 50, [other])
        self.assertEqual([s["holdout"] for s in meta["shards"]], [1, 0])
        self.assertEqual(len(extended[0]), len(train[0]) + 6)
        for previous, current in zip(test, held):
            torch.testing.assert_close(previous, current, rtol=0, atol=0)
        for previous, current in zip(train, extended):
            torch.testing.assert_close(previous, current[:len(previous)], rtol=0, atol=0)

    def test_extension_rejects_overlap_and_budget_change(self):
        other = self.path.with_name("more.npz")
        for overrides in [dict(seed=102), dict(seed=198), dict(seed=110, budget=128)]:
            np.savez(other, **dict(self.sample, **overrides))
            with self.assertRaises(ValueError):
                dataset([self.path], 1, {"scratch": "test"}, 200, 50, [other])

    def test_invalid_actions_and_careers(self):
        for key, value in [("labels", np.full(6, 2)), ("labels", np.full(6, -1)),
                           ("careers", np.zeros(6, np.int32))]:
            np.savez(self.path, **dict(self.sample, **{key: value}))
            with self.assertRaises(ValueError):
                self.read()
        self.sample["states"][0, 7] = 0.
        np.savez(self.path, **self.sample)
        with self.assertRaises(ValueError):
            self.read()

    def test_single_network_step(self):
        batch, test, _ = self.read()
        net = UafTransformer(256, 1)
        loss = objective(net, *batch[:3])
        self.assertTrue(torch.isfinite(loss))
        loss.backward()
        self.assertGreater(float(net.policy[-1].weight.grad.abs().sum()), 0.)
        self.assertGreater(float(net.value.weight.grad.abs().sum()), 0.)
        self.assertEqual(agreement(net, test)["conflicts"], 1)

    def test_matched_updates_use_training_indices_only(self):
        full = epoch_indices(17, 17, 4, "cpu")
        control = epoch_indices(6, 17, 4, "cpu")
        self.assertEqual(list(map(len, full)), list(map(len, control)))
        order = torch.cat(control)
        self.assertEqual(len(order), 17)
        torch.testing.assert_close(order.bincount().sort().values, torch.tensor([2, 3, 3, 3, 3, 3]))
        torch.testing.assert_close(torch.cat(full).sort().values, torch.arange(17))
        with self.assertRaises(ValueError):
            epoch_indices(17, 15, 4, "cpu")


if __name__ == "__main__":
    unittest.main()
