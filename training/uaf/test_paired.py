"""Policy, RNG and credit assignment invariants for paired continuations."""
import ctypes as ct
import os
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import torch

from env import Careers, ROOT
from paired import Branches, clipped_loss, paired_targets, stratify
from rollout_pool import RolloutPool, cpu_sets
from train import legal_logits, play, raw_advantages
from transformer import UafTransformer
from tree_scale import ppo_anchor


class TestCpuSets(unittest.TestCase):
    @patch("os.sched_getaffinity", return_value={0, 1, 2, 3, 8, 9, 10, 11}, create=True)
    def test_one_disjoint_group_per_gpu(self, _):
        self.assertEqual(cpu_sets(None, 2), [None, None])
        self.assertEqual(cpu_sets("0-1,8,9;2-3,10-11", 2), [{0, 1, 8, 9}, {2, 3, 10, 11}])
        for spec in ("2-3", "0-1;1-3", "2;8-7", "0;4", "0;"):
            with self.assertRaises(ValueError):
                cpu_sets(spec, 2)


class TestPpoAnchor(unittest.TestCase):
    def test_evaluation_only_never_passes_a_model_to_ppo(self):
        reference = object()
        for completed in (0, 1024, 4095, 4096, 5000):
            self.assertEqual(ppo_anchor(reference, completed, True), (None, 0.))

    def test_original_decay_and_plain_ppo(self):
        reference = object()
        model, weight = ppo_anchor(reference, 1024, False)
        self.assertIs(model, reference)
        self.assertAlmostEqual(weight, .075)
        self.assertEqual(ppo_anchor(reference, 0, False), (reference, .1))
        self.assertEqual(ppo_anchor(reference, 4096, False), (None, 0.))
        self.assertEqual(ppo_anchor(None, 0, False), (None, 0.))


class TestReturns(unittest.TestCase):
    def test_four_action_strata_and_expected_gradient(self):
        p = torch.tensor([[.45, .25, .15, .1, .05, 0.], [0., 0., 1., 0., 0., 0.]])
        ids, mass = stratify(p.log(), torch.Generator().manual_seed(13), candidates=4)
        torch.testing.assert_close(mass, torch.tensor([[.45, .25, .15, .15], [1., 0., 0., 0.]]))
        self.assertTrue((p.gather(1, ids) > 0).all())
        self.assertEqual(len(ids[0].unique()), 4)
        old = p[:1, :5].log()
        params = old.clone().requires_grad_()
        scores = torch.tensor([[1., 3., 2., -4., 5.]])
        means, losses = [], []
        for tail in (3, 4):
            cols = [0, 1, 2, tail]
            w = p[0, tail] / mass[0, 3]
            mean, adv = paired_targets(scores[:, None, cols], mass[:1])
            means.append(w * mean)
            losses.append(w * clipped_loss(params.log_softmax(1)[:, cols], old[:, cols], mass[:1], adv))
        torch.testing.assert_close(sum(means), (scores * old.exp()).sum(1))
        actual, = torch.autograd.grad(sum(losses), params)
        expected, = torch.autograd.grad(-(params.softmax(1) * scores).sum(), params)
        torch.testing.assert_close(actual, expected)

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

    def test_four_candidates_independent_chunks_and_replay(self):
        if not hasattr(self.env.native, "uaf_paired4"):
            self.skipTest("Rebuild uaf_env for the four-action ABI")
        self.env.reset(4, 9123)
        b = Branches(self.env, self.model, 4, 9123, 2, 35, False, candidates=4)
        b.schedule = {0: [0, 1, 3]}
        x = torch.from_numpy(self.env.observe())
        b.capture(0, x, legal_logits(x, self.model(x)).log_softmax(1))
        seeds = np.array([21, 122], dtype=np.uint64)
        choice = np.array([2, 0], dtype=np.int32)
        actions = np.array([[50, 51, 50, 51], [51, 50, 51, 50]], dtype=np.int32)
        scores = b.simulate(seeds, actions, choice)
        self.assertEqual(scores.shape, (2, 35, 4))
        np.testing.assert_array_equal(scores[:, :, :2], scores[:, :, 2:])
        self.assertFalse(np.array_equal(scores[:, :3], scores[:, 32:]))
        # A different partition of the same random stream must reproduce the final block.
        last = np.empty((2, 7, 4), dtype=np.int32)
        b._call(b.roll, seeds, actions, 7, choice, 28, last, count=2, outputs=1)
        np.testing.assert_array_equal(last, scores[:, 28:])
        np.testing.assert_array_equal(x.numpy(), self.env.observe())
        with self.assertRaisesRegex(RuntimeError, "Invalid comparison root"):
            b.simulate(seeds, actions, [3, 0])
        with self.assertRaises(ValueError):
            Branches(self.env, self.model, 4, 9123, 2, 2049, False, candidates=4)

    def test_four_candidates_select_only_requested_legal_roots(self):
        if not hasattr(self.env.native, "uaf_paired4"):
            self.skipTest("Rebuild uaf_env for the four-action ABI")
        b = Branches(self.env, self.model, 8, 9115, 3, 2, False, candidates=4)
        b.schedule = {5: [0, 1, 2, 3, 4, 5], 77: [6, 7]}
        opts = dict(temperature=1., center=30000, scale=5000, gae_lambda=.99)
        torch.manual_seed(913)
        plain, original = play(self.env, self.model, 8, 9115, **opts)
        torch.manual_seed(913)
        metrics, batch = play(self.env, self.model, 8, 9115, branches=b, **opts)
        np.testing.assert_array_equal(plain, metrics)
        for k in (0, 1, 2, 4):
            torch.testing.assert_close(original[k], batch[k])
        self.assertEqual(b.stats["rollouts"], 3 * 4 * 2)
        self.assertEqual(b.actions.shape, (3, 4))
        self.assertTrue((b.states[:, 6:59].gather(1, b.actions) > 0).all())
        self.assertEqual(torch.cat(b.partitions(2)).sort().values.tolist(), [0, 1, 2])
        self.assertTrue(torch.isfinite(b.policy_loss(self.model, torch.arange(3))))

    def test_threaded_rollouts_match_serial(self):
        if not hasattr(self.env.native, "uaf_paired4_parallel"):
            self.skipTest("Rebuild uaf_env for parallel simulation")
        self.env.reset(4, 9123)
        b = Branches(self.env, self.model, 4, 9123, 2, 16, False, candidates=4)
        b.schedule = {0: [0, 3]}
        x = torch.from_numpy(self.env.observe())
        b.capture(0, x, legal_logits(x, self.model(x)).log_softmax(1))
        seeds = np.array([18, 519], dtype=np.uint64)
        ids = np.array([1, 0], dtype=np.int32)
        actions = np.array([[50, 51, 50, 51], [51, 50, 51, 50]], dtype=np.int32)
        serial = b.simulate(seeds, actions, ids)
        scores = np.empty_like(serial)
        fn = self.env.native.uaf_paired4_parallel
        fn.restype = ct.c_char_p
        fn.argtypes = [*b.roll.argtypes[:-2], ct.c_int, *b.roll.argtypes[-2:]]
        try:
            b._call(fn, seeds, actions, 16, ids, 0, 3, scores, count=2, outputs=1)
        except RuntimeError as exc:
            if "requires an OpenMP build" in str(exc):
                self.skipTest(str(exc))
            raise
        np.testing.assert_array_equal(scores, serial)
        np.testing.assert_array_equal(self.env.observe(), x.numpy())
        with self.assertRaisesRegex(RuntimeError, "Non-finite rollout policy"):
            b._call(fn, seeds, actions, 16, ids, 0, 3, scores, count=2, outputs=1,
                    predict=lambda src, dst: dst.fill(np.nan))

    @unittest.skipUnless(torch.cuda.is_available() and torch.cuda.is_bf16_supported(),
                         "BF16 CUDA required")
    @torch.no_grad()
    def test_cuda_graph_uses_updated_weights_and_partial_batches(self):
        self.check_cuda_pool(False)
        self.check_cuda_pool(True)

    def check_cuda_pool(self, fast):
        if not hasattr(self.env.native, "uaf_paired4_parallel"):
            self.skipTest("Rebuild uaf_env for parallel simulation")
        self.env.reset(4, 9123)
        net = UafTransformer(64, 1).cuda()
        n = min(2, torch.cuda.device_count())
        pool = RolloutPool(self.env, net, n, 1, 256 if fast else 64, streams=2, fast=fast)
        try:
            b = Branches(self.env, net, 4, 9123, 2, 99, True, candidates=4, pool=pool)
            b.schedule = {0: [0, 3]}
            x = torch.from_numpy(self.env.observe()).cuda()
            b.capture(0, x, legal_logits(x, net(x)).log_softmax(1))
            seeds = np.array([18, 519], dtype=np.uint64)
            ids = np.array([1, 0], dtype=np.int32)
            actions = np.array([[50, 51, 50, 51], [51, 50, 51, 50]], dtype=np.int32)
            before = b.simulate(seeds, actions, ids)
            net.policy[-1].weight.mul_(1000)
            after = b.simulate(seeds, actions, ids)
            self.assertFalse(np.array_equal(before, after))
            serial = np.empty_like(after)
            pool.simulate(b, seeds, actions, ids, serial, devices=1)
            np.testing.assert_array_equal(after, serial)
            # The adaptive path splits rows rather than repetitions. Changing
            # device count must not alter a row's random draws or paired score.
            rows = np.arange(9) % 2
            grouped = np.zeros((len(rows), 32, 4), dtype=np.int32)
            pool.simulate(b, seeds[rows], actions[rows], ids[rows], grouped, grouped=True)
            np.testing.assert_array_equal(grouped, after[rows, :32])
            pool.simulate(b, seeds[rows], actions[rows], ids[rows], grouped, grouped=True, devices=1)
            np.testing.assert_array_equal(grouped, after[rows, :32])
            if fast:
                self.assertIs(pool.workers[0].net, pool.workers[1].net)
                self.assertIsNot(pool.workers[0].net, net)
                self.assertEqual(net.policy[-1].weight.dtype, torch.float32)
                worker = pool.workers[0]
                with torch.cuda.stream(worker.stream):
                    for rows in (64, 65, 129, 193, 257):
                        src = np.tile(x.cpu().numpy(), (65, 1))[:rows]
                        dst = np.empty((rows, 56), dtype=np.float32)
                        worker.predict(src, dst)
                        with torch.autocast("cuda", dtype=torch.bfloat16):
                            full = net(x.repeat(64, 1))[:, :53].cpu().numpy()
                            expected = np.tile(full, (2, 1))[:rows]
                        np.testing.assert_array_equal(expected, dst[:, :53])
                        self.assertFalse(dst[:, 53:].any())
            for worker in pool.workers:
                with torch.cuda.device(worker.device), torch.cuda.stream(worker.stream):
                    src = x.cpu().numpy()
                    dst = np.empty((len(src), 56), dtype=np.float32)
                    worker.predict(src, dst)
                    with torch.autocast("cuda", dtype=torch.bfloat16):
                        expected = net(worker.x.to("cuda:0"))[:len(src)].cpu().numpy()
                    if fast:
                        expected[:, 53:] = 0.
                    np.testing.assert_array_equal(expected, dst)
        finally:
            pool.close()


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
