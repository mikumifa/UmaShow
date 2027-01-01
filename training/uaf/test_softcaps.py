"""V3 training, proposal and terminal scoring invariants."""
import os
from pathlib import Path
import unittest

import numpy as np
import torch

from env import ROOT
from softcaps import Calibrated, OFF, Student, WIDTH, sample_caps
from train_softcaps import Teacher
from tree import Tree


class Profiles(unittest.TestCase):
    def test_exact_grid(self):
        caps = sample_caps(128, 867)
        expected = {(0, s, 0, g, 0) for s in [0, *range(600, 1401, 100)]
                    for g in [0, *range(1000, 1501, 100)]}
        self.assertEqual(set(map(tuple, caps)), expected)
        self.assertEqual((caps.any(1) == 0).sum(), 21)
        np.testing.assert_array_equal(caps, sample_caps(128, 867))


class SoftCaps(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        forecasts = Path(os.environ.get("UAF_FORECASTS", ROOT / 'tmp/uaf-forecasts.json'))
        if not forecasts.exists():
            raise unittest.SkipTest("Generate support forecasts with training/uaf/forecasts.ts")
        inputs = Path(os.environ['UAF_INPUTS'])
        cls.env = Calibrated(Path(os.environ['UAF_LIBRARY']), inputs, forecasts)
        source = inputs / 'UmaShowMonteCarloUAF.onnx'
        cls.teacher = Teacher(source).eval()
        cls.student = Student(source, cls.teacher.state_dict()).eval()

    def paired(self):
        deck = self.env.sample(1, 135)[0]
        return [dict(deck, targets=caps, seed_offset=0)
                for caps in (OFF, [0, 600, 0, 1000, 0], [0, 900, 0, 1200, 0])]

    def test_validation(self):
        for invalid in ([0]*4, [0, 601, 0, 0, 0], [0, 0, 0, 900, 0],
                        [0, 1500, 0, 0, 0], [0, 0, 0, 1600, 0], [600]*5, [0, 600.5, 0, 0, 0]):
            with self.assertRaises(RuntimeError):
                self.env.reset(1, 135, decks=[dict(self.paired()[0], targets=invalid)])

    def test_full_trunk_and_inputs(self):
        self.env.reset(3, 135, decks=self.paired())
        x = torch.from_numpy(self.env.observe())
        self.assertEqual(x.shape, (3, WIDTH))
        torch.testing.assert_close(x[:, :2249], x[:1, :2249].expand(3, -1))
        self.assertFalse(torch.equal(x[0], x[1]))
        out = self.student(x)
        torch.testing.assert_close(out[:, :53], self.teacher(x)[:, :53])
        out.square().mean().backward()
        for p in self.student.weights.parameters():
            self.assertTrue(p.requires_grad and p.grad is not None and torch.isfinite(p.grad).all())
        self.assertGreater(self.student.weights['inputheadGlobal1'].grad.abs().max(), 0)

    @torch.no_grad()
    def test_tree_targets_follow_children(self):
        self.env.reset(3, 135, decks=self.paired())
        tree = Tree(self.env, self.student)
        seen = []
        def predict(x, y):
            seen.append(x[:, 2249:2279:6].sum(1))
            y[:] = self.student(torch.from_numpy(x)).numpy()
        tree.predict = predict
        tree.run(np.array([43]*3), budget=64, candidates=4, depth=3)
        self.assertGreater(len(seen), 1)
        for rows in seen:
            self.assertTrue(np.isin(rows, [0., 2.]).all())
        self.assertTrue((np.concatenate(seen[1:]) == 2).any())

    def test_price_same_trajectory(self):
        self.env.reset(3, 135, decks=self.paired())
        for _ in range(78):
            x = self.env.observe()
            actions = np.argmax(x[:, 6:59], axis=1).astype(np.int32)
            # Repeatedly train stamina and recover on risky turns. Always
            # taking the first legal action would only train uncapped speed.
            actions[x[:, 7] > 0] = 1
            actions[(x[:, 56] > 0) & (x[:, 1121 + 20 + 7] > .1)] = 50
            metrics = self.env.step(actions)
            if np.all(metrics[:, 0] > 0):
                break
        else:
            self.fail("Missing terminal reward")
        loss = self.env.discounts()
        np.testing.assert_array_equal(loss[0], 0)
        self.assertGreater(loss[1].sum(), 0)
        np.testing.assert_array_equal(metrics[:, 0] + loss.sum(1), np.full(3, metrics[0, 0]))

    def test_skill_balance_and_score_under_caps(self):
        self.env.reset(3, 135, decks=self.paired())
        for _ in range(78):
            x = self.env.observe()
            pt, reserved, owned, rate, score = x[:, 2279:2284].T
            np.testing.assert_array_equal(reserved, 0)
            self.assertTrue(np.all(np.isclose(rate * 2, 2.2) | np.isclose(rate * 2, 2.42)))
            np.testing.assert_allclose(score * 10000, pt * 4000 * rate * 2 + owned * 1000,
                                       rtol=1e-6, atol=.002)
            np.testing.assert_allclose(x[:, 239], score * 2, atol=1e-6)
            np.testing.assert_allclose(x[:, 240], rate * 2 - 2, atol=1e-6)
            metrics = self.env.step(np.full(3, 50, np.int32))
            if np.all(metrics[:, 0] > 0):
                np.testing.assert_array_equal(metrics[:, 2], np.full(3, metrics[0, 2]))
                return
        self.fail("Missing terminal reward")
