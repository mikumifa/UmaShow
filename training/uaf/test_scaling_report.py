"""Only combine like-for-like scratch runs and fully written panels."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scaling_report import panels, runs, summarize


class TestScalingReport(unittest.TestCase):
    def test_order_and_disjoint_training_streams(self):
        with TemporaryDirectory() as directory:
            paths = []
            for width in (256, 512):
                for seed in (1000, 1800):
                    path = Path(directory) / f"{width}-{seed}"
                    path.mkdir()
                    config = dict(width=width, seed=seed, first_seed=seed, offset=0, resume=None,
                                  games=8, updates=100, fresh_seed=4000)
                    (path / "config.json").write_text(json.dumps(config), encoding="utf-8")
                    paths.append(path)
            self.assertEqual(runs(reversed(paths)), (paths, 100))
            for bad in (paths[:-1], paths + paths[:1]):
                with self.assertRaises(ValueError):
                    runs(bad)
            for path in paths[1::2]:
                file = path / "config.json"
                cfg = json.loads(file.read_bytes())
                cfg.update(seed=1799, first_seed=1799)
                file.write_text(json.dumps(cfg), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "overlap"):
                runs(paths)

    def test_complete_rows_only(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)
            self.assertEqual(panels(path), {})
            (path / "fresh.jsonl").write_text('{"update": 0}\n{"update":', encoding="utf-8")
            self.assertEqual(panels(path), {0: {"update": 0}})

    def test_compare_paired_seeds_and_reject_mismatched_careers(self):
        rows = [dict(update=32, games=12, first_seed=4000, v1=35000, score=s, vs_v1=s-35000, vs_half=d)
                for s, d in [(100, 5), (120, -3), (111, 2), (115, 4)]]
        stats = summarize(rows)
        self.assertEqual(stats["score/d256"], 110)
        self.assertEqual(stats["vs_half/d256"], 1)
        self.assertEqual(stats["improved_seeds/d256"], 1)
        self.assertEqual(stats["width/d512_minus_d256"], 3)
        self.assertEqual(stats["width/d512_wins"], 1)
        rows[-1]["first_seed"] += 1
        with self.assertRaises(ValueError):
            summarize(rows)
