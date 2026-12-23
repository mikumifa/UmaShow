# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""Fill missing game icons from the Android emulator's local asset cache."""

import argparse
import re
import shutil
import sqlite3
import subprocess
import tempfile
from collections import Counter
from contextlib import closing
from pathlib import Path

import UnityPy

ROOT = Path(__file__).resolve().parents[1]
FILES = "/data/data/com.bilibili.umamusu/files"


def targets(db, public):
    assets = ROOT / "assets"
    for (chara,) in db.execute(
        """SELECT "index" FROM text_data WHERE category=170
           INTERSECT SELECT "index" FROM text_data WHERE category=7
           UNION SELECT chara_id FROM card_data"""
    ):
        # Some characters have no dedicated training portrait in the CN cache.
        yield assets / f"chr_icon/{chara}.png", (f"chr_icon_training_{chara}", f"chr_icon_{chara}")
    if public:
        for (chara,) in db.execute("SELECT DISTINCT chara_id FROM card_data"):
            yield public / f"icons/chara/chr_icon_{chara}.png", (f"chr_icon_{chara}",)
    for chara, dress in db.execute(
        """SELECT DISTINCT c.chara_id, r.race_dress_id FROM card_data c
           JOIN card_rarity_data r ON c.id=r.card_id WHERE r.race_dress_id > 0"""
    ):
        key = f"{chara}_{dress:06d}"
        trained = f"trained_chr_icon_{key}_02"
        yield assets / f"trained_chr_icon/{key}.png", (trained,)
        if public:
            yield public / f"icons/chara/{trained}.png", (trained,)
            yield public / f"intel/chara/chr_icon_{key}_02.png", (f"chr_icon_{key}_02",)
    for (sid,) in db.execute("SELECT id FROM support_card_data"):
        name = f"support_card_s_{sid}"
        yield assets / f"support_card_s/{sid}.png", (name,)
        if public:
            yield public / f"intel/support/{name}.png", (name,)
    for (icon,) in db.execute("SELECT DISTINCT icon_id FROM skill_data WHERE icon_id > 0"):
        yield assets / f"skill_icons/{icon}.png", (f"utx_ico_skill_{icon}",)
        if public:
            yield public / f"icons/{icon}.png", (f"utx_ico_skill_{icon}",)
    if public:
        for (card,) in db.execute("SELECT id FROM card_data WHERE get_piece_id > 0"):
            name = f"piece_icon_{card:06d}"
            yield public / f"intel/piece/{name}.png", (name,)


def sync(adb, missing, tmp):
    adb("pull", f"{FILES}/meta", str(tmp / "meta"))
    wanted = {name for names in missing.values() for name in names}
    bundles = {}
    with closing(sqlite3.connect((tmp / "meta").as_uri() + "?mode=ro", uri=True)) as meta:
        for path, key in meta.execute("SELECT n, h FROM a WHERE s=1"):
            name = path.rsplit("/", 1)[-1]
            if name in wanted and re.fullmatch("[A-Z0-9]{32}", key):
                bundles[name] = key

    copied = Counter()
    failures = []
    for dst, candidates in missing.items():
        for name in candidates:
            key = bundles.get(name)
            if not key:
                continue
            bundle = tmp / key
            try:
                if not bundle.exists():
                    adb("pull", f"{FILES}/dat/{key[:2]}/{key}", str(bundle))
                env = UnityPy.load(bundle.read_bytes())
                for obj in env.objects:
                    if obj.type.name != "Texture2D":
                        continue
                    texture = obj.read()
                    if texture.m_Name == name:
                        dst.parent.mkdir(exist_ok=True, parents=True)
                        texture.image.save(dst)
                        copied[dst.parent] += 1
                        if name != candidates[0]:
                            print(f"Fallback: {dst.name} <- {name}")
                        break
            except subprocess.CalledProcessError:
                print(f"Not downloaded on device: {name}")
            if dst.is_file():
                break
        else:
            failures.append(dst)
    for folder, count in copied.items():
        print(f"{folder}: +{count}")
    for path in failures:
        print(f"Missing: {path}")
    print(f"Copied {sum(copied.values())}, missing {len(failures)}")
    return int(bool(failures))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-s", "--serial", default="127.0.0.1:16416")
    parser.add_argument("--uma-tools", type=Path, help="Also populate the uma-tools checkout")
    parser.add_argument("--root", action="store_true", help="Temporarily run adbd as root on a development emulator")
    args = parser.parse_args()
    public = args.uma_tools / "umalator/public" if args.uma_tools else None
    if public and not public.is_dir():
        parser.error(f"Missing directory: {public}")
    with closing(sqlite3.connect((ROOT / "master.mdb").as_uri() + "?mode=ro", uri=True)) as db:
        planned = dict(targets(db, public))
    existing = {names[0]: path for path, names in planned.items() if len(names) == 1 and path.is_file()}
    missing = {}
    for path, names in planned.items():
        if path.is_file():
            continue
        if names[0] in existing:
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(existing[names[0]], path)
            print(f"Reused local icon: {path}")
        else:
            missing[path] = names
    if not missing:
        print("All icons present")
        return 0

    def adb(*command):
        return subprocess.run(
            ["adb", "-s", args.serial, *command], check=True, capture_output=True, timeout=60,
        ).stdout.strip()

    elevate = args.root and adb("shell", "id", "-u") != b"0"
    try:
        if elevate:
            adb("root")
            adb("wait-for-device")
        with tempfile.TemporaryDirectory() as tmp:
            return sync(adb, missing, Path(tmp))
    finally:
        if elevate:
            adb("unroot")
            adb("wait-for-device")


if __name__ == "__main__":
    raise SystemExit(main())
