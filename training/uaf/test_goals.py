"""Within-lineup objectives, shared policy, schedule and search invariants."""
import json
import os
from pathlib import Path
import unittest

import numpy as np
import torch

from env import Careers, ROOT
from goals import GoalBranches, Payoff, policy, training_rows
from lineups import DISTANCE, STYLE, Matched, cutoffs, repeat, summarize
from retained_eval import choice_changes, contrast, retained
from transformer import UafTransformer
from tree import Tree
from upper import LEVELS, upper


class TestObjective(unittest.TestCase):
    def test_rank_inside_each_seed_and_lineup(self):
        x = np.array([[[1, 9], [21, 29]], [[3, 5], [9, 11]]])
        np.testing.assert_allclose(retained(x, 20), [7., 20.])
        report = contrast("model", x, x[:1], 20)
        self.assertEqual(report["score"], 13.5)
        self.assertEqual(report["delta"], -5.5)
        self.assertEqual(report["lineups_won"], 0)
        with self.assertRaises(ValueError):
            contrast("model", x, x[:, :, :1], 20)

    def test_fractional_boundary_and_ties(self):
        scores = [1, 3, 5, 5]
        self.assertAlmostEqual(upper(scores, 60)[1].mean(), (5 + 5 + .4 * 3) / 2.4)
        self.assertEqual(upper(scores, 100)[1].mean(), np.mean(scores))
        self.assertEqual(upper(scores, 20)[1].mean(), 5)
        for bad in ([], [np.nan], [np.inf]):
            with self.assertRaises(ValueError):
                upper(bad, 20)

    def test_weak_lineup_cannot_disappear(self):
        baseline = np.array([[100, 110, 120, 130, 140], [500, 510, 520, 530, 540]])
        improved = baseline.copy()
        improved[0, -1] += 20
        np.testing.assert_array_equal(cutoffs(baseline, 40), [130, 530])
        np.testing.assert_array_equal(cutoffs(baseline, 100), [0, 0])
        for p in LEVELS:
            result, details = summarize(improved, baseline, p)
            self.assertEqual(details[1]["vs_start"], 0)
            self.assertAlmostEqual(result["vs_start"], 200/p)
        self.assertEqual(upper(improved.flatten(), 20)[1].mean(),
                         upper(baseline.flatten(), 20)[1].mean())
        with self.assertRaises(ValueError):
            cutoffs(baseline, 50)

    def test_floor_is_fixed_across_moves_and_follows_snapshot_order(self):
        b = object.__new__(GoalBranches)
        b.records = [(0, 1), (1, 0)]
        b.floors = np.array([30000, 35000])
        b.factors = np.ones(2)
        scores = np.array([[[35000, 35000], [32000, 37000]]] * 3)
        values = b.utility(scores, np.array([0, 1, 0]))
        np.testing.assert_array_equal(values[0], values[2])
        self.assertGreater(values[0, 1].mean(), values[0, 0].mean())
        self.assertLess(values[1, 1].mean(), values[1, 0].mean())
        payoff = Payoff(b.floors, "cpu")
        np.testing.assert_array_equal(payoff.terminal(torch.tensor([33000., 33000.])), [3000., 0.])
        self.assertTrue(torch.isfinite(payoff.baseline(torch.zeros(2, 56))).all())

    def test_no_gradient_when_no_action_survives(self):
        b = object.__new__(GoalBranches)
        b.device, b.stats = torch.device("cpu"), {}
        b.temperature, b.penalty = 20., 2.
        b.states = torch.ones(2, 59)
        b.old = torch.zeros(2, 53).log_softmax(1)
        base = np.zeros((2, 53, 32))
        refined = np.zeros((3, 32, 4))
        refined[-1, :, 1] = 3000.
        b.targets(base, np.array([[0, 1, 2, 3]] * 2), np.array([1, 2]), refined, None, 0, 0)
        logits = torch.randn(2, 53, requires_grad=True)
        b.surrogate(logits.log_softmax(1), torch.arange(2)).backward()
        self.assertFalse(logits.grad[0].any())
        self.assertTrue(logits.grad[1].any())


class TestGoals(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        lib = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-goals-build/libuaf_env.so"))
        cls.env = Careers(lib, Path(__file__).with_name("decks.json"), d)
        cls.sampler = Matched(cls.env.pool, (d or ROOT / "src/renderer/data") / "race_planner_data.json",
                              ROOT / "assets/data/auto_research_catalog.json")
        cls.base = UafTransformer(64, 1).eval()
        cls.saved = dict(data=dict(width=64, layers=1), model=cls.base.state_dict())

    def test_matching_and_repeat(self):
        lineups = self.sampler.sample(0, 1000)
        self.assertEqual(lineups, self.sampler.sample(0, 1000))
        for i, d in enumerate(lineups):
            dist, style = self.sampler.templates[i % 6]["name"].split("·")
            apt = self.sampler.aptitudes[d["uma"] // 100]
            self.assertGreaterEqual(min(apt["turf"], apt[DISTANCE[dist][0]], apt[STYLE[style][0]]), 6)
            chars = {self.env.pool.chara[c // 10] for c in d["cards"]}
            self.assertEqual(len(chars), 6)
            self.assertNotIn(d["uma"] // 100, chars)
        self.assertNotIn(30168, self.sampler.templates[1]["swaps"]["1"])
        self.assertEqual(repeat(lineups[:2], 2), [lineups[0], lineups[0], lineups[1], lineups[1]])

    def test_unchanged_goals_choose_identical_actions(self):
        model = policy(self.saved, "cpu")
        report = choice_changes(self.env, model, self.sampler.sample(120, 2), 4, 1234)
        self.assertGreater(report["decisions"], 0)
        self.assertEqual(report["changed"], {p: 0 for p in LEVELS})
        self.assertEqual(model.goal[0].item(), 1.)

    def test_every_version_exposes_and_skips_its_own_fixed_races(self):
        db = json.loads(self.env.database.read_text(encoding="utf-8"))["umas"]
        pool = self.env.pool
        decks, expected = [], np.zeros((len(db), 78), dtype=bool)
        for i, (key, uma) in enumerate(db.items()):
            cid = int(key) // 100
            d = pool.draw(i)
            # All six templates contain El Condor Pasa. Supply a legal
            # replacement when exercising a trainee excluded by every template.
            support = {pool.chara[c // 10] for c in d["cards"]}
            if cid in support:
                substitute = next(c for c in pool.chara if pool.chara[c] not in support)
                d["cards"] = [substitute * 10 if pool.chara[c // 10] == cid else c
                              for c in d["cards"]]
            decks.append(dict(d, uma=int(key), grades=pool.grades[cid]))
            expected[i, uma["races"] + [11, 73, 75, 77]] = True
        self.env.reset(len(db), 333, decks=decks)
        np.testing.assert_array_equal(self.env.observe()[:, 138:216], expected)
        decisions = np.zeros_like(expected)
        for _ in range(78):
            decisions |= self.env.observe()[:, 60:138].astype(bool)
            if self.env.step(np.full(len(db), 50, np.int32))[:, 0].all():
                break
        np.testing.assert_array_equal(decisions, ~expected)

    def test_adapter_identity_and_select(self):
        self.env.reset(6, 425)
        x = torch.from_numpy(self.env.observe())
        net = policy(self.saved, "cpu")
        for p in LEVELS:
            torch.testing.assert_close(net.select(p)(x), self.base(x), atol=0, rtol=0)
        self.assertTrue(all(p.requires_grad for p in net.parameters()))
        torch.nn.init.normal_(net.adapter[-1].weight)
        self.assertFalse(torch.equal(net.select(100)(x), self.base(x)))
        values = [net.select(p).rollout_policy(x) for p in LEVELS]
        self.assertEqual(len(torch.stack(values).unique(dim=0)), 5)
        with self.assertRaises(ValueError):
            net.select(50)

    def test_mixed_goals_share_opening_and_follow_the_branch(self):
        tagged, decks, levels = training_rows(self.sampler.sample(600, 2), 2)
        self.assertEqual(len(tagged), 10)
        self.env.reset(len(decks), 999, decks=decks)
        x = torch.from_numpy(self.env.observe())
        torch.testing.assert_close(x[:, 1:6], torch.eye(5).repeat_interleave(4, dim=0))
        plain = x.clone()
        plain[:, 1:6] = 0.
        torch.testing.assert_close(plain, plain[:4].repeat(5, 1), atol=0, rtol=0)
        net = policy(self.saved, "cpu")
        torch.nn.init.normal_(net.adapter[-1].weight)
        mixed = net(x)
        for i, p in enumerate(levels[::2]):
            selected = net.select(p)(plain)
            rows = slice(i*4, (i+1)*4)
            torch.testing.assert_close(mixed[rows], selected[rows])
        tree = Tree(self.env, net.select(100))
        _, after = tree.compare(np.arange(len(decks)), np.array([[50, 51]] * len(decks)), 1)
        np.testing.assert_array_equal(after[:, 0, 0, 1:6], x[:, 1:6].numpy())
        np.testing.assert_array_equal(after[:, 0, 1, 1:6], x[:, 1:6].numpy())

    def test_goal_search_and_depth(self):
        self.env.reset(2, 475, decks=repeat(self.sampler.sample(16, 1), 2))
        tree = Tree(self.env, self.base)
        seeds = np.arange(2)
        for depth in (1, 3):
            args = dict(budget=64, depth=depth, finish=0)
            stats, values = tree.run(seeds, **args)
            other, transformed = tree.run(seeds, floors=[0, 80000], **args)
            np.testing.assert_array_equal(stats[0], other[0])
            np.testing.assert_array_equal(values[0], transformed[0])
            self.assertFalse(np.array_equal(values[1, :, 1], transformed[1, :, 1]))
            self.assertLessEqual(other[:, 3].max(), depth)
        with self.assertRaises(ValueError):
            tree.run(seeds, floors=[0])
