import type { BrowserWindow } from 'electron';
import { extractCoreInfo } from './CoreInfo';
import { fetchStoryDetail } from './StoryDetail';
import { UAF_COMMAND_IDS } from '../../constant/uaf';
import { type CharInfo, mergeCharInfo } from '../../types/gameTypes';

jest.mock('electron-log', () => ({ info: jest.fn() }));
jest.mock('main/paths', () => ({ TRAINING_HISTORY_DIR: '/training-history' }));
jest.mock('./StoryDetail', () => ({ fetchStoryDetail: jest.fn() }));
jest.mock('./MonteCarloState', () => ({
  buildUafEventState: () => ({ turn: 27 }),
}));
jest.mock('./Data', () => ({
  UMDB: {
    supportCards: { 30160: { charaId: 1001 } },
    charas: { 1001: { iconUrl: 'chara/1001.png' } },
    charaEffectTexts: {},
    stories: [],
  },
}));

const eventPacket = (turn = 28, scenario_id = 7) => ({
  response_code: 1,
  data_headers: { viewer_id: 42 },
  data: {
    chara_info: { scenario_id, start_time: 'uaf-1', turn },
    unchecked_event_array: [830154002, 999154002].map((story_id, i) => ({
      event_id: i + 71,
      story_id,
      event_contents_info: {
        support_card_id: 30154,
        choice_array: [{ select_index: 1 }, { select_index: 1 }],
      },
    })),
  },
});
const panel = {
  response_code: 1,
  data_headers: { viewer_id: 42 },
  data: {
    choice_reward_array: [1, 2].map((select_index) => ({
      select_index,
      gain_param_array: [
        {
          display_id: 1,
          effect_value_0: 10,
          effect_value_1: select_index * 10,
        },
      ],
    })),
  },
};

test('only one matching UAF event receives the observed panel reply and UAF never fetches stories', async () => {
  jest.mocked(fetchStoryDetail).mockClear();
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  await extractCoreInfo(eventPacket(), view);
  expect(fetchStoryDetail).not.toHaveBeenCalled();
  const info: CharInfo = send.mock.calls[0][1];
  expect(info.eventDetails?.[830154002].optionList[0].gainList[0]).toContain(
    '体力提升[10]',
  );
  expect(info.eventDetails?.[999154002]).toBeUndefined();
  expect(info.gameEvents[0].uafBoard).toEqual({ turn: 27 });
  expect(info.gameEvents[1].uafBoard).toBeUndefined();
  await extractCoreInfo(panel, view, 'response');
  expect(send).toHaveBeenCalledTimes(1);
  await extractCoreInfo({ event_id: 72 }, view, 'request');
  await extractCoreInfo(panel, view, 'response');
  await extractCoreInfo(panel, view, 'response');
  expect(send).toHaveBeenCalledTimes(2);
  const updated: CharInfo = send.mock.calls[1][1];
  expect(updated.gameEvents[0].uafRewards).toBeUndefined();
  expect(updated.gameEvents[0].uafBoard).toEqual({ turn: 27 });
  expect(updated.gameEvents[1].uafRewards?.[2][0].vital).toBe(20);
  await extractCoreInfo(eventPacket(28, 6), view);
  expect(fetchStoryDetail).toHaveBeenCalledWith(830154002);
});

test('a partial event without sport metadata in the same UAF career stays offline', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  jest.mocked(fetchStoryDetail).mockClear();
  await extractCoreInfo(eventPacket(), view);
  const { data, ...envelope } = eventPacket();
  await extractCoreInfo(
    {
      ...envelope,
      data: { ...data, chara_info: { turn: 28, start_time: 'uaf-1' } },
    },
    view,
  );
  expect(fetchStoryDetail).not.toHaveBeenCalled();
  expect(send.mock.calls[1][1].scenarioType).toBe('uaf');
});

test.each([
  [0, 118185, undefined, 28, 36],
  [4, 118185, undefined, 32, 37],
  [4, 118185, 10, 23, 33],
  [4, 1035, undefined, 23, 33],
])(
  'monitor events read the card level even without a full search board (lb %i, exp %i, explicit level %s)',
  async (lb, exp, level, hp, stat) => {
    const send = jest.fn();
    const view = { webContents: { send } } as unknown as BrowserWindow;
    const { data, ...header } = eventPacket();
    const support_card_array = [
      {
        position: 2,
        support_card_id: 30188,
        limit_break_count: lb,
        exp,
        level,
      },
      {
        position: 1,
        support_card_id: 30137,
        limit_break_count: 4,
        exp: 118185,
      },
    ];
    const unchecked_event_array = [
      {
        event_id: 71,
        story_id: 809044004,
        event_contents_info: {
          support_card_id: 30188,
          choice_array: [{}, {}],
        },
      },
      {
        event_id: 72,
        story_id: 830137020,
        event_contents_info: {
          support_card_id: 30137,
          choice_array: [{}, {}, {}],
        },
      },
    ];
    await extractCoreInfo(
      {
        ...header,
        data: {
          chara_info: { ...data.chara_info, support_card_array },
          unchecked_event_array,
        },
      },
      view,
    );
    const info: CharInfo = send.mock.calls[0][1];
    const friend = info.eventDetails?.[809044004].optionList;
    expect(friend?.[0].gainList[0]).toContain(`体力提升[${hp}]`);
    expect(friend?.[1].gainList[0]).toContain(`耐力提升[${stat}]`);
    const group = info.eventDetails?.[830137020].optionList;
    expect(group?.[1].gainList[0]).toContain('速度提升[24]');
    expect(group?.[1].gainList[0]).toContain('体力提升[45]');
    expect(info.gameEvents[1].uafBoard).toBeUndefined();
    await extractCoreInfo({ event_id: 71 }, view, 'request');
    await extractCoreInfo(panel, view, 'response');
    const settled: CharInfo = send.mock.calls[1][1];
    expect(settled.gameEvents[0].uafRewards?.[1][0].vital).toBe(10);
    expect(settled.eventDetails?.[809044004].optionList[0].gainList).toEqual([
      '体力提升[10]',
    ]);
  },
);

test.each([{ limit_break_count: 2 }, { exp: 2100 }, { level: 21 }])(
  'only the current support deck retains settled panel rows across partial updates, changing %o',
  async (change) => {
    const send = jest.fn();
    const view = { webContents: { send } } as unknown as BrowserWindow;
    const { data, ...header } = eventPacket();
    const card = {
      position: 1,
      support_card_id: 30154,
      limit_break_count: 1,
      exp: 1000,
      level: 20,
    };
    const chara = (support_card_array: (typeof card)[]) => ({
      ...data.chara_info,
      support_card_array,
    });
    await extractCoreInfo(
      {
        ...header,
        data: { ...data, chara_info: chara([card]) },
      },
      view,
    );
    const request = { event_id: 71 };
    await extractCoreInfo(request, view, 'request');
    await extractCoreInfo(panel, view, 'response');
    const settled: CharInfo = send.mock.calls[1][1];
    const partial = async (prev: CharInfo, cards: (typeof card)[]) => {
      send.mockClear();
      await extractCoreInfo(
        { ...header, data: { chara_info: chara(cards) } },
        view,
      );
      return mergeCharInfo(prev, send.mock.calls[0][1]);
    };
    const same = await partial(settled, [card]);
    const missing = await partial(same, []);
    [settled, same, missing].forEach((info) => {
      expect(info.uafDeckKey).toBe(settled.uafDeckKey);
      expect(info.gameEvents[0].uafRewards?.[1][0].vital).toBe(10);
      expect(info.gameEvents[0].uafRewards?.[2][0].vital).toBe(20);
    });
    const changed = await partial(missing, [{ ...card, ...change }]);
    expect(changed.uafDeckKey).not.toBe(settled.uafDeckKey);
    expect(changed.gameEvents).toEqual([]);
    await extractCoreInfo(request, view, 'request');
    await extractCoreInfo(panel, view, 'response');
    expect(send).toHaveBeenCalledTimes(1);
    await extractCoreInfo(
      {
        ...header,
        data: { ...data, chara_info: chara([{ ...card, ...change }]) },
      },
      view,
    );
    expect(send.mock.calls[1][1].gameEvents[0].uafRewards).toBeUndefined();
  },
);

test('duplicate runtime IDs and another window cannot take an anonymous reply', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  const other = { webContents: { send } } as unknown as BrowserWindow;
  const packet = eventPacket();
  packet.data.unchecked_event_array[1].event_id = 71;
  await extractCoreInfo(packet, view);
  await extractCoreInfo({ event_id: 71 }, view, 'request');
  await extractCoreInfo(panel, view, 'response');
  await extractCoreInfo(eventPacket(), view);
  await extractCoreInfo({ event_id: 71 }, view, 'request');
  await extractCoreInfo(panel, other, 'response');
  expect(send).toHaveBeenCalledTimes(2);
  await extractCoreInfo(panel, view, 'response');
  const info: CharInfo = send.mock.calls[2][1];
  expect(info.gameEvents[0].uafRewards?.[1][0].vital).toBe(10);
  const next = mergeCharInfo(info, {
    ...info,
    gameStats: { ...info.gameStats, turn: 29 },
    eventStateIncluded: false,
    gameEvents: [],
    eventDetails: undefined,
  });
  expect(next.gameEvents).toEqual([]);
  expect(next.eventDetails).toBeUndefined();
});

test('replies are dropped on stale, ambiguous, cross-run and non-panel requests', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  const request = { event_id: 71 };
  const clock = jest.spyOn(Date, 'now').mockReturnValue(10000);
  try {
    const invalidations = [
      () => extractCoreInfo({ event_id: 72 }, view, 'request'),
      () => extractCoreInfo(eventPacket(29), view),
      () =>
        extractCoreInfo({ ...panel, data_headers: { viewer_id: 82 } }, view),
      () =>
        extractCoreInfo(
          { ...panel, data: { ...panel.data, event_id: 72 } },
          view,
        ),
      () =>
        extractCoreInfo(
          { ...panel, data: { ...panel.data, current_turn: 29 } },
          view,
        ),
      () =>
        extractCoreInfo(
          { ...panel, data: { ...panel.data, start_time: 'uaf-2' } },
          view,
        ),
      () =>
        extractCoreInfo(
          { ...panel, data_headers: { viewer_id: 42, result_code: 500 } },
          view,
        ),
      () =>
        extractCoreInfo({ event_id: 71, choice_number: 1 }, view, 'request'),
      () => clock.mockReturnValue(60000),
    ];
    await invalidations.reduce(async (before, invalidate) => {
      await before;
      clock.mockReturnValue(10000);
      await extractCoreInfo(eventPacket(), view);
      await extractCoreInfo(request, view, 'request');
      await invalidate();
      await extractCoreInfo(panel, view, 'response');
    }, Promise.resolve());
    expect(
      send.mock.calls.every(([, info]: [string, CharInfo]) =>
        info.gameEvents.every((event) => !event.uafRewards),
      ),
    ).toBe(true);
  } finally {
    clock.mockRestore();
  }
});

test('UAF loads sport IDs in stat order and replaces them on same-turn consultations', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  const chara = { scenario_id: 7, turn: 28, start_time: 'uaf-1' };
  const sport = {
    training_array: UAF_COMMAND_IDS.map((command_id) => ({
      command_id,
      sport_rank: 12,
    })),
    item_id_array: [6, 6, 6],
    effected_stance_array: [
      { stance_id: 201, remain_count: 1 },
      { stance_id: 202, remain_count: 2 },
    ],
    compe_effect_id_array: [1021, 2011, 3021],
    command_info_array: [{ command_id: 2201 }, { command_id: 2302 }],
  };
  await extractCoreInfo(
    {
      response_code: 1,
      data: {
        single_mode_load_common: {
          chara_info: chara,
          home_info: {
            command_info_array: [{ command_id: 105 }, { command_id: 101 }],
            disable_command_id_array: [2302],
          },
        },
        sport_data_set_load: sport,
      },
    },
    view,
  );
  const first: CharInfo = send.mock.calls[0][1];
  expect(first.scenarioType).toBe('uaf');
  expect(first.commands.map((cmd) => cmd.commandId)).toEqual([2201, 2302]);
  expect(first.commands[1].isEnable).toBe(0);
  expect(first.uafData).toMatchObject({
    buffs: [0, 3, 0],
    consultations: 3,
    trainingBonus: 7,
  });
  await extractCoreInfo(
    {
      response_code: 1,
      data: {
        chara_info: chara,
        home_info: { command_info_array: [{ command_id: 2101 }] },
        sport_data_set: {
          ...sport,
          item_id_array: [6, 6],
          effected_stance_array: [],
        },
      },
    },
    view,
  );
  const next = mergeCharInfo(first, send.mock.calls[1][1]);
  expect(next.commands[0].commandId).toBe(2101);
  expect(next.uafData).toMatchObject({ buffs: [0, 0, 0], consultations: 2 });
  expect(mergeCharInfo(next, { ...next, uafData: undefined }).uafData).toEqual(
    next.uafData,
  );
  expect(
    mergeCharInfo(next, { ...next, scenarioType: 'arc', uafData: undefined })
      .uafData,
  ).toBeUndefined();
});

test('partial UAF updates preserve the board and partners only within the same run and turn', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  const chara = { scenario_id: 7, turn: 28, start_time: 'uaf-A' };
  await extractCoreInfo(
    {
      response_code: 1,
      data: {
        chara_info: {
          ...chara,
          support_card_array: [{ position: 1, support_card_id: 30160 }],
          evaluation_info_array: [{ training_partner_id: 1, evaluation: 85 }],
        },
        home_info: {
          command_info_array: [
            { command_id: 2101, training_partner_array: [1] },
          ],
        },
        sport_data_set: {
          training_array: [{ command_id: 2101, sport_rank: 12 }],
        },
      },
    },
    view,
  );
  const first: CharInfo = send.mock.calls[0][1];
  expect(first.uafData?.ranks[2101]).toBe(12);
  expect(first.commands[0].trainingPartners).toEqual([1]);
  expect(first.partnerStats[0].evaluation).toBe(85);

  async function mergePartial(update: Partial<typeof chara>) {
    send.mockClear();
    await extractCoreInfo(
      { response_code: 1, data: { chara_info: { ...chara, ...update } } },
      view,
    );
    return mergeCharInfo(first, send.mock.calls[0][1]);
  }

  const sameTurn = await mergePartial({});
  expect(sameTurn.uafData).toEqual(first.uafData);
  expect(sameTurn.commands).toEqual(first.commands);
  expect(sameTurn.partnerStats).toEqual(first.partnerStats);

  const nextTurn = await mergePartial({ turn: 29 });
  const nextRun = await mergePartial({ start_time: 'uaf-B' });
  const nextScenario = await mergePartial({ scenario_id: 6 });
  [nextTurn, nextRun, nextScenario].forEach((next) => {
    expect(next.uafData).toBeUndefined();
    expect(next.commands).toEqual([]);
    expect(next.partnerStats).toEqual([]);
  });
});

test('forwards bond and story progress for legacy and target-id partners', async () => {
  const send = jest.fn();
  await extractCoreInfo(
    {
      response_code: 1,
      data: {
        chara_info: {
          scenario_id: 6,
          support_card_array: [{ position: 1, support_card_id: 30160 }],
          evaluation_info_array: [
            {
              training_partner_id: 1,
              evaluation: 85,
              story_step: 0,
              is_appear: 1,
            },
            { target_id: 7, evaluation: 62, story_step: 3, is_appear: 0 },
            { target_id: 102, evaluation: 40 },
          ],
        },
        arc_data_set: {
          evaluation_info_array: [{ target_id: 7, chara_id: 9043 }],
        },
      },
    },
    { webContents: { send } } as unknown as BrowserWindow,
  );

  expect(send).toHaveBeenCalledWith(
    'core-info-update',
    expect.objectContaining({
      partnerStats: [
        expect.objectContaining({
          position: 1,
          charaId: 1001,
          charaPath: 'chara/1001.png',
          evaluation: 85,
          storyStep: 0,
          isAppear: true,
        }),
        expect.objectContaining({
          position: 7,
          charaId: 9043,
          charaPath: './icons/chara/chr_icon_training_9043.png',
          evaluation: 62,
          storyStep: 3,
          isAppear: false,
        }),
        expect.objectContaining({
          position: 102,
          evaluation: 40,
          storyStep: undefined,
          isAppear: undefined,
        }),
      ],
    }),
  );
});
