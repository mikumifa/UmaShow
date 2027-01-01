import type { GameEvent } from 'types/gameTypes';
import {
  uafCardStories,
  uafFollowingStories,
  uafStoryChoices,
  uafStoryDetail,
} from 'constant/uafEventData';
import { parseUafRewards } from './UafEventRewards';

function menu(storyId: number, numbers = [1, 2]): GameEvent {
  return {
    eventId: storyId,
    eventName: '测试',
    options: numbers.map((choiceNumber) => ({
      choiceNumber,
      desp: '',
      detail: '',
      type: 'unknown',
    })),
  };
}
function gain(
  display_id: number,
  effect_value_0 = 0,
  effect_value_1 = 0,
  effect_value_2 = 0,
) {
  return { display_id, effect_value_0, effect_value_1, effect_value_2 };
}
function row(
  select_index: number,
  ...gain_param_array: ReturnType<typeof gain>[]
) {
  return { select_index, gain_param_array };
}

test('exact story stages flag only earlier levels of the same later gold skill', () => {
  expect(uafFollowingStories(830154002)).toEqual([830154003]);
  expect(uafCardStories(30154)).toEqual([830154001, 830154002, 830154003]);
  const branches = uafStoryChoices(830154002);
  expect(branches[1][0]).toMatchObject({ probability: 1, vital: 10, bond: 5 });
  expect(branches[2][0].early_gold).toEqual([[202681, 1, 3]]);
  expect(uafStoryDetail(830154002)?.optionList[1].gainList[0]).toContain(
    '最高 Lv3',
  );
  expect(uafStoryDetail(830154003)?.optionList[0].gainList).toEqual([
    expect.stringContaining('概率未知'),
    expect.stringContaining('概率未知'),
  ]);
  expect(uafStoryDetail(999154002)).toBeNull();
  expect(uafStoryChoices(999154002)).toEqual({});
});

test('panel gains bind to menu positions and keep later hints and prevented gains separate', () => {
  const choices = parseUafRewards(
    [
      row(11, gain(4, 30154, 5), gain(6, 202681, 1), gain(12)),
      row(
        7,
        gain(1, 10, 10),
        gain(1, 30, 20),
        gain(31, 3, 202681),
        gain(38, 1, 15, 1),
      ),
    ],
    menu(830154002, [7, 11]),
  );
  expect(choices?.[1][0]).toEqual({
    stats: [0, 0, 0, 0, 0, 20],
    vital: 10,
    probability: null,
    future_hints: [[202681, 0]],
    unknown: ['prevented'],
  });
  expect(choices?.[2][0]).toMatchObject({
    bond_chara_id: 1064,
    bond: 5,
    hints: [[202681, 1]],
    probability: 1,
    breaks_chain: true,
    early_gold: [[202681, 1, 3]],
  });
});

test('a full one-to-one effect match transfers measured rates even for reversed panel rows', () => {
  const rows = [
    row(1, gain(6, 200722, 3), gain(1, 1, 15), gain(4, 1014, 15)),
    row(1, gain(6, 200722, 1), gain(1, 1, 5), gain(4, 1014, 5)),
    row(2, gain(1, 10, 15)),
  ];
  const event = menu(830161001);
  const branches = parseUafRewards(rows, event)?.[1];
  expect(branches?.map((branch) => branch.samples)).toEqual([27, 7]);
  expect(branches?.map((branch) => branch.probability)).toEqual([
    27 / 34,
    7 / 34,
  ]);
  rows[0].gain_param_array[1] = gain(1, 1, 14);
  expect(parseUafRewards(rows, event)?.[1].map((b) => b.probability)).toEqual([
    null,
    null,
  ]);
  const duplicates = [rows[1], rows[1], rows[2]];
  expect(
    parseUafRewards(duplicates, event)?.[1].map((b) => b.probability),
  ).toEqual([null, null]);
});

test('partial menus, duplicate choice numbers and malformed operands cannot replace local details', () => {
  const one = row(1, gain(1, 1, 10));
  const two = row(2, gain(13, 3));
  expect(parseUafRewards([one], menu(1))).toBeNull();
  expect(parseUafRewards([one, two], menu(1, [7, 7]))).toBeNull();
  expect(
    parseUafRewards(
      [one, { select_index: 2, gain_param_array: [{ display_id: 1 }] }],
      menu(1),
    ),
  ).toBeNull();
  expect(parseUafRewards([one, two], menu(1, [7, 9]))?.[2][0].stats).toEqual([
    3, 3, 3, 3, 3, 0,
  ]);
});

test('panel samples match active level gains only and the values stay settled', () => {
  const event = menu(830161001);
  event.uafSupportCardId = 30161;
  event.uafSupportBonus = [25, 60];
  const rows = [
    row(1, gain(6, 200722, 3), gain(1, 1, 18), gain(4, 1014, 15)),
    row(1, gain(6, 200722, 1), gain(1, 1, 6), gain(4, 1014, 5)),
    row(2, gain(1, 10, 24)),
  ];
  const rewards = parseUafRewards(rows, event);
  expect(rewards?.[1].map((b) => b.samples)).toEqual([27, 7]);
  expect(rewards?.[1][0].stats?.[0]).toBe(18);
  expect(rewards?.[2][0].vital).toBe(24);
  event.uafSupportBonus = [0, 0];
  expect(parseUafRewards(rows, event)?.[1].map((b) => b.probability)).toEqual([
    null,
    null,
  ]);
});
