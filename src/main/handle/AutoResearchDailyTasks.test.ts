import { run } from './AutoResearchDailyTasks';
import { withAutoResearchLocalGameClient } from './AutoResearchLocalGameClient';

jest.mock('./AutoResearchLocalGameClient', () => ({
  withAutoResearchLocalGameClient: jest.fn(),
}));
jest.mock('electron', () => ({ app: { getAppPath: () => process.cwd() } }));
jest.mock('better-sqlite3', () =>
  jest.fn(() => ({
    prepare: (sql: string) => ({
      all: () => {
        if (sql.includes('campaign_chara_story_schedule')) return [{ id: 1 }, { id: 2 }];
        if (sql.includes('story_event_story_data')) return [
          { id: 253, story_condition_type: 1, need_point: 0 },
          { id: 254, story_condition_type: 0, need_point: 10000 },
          { id: 255, story_condition_type: 0, need_point: 20000 },
          { id: 256, story_condition_type: 0, need_point: 30000 },
        ];
        return [];
      },
      get: (id: number) => {
        if (sql.includes('FROM item_exchange WHERE')) {
          return id === 10333 ? { exchange_id: id, pay_item_id: 59, pay_item_num: 5000 } : undefined;
        }
        return sql.includes('story_event_story_data') ? { id: 253 } : { use_item_num: 10 };
      },
    }),
    close: jest.fn(),
  })),
);

function setup(data: Record<string, unknown>, notifications = {}) {
  const loadIndex = jest
    .fn()
    .mockResolvedValue({ data, data_headers: { notifications } });
  const call = jest.fn();
  (withAutoResearchLocalGameClient as jest.Mock).mockImplementation(
    (_id, action) => action({ loadIndex, call }),
  );
  const checks = new Map<string, string>();
  const storage = {
    readValue: (key: string) => checks.get(key) ?? null,
    writeValue: (key: string, value: string) => {
      checks.set(key, value);
    },
  };
  return { call, loadIndex, storage };
}

const rewards = {
  claim_mail: { enabled: true },
  claim_pass: { enabled: true },
  claim_missions: { enabled: true },
};

test('limited shop buys the final listing using the 2.6 exchange id', async () => {
  const { call, storage } = setup({
    user_info: { current_rp: 1 },
    user_item: [{ item_id: 59, number: 6000 }],
  });
  call.mockImplementation(async (endpoint: string) => {
    if (endpoint === 'team_stadium/opponent_list')
      return { data: { opponent_info_array: [{}] } };
    if (endpoint === 'item/show_exchange')
      return { data: {
        limited_shop_info: { open_flag: 1, open_count: 3, max_open_count: 3 },
        limited_goods_info_array: [
          { item_exchange_id: 10333, reward_id: 1, open_count: 3 },
          { item_exchange_id: 10001, exchange_count: 1, open_count: 3 },
        ],
      } };
    return { data: {} };
  });
  const { daily_tasks } = await run('account', {
    team_stadium: { enabled: true }, limited_shop: { enabled: true },
  }, storage);
  expect(daily_tasks.task_results.limited_shop.count).toBe(1);
  expect(call).toHaveBeenCalledWith('item/exchange_multi', expect.objectContaining({
    exchange_item_info_array: [{ exchange_id: 10333, count: 1, ex_param: { open_count: 3 } }],
    use_item_info_array: [{ item_id: 59, number: 6000 }],
  }));
});

test('event missions use their own claim endpoint even when the ordinary badge is empty', async () => {
  const { call, storage } = setup({
    story_event_id: 1033,
    story_event_mission_list: [
      { mission_id: 1428, mission_status: 1 },
      { mission_id: 1428, mission_status: 1 },
      { mission_id: 1429, mission_status: 0 },
    ],
  });
  call.mockResolvedValueOnce({ data: { updated_mission_array: [{ mission_id: 1428, mission_status: 2 }] } });
  const { daily_tasks } = await run('account', { claim_missions: { enabled: true } }, storage);
  expect(daily_tasks.task_results.claim_missions.count).toBe(1);
  expect(call.mock.calls).toEqual([['story_event/receive_mission', { mission_id_array: [1428] }]]);
});

test('story check shares the opening with roulette, skipping read and locked episodes', async () => {
  const { call, storage } = setup({
    character_story_data_list: [{ episode_id: 1, state: 1 }],
    story_event_id: 7, story_event_first_flag: true,
  });
  call.mockResolvedValueOnce({ data: { character_story_data: { episode_id: 2, state: 1 } } })
    .mockResolvedValueOnce({ data: { story_data: { episode_id: 253, state: 1 } } })
    .mockResolvedValueOnce({ data: {
      event_id: 7, event_user_info: { event_point: 20000 },
      story_data_list: [{ episode_id: 254, state: 1 }],
    } })
    .mockResolvedValueOnce({ data: { story_data: { episode_id: 255, state: 1 } } })
    .mockResolvedValueOnce({ data: { event_user_info: { roulette_coin_num: 0 } } });
  const config = { auto_story: { enabled: true }, story_roulette: { enabled: true } };
  const first = await run('account', config, storage);
  expect(first.daily_tasks.task_results.auto_story.count).toBe(3);
  await run('account', config, storage);
  expect(call.mock.calls).toEqual([
    ['character_story/first_clear', { episode_id: 2 }],
    ['story_event/story_clear', { episode_id: 253 }],
    ['story_event/index'],
    ['story_event/story_clear', { episode_id: 255 }],
    ['story_event/roulette'],
  ]);
});

test('empty reward badges require only the existing load/index', async () => {
  const { call, loadIndex, storage } = setup({
    menu_badge_info: { present_num: 0, mission_num: 0 },
  });
  const { daily_tasks } = await run('account', rewards, storage);
  expect(Object.values(daily_tasks.task_results).map((r) => r.status)).toEqual([
    'skipped',
    'skipped',
    'skipped',
  ]);
  expect(loadIndex).toHaveBeenCalledTimes(1);
  expect(call).not.toHaveBeenCalled();
});

test('uses mission IDs and claim flags from the index without opening reward pages', async () => {
  const { call, storage } = setup(
    { menu_badge_info: { present_num: 5, mission_num: 1 } },
    {
      mission: [
        { mission_id: 8, mission_status: 1 },
        { mission_id: 9, mission_status: 2 },
      ],
      training_report_receivable_reward_flag: 1,
    },
  );
  call
    .mockResolvedValueOnce({
      data: { updated_mission_array: [{ mission_id: 8, mission_status: 2 }] },
    })
    .mockResolvedValueOnce({ data: { reward_info_array: [{}] } })
    .mockResolvedValueOnce({
      data: { receive_present_num: 5, rest_present_num: 0 },
    });
  const { daily_tasks } = await run('account', rewards, storage);
  expect(daily_tasks.status).toBe('completed');
  expect(call.mock.calls).toEqual([
    ['mission/receive', { mission_id_array: [8] }],
    ['training_report/index'],
    [
      'present/receive_all',
      {
        current_rest_present_num: 5,
        time_filter_type: 0,
        category_filter_type: [0],
        is_asc: true,
      },
    ],
  ]);
});

test('requests the mission list once when a positive badge lacks IDs', async () => {
  const { call, storage } = setup({ menu_badge_info: { mission_num: 1 } });
  call
    .mockResolvedValueOnce({
      data: { mission_list: [{ mission_id: 12, mission_status: 1 }] },
    })
    .mockResolvedValueOnce({
      data: { updated_mission_array: [{ mission_id: 12, mission_status: 2 }] },
    });
  await run(
    'account',
    { claim_missions: { enabled: true }, race_mission: { enabled: true } },
    storage,
  );
  expect(call.mock.calls).toEqual([
    ['mission/index'],
    ['mission/receive', { mission_id_array: [12] }],
  ]);
});

test('first visit clears only the opening before roulette and can retry after an unconfirmed clear', async () => {
  const data = { story_event_id: 7, story_event_first_flag: true };
  const { call, storage } = setup(data);
  const config = {
    story_roulette: { enabled: true },
    event_legend_race: { enabled: true },
  };
  call.mockResolvedValueOnce({ data: { story_data: { episode_id: 254, state: 1 } } });
  const first = await run('account', config, storage);
  expect(first.daily_tasks.task_results.story_roulette.status).toBe('error');
  expect(first.daily_tasks.task_results.story_roulette.detail).toContain(
    '活动剧情',
  );
  expect(first.daily_tasks.task_results.event_legend_race.detail).toContain(
    '没有开放',
  );
  expect(call.mock.calls).toEqual([['story_event/story_clear', { episode_id: 253 }]]);
  call.mockClear();
  call.mockResolvedValueOnce({ data: { story_data: { episode_id: 253, state: 1 } } });
  call.mockResolvedValueOnce({ data: { event_id: 7 } });
  call.mockResolvedValueOnce({
    data: { event_user_info: { roulette_coin_num: 0 } },
  });
  const retry = await run('account', config, storage);
  expect(retry.daily_tasks.task_results.story_roulette.detail).toContain('已完成开场剧情');
  expect(retry.daily_tasks.task_results.event_legend_race.detail).toBe(
    '今日已检查',
  );
  expect(call.mock.calls).toEqual([
    ['story_event/story_clear', { episode_id: 253 }],
    ['story_event/index'],
    ['story_event/roulette'],
  ]);
});
