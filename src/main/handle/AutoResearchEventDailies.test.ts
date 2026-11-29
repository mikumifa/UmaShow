import { deflateSync } from 'zlib';
import {
  legendReplayResults,
  runEventLegend,
  runRoulette,
  selectRaceHorse,
} from './AutoResearchEventDailies';

function scenario() {
  // Two frames of reference (starting gates), no animation frames, two finish records.
  const data = Buffer.alloc(40 + 31 * 2 + 8);
  data.writeInt32LE(4, 0);
  data.writeInt32LE(2, 12);
  data.writeInt32LE(31, 20);
  [1, 0].forEach((order, i) => {
    const p = 40 + 31 * i;
    data.writeInt32LE(order, p);
    data.writeFloatLE(80 + order, p + 4);
    data.writeFloatLE(order / 2, p + 8);
    data.writeFloatLE(75 + order, p + 27);
  });
  return deflateSync(data).toString('base64');
}

test('full event race uses the best eligible non-boss and settles the server replay in gate order', async () => {
  const course = { distance: 1600, ground: 2, boss_id: 1001 };
  const horses = [1, 2, 3, 4].map((id) => ({
    trained_chara_id: id,
    chara_id: id === 4 ? 1001 : 1002,
    rank_score: id * 100,
    proper_distance_mile: id === 1 ? 8 : 7,
    proper_ground_dirt: id === 3 ? 6 : 7,
  }));
  expect(selectRaceHorse(horses, course)?.trained_chara_id).toBe(2);
  const roster = [
    { viewer_id: 12, frame_order: 2 },
    { viewer_id: 14, frame_order: 1 },
  ];
  const expected = [
    {
      viewer_id: 14,
      finish_order: 2,
      finish_time: 810000,
      finish_time_raw: 760000,
      bashin_diff_from_behind: 0,
    },
    {
      viewer_id: 12,
      finish_order: 1,
      finish_time: 800000,
      finish_time_raw: 750000,
      bashin_diff_from_behind: 30000,
    },
  ];
  expect(legendReplayResults(scenario(), roster)).toEqual(expected);
  const call = jest
    .fn()
    .mockResolvedValueOnce({
      data: {
        legend_race_record_array: [],
      },
    })
    .mockResolvedValueOnce({ data: { race_horse_data_array: roster } })
    .mockResolvedValueOnce({ data: {} })
    .mockResolvedValueOnce({ data: { race_scenario: scenario() } })
    .mockResolvedValueOnce({ data: { rank: 1 } });
  const db = {
    prepare: () => ({
      all: () => [{ id: 30, group_id: 44, cost_num: 1 }],
      get: () => course,
    }),
  };
  const outcome = await runEventLegend(
    { call, loadIndex: jest.fn() },
    db as any,
    { trained_chara: horses, legend_race_playing_info: { group_id: 44 } },
    100,
    1,
  );
  expect(outcome).toMatchObject({ status: 'completed', count: 1 });
  expect(call.mock.calls).toEqual([
    ['legend_race/index'],
    ['legend_race/race_entry', { legend_race_id: 30, trained_chara_id: 2 }],
    ['legend_race/reflect_item_effect', { item_id_array: [] }],
    ['legend_race/race_start', { running_style: 1, is_short: 0 }],
    ['legend_race/replay_check', { race_result_array: expected }],
  ]);
});

function board(coins: number, sheet = 1, lines = 0) {
  return {
    data: {
      event_user_info: { roulette_sheet_num: sheet, roulette_coin_num: coins },
      bingo_info: [{ sheet_num: sheet, line_num: lines }],
    },
  };
}

test.each([true, false])('roulette spends the final ten coins after eight lines (auto change: %s)', async (autoChange) => {
  const call = jest
    .fn()
    .mockResolvedValueOnce(board(40))
    .mockResolvedValueOnce({
      data: { roulette_stop_type: 2, order_list: [1, 2] },
    })
    .mockResolvedValueOnce(board(20))
    .mockResolvedValueOnce({
      data: { roulette_stop_type: 6, order_list: [3] },
    });
  if (!autoChange) {
    call.mockResolvedValueOnce(board(10, 1, 8))
      .mockResolvedValueOnce({ data: { change_sheet_num: 2 } });
  }
  call.mockResolvedValueOnce(board(10, 2))
    .mockResolvedValueOnce({ data: { roulette_stop_type: 1, order_list: [1] } })
    .mockResolvedValueOnce(board(0, 2));
  expect(await runRoulette({ call }, 10)).toMatchObject({
    status: 'completed',
    count: 4,
  });
  expect(
    call.mock.calls
      .filter(([name]) => name.endsWith('_exec'))
      .map(([, args]) => args),
  ).toEqual([
    { roulette_coin_num: 40, continuous_setting: 2 },
    { roulette_coin_num: 20, continuous_setting: 2 },
    { roulette_coin_num: 10, continuous_setting: 2 },
  ]);
  expect(call.mock.calls.filter(([name]) => name.endsWith('_change_sheet'))).toHaveLength(autoChange ? 0 : 1);
});

test('roulette spends across consecutive full sheets until fewer than ten coins remain', async () => {
  const fullSheet = { roulette_stop_type: 6, order_list: [1, 2, 3, 4, 5, 6, 7, 8] };
  const call = jest.fn()
    .mockResolvedValueOnce(board(179))
    .mockResolvedValueOnce({ data: fullSheet })
    .mockResolvedValueOnce(board(99, 1, 8))
    .mockResolvedValueOnce({ data: { change_sheet_num: 2 } })
    .mockResolvedValueOnce(board(99, 2))
    .mockResolvedValueOnce({ data: { ...fullSheet, change_sheet_num: 3 } })
    .mockResolvedValueOnce(board(19, 3))
    .mockResolvedValueOnce({ data: { roulette_stop_type: 1, order_list: [1] } })
    .mockResolvedValueOnce(board(9, 3));
  expect(await runRoulette({ call }, 10)).toMatchObject({ status: 'completed', count: 17 });
  const spins = call.mock.calls.filter(([name]) => name.endsWith('_exec'));
  expect(spins.map(([, payload]) => payload.roulette_coin_num)).toEqual([179, 99, 19]);
});

test('nine coins cannot buy a spin, even on a completed sheet', async () => {
  const call = jest.fn().mockResolvedValueOnce(board(9, 1, 8));
  expect(await runRoulette({ call }, 10)).toMatchObject({ status: 'skipped' });
  expect(call.mock.calls).toEqual([['story_event/roulette']]);
});

test('a failed sheet change cannot trigger repeated requests', async () => {
  const call = jest.fn().mockResolvedValueOnce(board(10, 1, 8))
    .mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce(board(10, 1, 8));
  await expect(runRoulette({ call }, 10)).rejects.toThrow('轮盘奖单未更新');
  expect(call).toHaveBeenCalledTimes(3);
});
