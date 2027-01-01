# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""Export UmaShow's UAF button icons using a CN Android files/meta index."""

import argparse
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from urllib.request import urlopen

import UnityPy

OUTPUT = Path(__file__).resolve().parents[1] / "web-assets/icons/uaf"
CDN = "https://l2-prod-patch-uma.bilibiligame.net/youjun/dl/vertical/resources/Android/assetbundles"
ATLAS = "atlas/singlemodescenariosport/singlemodescenariosport_tex"


def fetch_atlas(meta: Path) -> bytes:
    with closing(sqlite3.connect(meta.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        # s=0 marks an asset listed by the client but not yet cached on the device.
        row = db.execute(
            "SELECT h, l FROM a WHERE n=? AND k=0 AND s IN (0, 1) ORDER BY s DESC LIMIT 1",
            (ATLAS,),
        ).fetchone()
    if not row:
        raise ValueError(f"Missing {ATLAS} in {meta}")
    key, size = row
    if not re.fullmatch("[A-Z0-9]{32}", key) or not 0 < size <= 32 * 1024 * 1024:
        raise ValueError("Invalid UAF atlas entry in meta")
    with urlopen(f"{CDN}/{key[:2]}/{key}", timeout=30) as response:
        data = response.read(size + 1)
    if len(data) != size or not data.startswith(b"UnityFS\0"):
        raise ValueError("Invalid Unity bundle or size does not match meta")
    return data


def export_icons(data: bytes, output: Path) -> None:
    names = {"utx_ico_advice_s_00": "advice.png"}
    for sport in (1, 2, 3):
        names[f"utx_ico_stance_{sport:02d}_ss_00"] = f"stance_{sport}.png"
        for target in range(1, 6):
            command_id = 2000 + sport * 100 + target
            names[f"utx_ico_competition_{command_id}_l_00"] = f"sport_{command_id}.png"

    atlas = UnityPy.load(data)
    sprites = {obj.peek_name(): obj for obj in atlas.objects if obj.type.name == "Sprite"}
    missing = names.keys() - sprites.keys()
    if missing:
        raise ValueError(f"Missing UAF sprites: {sorted(missing)}")
    output.mkdir(parents=True, exist_ok=True)
    for name, filename in names.items():
        sprites[name].read().image.save(output / filename)
    print(f"Exported {len(names)} icons to {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--meta", type=Path, required=True, help="Path to an exported files/meta")
    args = parser.parse_args()
    export_icons(fetch_atlas(args.meta), OUTPUT)
