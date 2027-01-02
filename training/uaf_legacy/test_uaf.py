"""Run on the training host with UAF_INPUTS pointing to the pinned data."""
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import torch

from env import Careers, ROOT
from model import UafModel, UafBoard
from train import advantages, legal_logits


class TestTraining(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inputs = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        cls.source = (inputs or ROOT / "training/teachers") / "UmaShowMonteCarloUAF.onnx"
        library = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-build/libuaf_env.so"))
        cls.env = Careers(library, Path(__file__).with_name("decks.json"), inputs)

    def setUp(self):
        self.env.reset(8, 700)

    def test_race_aptitudes_entry_fans_and_fallback(self):
        # Special Week has no suitable race on turn 13. On turn 23 her
        # only suitable event is G1, whereas Suzuka can also choose OP.
        pool = self.env.pool
        week, suzuka = [
            next(d for seed in range(4096) if (d := pool.draw(seed))["uma"] // 100 == cid)
            for cid in (1001, 1002)
        ]
        with patch.object(pool, "draw", side_effect=[week, week, suzuka, suzuka]):
            self.env.reset(4, 200)

        def check(grades):
            x = self.env.observe()
            np.testing.assert_array_equal(x[:, 2217 + 14] * 4, grades)
            np.testing.assert_array_equal(x[:, 6 + 52], np.array(grades) > 0)

        rest = np.full(4, 50, np.int32)
        for _ in range(12):  # Debut turn 11 is automatic and awards 700 fans.
            self.env.step(rest)
        check([0, 0, 4, 4])
        with self.assertRaisesRegex(RuntimeError, "Illegal action"):
            self.env.step(np.array([52, 50, 50, 50], np.int32))
        for _ in range(4):
            self.env.step(rest)
        check([4, 4, 4, 4])
        # Only rows 1 and 3 earn enough for the 1,000-fan G1.
        self.env.step(np.array([50, 52, 50, 52], np.int32))
        for _ in range(5):
            self.env.step(rest)
        check([0, 1, 4, 1])
        with self.assertRaisesRegex(RuntimeError, "Illegal action"):
            self.env.step(np.array([52, 52, 52, 52], np.int32))
        check([0, 1, 4, 1])
        self.env.step(np.array([50, 52, 52, 52], np.int32))

    def test_uniform_legal_actions_to_terminal(self):
        rng = np.random.default_rng(917)
        for _ in range(78):
            x = self.env.observe()
            self.assertTrue(np.isfinite(x).all())
            legal = x[:, 6:59] > 0
            np.testing.assert_array_equal(legal[:, 52], x[:, 2217 + 14] > 0)
            np.testing.assert_array_equal(legal.any(1), x.any(1))
            actions = (rng.random(legal.shape) * legal).argmax(1).astype(np.int32)
            metrics = self.env.step(actions)
            if metrics[:, 0].all():
                self.assertFalse(self.env.observe().any())
                return
        self.fail("Random legal actions failed to finish")

    def test_input_alignment_and_mask(self):
        x = torch.from_numpy(self.env.observe())
        preview = x[:, 1121:2121].reshape(-1, 50, 20)
        torch.testing.assert_close(preview[:, :, 8:11].sum(2), x[:, 6:56])
        # Zero consultations must exactly match the displayed training values.
        torch.testing.assert_close(preview[:, :5, :7], x[:, 517:552].reshape(-1, 5, 7))
        torch.testing.assert_close(preview[:, :5, 8:11], x[:, 284:299].reshape(-1, 5, 3))
        self.assertFalse(preview[x[:, 6:56] == 0].any())
        illegal = x[:, 6:59] == 0
        logits = legal_logits(x, illegal.float() * 10000)
        self.assertFalse(logits.softmax(1)[illegal].any())
        with self.assertRaises(RuntimeError):
            self.env.step(np.full(8, 53, np.int32))
        np.testing.assert_array_equal(x.numpy(), self.env.observe())

    def test_six_lineups_random_trainees_and_limit_breaks(self):
        pool = self.env.pool
        self.assertEqual(len(pool.templates), 6)
        levels = [set() for _ in range(6)]
        trainees = set()
        for seed in range(3000):
            deck = pool.draw(seed)
            self.assertEqual(deck, pool.draw(seed))
            supports = [pool.chara[c // 10] for c in deck["cards"]]
            self.assertEqual(len(set(supports)), 6)
            self.assertNotIn(deck["uma"] // 100, supports)
            trainees.add(deck["uma"])
            for slot, card in enumerate(deck["cards"]):
                levels[slot].add(card % 10)
        self.assertEqual(levels, [set(range(5))] * 6)
        self.assertGreater(len(trainees), 100)
        batch = self.env.observe()
        self.env.reset(3, 702)
        np.testing.assert_array_equal(batch[2:5], self.env.observe())

    def test_residual_identity_and_card_permutation(self):
        x = torch.from_numpy(self.env.observe())
        model = UafBoard(self.source)
        base = UafModel(self.source)
        base.verify(self.source.read_bytes(), x[:, :1121])
        torch.testing.assert_close(model(x), base(x))
        # Exercise the branch even before training.
        torch.nn.init.normal_(model.train_score[-1].weight, std=0.05)
        swapped = x.clone()
        swapped[:, 587:1121] = x[:, 587:1121].reshape(-1, 6, 89).flip(1).flatten(1)
        swapped[:, 2121:2217] = x[:, 2121:2217].reshape(-1, 6, 16).flip(1).flatten(1)
        torch.testing.assert_close(model(x), model(swapped), rtol=2e-4, atol=2e-4)

    def test_variable_length_advantages(self):
        values = torch.tensor([[1., 1.], [2., 500.]])
        valid = torch.tensor([[True, True], [True, False]])
        # The short career terminates at t=0. Its padding has no contribution.
        expected = torch.tensor([1 + 0.95 * 2, 4., 2.])
        expected = (expected - expected.mean()) / expected.std(unbiased=False)
        torch.testing.assert_close(advantages(values, valid, torch.tensor([4., 5.])), expected)

    def test_seeded_full_careers(self):
        def finish():
            for _ in range(78):
                metrics = self.env.step(np.full(8, -1, np.int32))
                if metrics[:, 0].all():
                    self.assertFalse(self.env.observe().any())
                    return metrics
            self.fail("Episode did not finish")

        expected = finish()
        self.env.reset(8, 700)
        np.testing.assert_array_equal(expected, finish())


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
