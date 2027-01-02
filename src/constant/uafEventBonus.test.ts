import type { CharInfo, GameEvent } from 'types/gameTypes';
import { buildEventDetailRows } from 'renderer/components/EventDetailRow';
import { buildEventSearch } from 'umashow/useUafEventRecommendation';
import { applyUafEventBonus, uafStoryChoices } from './uafEventData';
import { uafMenuOutcomes } from './uafRaceEvents';

jest.mock('renderer/components/MonteCarloProvider', () => ({}));

const info = { gameStats: { turn: 22 } } as CharInfo;
function supportEvent(
  card: number,
  story: number,
  limitBreak: number,
  status: number,
  recovery: number,
): GameEvent {
  return {
    eventId: story,
    eventName: '支援卡事件',
    uafSupportCardId: card,
    uafEventId: 91,
    options: [1, 2].map((choiceNumber) => ({
      choiceNumber,
      desp: '',
      detail: '',
      type: 'unknown',
    })),
    uafBoard: {
      turn: 21,
      playing_state: 1,
      scenarioId: 7,
      cardId: [301544, 301614, card * 10 + limitBreak, 301724, 301474, 301604],
      persons: Array.from({ length: 6 }, () => ({ friendship: 60 })),
      uaf_eventStatusBonus: [10, 15, status, 0, 0, 0],
      uaf_eventRecoveryBonus: [30, 10, recovery, 0, 0, 0],
    },
  };
}

test.each([
  [0, 20, 40, 28, 36],
  [4, 25, 60, 32, 37],
  [4, 0, 0, 20, 30],
])(
  'the actual bonuses for limit break %i, status %i and recovery %i apply only to positive gains',
  (lb, status, recovery, hp, stat) => {
    const event = supportEvent(30188, 809044004, lb, status, recovery);
    const choices = uafMenuOutcomes(event);
    expect(choices[1][0]).toMatchObject({
      vital: hp,
      motivation: 1,
      max_vital: 4,
      bond: 5,
      outing: true,
    });
    expect(choices[2][0]).toMatchObject({
      stats: [0, stat, stat, 0, 0, 0],
      bond: -5,
    });
    const [row] = buildEventDetailRows([event], {});
    expect(row.options[0].gainList[0]).toContain(`体力提升[${hp}]`);
    const search = buildEventSearch(info, event)?.state.uafEventSearch;
    expect(search?.outcomes[0]).toMatchObject({ vital: hp, cap: 4, mood: 1 });
    expect(search?.outcomes[1].stats).toEqual([0, stat, stat, 0, 0, 0]);
  },
);

test('ordinary support cards use their own slot and never modify the offline table', () => {
  const active = supportEvent(30017, 830017001, 4, 25, 60);
  const low = supportEvent(30017, 830017001, 4, 0, 0);
  expect(uafMenuOutcomes(active)[1][0].stats?.[4]).toBe(12);
  expect(uafMenuOutcomes(active)[2][0].vital).toBe(40);
  expect(uafMenuOutcomes(low)[1][0].stats?.[4]).toBe(10);
  expect(uafMenuOutcomes(low)[2][0].vital).toBe(25);
  const base = uafStoryChoices(830017001);
  expect(base[2][0].vital).toBe(25);
  expect(uafMenuOutcomes({ ...active, uafSupportCardId: 99999 })).toEqual(base);
  const ambiguous = supportEvent(30154, 830017001, 4, 25, 60);
  expect(uafMenuOutcomes(ambiguous)).toEqual(base);
});

test('the panel keeps settled gains and sends chain length without future rewards', () => {
  const active = supportEvent(30017, 830017001, 4, 25, 60);
  active.uafRewards = {
    1: [{ stats: [0, 0, 0, 0, 12, 0], breaks_chain: true, probability: 1 }],
    2: [{ vital: 40, probability: 1 }],
  };
  const [row] = buildEventDetailRows([active], {});
  expect(row.options[0].gainList[0]).toContain('智力提升[12]');
  expect(row.options[1].gainList[0]).toContain('体力提升[40]');
  const search = buildEventSearch(info, active)?.state.uafEventSearch;
  expect(search?.outcomes[0].stats[4]).toBe(12);
  expect(search?.outcomes[1].vital).toBe(40);
  expect(search?.remaining).toBe(2);
  expect(search?.outcomes.map((o) => o.stop)).toEqual([true, false]);
  expect(search).not.toHaveProperty('future');
});

test('status bonuses round down gains including PT, random stats and the previous training stat', () => {
  expect(
    applyUafEventBonus(
      {
        stats: [-20, 0, 5, 10, 30, 15],
        vital: -15,
        last_training: 10,
        random_stats: [
          [2, 5],
          [1, -10],
        ],
        hints: [[200432, 1]],
      },
      25,
      60,
    ),
  ).toEqual({
    stats: [-20, 0, 6, 12, 37, 18],
    vital: -15,
    last_training: 12,
    random_stats: [
      [2, 6],
      [1, -10],
    ],
    hints: [[200432, 1]],
  });
});

test('random stat variants cover each subset of the five stats once, excluding PT', () => {
  const event = supportEvent(30017, 501007301, 4, 25, 60);
  const outcomes =
    buildEventSearch(info, event)?.state.uafEventSearch.outcomes ?? [];
  expect(outcomes).toHaveLength(20);
  const variants = outcomes.slice(0, 10).map(({ stats }) => stats);
  expect(new Set(variants.map((stats) => stats.join(','))).size).toBe(10);
  variants.forEach((stats) => {
    expect(stats.filter((value) => value === 6)).toHaveLength(3);
    expect(stats[5]).toBe(0);
  });
});
