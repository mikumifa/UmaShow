import { useEffect, useMemo, useState } from 'react';
import type { CharInfo, GameEvent } from '../types/gameTypes';
import {
  applyUafEventBonus,
  uafBondCharacter,
  uafFollowingStories,
  uafStoryChoices,
  uafSupportEventBonus,
  type UafEventBranch,
} from '../constant/uafEventData';
import { uafMenuOutcomes } from '../constant/uafRaceEvents';
import { useMonteCarloRecommendation } from '../renderer/components/MonteCarloProvider';
import catalog from '../../assets/data/auto_research_catalog.json';

const skills = catalog.skills as Record<
  string,
  {
    group_id: number;
    rarity: number;
    need_skill_point: number;
    grade_value: number;
  }
>;

type Advice = {
  storyId: number;
  eventId: number;
  choice: number;
  scores?: number[];
};
type Board = {
  cardId: number[];
  persons: { friendship: number }[];
  turn: number;
  playing_state: number;
  lastTraining?: number;
  isQieZhe?: boolean;
};

function hintValue(info: CharInfo, board: Board, branch: UafEventBranch) {
  const discount = [0, 10, 20, 30, 35, 40];
  const levels = new Map<string, number>(
    (info.skillTips ?? []).map(
      (tip) => [`${tip.groupId}:${tip.rarity || 1}`, tip.level] as const,
    ),
  );
  return (branch.hints ?? []).reduce((total, [id, gain]) => {
    const skill = skills[id];
    if (
      !skill?.need_skill_point ||
      info.disabledSkillIds?.includes(id) ||
      info.skills?.some((s) => s.skillId === id)
    )
      return total;
    const key = `${skill.group_id}:${skill.rarity}`;
    const old = Math.min(5, Math.max(0, levels.get(key) ?? 0));
    const next = Math.min(5, old + gain);
    levels.set(key, next);
    const cost = (n: number) =>
      Math.floor(
        (skill.need_skill_point *
          (100 - discount[n] - (board.isQieZhe ? 10 : 0))) /
          100,
      );
    return total + cost(old) - cost(next);
  }, 0);
}

function variants(row: UafEventBranch, info: CharInfo) {
  let rows = [row];
  (row.random_stats ?? []).forEach(([count, gain]) => {
    const masks = Array.from({ length: 31 }, (_, i) =>
      (i + 1).toString(2).split('').reverse(),
    ).filter((bits) => bits.filter((bit) => bit === '1').length === count);
    if (!masks.length || rows.length * masks.length > 48)
      throw Error('Invalid UAF variants');
    rows = rows.flatMap((branch) =>
      masks.map((mask) => ({
        ...branch,
        stats: Array.from(
          { length: 6 },
          (_, i) => (branch.stats?.[i] ?? 0) + (mask[i] === '1' ? gain : 0),
        ),
      })),
    );
  });
  const cures = row.random_cure?.filter((id) =>
    info.charaEffects?.some((e) => e.id === id),
  );
  if (cures?.length)
    rows = rows.flatMap((branch) =>
      cures.map((id) => ({
        ...branch,
        effects_remove: [...(branch.effects_remove ?? []), id],
      })),
    );
  return rows;
}

// This request goes exclusively to the local native worker. Positions are
// one-based in the menu, irrespective of the server's choice numbers.
export function buildEventSearch(info: CharInfo, event: GameEvent) {
  const board = event.uafBoard as Board | undefined;
  const eventId = event.uafEventId;
  if (
    !board ||
    !eventId ||
    board.turn + 1 !== info.gameStats.turn ||
    board.cardId.length !== 6 ||
    board.persons.length < 6
  )
    return null;
  const storyId = event.eventId;
  const rewards = uafMenuOutcomes(event);
  const entries = event.options.map((_, i) => ({
    choice: i + 1,
    rows: rewards[i + 1],
  }));
  if (
    entries.length < 2 ||
    entries.some(
      ({ rows }) =>
        !rows?.length ||
        rows.some((b) =>
          b.unknown?.some(
            (reason) => !['prevented', 'deck_conditional'].includes(reason),
          ),
        ),
    )
  )
    return null;
  const allowed = entries.filter(
    ({ rows }) => !rows.some((b) => b.early_gold?.length),
  );
  if (!allowed.length) return null;
  const cards = board.cardId.map((key) => Math.floor(key / 10));
  const slot = cards.indexOf(event.uafSupportCardId ?? 0);
  const chars = cards.map(uafBondCharacter);
  const friend = slot >= 0 && [30188, 10104].includes(cards[slot]);
  const [statusBonus, recoveryBonus] = uafSupportEventBonus(event);
  const mapEffect = (row: UafEventBranch) => {
    const bonds = Array(9).fill(0);
    const who = row.bond_chara_id;
    const target = who ? [...chars, 9002, 9003].indexOf(who) : slot;
    if (target >= 0) bonds[target] += row.bond ?? 0;
    if (row.lowest_bond) {
      const [count, amount, except] = row.lowest_bond;
      chars
        .map((_, i) => i)
        .filter((i) => chars[i] !== except)
        .sort(
          (a, b) => board.persons[a].friendship - board.persons[b].friendship,
        )
        .slice(0, count)
        .forEach((i) => {
          bonds[i] += amount;
        });
    }
    const stats = [...(row.stats ?? Array(6).fill(0))];
    if (row.last_training) {
      if (board.lastTraining == null) throw Error('Missing previous training');
      stats[board.lastTraining] += row.last_training;
    }
    return {
      stats,
      vital: row.vital ?? 0,
      cap: row.max_vital ?? 0,
      mood: row.motivation ?? 0,
      bonds,
      rank: row.sport_rank ?? 0,
      hint: hintValue(info, board, row),
      skill: (row.granted_skill_ids ?? []).reduce(
        (v, id) =>
          v +
          (info.skills?.some((s) => s.skillId === id)
            ? 0
            : (skills[id]?.grade_value ?? 0)),
        0,
      ),
      fans: row.fans ?? 0,
      add: row.effects_add ?? [],
      remove: [
        ...(row.effects_remove ?? []),
        ...(row.cure_all ? [1, 2, 3, 4, 5, 6] : []),
      ],
      outing: Boolean(row.outing),
      progress: Boolean(row.progress),
      stop: Boolean(row.breaks_chain),
    };
  };
  const outcomes: ReturnType<typeof mapEffect>[] = [];
  const groups = allowed.map(({ choice, rows }) => ({
    choice,
    ranges: rows.map((row) => {
      const start = outcomes.length;
      outcomes.push(...variants(row, info).map(mapEffect));
      return { start, end: outcomes.length, probability: row.probability };
    }),
  }));
  if (!outcomes.length || outcomes.length > 48) return null;
  const future = [];
  if (!friend && outcomes.some((o) => o.stop)) {
    const later = uafFollowingStories(storyId);
    if (!later.length || slot < 0) return null;
    for (let stage = 0; stage < later.length; stage += 1) {
      const sid = later[stage];
      const rows = Object.values(uafStoryChoices(sid)).find((bs) =>
        bs.every((b) => !b.breaks_chain),
      );
      if (
        !rows?.length ||
        rows.some(
          (b) => b.unknown?.length || b.random_stats?.length || b.last_training,
        )
      )
        return null;
      // Later stories are local base values even if the current outcome
      // came from the game's already-adjusted information panel.
      const effects = rows.map((row) =>
        mapEffect(applyUafEventBonus(row, statusBonus, recoveryBonus)),
      );
      if (rows.some((b) => b.probability == null)) {
        // A lower bound, never an invented success probability.
        const min = (
          key: 'vital' | 'cap' | 'mood' | 'hint' | 'skill' | 'fans' | 'rank',
        ) => Math.min(...effects.map((b) => b[key]));
        const vector = (key: 'stats' | 'bonds') =>
          effects[0][key].map((_, i) =>
            Math.min(...effects.map((b) => b[key][i])),
          );
        future.push([
          {
            ...effects[0],
            stats: vector('stats'),
            bonds: vector('bonds'),
            vital: min('vital'),
            cap: min('cap'),
            mood: min('mood'),
            hint: min('hint'),
            skill: min('skill'),
            fans: min('fans'),
            rank: min('rank'),
            add: [],
            remove: [],
            probability: 1,
          },
        ]);
      } else
        future.push(
          effects.map((effect, i) => ({
            ...effect,
            probability: rows[i].probability,
          })),
        );
    }
  }
  const search = {
    slot,
    outcomes,
    future,
    seed: storyId * 100 + board.turn + 1,
    consumed: board.playing_state === 5,
    invitation: outcomes.some((o) => o.outing),
  };
  return {
    state: { ...event.uafBoard, uafEventSearch: search },
    resolve(values?: number[]): Advice | null {
      if (values?.length !== outcomes.length || !values.every(Number.isFinite))
        return null;
      const scores = groups.map(({ ranges }) => {
        const means = ranges.map(
          ({ start, end }) =>
            values.slice(start, end).reduce((a, b) => a + b, 0) / (end - start),
        );
        const sum = ranges.reduce((p, r) => p + (r.probability ?? 0), 0);
        if (
          ranges.some((r) => r.probability == null) ||
          Math.abs(sum - 1) > 1e-6
        )
          return Math.min(...means);
        return means.reduce(
          (s, v, i) => s + v * (ranges[i].probability ?? 0),
          0,
        );
      });
      const best = scores.indexOf(Math.max(...scores));
      return { storyId, eventId, choice: groups[best].choice, scores };
    },
  };
}

export function useUafEventRecommendation(info: CharInfo): Advice | null {
  const { settings, suspended, waitForWorkerStops } =
    useMonteCarloRecommendation();
  const event = info.gameEvents?.find(
    (e) => e.uafBoard && e.options.length > 1,
  );
  const job = useMemo(() => {
    if (!settings?.enabled || !event || info.scenarioType !== 'uaf')
      return null;
    try {
      return buildEventSearch(info, event);
    } catch {
      return null;
    }
  }, [info, event, settings?.enabled]);
  const [result, setResult] = useState<{
    job: typeof job;
    options: typeof settings.options;
    advice: Advice;
  } | null>(null);
  useEffect(() => {
    if (!job || !window.electron?.monteCarlo?.analyze) return undefined;
    let active = true;
    // Opening a choice panel also suspends the previous training search.
    // Wait for its worker shutdown, and abandon jobs for menus already closed.
    waitForWorkerStops()
      .then(() =>
        active
          ? window.electron.monteCarlo.analyze(job.state, {
              ...settings.options,
              uafSearchMode: 'tree',
            })
          : undefined,
      )
      .then((res) => {
        const advice = res?.ok && job.resolve(res.eventScores);
        if (active && advice) setResult({ job, options: settings.options, advice });
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [job, settings?.options, suspended, waitForWorkerStops]);
  return job && result?.job === job && result.options === settings.options
    ? result.advice
    : null;
}
