"""Fine-tune the bundled UmaAi UAF encoder without changing its ONNX ABI."""
from pathlib import Path
from io import BytesIO

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import numpy_helper
from torch import nn


class DeployableModel(nn.Module):
    """Verify the same float32 ABI as the CPU worker, including batch size one."""

    def export(self, target: Path, states: torch.Tensor):
        if self.training:
            raise ValueError("Call eval() before exporting")
        if target.resolve() == getattr(self, "source", None):
            raise ValueError("Export must not overwrite the baseline")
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


class UafModel(DeployableModel):
    """UmaAi UAF ems 1x256, six shared card embeddings, two residual blocks."""

    def __init__(self, source: Path):
        super().__init__()
        self.source = source.resolve()
        graph = onnx.load(source).graph
        tensors = {t.name: numpy_helper.to_array(t) for t in graph.initializer}
        # Resolve weights by the named operation, independent of MatMul IDs.
        self.names = {
            n.name.strip("/").removesuffix("/MatMul").replace("/", "_").replace(".", "_"): n.input[1]
            for n in graph.node if n.op_type == "MatMul" and n.input[1] in tensors
        }
        self.names.update(head="outputhead.weight", bias="outputhead.bias")
        if len(self.names) != 14 or tensors[self.names["head"]].shape != (56, 256):
            raise ValueError("Expected the UmaAi UAF ems 1x256 model")
        self.weights = nn.ParameterDict({
            k: nn.Parameter(torch.tensor(tensors[v])) for k, v in self.names.items()
        })

    def encode(self, x):
        w = self.weights
        context = torch.relu(x[:, :587] @ w["inputheadGlobal1"])
        cards = torch.relu(
            x[:, 587:1121].reshape(-1, 6, 89) @ w["inputheadCard"]
            + (context @ w["inputheadGlobal2"])[:, None]
        )
        query = cards @ w["encoderTrunk_0_lin_Q"]
        attention = torch.relu(cards @ query.transpose(1, 2)) / 6
        cards = cards + torch.relu(
            attention @ (cards @ w["encoderTrunk_0_lin_V"])
            + (context @ w["encoderTrunk_0_lin_global"])[:, None]
        )
        h = torch.relu(cards.mean(1) @ w["linBeforeMLP2"] + context @ w["linBeforeMLP1"])
        for i in range(2):
            hidden = torch.relu(h @ w[f"mlpTrunk_{i}_lin1"])
            h = h + torch.relu(hidden @ w[f"mlpTrunk_{i}_lin2"])
        return nn.functional.linear(h, w["head"], w["bias"]), cards, h

    def forward(self, x):
        return self.encode(x)[0]


class UafBoard(UafModel):
    """Candidate scorer over the five training sites, three sports and career.

    Keep the trained UmaAi trunk frozen. Zero residuals start at the original
    policy and value, including the original scale of the three score outputs.
    """

    def __init__(self, source: Path, width=64):
        super().__init__(source)
        self.weights.requires_grad_(False)
        self.card = nn.Linear(256 + 16, width, bias=False)
        self.site = nn.Linear(7 + 3 + 3 + 3 * 8, width)
        self.color = nn.Linear(6 + 13 + 7, width)
        self.career = nn.Linear(256 + 37 + 32, width)
        self.identity = nn.Parameter(torch.randn(1, 9, width) * 0.02)
        self.norm = nn.LayerNorm(width)
        self.qkv = nn.Linear(width, 3 * width)
        self.mix = nn.Sequential(nn.Linear(width, width), nn.LayerNorm(width))
        self.preview = nn.Linear(20, width)
        self.train_score = nn.Sequential(nn.ReLU(), nn.Linear(width, 1))
        self.summary = nn.Sequential(nn.Linear(width * 2, width), nn.ReLU())
        self.other_score = nn.Linear(width, 3)
        self.value = nn.Linear(width, 3)
        for head in (self.train_score[-1], self.other_score, self.value):
            nn.init.zeros_(head.weight)
            nn.init.zeros_(head.bias)

    def predict(self, x):
        base, cards, hidden = self.encode(x)
        # Offsets in Game::getNNInputV1. A card contributes to the exact site
        # where it appears. Shuffling the six card slots preserves the board.
        locations = x[:, 587:1121].reshape(-1, 6, 89)[:, :, 7:12]
        effects = x[:, 2121:2217].reshape(-1, 6, 16)
        supports = self.card(torch.cat((cards, effects), dim=2))
        partners = locations.transpose(1, 2) @ supports
        levels = x[:, 299:419].reshape(-1, 3, 5, 8).transpose(1, 2)
        site = self.site(torch.cat((
            x[:, 517:552].reshape(-1, 5, 7),
            x[:, 552:567].reshape(-1, 3, 5).transpose(1, 2),
            x[:, 284:299].reshape(-1, 5, 3), levels.flatten(2),
        ), dim=2)) + partners
        color = self.color(torch.cat((
            x[:, 424:442].reshape(-1, 3, 6),
            x[:, 456:495].reshape(-1, 3, 13),
            x[:, 495:516].reshape(-1, 3, 7),
        ), dim=2))
        career = self.career(torch.cat((hidden, x[:, 419:456], x[:, 2217:]), dim=1))
        career = career + supports.mean(dim=1)
        tokens = self.norm(torch.cat((site, color, career[:, None]), dim=1) + self.identity)
        q, k, v = self.qkv(tokens).chunk(3, dim=-1)
        weights = torch.softmax((q @ k.transpose(1, 2)) * (self.identity.size(-1) ** -0.5), dim=2)
        tokens = tokens + self.mix(weights @ v)

        # Action IDs are consultation * 5 + site. C++ computes each counterfactual
        # from the public board, including linked levels, thresholds and heat.
        preview = x[:, 1121:2121].reshape(-1, 50, 20)
        target = preview[:, :, 8:11] @ tokens[:, 5:8]
        candidates = self.preview(preview) + target + tokens[:, 8:9]
        candidates = (candidates.unflatten(1, (10, 5)) + tokens[:, None, :5]).flatten(1, 2)
        training = self.train_score(candidates).squeeze(-1)
        best = candidates.masked_fill(x[:, 6:56, None] == 0, -1e4).amax(1).relu()
        summary = self.summary(torch.cat((tokens[:, 8], best), dim=1))
        delta = torch.cat((training, self.other_score(summary), self.value(summary)), dim=1)
        return base + delta, base

    def forward(self, x):
        return self.predict(x)[0]
