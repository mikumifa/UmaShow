"""Batched, complete careers in the same C++ environment as UmaShow."""
from collections import Counter
import ctypes as ct
import json
import random
from pathlib import Path

import numpy as np
from numpy.ctypeslib import ndpointer

ROOT = Path(__file__).resolve().parents[2]


def race_schedules(calendar: Path, planner: Path):
    """Join the compact domestic calendar to first-place base fan rewards."""
    calendar = json.loads(calendar.read_text(encoding="utf-8"))
    data = json.loads(planner.read_text(encoding="utf-8"))
    programs = data["programs"]
    # Match python/generate_race_planner_data.py::race_grade_calendar. The
    # calendar collapses ties. For the same grade choose the highest fan gain.
    offsets = {1: (0,), 2: (24,), 3: (24, 48), 4: (48,)}
    grades = {100: 1, 200: 2, 300: 3, 400: 4, 700: 4}
    rewards = {}
    for p in programs.values():
        if p["baseId"] or p["programId"] >= 2000 or p["grade"] not in grades:
            continue
        for offset in offsets.get(p["permission"], ()):
            turn = offset + (p["month"] - 1) * 2 + p["half"] - 1
            key = p["ground"], p["distanceType"], turn, grades[p["grade"]], p["requiredFans"]
            rewards[key] = max(rewards.get(key, 0), p["fans"])

    fixed = {}
    for route in data["routes"]:
        if route["scenarioId"] != 0:
            continue
        wins = [0] * 78
        for goal in route["goals"]:
            # Fan/placing objectives do not imply a race actually took place.
            if goal["conditionType"] == 1 and goal["programIds"]:
                wins[goal["turn"] - 1] = min(programs[str(i)]["fans"] for i in goal["programIds"])
        fixed[route["charaId"]] = wins

    schedules = {}
    for character in data["characters"]:
        apt = character["aptitudes"]
        options = []
        for surface, distances in calendar.items():
            for distance, events in distances.items():
                if min(apt[surface], apt[distance]) < 6:
                    continue
                for turn, grade, required in events:
                    gain = rewards[surface, distance, turn, grade, required]
                    options.append((turn, grade, required, gain))
        cid = character["id"]
        schedules[cid] = dict(fixed=fixed[cid], options=options)
    return schedules


class DeckPool:
    """Balanced main lineups with independent per-card limit breaks."""

    def __init__(self, config, database, calendar, planner, swap_rate):
        self.templates = json.loads(config.read_text(encoding="utf-8"))
        self.schedules = race_schedules(calendar, planner)
        self.swap_rate = swap_rate
        db = json.loads(database.read_text(encoding="utf-8"))
        self.umas = sorted(int(key) for key in db["umas"])
        self.chara = {}
        for deck in self.templates:
            if len(deck["cards"]) != 6:
                raise ValueError("A lineup must have six cards")
            for card_id in deck["cards"] + [c for ids in deck.get("swaps", {}).values() for c in ids]:
                card = db["supportCards"][str(card_id)]
                if len(card["cardValue"]) != 5 or not all(v["filled"] for v in card["cardValue"]):
                    raise ValueError(f"Incomplete limit-break data for {card_id}")
                self.chara[card_id] = card["charaId"]
            if len({self.chara[c] for c in deck["cards"]}) != 6:
                raise ValueError(f"Two supports share a character in {deck['name']}")
        if not self.templates or not 0 <= swap_rate <= 1:
            raise ValueError("Invalid deck pool")

    def draw(self, seed, *, templates=None, trainees=None):
        # Separate streams for lineup selection and the simulator. The same
        # episode must be identical in training, evaluation or a smaller batch.
        rng = random.Random(seed ^ 0x554146)
        pool = self.templates if templates is None else templates
        template = pool[seed % len(pool)]
        cards = template["cards"].copy()
        swaps = template.get("swaps", {})
        if swaps and rng.random() < self.swap_rate:
            slot = rng.choice(list(swaps))
            cards[int(slot)] = rng.choice(swaps[slot])
            # A replacement can be another version of a support already in
            # the lineup (e.g. guts and speed Vivlos). Use a legal pair.
            for other, card in enumerate(cards):
                if other == int(slot) or self.chara[card] != self.chara[cards[int(slot)]]:
                    continue
                used = {self.chara[c] for c in cards}
                options = [c for c in swaps.get(str(other), []) if self.chara[c] not in used]
                if not options:
                    raise ValueError(f"No legal swap for {card} in {template['name']}")
                cards[other] = rng.choice(options)
        unavailable = {self.chara[c] for c in cards}
        if len(unavailable) != 6:
            raise ValueError(f"Duplicate support character in {cards}")
        candidates = self.umas if trainees is None else trainees
        eligible = [u for u in candidates if u // 100 not in unavailable]
        if not eligible:
            raise ValueError(f"No compatible trainee for {template['name']}")
        uma = rng.choice(eligible)
        return dict(
            uma=uma, cards=[card * 10 + rng.randrange(5) for card in cards],
            blue=template.get("blue", [9, 3, 3, 3, 0]),
            extra=template.get("extra", [10, 10, 30, 0, 10, 70]),
        )


DISTANCE = {"英里": ("mile", 202), "中距离": ("middle", 203), "长距离": ("long", 204)}
STYLE = {"领头": ("nige", 101), "前列": ("senko", 102), "居中": ("sashi", 103)}


def compatible(catalog, card, distance, style):
    """Only constrain specialists. Generic training bonuses work across roles."""
    hints = catalog["support_hint_skills"].get(str(card), [])
    counts = Counter(tag for hint in hints for tag in catalog["skills"][str(hint)]["tags"])
    for tag, n in counts.items():
        if n >= 3 and 2 * n >= len(hints):
            if 101 <= tag <= 104 and tag != style or 201 <= tag <= 204 and tag != distance:
                return False
    return True


class Matched:
    """Match supports and trainees to the lineup distance and running style."""

    def __init__(self, pool, planner, catalog):
        self.pool = pool
        data = json.loads(planner.read_text(encoding="utf-8"))
        skills = json.loads(catalog.read_text(encoding="utf-8"))
        self.aptitudes = {c["id"]: c["aptitudes"] for c in data["characters"]}
        self.templates, self.trainees = [], []
        for deck in pool.templates:
            d, s = deck["name"].split("·")
            distance, dt = DISTANCE[d]
            style, st = STYLE[s]
            allowed = {card for card in pool.chara if compatible(skills, card, dt, st)}
            if not set(deck["cards"]) <= allowed:
                raise ValueError(f"Incompatible main cards in {deck['name']}")
            swaps = {key: [c for c in cards if c in allowed]
                     for key, cards in deck.get("swaps", {}).items()}
            self.templates.append(dict(deck, swaps={k: v for k, v in swaps.items() if v}))
            required = ("turf", distance, style)
            self.trainees.append([u for u in pool.umas
                                  if min(self.aptitudes[u // 100][a] for a in required) >= 6])

    def draw(self, seed):
        return self.pool.draw(seed, templates=self.templates,
                              trainees=self.trainees[seed % len(self.templates)])

    def sample(self, seed, count):
        return [self.draw(seed + i) for i in range(count)]

class Careers:
    """One native batch per process. Finished careers produce zero observations."""

    def __init__(self, lib: Path, forecasts: Path):
        self.native = ct.CDLL(str(lib.resolve()))
        self.database = ROOT / "assets/data/monte_carlo.json"
        planner = ROOT / "src/renderer/data/race_planner_data.json"
        decks = Path(__file__).with_name("decks.json")
        calendar = ROOT / "src/constant/raceGradeCalendar.json"
        catalog = ROOT / "assets/data/auto_research_catalog.json"
        self.files = [lib, forecasts, self.database, planner, decks, calendar, catalog]
        pool = DeckPool(decks, self.database, calendar, planner, 0.35)
        self.pool = Matched(pool, planner, catalog)
        ints = ndpointer(np.int32, flags="C_CONTIGUOUS")
        for name, signature in {
            "uaf_init": [ct.c_char_p],
            "uaf_set_schedules": [ct.c_char_p],
            "uaf_reset": [ct.c_int, ct.c_uint64, ct.c_char_p],
            "uaf_set_forecasts": [ct.c_char_p],
            "uaf_observe": [ct.c_int, ndpointer(np.float32, flags="C_CONTIGUOUS")],
            "uaf_step": [ct.c_int, ints, ints],
        }.items():
            func = getattr(self.native, name)
            func.argtypes = signature
            func.restype = ct.c_char_p
        self.check(self.native.uaf_init(str(self.database).encode()))
        self.check(self.native.uaf_set_schedules(json.dumps(pool.schedules).encode()))
        self.check(self.native.uaf_set_forecasts(forecasts.read_bytes()))

    @staticmethod
    def check(error):
        if error:
            raise RuntimeError(error.decode())

    def reset(self, count, seed, targets):
        decks = [dict(d, targets=t) for d, t in zip(self.pool.sample(seed, count), targets)]
        if len(decks) != count:
            raise ValueError("Expected one lineup per career")
        self.check(self.native.uaf_reset(count, seed, json.dumps(decks).encode()))
        self.count = count

    def observe(self):
        x = np.empty((self.count, 2289), np.float32)
        self.check(self.native.uaf_observe(self.count, x))
        return x

    def step(self, actions):
        if actions.shape != (self.count,):
            raise ValueError("One action per environment required")
        metrics = np.empty((self.count, 3), np.int32)
        self.check(self.native.uaf_step(self.count, actions, metrics))
        return metrics

    def final_stats(self):
        """Displayed five stats and score before target discounts, once all careers end."""
        result = np.empty((self.count, 6), np.int32)
        snapshot = self.native.uaf_final_stats
        snapshot.argtypes = [ct.c_int, ndpointer(np.int32, flags="C_CONTIGUOUS")]
        snapshot.restype = ct.c_char_p
        self.check(snapshot(self.count, result))
        return result
