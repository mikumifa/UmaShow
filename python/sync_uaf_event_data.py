"""Generate UmaShow's local UAF event index from numeric data and the CN master."""
import argparse
import json
import sqlite3
import sys
from collections import defaultdict
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "src/constant"


def story_progress(db, effects):
    gold = {sid for sid, in db.execute("SELECT id FROM skill_data WHERE rarity=2")}
    chains = defaultdict(lambda: defaultdict(set))
    for story, card, chara, stage, total in db.execute("""
        SELECT story_id, support_card_id, support_chara_id, show_progress_1, show_progress_2
        FROM single_mode_story_data WHERE show_progress_1 BETWEEN 1 AND show_progress_2
    """):
        if card or chara:
            chains[card, chara, total][stage].add(str(story))
    result, following, by_card = {}, {}, {}
    cards = dict(db.execute("SELECT id, chara_id FROM support_card_data"))
    for (card, chara, total), chain in chains.items():
        if all(len(chain.get(n, ())) == 1 for n in range(1, total + 1)):
            ordered = [int(next(iter(chain[n]))) for n in range(1, total + 1)]
            if card:
                by_card[card] = ordered
            else:
                for support_id, character_id in cards.items():
                    if chara == character_id:
                        by_card.setdefault(support_id, ordered)
        for step, stories in chain.items():
            levels = {}
            later = []
            for number in range(step + 1, total + 1):
                ids = chain.get(number, set())
                if len(ids) != 1:
                    break
                target = next(iter(ids))
                later.append(int(target))
                for branches in effects.get(target, {}).values():
                    for branch in branches:
                        for sid, level in branch.get("hints", []):
                            if sid in gold:
                                levels[sid] = max(levels.get(sid, 0), level)
            for story in stories:
                if later:
                    following[story] = later
                if levels:
                    result[story] = {"card": card, "levels": levels}
    return {"laterGold": result, "following": following, "cardStories": by_card}


def race_events(db, source):
    # The desktop monitor and the headless runner must use the same costs
    # and reference rates. Only numeric metadata is bundled for runtime use.
    sys.path.insert(0, str(source.resolve().parent))
    try:
        from career_bot.strategies.uaf_race_events import HEAVY_STORIES, race_story_index, race_template
        from career_bot.uaf_event_data import EventBranch
    finally:
        sys.path.pop(0)
    index = race_story_index(db)
    defaults = asdict(EventBranch())
    templates = {}
    for kind in sorted({name for name, _ in index.values()}):
        templates[kind] = {
            number: [
                {k: v for k, v in asdict(row).items() if v != defaults[k]}
                for row in branches
            ]
            for number, branches in race_template(kind).items()
        }
    return {
        "raceStories": {story: (name, owner, story in HEAVY_STORIES)
                        for story, (name, owner) in index.items()},
        "raceTemplates": templates,
    }


def generate(db, source):
    sys.path.insert(0, str(source.resolve().parent))
    try:
        from career_bot.strategies.uaf_event_bonuses import build_bonus_table
    finally:
        sys.path.pop(0)
    effects = json.loads((source / "uaf_event_effects.json").read_text(encoding="utf-8"))
    rates = json.loads((source / "strategies/uaf_event_rates.json").read_text(encoding="utf-8"))
    if rates["version"] != 1:
        raise ValueError("Unsupported rate format")
    for story, choices in rates["counts"].items():
        for option, counts in choices.items():
            results = effects.get(story, {}).get(option, [])
            if len(results) != len(counts) or not all(type(c) is int and c > 0 for c in counts):
                continue
            for branch, count in zip(results, counts):
                branch.update(samples=count, probability=count / sum(counts))
    names = {name: dict(db.execute('SELECT "index", text FROM text_data WHERE category=?', (category,)))
             for category, name in ((6, "characters"), (47, "skills"), (142, "effects"))}
    names["cards"] = dict(db.execute("SELECT id, chara_id FROM support_card_data"))
    names["outingCards"] = [cid for cid, in db.execute(
        "SELECT id FROM support_card_data WHERE support_card_type IN (2,3) ORDER BY id"
    )]
    names.update(story_progress(db, effects))
    names.update(race_events(db, source))
    return {"uafEventEffects": effects, "uafEventNames": names, "uafEventBonuses": build_bonus_table(db)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT.parent / "UmaAutoResearch/career_bot")
    parser.add_argument("--master", type=Path, default=ROOT / "master.mdb")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    with sqlite3.connect(args.master.resolve().as_uri() + "?mode=ro&immutable=1", uri=True) as database:
        for name, data in generate(database, args.source).items():
            output = DEST / (name + ".json")
            rows = [f'  "{key}": ' + json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
                    for key, value in sorted(data.items())]
            text = "{\n" + ",\n".join(rows) + "\n}\n"
            if args.check:
                if output.read_text(encoding="utf-8") != text:
                    raise SystemExit(f"{name} is out of date")
            else:
                output.write_text(text, encoding="utf-8", newline="\n")
