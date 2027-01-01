import type { BrowserWindow } from 'electron';
import { extractCoreInfo } from './CoreInfo';
import { UAF_COMMAND_IDS } from '../../constant/uaf';
import { type CharInfo, mergeCharInfo } from '../../types/gameTypes';

jest.mock('electron-log', () => ({ info: jest.fn() }));
jest.mock('main/paths', () => ({ TRAINING_HISTORY_DIR: '/training-history' }));
jest.mock('./StoryDetail', () => ({ fetchStoryDetail: jest.fn() }));
jest.mock('./Data', () => ({
  UMDB: {
    supportCards: { 30160: { charaId: 1001 } },
    charas: { 1001: { iconUrl: 'chara/1001.png' } },
    charaEffectTexts: {},
    stories: [],
  },
}));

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
