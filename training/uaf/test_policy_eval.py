"""Paired evaluation panels and action sampling independent of training."""
import os
from pathlib import Path
import unittest

import numpy as np
import torch

from env import Careers, ROOT
from policy_eval import GAMES, entropy, match_temperature, measure, panel_seed, summarize
from train import evaluate, play
from transformer import UafTransformer


class TestPolicyEval(unittest.TestCase):
    def test_milestones_are_balanced_disjoint_and_away_from_holdouts(self):
        panels = [panel_seed(i) for i in range(32, 40961, 32)]
        self.assertGreater(panels[0], 3700000000 + 12288 + 1536)
        self.assertLess(panels[-1] + GAMES, 4000000000)
        self.assertTrue((np.diff(panels) >= GAMES).all())
        ids = np.arange(panels[0], panels[0]+GAMES) % 6
        np.testing.assert_array_equal(np.bincount(ids), [2048]*6)
        for invalid in (-32, 0, 31, 40992):
            with self.assertRaises(ValueError):
                panel_seed(invalid)

    def test_paired_intervals_and_ties(self):
        before = np.array([31000., 34000., 37000., 40000.])
        result = summarize(before + 100, before)
        self.assertEqual(result["vs_start_low95"], 100.)
        self.assertEqual(result["vs_start_high95"], 100.)
        self.assertEqual(result["win_rate"], 1.)
        self.assertEqual(summarize(before, before)["tie_rate"], 1.)
        with self.assertRaises(ValueError):
            summarize(before, before[:1])

    def test_temperature_control_preserves_action_order(self):
        logits = torch.tensor([[4., 3., -1e9, 0.], [1., 4., 5., 0.]])
        for temperature in (.65, 1., 1.5):
            fitted = match_temperature(logits, entropy(logits, temperature))
            self.assertAlmostEqual(fitted, temperature, places=5)
            torch.testing.assert_close((logits / fitted).argsort(1), logits.argsort(1))
        with self.assertRaises(ValueError):
            match_temperature(logits, 5.)

    def test_replay_sampling_and_match_greedy_evaluator(self):
        source = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        lib = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-pair-four-build/libuaf_env.so"))
        env = Careers(lib, Path(__file__).with_name("decks.json"), source)
        model = UafTransformer(64, 1).eval()
        seed = panel_seed(32)
        rng = torch.get_rng_state()
        sampled = measure(env, model, 8, seed, True)
        torch.testing.assert_close(torch.get_rng_state(), rng)
        np.testing.assert_array_equal(sampled, measure(env, model, 8, seed, True))
        greedy = measure(env, model, 8, seed, False)
        np.testing.assert_array_equal(greedy, evaluate(env, model, 8, seed))
        self.assertTrue((greedy[:, 0] != sampled[:, 0]).any())
        with self.assertRaises(ValueError):
            play(env, model, 8, seed, temperature=1., eval_generator=torch.Generator())


if __name__ == "__main__":
    unittest.main()
