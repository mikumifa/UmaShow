"""Coverage, paired sampling, allocation and PPO signals for adaptive branches."""
import unittest

import numpy as np
import torch

from adaptive import BLOCK, AdaptiveBranches, allocate, confirmed_targets, legal_groups, unpack
from paired import clipped_loss


class TestAdaptive(unittest.TestCase):
    def test_all_legal_even_with_underflow_and_padding(self):
        rng = np.random.default_rng(19)
        legal = np.arange(53)[None] <= np.arange(53)[:, None]
        logp = rng.normal(size=legal.shape)
        logp[:, 0] = -1.e5
        order, rows, groups = legal_groups(logp, legal)
        self.assertTrue(legal[rows[:, None], groups].all())
        for i, ids in enumerate(order):
            np.testing.assert_array_equal(np.sort(ids), np.flatnonzero(legal[i]))
        scores = np.repeat((groups+100)[:, None], BLOCK, axis=1)
        result = unpack(order, scores, 53)
        np.testing.assert_array_equal(result[:, :, 0], legal * (100+np.arange(53)))
        scores[0, 0, 0] = 0
        with self.assertRaisesRegex(RuntimeError, "coverage"):
            unpack(order, scores, 53)

    def test_competitive_outsider_and_more_draws_for_close_decisions(self):
        order = [np.arange(6)] * 2
        pilot = np.full((2, 6, BLOCK), 30000)
        pilot[:, 0] += 500
        pilot[:, 5] += np.tile([0, 100], BLOCK//2)
        pilot[1, 5] += 450
        groups, extra, flags = allocate(order, pilot, 40)
        np.testing.assert_array_equal(groups[:, 2], [5, 5])
        self.assertTrue(flags.all())
        self.assertGreater(extra[1], extra[0])
        self.assertEqual(extra.sum(), 40)
        self.assertGreaterEqual(extra.min(), 4)

    def test_weighted_value_and_policy_gradient_use_only_fresh_scores(self):
        p = torch.tensor([[.50, .25, .15, .08, .02]], dtype=torch.float64)
        q = torch.tensor([[200., 190., 240., 205., 250.]], dtype=torch.float64)
        base = np.repeat(q.numpy()[:, :, None], BLOCK, axis=2)
        ids = np.array([[0, 1, 4, 2]])
        more = np.repeat(base[0, ids[0]].T[None], 8, axis=0)
        value, adv, gain, stats = confirmed_targets(base, ids, [8], more, p.numpy())
        self.assertAlmostEqual(value[0], (q*p).sum().item())
        self.assertEqual(gain[0], 50.)
        self.assertEqual(stats["gap_se"], 0.)
        w = p.log().requires_grad_()
        loss = clipped_loss(w.log_softmax(1), p.log(), p, torch.from_numpy(adv))
        expected, = torch.autograd.grad(-(w.softmax(1)*q).sum(), w)
        actual, = torch.autograd.grad(loss, w)
        torch.testing.assert_close(actual, expected)
        # A common shock in the extra trials should not move paired advantages.
        _, other, _, _ = confirmed_targets(base, ids, [8], more + 4000, p.numpy())
        np.testing.assert_allclose(adv, other)

    def test_all_actions_confirmed_and_pilot_winner_can_lose(self):
        class Pool:
            def __init__(self):
                self.seeds = []

            def simulate(self, branches, seeds, actions, selected, out, grouped):
                self.seeds.append(set(seeds))
                # The lowest-prior action wins the pilot but loses confirmation.
                out[:] = 32000 + (1 if len(self.seeds) == 1 else -1) * actions[:, None, :]
                return {"predicted_rows": 0}

        b = object.__new__(AdaptiveBranches)
        b.pool, b.decisions, b.stats = Pool(), 0, {}
        b.device, b.repeats = torch.device("cpu"), 1024
        b.rng = np.random.default_rng(167)
        b.states = torch.ones(3, 59)
        p = (-torch.arange(53).float()).softmax(0).expand(3, -1)
        result = b.estimate(p.log(), np.arange(3), 30000, 5000)
        self.assertTrue(b.pool.seeds[0].isdisjoint(b.pool.seeds[1]))
        self.assertTrue((b.duel[:, 1] == 52).all())
        self.assertFalse(b.gain.any())
        self.assertTrue((b.advantage[:, 52] < 0).all())
        self.assertEqual(b.stats["rollouts"], 3*4*1024)
        self.assertEqual(b.stats["confirmed_fraction"], 1.)
        self.assertEqual(b.stats["screened_fraction"], 1.)
        self.assertEqual(b.stats["legal_actions"], 3*53)
        torch.testing.assert_close(result, (p*(2000-torch.arange(53))).sum(1)/5000)


if __name__ == "__main__":
    unittest.main()
