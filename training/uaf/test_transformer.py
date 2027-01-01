"""CPU checks for the UAF Transformer on observations from the native simulator."""
import math
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import torch

from env import Careers, ROOT
from train import legal_logits
from transformer import UafTransformer, histogram_loss


class TestTransformer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        inputs = Path(os.environ["UAF_INPUTS"]) if "UAF_INPUTS" in os.environ else None
        library = Path(os.environ.get("UAF_LIBRARY", ROOT / "tmp/uaf-build/libuaf_env.so"))
        cls.env = Careers(library, Path(__file__).with_name("decks.json"), inputs)
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(700)
            cls.model = UafTransformer(width=128, layers=2).cpu().eval()

    def setUp(self):
        self.env.reset(8, 700)
        self.x = torch.from_numpy(self.env.observe())

    @torch.no_grad()
    def test_heads_and_worker_scale(self):
        self.assertEqual(self.x.shape, (8, 2249))
        logits, value, histogram = self.model.predict(self.x)
        output = self.model(self.x)
        for tensor, width in ((logits, 53), (value, 3), (histogram, 128), (output, 56)):
            self.assertEqual(tensor.shape, (8, width))
            self.assertEqual(tensor.dtype, torch.float32)
            self.assertTrue(torch.isfinite(tensor).all())
        torch.testing.assert_close(output[:, :53], logits)
        torch.testing.assert_close(output[:, [53, 55]] * 300 + 38000, value[:, [0, 2]] * 5000 + 30000)
        torch.testing.assert_close(output[:, 54] * 150, torch.nn.functional.softplus(value[:, 1]) * 5000)

    @torch.no_grad()
    def test_joint_card_permutation(self):
        order = [4, 2, 5, 0, 3, 1]
        swapped = self.x.clone()
        for start, width in ((587, 89), (2121, 16)):
            slots = slice(start, start + 6 * width)
            cards = self.x[:, slots].reshape(-1, 6, width)
            swapped[:, slots] = cards[:, order].flatten(1)
        torch.testing.assert_close(self.model.predict(swapped), self.model.predict(self.x),
                                   rtol=2e-4, atol=2e-4)

    @torch.no_grad()
    def test_legal_actions_and_critic_mask(self):
        legal = self.x[:, 6:59].bool()
        self.assertTrue(legal.any(1).all())
        self.assertTrue((~legal[:, :50]).any())
        logits, value, histogram = self.model.predict(self.x)
        masked = legal_logits(self.x, logits.masked_fill(~legal, 1e6))
        torch.testing.assert_close(masked[legal], logits[legal])
        self.assertFalse(masked.softmax(1)[~legal].any())
        self.env.step(masked.argmax(1).int().numpy())

        # Invalid consultation previews must not affect any legal decision or the critic.
        changed = self.x.clone()
        preview = changed[:, 1121:2121].reshape(-1, 50, 20)
        preview[~legal[:, :50]] = 1000
        other_logits, other_value, other_histogram = self.model.predict(changed)
        torch.testing.assert_close(other_logits[legal], logits[legal])
        torch.testing.assert_close(other_value, value)
        torch.testing.assert_close(other_histogram, histogram)

    def test_dynamic_onnx_batch(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "transformer.onnx"
            self.model.export(path, self.x[:3])
            # Compare CPU Runtime with PyTorch for batches 1 and 8, both unseen by tracing.
            self.model.verify(path.read_bytes(), self.x)


class TestHistogramLoss(unittest.TestCase):
    def test_normalized_targets_at_and_beyond_edges(self):
        final = torch.tensor([-1e5, -6., 0., 6.8, 1e5])
        logits = torch.zeros(len(final), 128, requires_grad=True)
        loss = histogram_loss(logits, final)
        self.assertAlmostEqual(loss.item(), math.log(128), places=5)
        gradient, = torch.autograd.grad(loss, logits)
        self.assertTrue(torch.isfinite(gradient).all())
        torch.testing.assert_close(gradient[0], gradient[1])
        torch.testing.assert_close(gradient[-1], gradient[-2])
        self.assertEqual(gradient[0].argmin().item(), 0)
        self.assertEqual(gradient[-1].argmin().item(), 127)


if __name__ == "__main__":
    torch.set_num_threads(2)
    unittest.main()
