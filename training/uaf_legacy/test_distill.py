"""Policy transfer, trajectory masking and terminal rewards without a training job."""
import os
from pathlib import Path
import unittest
from unittest.mock import Mock

import numpy as np
import torch

from distill import collect, objective, targets, teacher_rate
from env import Careers, ROOT
from model import UafModel
from train import legal_logits
from transformer import UafTransformer


class TestDistillation(unittest.TestCase):
    def test_schedule(self):
        self.assertEqual([teacher_rate(i, 3) for i in (1, 2, 3)], [1., .5, 0.])
        self.assertEqual(teacher_rate(1, 1), 1.)
        with self.assertRaises(ValueError):
            teacher_rate(4, 3)

    def test_labels_ignore_value_and_illegal_moves(self):
        x = torch.zeros(3, 2249)
        x[:2, 6:8] = 1.
        output = torch.full((3, 56), 9999.)
        output[0, :2] = torch.tensor([.1, .2])
        output[1, :2] = torch.tensor([.2, .1])
        labels = targets(x, output, .12)
        torch.testing.assert_close(labels.sum(1), torch.tensor([1., 1., 0.]))
        self.assertFalse(labels[:, 2:].any())
        self.assertTrue((labels[:2, :2] > 0.).all())
        self.assertEqual(labels[:2].argmax(1).tolist(), [1, 0])
        output[:, 53:] = -9999.
        torch.testing.assert_close(labels, targets(x, output, .12))
        logits = torch.zeros((2, 53), requires_grad=True)
        loss, kl, entropy, _ = objective(x[:2], logits, labels[:2])
        self.assertTrue(torch.isfinite(torch.stack([loss, kl, entropy])).all())
        grad, = torch.autograd.grad(loss, logits)
        self.assertLess(grad[0, 1].item(), 0.)
        self.assertFalse(grad[:, 2:].any())

    def test_teacher_and_student_careers(self):
        inputs = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        lib = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-tree-build/libuaf_env.so"))
        env = Careers(lib, Path(__file__).with_name("decks.json"), inputs)
        ref = UafModel((inputs or ROOT / "training/teachers") / "UmaShowMonteCarloUAF.onnx").eval()
        student = UafTransformer(64, 1).eval()
        for rate, actor in [(0., student), (1., ref)]:
            env.reset(6, 1201)
            states, rows = [], []
            with torch.no_grad():
                for _ in range(78):
                    x = torch.from_numpy(env.observe())
                    live = x[:, 6:59].any(1)
                    states.append(x[live])
                    rows.append(live.nonzero().flatten())
                    a = legal_logits(x, actor(x)).argmax(1)
                    final = env.step(a.int().numpy())
                    if final[:, 0].all():
                        break
            teacher = Mock(wraps=ref)
            actual, (x, labels, target) = collect(env, student, teacher, 6, 1201, rate, .12)
            np.testing.assert_array_equal(actual, final)
            torch.testing.assert_close(x, torch.cat(states))
            torch.testing.assert_close(target, (torch.tensor(final[:, 0])[torch.cat(rows)] - 30000.) / 5000.)
            self.assertTrue(all(call.args[0].shape[1] == 1121 for call in teacher.call_args_list))
            self.assertFalse(labels.requires_grad)
            self.assertFalse(labels[x[:, 6:59] == 0].any())
            self.assertTrue((labels.argmax(1) == legal_logits(x, ref(x)).argmax(1)).all())


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
