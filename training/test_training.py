"""Run from the repository root with python -m unittest discover -s training."""
import unittest
from types import SimpleNamespace

import numpy as np
import torch

from ppo import advantages, labels
from train import plateau
from uaf.adapter import Network, profiles, sample


class TrainingTests(unittest.TestCase):
    def test_steady_progress_can_accumulate(self):
        state = dict(peak=-float("inf"), anchor=-float("inf"), stale=0)
        stops = []
        for i, score in enumerate([200, 210, 220, 230, 233, 232, 234]):
            state["step"] = i
            stops.append(plateau(state, score, 25, 3))
        self.assertEqual(stops, [False] * 6 + [True])
        self.assertEqual(state["peak_step"], 6)
        self.assertEqual(state["peak"], 234)

    def test_plateau_keeps_peak_before_regression(self):
        state = dict(peak=-float("inf"), anchor=-float("inf"), stale=0)
        for i, score in enumerate([100, 130, 120, 106]):
            state["step"] = i
            stop = plateau(state, score, 25, 2)
        self.assertTrue(stop)
        self.assertEqual(state["peak_step"], 1)

    def test_teacher_legal_actions_only(self):
        y = labels(torch.tensor([[1., 20., 0.]]), torch.tensor([[True, False, True]]), .12)
        self.assertEqual(y[0, 1].item(), 0.)
        torch.testing.assert_close(y.sum(1), torch.ones(1))
        self.assertEqual(y.argmax().item(), 0)

    def test_short_episodes_do_not_bootstrap_padding(self):
        live = torch.tensor([[True, True], [True, False]])
        values = torch.tensor([[0., 0.], [1., 500.]])
        actual = advantages(values, live, torch.tensor([2., 4.]), lam=1.)
        expected = torch.tensor([2., 4., 1.])
        torch.testing.assert_close(actual, (expected - expected.mean()) / expected.std(unbiased=False))

    def test_profiles(self):
        self.assertEqual(len(profiles("grid")), 70)
        self.assertEqual(sample(profiles("off"), 1, 0), [[0] * 5])
        grid = profiles("800/1200,800/1400,1300/1200,1300/1400")
        rows = sample(grid, 128, 42)
        self.assertEqual(rows, sample(grid, 128, 42))
        self.assertEqual(np.unique(rows, axis=0, return_counts=True)[1].tolist(), [32]*4)
        with self.assertRaises(ValueError):
            profiles("850/1200")

    def test_transfer_and_full_gradient(self):
        args = SimpleNamespace(width=64, layers=1)
        model = Network(args)
        old = {k: v for k, v in model.net.state_dict().items()
               if k not in ("preference.weight", "discount.weight")}
        fresh = Network(args)
        fresh.transfer(old)
        self.assertTrue(all(p.requires_grad for p in fresh.parameters()))
        x = torch.randn(3, 2289)
        x[:, 6:59] = 1
        torch.testing.assert_close(fresh.net(x), model.net(x))
        logits, values, (_, hist) = fresh(x)
        (logits.sum() + values.sum() + hist.sum()).backward()
        for p in fresh.parameters():
            self.assertIsNotNone(p.grad)
        self.assertGreater(fresh.net.preference.weight.grad.abs().sum().item(), 0)
        self.assertGreater(fresh.net.discount.weight.grad.abs().sum().item(), 0)
        with self.assertRaises(ValueError):
            fresh.transfer({})


if __name__ == "__main__":
    unittest.main()
