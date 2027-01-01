"""Generate skill IDs for the three learned-skill support effects in UAF.

The master has no dedicated support effect 116 counting rule. skill_category
describes activation timing and tag_id includes passive stats and debuffs.
Approximate the game's categories with positive self-targeted race effects.
The numbers below follow UmaDump's SkillDefine.SkillAbilityType and
SkillDefine.SkillTargetType. Check both activation branches, counting a
compound skill once in each applicable category.
"""
import argparse
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src/constant/uafSkillTypes.json"
SELF = 1
TYPES = {
    "speed": {21, 22, 27},  # CurrentSpeed, CurrentSpeedWithNaturalDeceleration, TargetSpeed
    "acceleration": {31},  # Accel
    "recovery": {9},  # HpRate
}


def generate(db: sqlite3.Connection) -> str:
    columns = [
        f"ability_type_{branch}_{slot}, float_ability_value_{branch}_{slot}, target_type_{branch}_{slot}"
        for branch in (1, 2) for slot in (1, 2, 3)
    ]
    rows = db.execute(
        f"SELECT id, {', '.join(columns)} FROM skill_data "
        "WHERE disable_count_condition = 0 ORDER BY id"
    )
    result = {kind: [] for kind in TYPES}
    for skill_id, *effects in rows:
        positive = {
            ability for ability, value, target in zip(effects[::3], effects[1::3], effects[2::3])
            if target == SELF and value > 0
        }
        for kind, abilities in TYPES.items():
            if abilities & positive:
                result[kind].append(skill_id)
    return json.dumps(result, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--master", type=Path, default=ROOT / "master.mdb")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    with sqlite3.connect(args.master.resolve().as_uri() + "?mode=ro", uri=True) as db:
        output = generate(db)
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != output:
            raise SystemExit("uafSkillTypes.json is stale, run python python/generate_uaf_skill_types.py")
    else:
        OUTPUT.write_text(output, encoding="utf-8", newline="\n")
