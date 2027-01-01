import type { CharInfo, GameEvent } from 'types/gameTypes';
import { buildEventDetailRows } from 'renderer/components/EventDetailRow';
import { buildEventSearch } from 'umashow/useUafEventRecommendation';
import { uafStoryChoices, type UafStoryChoices } from './uafEventData';
import { manualRaceOutcomes } from './uafRaceEvents';

jest.mock('renderer/components/MonteCarloProvider', () => ({}));

function event(storyId: number, rank: number, card = 100101): GameEvent {
  return {
    eventId: storyId,
    uafEventId: 7005,
    eventName: '赛后',
    uafPlayTiming: 3,
    options: [7, 11].map((choiceNumber) => ({
      choiceNumber,
      desp: '',
      detail: '',
      type: 'unknown',
    })),
    uafBoard: {
      turn: 21,
      playing_state: 5,
      scenarioId: 7,
      umaId: card,
      uaf_lastRaceRank: rank,
      cardId: [301544, 301614, 301884, 301724, 301474, 301604],
      persons: Array.from({ length: 6 }, () => ({ friendship: 60 })),
    },
  };
}

test.each([
  [501001708, 100101, 1, -15, -5, -20, 0.339],
  [501013709, 101301, 3, -20, -10, -30, 0.507],
  [501001710, 100101, 6, -25, -15, -35, 0.426],
  [501024724, 102401, 1, -15, -5, -20, 0.339],
  [501024725, 102401, 4, -20, -10, -30, 0.507],
  [501021734, 102101, 1, -20, -10, -25, 0.339],
])(
  'story %i uses the CN schedule and keeps the probability with its outcome',
  (story, card, rank, upper, favorable, unfavorable, chance) => {
    const input = uafStoryChoices(story);
    const rows = manualRaceOutcomes(event(story, rank, card), input);
    expect(rows[1]).toEqual([{ vital: upper, probability: 1 }]);
    expect(rows[2]).toHaveLength(2);
    expect(rows[2]).toContainEqual({ vital: favorable, probability: chance });
    expect(rows[2]).toContainEqual({
      vital: unfavorable,
      probability: expect.closeTo(1 - chance, 5),
    });
    expect(input).toEqual(uafStoryChoices(story));
  },
);

test('the monitor and the native request use the same reversed panel branches', () => {
  const active = event(501001708, 1);
  const gain = (vital: number) => ({ vital, unknown: ['race_result'] });
  active.uafRewards = { 1: [gain(-15)], 2: [gain(-20), gain(-5)] };
  const [row] = buildEventDetailRows([active], {});
  expect(row.options[1].gainList).toEqual([
    '参考 66.1% / 体力降低[20]',
    '参考 33.9% / 体力降低[5]',
  ]);
  const search = buildEventSearch(
    { gameStats: { turn: 22 } } as CharInfo,
    active,
  );
  expect(search?.state.uafEventSearch.outcomes.map((o) => o.vital)).toEqual([
    -15, -20, -5,
  ]);
  const result = search?.resolve([31, 0, 100]);
  expect(result?.scores?.[1]).toBeCloseTo(33.9);
  expect(result?.choice).toBe(2);
});

test('deep interview has one extra fan award and no repeated race fans', () => {
  const rows = manualRaceOutcomes(event(400000036, 3), {});
  expect(rows[1]).toEqual([
    {
      vital: -15,
      motivation: 1,
      bond_chara_id: 9003,
      bond: 15,
      fans: 400,
      probability: 0.571,
    },
    {
      vital: -25,
      motivation: -1,
      bond_chara_id: 9003,
      bond: -10,
      probability: 0.429,
    },
  ]);
  expect(rows[2]).toEqual([
    { vital: -20, bond_chara_id: 9003, bond: 10, probability: 1 },
  ]);
  expect(manualRaceOutcomes(event(400000035, 1), {})).toEqual({});
});

test('stale rank, wrong character, other phase and unknown gains never receive guessed outcomes', () => {
  const active = event(501001708, 1);
  const base = uafStoryChoices(501001708);
  [
    event(999001708, 1),
    event(501001708, -1),
    event(501001708, 2),
    event(501001708, 1, 100201),
    { ...active, uafPlayTiming: 1 },
    { ...active, uafBoard: { ...active.uafBoard, playing_state: 1 } },
    { ...active, uafBoard: { ...active.uafBoard, scenarioId: 6 } },
    { ...active, uafSupportCardId: 30154 },
    { ...active, options: [active.options[0], active.options[0]] },
  ].forEach((other) => expect(manualRaceOutcomes(other, base)).toBe(base));
  const partials: UafStoryChoices[] = [
    { 1: base[1] },
    { ...base, 2: [{ vital: -5 }] },
    { ...base, 2: [...base[2], { vital: -31 }] },
    { ...base, 2: [...base[2], { unknown: ['other'] }] },
  ];
  partials.forEach((rewards) =>
    expect(manualRaceOutcomes(active, rewards)).toBe(rewards),
  );
});
