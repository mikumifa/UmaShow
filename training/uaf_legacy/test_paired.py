"""Policy, RNG and credit assignment invariants for paired continuations."""
import os
from pathlib import Path
import unittest

import numpy as np
import torch

from env import Careers, ROOT
from paired import Branches, clipped_loss, paired_targets, stratify
from train import legal_logits, play, raw_advantages
from transformer import UafTransformer


class TestReturns(unittest.TestCase):
    def test_long_horizon_and_fork_boundary(self):
        v = torch.zeros(61, 2)
        live = torch.ones_like(v, dtype=torch.bool)
        live[2:, 1] = False
        final = torch.tensor([1., 3.])
        ordinary = raw_advantages(v, live, final, .99)
        self.assertAlmostEqual(ordinary[0, 0].item(), .99 ** 60, places=5)
        self.assertAlmostEqual(ordinary[0, 1].item(), 2.97, places=5)
        self.assertFalse(ordinary[2:, 1].any())
        fork = (torch.tensor([30, -1]), torch.tensor([2., 0.]), .75)
        paired = raw_advantages(v, live, final, .99, fork)
        torch.testing.assert_close(paired[30:], ordinary[30:])
        torch.testing.assert_close(paired[:, 1], ordinary[:, 1])
        self.assertAlmostEqual(paired[0, 0].item(), .25 * .99**60 + .75 * 2. * .99**30, places=5)

    def test_legal_strata_and_padding(self):
        p = torch.tensor([[.5, .3, .15, .05, 0.], [0., .3, 0., .7, 0.], [0., 0., 1., 0., 0.]])
        ids, mass = stratify(p.log(), torch.Generator().manual_seed(12))
        self.assertTrue((p.gather(1, ids) > 0).all())
        self.assertIn(ids[0, 2].item(), (2, 3))
        torch.testing.assert_close(mass, torch.tensor([[.5, .3, .2], [.7, .3, 0.], [1., 0., 0.]]))

    def test_common_shock_cancels_and_gradient_matches_full_policy(self):
        p = torch.tensor([[.5, .3, .15, .05]])
        scores = torch.tensor([[1., 2., 4., -3.]])
        old = p.log()
        params = old.clone().requires_grad_()
        mass = torch.tensor([[.5, .3, .2]])
        losses, means = [], []
        for tail in (2, 3):
            indices = [0, 1, tail]
            y = scores[:, None, indices]
            mean, adv = paired_targets(y, mass)
            _, noisy = paired_targets(y + torch.tensor([[[-5.], [7.]]]), mass)
            torch.testing.assert_close(noisy, adv)
            weight = p[0, tail] / mass[0, 2]
            means.append(weight * mean)
            losses.append(weight * clipped_loss(params.log_softmax(1)[:, indices], old[:, indices], mass, adv))
        torch.testing.assert_close(sum(means), (scores * p).sum(1))
        actual, = torch.autograd.grad(sum(losses), params)
        expected, = torch.autograd.grad(-(params.softmax(1) * scores).sum(), params)
        torch.testing.assert_close(actual, expected)


class TestPairedNative(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        lib = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-pair-build/libuaf_env.so"))
        cls.env = Careers(lib, Path(__file__).with_name("decks.json"), source)
        torch.manual_seed(505)
        cls.model = UafTransformer(64, 1).eval()

    @torch.no_grad()
    def test_shared_draws_and_independent_main_rng(self):
        self.env.reset(4, 9011)
        b = Branches(self.env, self.model, 4, 9011, 2, 4, False)
        b.schedule = {0: [0, 3]}
        x = torch.from_numpy(self.env.observe())
        b.capture(0, x, legal_logits(x, self.model(x)).log_softmax(1))
        seeds = np.array([28, 153], dtype=np.uint64)
        a = np.array([[50, 51, 50], [51, 50, 51]])
        y = b.simulate(seeds, a)
        np.testing.assert_array_equal(y[:, :, 0], y[:, :, 2])
        np.testing.assert_array_equal(b.simulate(seeds, a[:, [1, 2, 0]]), y[:, :, [1, 2, 0]])
        self.assertFalse(np.array_equal(b.simulate(seeds + 1, a), y))
        with self.assertRaisesRegex(RuntimeError, "Illegal comparison"):
            b.simulate(seeds, a + 10)
        rest = np.full(4, 50, np.int32)
        self.env.step(rest)
        after = self.env.observe()
        self.env.reset(4, 9011)
        self.env.step(rest)
        np.testing.assert_array_equal(self.env.observe(), after)
        with self.assertRaisesRegex(RuntimeError, "Invalid comparison"):
            b.simulate(seeds, a)

    def test_main_rollouts_unchanged_and_prefix_only(self):
        b = Branches(self.env, self.model, 4, 9011, 2, 3, False)
        b.schedule = {3: [1], 14: [2]}
        options = dict(temperature=1., center=30000, scale=5000, gae_lambda=.99)
        torch.manual_seed(193)
        before, original = play(self.env, self.model, 4, 9011, **options)
        torch.manual_seed(193)
        after, paired = play(self.env, self.model, 4, 9011, branches=b, **options)
        np.testing.assert_array_equal(after, before)
        for k in [0, 1, 2, 4]:
            torch.testing.assert_close(original[k], paired[k])
        self.assertEqual(b.stats["rollouts"], 18)
        self.assertTrue(torch.isfinite(paired[3]).all())
        self.assertTrue((paired[5] != paired[4]).any())
        torch.testing.assert_close(paired[5][60:], paired[4][60:])


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
