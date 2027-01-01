"""Independent UAF Transformer with target conditioning and checked ONNX export."""
from pathlib import Path
from io import BytesIO

import numpy as np
import onnx
import onnxruntime as ort
import torch
from torch.nn import functional as F
from torch import nn


class DeployableModel(nn.Module):
    """Verify the same float32 ABI as the CPU worker, including batch size one."""

    def export(self, target: Path, states: torch.Tensor):
        if self.training:
            raise ValueError("Call eval() before exporting")
        if not all(torch.isfinite(p).all() for p in self.parameters()):
            raise FloatingPointError("Non-finite checkpoint")
        buf = BytesIO()
        torch.onnx.export(
            self, states, buf, input_names=["input"], output_names=["output"],
            dynamic_axes={"input": {0: "batch"}, "output": {0: "batch"}},
            opset_version=17, dynamo=False,
        )
        model = onnx.load_from_string(buf.getvalue())
        # PyTorch can mark the concatenated action/value dimension symbolic.
        # The native loader requires exactly [dynamic batch, 56].
        model.graph.output[0].type.tensor_type.shape.dim[1].dim_value = 56
        onnx.checker.check_model(model)
        data = model.SerializeToString()
        self.verify(data, states)
        target.write_bytes(data)

    @torch.no_grad()
    def verify(self, model_bytes: bytes, states: torch.Tensor):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        session = ort.InferenceSession(model_bytes, options, providers=["CPUExecutionProvider"])
        shape = session.get_outputs()[0].shape
        if len(shape) != 2 or isinstance(shape[0], int) or shape[1] != 56:
            raise ValueError("Expected a dynamic batch and exactly 56 outputs")
        for rows in (states[:1], states):
            ref = session.run(["output"], {"input": rows.cpu().numpy()})[0]
            got = self(rows).cpu().numpy()
            if not np.isfinite(got).all():
                raise FloatingPointError("Non-finite model output")
            np.testing.assert_allclose(got, ref, rtol=2e-4, atol=2e-4)


class EncoderBlock(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.heads = width // 64
        self.attn_norm = nn.LayerNorm(width)
        self.qkv = nn.Linear(width, width * 3)
        self.out = nn.Linear(width, width)
        self.ff = nn.Sequential(nn.LayerNorm(width), nn.Linear(width, width * 4),
                                nn.GELU(), nn.Linear(width * 4, width))

    def forward(self, x):
        qkv = self.qkv(self.attn_norm(x)).reshape(-1, 15, 3, self.heads, 64)
        q, k, v = qkv.permute(2, 0, 3, 1, 4).unbind(0)
        context = F.scaled_dot_product_attention(q, k, v)
        x = x + self.out(context.transpose(1, 2).reshape_as(x))
        return x + self.ff(x)


class UafTransformer(DeployableModel):
    """Six exchangeable supports, five sites, three colors and one career.

    The public observation alone determines all 53 logits. The value heads
    predict terminal scores in units of 5000 around 30000. Only inference
    converts them to the legacy worker's output scale.
    """

    def __init__(self, width=512, layers=6):
        super().__init__()
        if width < 64 or width % 64 or layers < 1:
            raise ValueError("Use positive depth and a multiple of 64 for width")
        self.card = nn.Linear(89 + 16, width)
        self.site = nn.Linear(7 + 3 + 3 + 3 * 8 + 1, width)
        self.color = nn.Linear(6 + 13 + 7 + 5 * 8, width)
        self.career = nn.Linear(284 + 37 + 1 + 20 + 32, width)
        self.preference = nn.Linear(40, width, bias=False)
        nn.init.zeros_(self.preference.weight)
        self.roles = nn.Parameter(torch.randn(1, 9, width) * 0.02)
        self.encoder = nn.Sequential(*(EncoderBlock(width) for _ in range(layers)), nn.LayerNorm(width))

        # A consultation changes the chosen sport and its links. Use the
        # actual after-state of each option, not a list sorted by a heuristic.
        d = width // 2
        self.site_context = nn.Linear(width, d)
        self.color_context = nn.Linear(width, d)
        self.global_context = nn.Linear(2 * width, d)
        self.preview = nn.Sequential(nn.Linear(20, d), nn.GELU(), nn.Linear(d, d))
        self.discount = nn.Linear(5, d, bias=False)
        nn.init.zeros_(self.discount.weight)
        self.conversion = nn.Parameter(torch.randn(1, 10, 1, d) * 0.02)
        self.other = nn.Parameter(torch.randn(1, 3, d) * 0.02)
        self.policy = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, d), nn.GELU(), nn.Linear(d, 1))
        self.critic = nn.Sequential(nn.Linear(2 * width + d, width), nn.GELU())
        self.value = nn.Linear(width, 3)
        self.histogram = nn.Linear(width, 128)
        nn.init.normal_(self.policy[-1].weight, std=0.01)
        nn.init.zeros_(self.policy[-1].bias)
        nn.init.normal_(self.value.weight, std=0.01)
        nn.init.zeros_(self.value.bias)

    def records(self, x):
        raw_cards = x[:, 587:1121].reshape(-1, 6, 89)
        effects = x[:, 2121:2217].reshape(-1, 6, 16)
        cards = self.card(torch.cat((raw_cards, effects), 2))
        partners = raw_cards[:, :, 7:12].transpose(1, 2) @ cards
        levels = x[:, 299:419].reshape(-1, 3, 5, 8)
        sites = self.site(torch.cat((
            x[:, 517:552].reshape(-1, 5, 7), x[:, 552:567].reshape(-1, 3, 5).transpose(1, 2),
            x[:, 284:299].reshape(-1, 5, 3), levels.transpose(1, 2).flatten(2), x[:, 572:577, None],
        ), 2)) + partners
        colors = self.color(torch.cat((
            x[:, 424:442].reshape(-1, 3, 6), x[:, 456:495].reshape(-1, 3, 13),
            x[:, 495:516].reshape(-1, 3, 7), levels.flatten(2),
        ), 2))
        career = self.career(torch.cat((x[:, :284], x[:, 419:456], x[:, 516:517],
                                        x[:, 567:587], x[:, 2217:2249]), 1)) + self.preference(x[:, 2249:])
        board = torch.cat((sites, colors, career[:, None]), 1)
        return torch.cat((board + self.roles.to(board.dtype), cards), 1)

    def _policy(self, x):
        encoded = self.encoder(self.records(x))
        global_state = torch.cat((encoded[:, 8], encoded.mean(1)), 1)
        context = self.global_context(global_state)[:, None]
        preview = x[:, 1121:2121].reshape(-1, 50, 20)
        targets = preview[:, :, 8:11] @ self.color_context(encoded[:, 5:8])
        retained = x[:, 2249:2279].reshape(-1, 5, 6)[:, :, 4]
        lost = preview[:, :, :5] * (1. - retained[:, None, :])
        options = (self.preview(preview) + self.discount(lost) + targets).unflatten(1, (10, 5))
        options = options + self.site_context(encoded[:, :5])[:, None] + self.conversion.to(context.dtype)
        other = self.other.to(context.dtype).expand(x.shape[0], -1, -1)
        options = torch.cat((options.flatten(1, 2), other), 1) + context
        logits = self.policy(options).squeeze(-1).float()
        return logits, options, global_state

    def predict(self, x):
        logits, options, global_state = self._policy(x)
        available = options.masked_fill(x[:, 6:59, None] == 0, -1e4).amax(1)
        available = torch.where(x[:, 6:59].sum(1, keepdim=True) > 0, available, 0.)
        summary = self.critic(torch.cat((global_state, available), 1))
        return logits, self.value(summary).float(), self.histogram(summary).float()

    def forward(self, x):
        logits, value, _ = self.predict(x)
        mean, sigma, upper = value.unbind(1)
        scores = torch.stack(((5000 * mean - 8000) / 300, 5000 * F.softplus(sigma) / 150,
                              (5000 * upper - 8000) / 300), 1)
        return torch.cat((logits, scores), 1)


def histogram_loss(logits, final):
    """HL-Gauss target for the same terminal score, 128 bins of 500 points."""
    edges = torch.linspace(-6., 6.8, 129, device=final.device)
    cdf = torch.special.ndtr((edges[None] - final[:, None].clamp(-6., 6.8)) / 0.075)
    probs = cdf.diff(dim=1)
    probs = probs / probs.sum(1, keepdim=True).clamp_min(1e-8)
    return -(probs * F.log_softmax(logits, 1)).sum(1).mean()


def score_loss(values, histogram, final):
    mean, sigma, upper = values.unbind(1)
    mse = (mean - final).square().mean()
    spread = F.mse_loss(F.softplus(sigma).square(), (mean.detach() - final).square())
    residual = final - upper
    quantile = torch.maximum(0.84 * residual, -0.16 * residual).mean()
    categorical = histogram_loss(histogram, final)
    return .5 * mse + .1 * categorical + .1 * spread + .05 * quantile, mse
