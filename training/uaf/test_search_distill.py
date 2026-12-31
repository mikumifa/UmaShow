"""Search labels, independent draws, and the ordinary PPO path."""
import os
from pathlib import Path
from types import SimpleNamespace
import unittest

import numpy as np
import torch

from env import Careers, ROOT
from scale import optimize
from search_distill import SearchDistillBranches, search_policy
from train import play
from transformer import UafTransformer


class Pool:
    def __init__(self):
        self.calls = []
        self.winner = 52

    def simulate(self, branches, seeds, actions, selected, out, grouped):
        self.calls.append(set(seeds))
        # Pilot always favours 0. Every other call confirms with new draws.
        winner = 0 if len(self.calls) % 2 else self.winner
        out[:] = 32000 + 1000 * (actions[:, None, :] == winner)
        return {"predicted_rows": 0}


class TestSearchPolicy(unittest.TestCase):
    def test_paired_uncertainty_mask_and_detached_teacher(self):
        delta = torch.tensor([[0., 100., 100., 2000.]], requires_grad=True)
        se = torch.tensor([[0., 0., 50., 0.]])
        legal = torch.tensor([[True, True, True, False]])
        target = search_policy(delta, se, legal, 50., 2.)
        self.assertFalse(target.requires_grad)
        self.assertEqual(target[0, 3].item(), 0.)
        torch.testing.assert_close(target[0, :3], torch.tensor([0., 2., 0.]).softmax(0))
        for mask, temp, penalty in [(torch.zeros_like(legal), 50., 2.), (legal, 0., 2.), (legal, 50., -1.)]:
            with self.assertRaises(ValueError):
                search_policy(delta, se, mask, temp, penalty)
        with self.assertRaises(RuntimeError):
            search_policy(delta * float("nan"), se, legal, 50., 2.)

    def test_recompute_from_confirmation_and_rescue_underflowed_action(self):
        b = object.__new__(SearchDistillBranches)
        b.pool, b.decisions, b.stats = Pool(), 0, {}
        b.device, b.repeats = torch.device("cpu"), 1024
        b.temperature, b.penalty = 50., 2.
        b.rng = np.random.default_rng(715)
        b.states = torch.ones(2, 59)
        logits = (-3 * torch.arange(53).float()).repeat(2, 1).requires_grad_()
        old = logits.detach().log_softmax(1)
        self.assertEqual(old.exp()[0, 52].item(), 0.)
        for winner in (52, 15):
            b.pool.winner = winner
            self.assertIsNone(b.estimate(old, np.arange(2), 30000, 5000))
            self.assertTrue(b.pool.calls[-2].isdisjoint(b.pool.calls[-1]))
            self.assertTrue((b.target[:, winner] > .999).all())
            self.assertEqual(b.stats["rollouts"], 2*4*1024)
            self.assertEqual(b.stats["confirmed_fraction"], 1.)
            self.assertEqual(b.distill_stats["outside_top3_rate"], 1.)
            loss = b.surrogate(logits.log_softmax(1), torch.arange(2))
            grad, = torch.autograd.grad(loss, logits)
            self.assertTrue((grad[:, winner] < -.49).all())

    def test_ordinary_ppo_batch_and_shared_optimizer_steps(self):
        source = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        lib = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-pair-four-build/libuaf_env.so"))
        env = Careers(lib, Path(__file__).with_name("decks.json"), source)
        torch.manual_seed(123)
        model = UafTransformer(64, 1)
        b = SearchDistillBranches(env, model, 4, 9011, 2, 1024, False, candidates=4,
                                  temperature=50., penalty=2.)
        b.pool = Pool()
        b.schedule = {3: [1], 14: [2]}
        opts = dict(temperature=1., center=30000, scale=5000, gae_lambda=.99)
        torch.manual_seed(193)
        before, plain = play(env, model, 4, 9011, **opts)
        torch.manual_seed(193)
        after, batch = play(env, model, 4, 9011, branches=b, **opts)
        np.testing.assert_array_equal(after, before)
        self.assertEqual(len(batch), 5)
        for lhs, rhs in zip(plain, batch):
            torch.testing.assert_close(lhs, rhs, rtol=0, atol=0)
        self.assertFalse(b.target[~b.states[:, 6:59].bool()].any())
        args = SimpleNamespace(pair_weight=.5, batch_size=200, micro_batch=64,
                               entropy=.005, bf16=False)
        adam = torch.optim.Adam(model.parameters(), lr=1e-5)
        frozen = b.target.clone()
        optimize(model, adam, batch, args, 1e-5, branches=b)
        self.assertGreater(b.stats["paired_steps"], 0)
        self.assertEqual(b.stats["optimizer_steps"], b.stats["paired_steps"])
        self.assertEqual(next(iter(adam.state.values()))["step"], b.stats["optimizer_steps"])
        torch.testing.assert_close(frozen, b.target)


if __name__ == "__main__":
    unittest.main()
