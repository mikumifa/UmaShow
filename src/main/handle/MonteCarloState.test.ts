import { spawn } from 'child_process';
import path from 'path';
import type { BrowserWindow } from 'electron';
import {
  buildMonteCarloState,
  buildUafEventState,
  captureMonteCarloPacket,
  getLatestMonteCarloState,
} from './MonteCarloState';

const supportCardIds = [30188, 30186, 30187, 30189, 30190, 30185];

const makePacket = ({
  runId,
  turn = 10,
  commandResult,
  uncheckedEvents = [],
  trainingLevels = [2, 3, 1, 4, 5],
  friendOuting = 1,
  friendStoryStep = 2,
}: {
  runId: number;
  turn?: number;
  commandResult?: Record<string, unknown>;
  uncheckedEvents?: unknown[];
  trainingLevels?: number[];
  friendOuting?: number;
  friendStoryStep?: number;
}) => ({
  response_code: 1,
  data: {
    chara_info: {
      single_mode_chara_id: runId,
      start_time: `run-${runId}`,
      card_id: 100101,
      rarity: 5,
      scenario_id: 9,
      playing_state: 1,
      turn,
      vital: 72,
      max_vital: 104,
      motivation: 4,
      speed: 1300,
      stamina: 900,
      power: 800,
      guts: 700,
      wiz: 600,
      max_speed: 1750,
      max_stamina: 1700,
      max_power: 1500,
      max_guts: 1300,
      max_wiz: 1300,
      skill_point: 321,
      chara_effect_id_array: [6, 7, 8, 25, 32],
      support_card_array: supportCardIds.map((supportCardId, index) => ({
        position: index + 1,
        support_card_id: supportCardId,
        limit_break_count: 4,
      })),
      evaluation_info_array: [
        ...supportCardIds.map((_, index) => ({
          target_id: index + 1,
          evaluation: 30 + index * 10,
          is_outing: index === 0 ? friendOuting : 0,
          story_step: index === 0 ? friendStoryStep : 0,
        })),
        { target_id: 102, evaluation: 40 },
        { target_id: 103, evaluation: 55 },
      ],
      training_level_info_array: [901, 105, 902, 103, 906].map(
        (commandId, index) => ({
          command_id: commandId,
          level: trainingLevels[index],
        }),
      ),
    },
    home_info: {
      command_info_array: [
        {
          command_id: 901,
          is_enable: 1,
          training_partner_array: [1, 102, 1001],
          tips_event_partner_array: [2],
        },
        {
          command_id: 105,
          is_enable: 1,
          training_partner_array: [2],
          tips_event_partner_array: [],
        },
        {
          command_id: 902,
          is_enable: 1,
          training_partner_array: [3],
          tips_event_partner_array: [],
        },
        {
          command_id: 103,
          is_enable: 1,
          training_partner_array: [4],
          tips_event_partner_array: [],
        },
        {
          command_id: 906,
          is_enable: 1,
          training_partner_array: [5],
          tips_event_partner_array: [],
        },
      ],
    },
    unchecked_event_array: uncheckedEvents,
    command_result: commandResult,
    mecha_data_set: {
      tuning_point: 7,
      rival_info: {
        speed: 11,
        stamina: 12,
        power: 13,
        guts: 14,
        wiz: 15,
      },
      overdrive_info: {
        remain_num: 1,
        energy_num: 2,
        over_drive_state: 1,
        is_overdrive_burst: 0,
      },
      board_info_array: [
        {
          board_id: 3,
          chip_info_array: [
            { chip_id: 1001, point: 7 },
            { chip_id: 1003, point: 8 },
            { chip_id: 1009, point: 9 },
            { chip_id: 2003, point: 6 },
          ],
        },
        {
          board_id: 1,
          chip_info_array: [
            { chip_id: 1005, point: 1 },
            { chip_id: 1006, point: 2 },
            { chip_id: 1007, point: 3 },
            { chip_id: 2001, point: 4 },
          ],
        },
        {
          board_id: 2,
          chip_info_array: [
            { chip_id: 1002, point: 4 },
            { chip_id: 1004, point: 5 },
            { chip_id: 1008, point: 6 },
            { chip_id: 2002, point: 5 },
          ],
        },
      ],
      command_info_array: [
        { command_id: 906, is_recommend: true },
        { command_id: 902, is_recommend: false },
        { command_id: 901, is_recommend: true },
        { command_id: 103, is_recommend: false },
        { command_id: 105, is_recommend: true },
      ],
      upgrade_race_result_array: [
        { schedule_id: 1, result_type: 3 },
        { schedule_id: 3, result_type: 2 },
      ],
    },
  },
});

const larcSupportCardIds = [30028, 30186, 30160, 30187, 30189, 30190];
const larcSupportTargets = [
  { target_id: 1, chara_id: 1201 },
  { target_id: 2, chara_id: 1202 },
  { target_id: 4, chara_id: 1204 },
  { target_id: 5, chara_id: 1205 },
  { target_id: 6, chara_id: 1206 },
];
const larcNpcTargets = Array.from({ length: 10 }, (_, index) => ({
  target_id: 1001 + index,
  chara_id: 1001 + index,
}));
const larcArcTargets = [...larcSupportTargets, ...larcNpcTargets];

const makeUafPacket = (runId: number, turn = 41) => {
  const { chara_info: chara } = makePacket({ runId, turn }).data;
  const commandIds = [2101, 2302, 2203, 2104, 2305];
  return {
    response_code: 1,
    data: {
      chara_info: {
        ...chara,
        scenario_id: 7,
        max_speed: 1719,
        max_stamina: 1500,
        max_guts: 1500,
        evaluation_info_array: [
          ...chara.evaluation_info_array,
          { target_id: 111, evaluation: 61 },
        ],
      },
      home_info: {
        command_info_array: [
          { command_id: 401, command_type: 4, is_enable: 1 },
          ...commandIds
            .map((commandId, i) => ({
              command_id: commandId,
              command_type: 1,
              is_enable: 1,
              failure_rate: 2 + i,
              training_partner_array: [[1, 102], [2], [3, 103], [4, 5], [6]][i],
              tips_event_partner_array: i === 1 ? [2] : [],
              params_inc_dec_info_array: [
                { target_type: i + 1, value: 7 },
                { target_type: 10, value: -15 },
                { target_type: 30, value: 3 },
              ],
            }))
            .reverse(),
          { command_id: 801, command_type: 8, is_enable: 1 },
        ],
        disable_command_id_array: [] as number[],
      },
      sport_data_set: {
        training_array: Array.from({ length: 15 }, (_, i) => ({
          command_id: 2101 + Math.floor(i / 5) * 100 + (i % 5),
          sport_rank: 17 + i,
        })).reverse(),
        item_id_array: [6, 6],
        effected_stance_array: [
          { stance_id: 303, remain_count: 1 },
          { stance_id: 101, remain_count: 2 },
        ],
        competition_result_array: [
          {
            compe_type: 2,
            win_command_id_array: [2305],
            prize_command_id_array: [2201],
            result_state: 2,
          },
          {
            compe_type: 1,
            win_command_id_array: [2101, 2204],
            prize_command_id_array: [2301],
            result_state: 2,
          },
        ],
        command_info_array: commandIds.map((commandId, i) => ({
          command_id: commandId,
          params_inc_dec_info_array: [
            { target_type: i + 1, value: 2 },
            { target_type: 30, value: 1 },
            { target_type: 10, value: -1 },
          ],
          gain_sport_rank_array: [{ command_id: commandId, gain_rank: 6 + i }],
        })),
      },
    },
  };
};

const makeMixedLimitBreakUafPacket = (runId: number) => {
  const packet = makeUafPacket(runId);
  const cards = packet.data.chara_info.support_card_array;
  const limitBreaks = [0, 3, 1, 4, 2, 0];
  // Packet order can differ from the deck slots used by evaluation and hints.
  cards.forEach((card, i) => {
    card.limit_break_count = limitBreaks[i];
  });
  cards.reverse();
  return packet;
};

const makeUafSkillPacket = (runId: number) => {
  const packet = makeMixedLimitBreakUafPacket(runId);
  const chara = packet.data.chara_info;
  // Ramonu's training bonus depends on the number of learned speed skills.
  chara.support_card_array[0].support_card_id = 30134;
  const withSkills = {
    ...chara,
    skill_array: [
      { skill_id: 200371, level: 1 }, // Acceleration and speed
      { skill_id: 901021, level: 1 }, // Recovery, speed in the second branch
      { skill_id: 900281, level: 1 }, // Two speed effects, one skill
      { skill_id: 200352, level: 1 },
    ],
  };
  return { ...packet, data: { ...packet.data, chara_info: withSkills } };
};

const makeLArcPacket = ({
  runId,
  turn = 10,
  uncheckedEvents = [],
  isSpecial = 1,
  trainingEnabled = true,
}: {
  runId: number;
  turn?: number;
  uncheckedEvents?: unknown[];
  isSpecial?: number;
  trainingEnabled?: boolean;
}) => {
  const trainIds = [101, 105, 102, 103, 106];
  return {
    response_code: 1,
    data: {
      chara_info: {
        single_mode_chara_id: runId,
        start_time: `larc-${runId}`,
        card_id: 100101,
        rarity: 5,
        scenario_id: 6,
        playing_state: 1,
        turn,
        vital: 72,
        max_vital: 104,
        motivation: 4,
        speed: 1300,
        stamina: 900,
        power: 800,
        guts: 700,
        wiz: 600,
        max_speed: 1600,
        max_stamina: 1600,
        max_power: 1500,
        max_guts: 1500,
        max_wiz: 1300,
        skill_point: 321,
        chara_effect_id_array: [6, 7, 8, 25],
        support_card_array: larcSupportCardIds.map((supportCardId, index) => ({
          position: index + 1,
          support_card_id: supportCardId,
          limit_break_count: 4,
        })),
        evaluation_info_array: [
          ...larcSupportCardIds.map((_, index) => ({
            target_id: index + 1,
            evaluation: 35 + index * 8,
            is_outing: index === 2 ? 1 : 0,
            story_step: index === 2 ? 2 : 0,
          })),
          ...larcNpcTargets.map((target, index) => ({
            target_id: target.target_id,
            evaluation: 20 + index,
          })),
          { target_id: 102, evaluation: 40 },
          { target_id: 103, evaluation: 55 },
        ],
        training_level_info_array: trainIds.map((commandId, index) => ({
          command_id: commandId,
          level: index + 1,
        })),
      },
      home_info: {
        command_info_array: trainIds.map((commandId, index) => ({
          command_id: commandId,
          is_enable: trainingEnabled ? 1 : 0,
          failure_rate: index,
          training_partner_array:
            index === 0 ? [1, 3, 1001] : [larcNpcTargets[index + 1].target_id],
          tips_event_partner_array: index === 0 ? [2] : [],
          params_inc_dec_info_array: [
            { target_type: index + 1, value: 5 + index },
            { target_type: 30, value: 4 + index },
            { target_type: 10, value: index === 4 ? 5 : -20 },
          ],
        })),
      },
      unchecked_event_array: uncheckedEvents,
      race_start_info: null,
      arc_data_set: {
        arc_info: {
          global_exp: 240,
          potential_array: [2, 5, 1, 4, 6, 3, 7, 8, 9, 10].map(
            (potentialId, index) => ({
              potential_id: potentialId,
              level: (index % 3) + 1,
            }),
          ),
        },
        evaluation_info_array: [
          ...larcSupportTargets,
          { target_id: 3, chara_id: 1094 },
          ...larcNpcTargets,
        ],
        arc_rival_array: larcArcTargets.map((target, index) => ({
          chara_id: target.chara_id,
          command_id: trainIds[index % 5],
          rival_boost: index % 4,
          star_lv: index % 3,
          approval_point: 100 + index,
          selection_peff_array: [
            { effect_num: 1, effect_group_id: 1 },
            { effect_num: 2, effect_group_id: 11 },
            { effect_num: 3, effect_group_id: index === 6 ? 8 : 7 },
          ],
        })),
        selection_info: {
          is_special_match: isSpecial,
          selection_rival_info_array: [
            { chara_id: 1201, mark: 1 },
            { chara_id: 1001, mark: 1 },
          ],
        },
        command_info_array: trainIds.map((commandId, index) => ({
          command_id: commandId,
          params_inc_dec_info_array: [
            { target_type: index + 1, value: 3 },
            { target_type: 30, value: 2 },
          ],
        })),
      },
    },
  };
};

describe('MonteCarloState', () => {
  it('converts a captured Mecha response into the UmaAi protocol state', () => {
    const state = buildMonteCarloState(makePacket({ runId: 91001 }));

    expect(state).not.toBeNull();
    expect(state).toMatchObject({
      umaId: 100101,
      umaStar: 5,
      turn: 9,
      gameStage: 1,
      fiveStatus: [1400, 900, 800, 700, 600],
      fiveStatusLimit: [2300, 2200, 1800, 1400, 1400],
      skillPt: 321,
      trainLevelCount: [4, 8, 0, 12, 16],
      failureRateBias: 2,
      isQieZhe: true,
      isAiJiao: true,
      isPositiveThinking: true,
      isRefreshMind: true,
      zhongMaBlueCount: [0, 0, 0, 0, 0],
      cardId: [301884, 301864, 301874, 301894, 301904, 301854],
      personDistribution: [
        [0, 6, 8, -1, -1],
        [1, -1, -1, -1, -1],
        [2, -1, -1, -1, -1],
        [3, -1, -1, -1, -1],
        [4, -1, -1, -1, -1],
      ],
      friendship_noncard_yayoi: 40,
      friendship_noncard_reporter: 55,
      friend_stage: 2,
      friend_outgoingUsed: 2,
      mecha_rivalLv: [11, 12, 13, 14, 15],
      mecha_overdrive_energy: 5,
      mecha_overdrive_enabled: true,
      mecha_EN: 22,
      mecha_upgrade: [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      mecha_hasGear: [true, true, false, false, true],
      mecha_win_history: [2, 0, 1, 0, 0],
    });
    expect((state?.persons as Array<{ isHint: boolean }>)[1].isHint).toBe(true);
  });

  it('captures every valid training packet without turn-start gating', () => {
    const runId = 91002;
    const send = jest.fn();
    const mainWindow = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send },
    } as unknown as BrowserWindow;
    captureMonteCarloPacket(
      makePacket({
        runId,
        trainingLevels: [1, 1, 1, 1, 1],
        friendOuting: 0,
        friendStoryStep: 0,
      }),
      'response',
      mainWindow,
    );
    send.mockClear();

    captureMonteCarloPacket(
      { current_turn: 10, command_id: 901 },
      'request',
      mainWindow,
    );
    expect(
      captureMonteCarloPacket(
        makePacket({
          runId,
          turn: 11,
          commandResult: { command_id: 901, result_state: 0 },
          trainingLevels: [1, 1, 1, 1, 1],
          friendOuting: 0,
          friendStoryStep: 0,
        }),
        'response',
        mainWindow,
      ),
    ).not.toBeNull();
    expect(getLatestMonteCarloState()?.state).toMatchObject({
      trainLevelCount: [1, 0, 0, 0, 0],
      friend_stage: 1,
      friend_outgoingUsed: 0,
    });
    expect(send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      expect.objectContaining({ turn: 10, gameStage: 1 }),
    );
    send.mockClear();

    expect(
      captureMonteCarloPacket(
        makePacket({
          runId,
          turn: 11,
          commandResult: { command_id: 901, result_state: 0 },
          trainingLevels: [1, 1, 1, 1, 1],
          friendOuting: 0,
          friendStoryStep: 0,
        }),
        'response',
        mainWindow,
      ),
    ).not.toBeNull();

    expect(getLatestMonteCarloState()?.state).toMatchObject({
      trainLevelCount: [1, 0, 0, 0, 0],
      friend_stage: 1,
      friend_outgoingUsed: 0,
    });
    expect(send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      expect.objectContaining({ turn: 10, gameStage: 1 }),
    );

    send.mockClear();
    expect(
      captureMonteCarloPacket(
        makePacket({
          runId,
          turn: 11,
          commandResult: { command_id: 901, result_state: 0 },
          trainingLevels: [1, 1, 1, 1, 1],
          friendOuting: 0,
          friendStoryStep: 0,
        }),
        'response',
        mainWindow,
      ),
    ).not.toBeNull();
    expect(send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      expect.objectContaining({ turn: 10, gameStage: 1 }),
    );
    expect(getLatestMonteCarloState()?.state).toMatchObject({
      trainLevelCount: [1, 0, 0, 0, 0],
    });
  });

  it('keeps waiting when a training result includes an unchecked event', () => {
    const runId = 91005;
    const send = jest.fn();
    const mainWindow = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send },
    } as unknown as BrowserWindow;
    captureMonteCarloPacket(makePacket({ runId }), 'response', mainWindow);
    captureMonteCarloPacket(
      { current_turn: 10, command_id: 901 },
      'request',
      mainWindow,
    );
    send.mockClear();

    expect(
      captureMonteCarloPacket(
        makePacket({
          runId,
          turn: 11,
          commandResult: { command_id: 901, result_state: 0 },
          uncheckedEvents: [{ event_id: 1 }],
        }),
        'response',
        mainWindow,
      ),
    ).toBeNull();
    expect(getLatestMonteCarloState()).toBeNull();
    expect(send).toHaveBeenCalledWith('monte-carlo:state-captured', null);

    send.mockClear();
    expect(
      captureMonteCarloPacket(
        makePacket({
          runId,
          turn: 11,
          commandResult: { command_id: 901, result_state: 0 },
        }),
        'response',
        mainWindow,
      ),
    ).not.toBeNull();
    expect(send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      expect.objectContaining({ turn: 10, gameStage: 1 }),
    );
  });

  it('does not recommend while an event is waiting for user input', () => {
    const runId = 91003;
    const send = jest.fn();
    const mainWindow = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send },
    } as unknown as BrowserWindow;
    captureMonteCarloPacket(makePacket({ runId }), 'response', mainWindow);
    send.mockClear();

    expect(
      captureMonteCarloPacket(
        makePacket({ runId, uncheckedEvents: [{ event_id: 1 }] }),
        'response',
        mainWindow,
      ),
    ).toBeNull();
    expect(getLatestMonteCarloState()).toBeNull();
    expect(send).toHaveBeenCalledWith('monte-carlo:state-captured', null);

    send.mockClear();
    expect(
      captureMonteCarloPacket(makePacket({ runId }), 'response', mainWindow),
    ).not.toBeNull();
    expect(send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      expect.objectContaining({ turn: 9, gameStage: 1 }),
    );
  });

  it('converts a captured LArc response into the UmaAi LArc protocol', () => {
    const state = buildMonteCarloState(makeLArcPacket({ runId: 92001 }));

    expect(state).not.toBeNull();
    expect(state).toMatchObject({
      scenarioId: 6,
      umaId: 5100101,
      turn: 9,
      fiveStatus: [1400, 900, 800, 700, 600],
      fiveStatusLimit: [2000, 2000, 1800, 1800, 1400],
      normalCardCount: 5,
      cardId: [300284, 301864, 301604, 301874, 301894, 301904],
      trainLevelCount: [0, 4, 8, 12, 16],
      larc_supportPtAll: 1605,
      larc_shixingPt: 240,
      larc_levels: [1, 2, 3, 1, 2, 3, 1, 2, 3, 1],
      larc_isSSS: true,
      larc_ssWin: 15,
      larc_zuoyueOutgoingUnlocked: true,
      larc_zuoyueOutgoingUsed: 2,
      larc_ssPersonsCount: 2,
      larc_ssPersons: [0, 5, -1, -1, -1],
      personDistribution: [
        [0, 17, 5, -1, -1],
        [7, -1, -1, -1, -1],
        [8, -1, -1, -1, -1],
        [9, -1, -1, -1, -1],
        [10, -1, -1, -1, -1],
      ],
      trainValue: [
        [16, 0, 0, 0, 0, 6, -20],
        [0, 9, 0, 0, 0, 7, -20],
        [0, 0, 10, 0, 0, 8, -20],
        [0, 0, 0, 11, 0, 9, -20],
        [0, 0, 0, 0, 12, 10, 5],
      ],
      failRate: [0, 1, 2, 3, 4],
    });
    const persons = state?.persons as Array<Record<string, unknown>>;
    expect(persons[0]).toMatchObject({
      personType: 2,
      cardIdInGame: 0,
      larc_specialBuff: 7,
    });
    expect(persons[17]).toMatchObject({
      personType: 1,
      cardIdInGame: 2,
    });
    expect(persons[1].isHint).toBe(true);
  });

  it('does not build a LArc recommendation on a fixed race turn', () => {
    expect(
      buildMonteCarloState(
        makeLArcPacket({ runId: 92005, turn: 41, trainingEnabled: false }),
      ),
    ).toBeNull();
  });

  it('accepts the LArc single_mode_start_common response shape', () => {
    const packet = makeLArcPacket({ runId: 92004 });
    const { arc_data_set: arcDataSet, ...common } = packet.data;
    expect(
      buildMonteCarloState({
        response_code: 1,
        data: {
          single_mode_start_common: common,
          arc_data_set: arcDataSet,
        },
      }),
    ).toMatchObject({ scenarioId: 6, turn: 9 });
  });

  it('tracks completed non-SSS matches from the LArc event stream', () => {
    const runId = 92002;
    buildMonteCarloState(makeLArcPacket({ runId, isSpecial: 0 }));
    expect(
      buildMonteCarloState(
        makeLArcPacket({
          runId,
          isSpecial: 0,
          uncheckedEvents: [{ story_id: 400006112 }],
        }),
      ),
    ).toBeNull();
    expect(
      buildMonteCarloState(makeLArcPacket({ runId, turn: 11, isSpecial: 0 })),
    ).toMatchObject({ larc_ssWinSinceLastSSS: 2 });
  });

  it('restores UAF colors, sport ranks, win history and live training gains', () => {
    const packet = makeUafPacket(93001);
    packet.data.chara_info.chara_effect_id_array.push(9);
    Object.assign(packet.data.chara_info, {
      skill_array: [{ skill_id: 100011, level: 4 }],
    });
    const { sport_data_set: sport, ...common } = packet.data;
    const state = buildMonteCarloState({
      data: { single_mode_load_common: common, sport_data_set: sport },
    });
    expect(state).toMatchObject({
      scenarioId: 7,
      umaId: 100101,
      umaStar: 5,
      turn: 40,
      isCharmingToStaff: true,
      ptScoreRate: 2.2,
      uaf_uniqueLevel: 4,
      gameStage: 1,
      fiveStatusLimit: [2238, 1800, 1800, 1800, 1400],
      zhongMaBlueCount: [3, 0, 0, 0, 0],
      isIll: true,
      canRace: true,
      lockedTrainingId: -1,
      uaf_trainingColor: [1, 3, 2, 1, 3],
      uaf_trainingLevel: Array.from({ length: 15 }, (_, i) => 17 + i),
      uaf_xiangtanRemain: 2,
      uaf_buffNum: [2, 0, 1],
      uaf_buffActivated: [1, 2, 2],
      uaf_winHistory: Array.from({ length: 75 }, (_, i) =>
        [0, 8, 29].includes(i),
      ),
      uaf_trainLevelGain: [6, 7, 8, 9, 10],
      uaf_rankGainIncreased: true,
      lianghua_outgoingStage: 2,
      lianghua_outgoingUsed: 2,
      personDistribution: [
        [0, 6, -1, -1, -1],
        [1, -1, -1, -1, -1],
        [2, 7, -1, -1, -1],
        [3, 4, -1, -1, -1],
        [5, -1, -1, -1, -1],
      ],
      failRate: [2, 3, 4, 5, 6],
      trainVitalChange: [-16, -16, -16, -16, -16],
    });
    expect(state?.persons).toHaveLength(9);
    expect(state?.persons).toMatchObject([
      { personType: 1 },
      { isHint: true },
      {},
      {},
      {},
      {},
      { friendship: 40 },
      { friendship: 55 },
      { personType: 0 },
    ]);
    expect((state?.trainValue as number[][])[0]).toEqual([18, 0, 0, 0, 0, 4]);
  });

  it('keeps mixed UAF support limit breaks in deck order, including zero', () => {
    const state = buildMonteCarloState(makeMixedLimitBreakUafPacket(93009));
    expect(state).toMatchObject({
      scenarioId: 7,
      cardId: [301880, 301863, 301871, 301894, 301902, 301850],
      lianghua_outgoingStage: 2,
    });
    const persons = state?.persons as Record<string, unknown>[];
    expect(persons[0]).toMatchObject({ personType: 1, friendship: 30 });
    expect(persons[1]).toMatchObject({ isHint: true, friendship: 40 });
  });

  it('counts distinct learned UAF speed, acceleration and recovery skills', () => {
    const packet = makeUafSkillPacket(93010);
    const chara = packet.data.chara_info;
    Object.assign(chara, {
      skill_array: [
        ...chara.skill_array,
        { skill_id: 200352, level: 2 }, // Repeated ID
        { skill_id: 200372, level: 1 }, // Disabled lower skill
        { skill_id: 200011, level: 1 }, // Passive stat
        { skill_id: 200452, level: 1 }, // Lane movement
        { skill_id: 200333, level: 1 }, // Negative speed
        { skill_id: 200343, level: 1 }, // Negative acceleration
        { skill_id: 200353, level: 1 }, // Negative recovery
        { skill_id: 1400011, level: 1 }, // Excluded by master
      ],
      disable_skill_id_array: [200372],
      skill_tips_array: [{ group_id: 20033, level: 3 }],
    });
    expect(buildMonteCarloState(packet)?.uaf_skillCounts).toEqual([3, 1, 2]);
  });

  it('distinguishes an omitted UAF skill list from a known empty one', () => {
    const packet = makeUafPacket(93011);
    expect(buildMonteCarloState(packet)).not.toHaveProperty('uaf_skillCounts');
    Object.assign(packet.data.chara_info, { skill_array: [] });
    expect(buildMonteCarloState(packet)?.uaf_skillCounts).toEqual([0, 0, 0]);
  });

  it('projects optional race grades by date, aptitude and current fan count', () => {
    const packet = makeUafPacket(93008, 31);
    const grades = () => buildMonteCarloState(packet)?.raceGrades as number[];
    expect(grades()).toHaveLength(78);
    expect(grades()[51]).toBe(1); // February Stakes, dirt mile
    const chara = Object.assign(packet.data.chara_info, {
      proper_ground_turf: 7,
      proper_ground_dirt: 1,
      proper_distance_short: 2,
      proper_distance_mile: 6,
      proper_distance_middle: 7,
      proper_distance_long: 1,
      fans: 1200,
    });
    const base = grades();
    expect(base.slice(0, 13)).toEqual(Array(13).fill(0));
    expect(base.slice(72)).toEqual(Array(6).fill(0));
    expect(base[30]).toBe(4);
    expect(base[41]).toBe(2); // Short G1 excluded, turf middle G2 remains.
    expect(base[51]).toBe(2); // Dirt G1 excluded, turf mile G2 remains.
    chara.fans = 1800;
    expect(grades()[30]).toBe(2);
    chara.fans = 4500;
    expect(grades()[30]).toBe(1);
  });

  it('keeps event boards out of training and tracks prior finishes and repeated packets', () => {
    const packet = makeUafPacket(93777);
    Object.assign(packet.data, {
      race_history: [1,6,7].map((result_rank, i) => ({program_id: 305, turn: i+12, result_rank})),
      unchecked_event_array: [
        {event_id: 10012, story_id: 501001518},
        {event_id: 207200, story_id: 400007456},
      ],
    });
    expect(buildMonteCarloState(packet)).toBeNull();
    const event = buildUafEventState(packet);
    expect(event).toMatchObject({uaf_lastRaceRank:7, uaf_raceLosses:2,
      uaf_otherEventMask:4, uaf_scenarioEvents:1});
    expect(buildUafEventState(packet)).toEqual(event);
    expect(buildMonteCarloState(makeUafPacket(93778))).toMatchObject({
      uaf_lastRaceRank:-1, uaf_raceLosses:0, uaf_otherEventMask:0, uaf_scenarioEvents:0});
  });

  it('refreshes a same-turn consultation, enforces locks and suspends stale UAF advice', () => {
    const mainWindow = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send: jest.fn() },
    } as unknown as BrowserWindow;
    const packet = makeUafPacket(93002);
    const first = captureMonteCarloPacket(packet, 'response', mainWindow);
    const { home_info: home, sport_data_set: sport } = packet.data;
    const speed = home.command_info_array.find(
      (cmd) => cmd.command_id === 2101,
    )!;
    speed.command_id = 2201;
    sport.command_info_array[0].command_id = 2201;
    sport.command_info_array[0].gain_sport_rank_array[0].command_id = 2201;
    sport.item_id_array.pop();
    home.disable_command_id_array = [2302, 2201, 2104, 2305, 401, 801];
    const updated = captureMonteCarloPacket(packet, 'response', mainWindow);
    expect(updated?.sequence).toBeGreaterThan(first!.sequence);
    expect(updated?.state).toMatchObject({
      uaf_trainingColor: [2, 3, 2, 1, 3],
      uaf_xiangtanRemain: 1,
      enabledTrainings: [false, false, true, false, false],
      lockedTrainingId: 2,
      canRace: false,
      isIll: false,
    });
    sport.training_array.pop();
    expect(captureMonteCarloPacket(packet, 'response', mainWindow)).toBeNull();
    expect(getLatestMonteCarloState()).toBeNull();
    expect(mainWindow.webContents.send).toHaveBeenCalledWith(
      'monte-carlo:state-captured',
      null,
    );
  });

  it('keeps UAF competition wins and observed non-training bonuses within this run', () => {
    const packet = makeUafPacket(93003, 36);
    packet.data.chara_info.playing_state = 21;
    expect(buildMonteCarloState(packet)).toBeNull();
    const next = makeUafPacket(93003, 37);
    next.data.sport_data_set.competition_result_array = [];
    next.data.sport_data_set.command_info_array = [];
    const state = buildMonteCarloState({
      data: { ...next.data, command_result: { command_id: 701 } },
    });
    expect((state?.uaf_winHistory as boolean[])[29]).toBe(true);
    expect(state?.uaf_rankGainIncreased).toBe(true);
    expect(state?.uaf_trainLevelGain).toBeUndefined();
    next.data.chara_info.single_mode_chara_id += 1;
    expect(buildMonteCarloState(next)).toMatchObject({
      uaf_winHistory: Array(75).fill(false),
      uaf_rankGainIncreased: false,
    });
  });

  it('maps non-card Ryoka and skips fixed races and pending UAF events', () => {
    const packet = makeUafPacket(93004);
    packet.data.chara_info.support_card_array[0].support_card_id = 30028;
    const commands = packet.data.home_info.command_info_array;
    const wis = commands.find((cmd) => cmd.command_id === 2305)!;
    if ('training_partner_array' in wis) wis.training_partner_array.push(111);
    const state = buildMonteCarloState(packet);
    expect(state?.lianghua_outgoingStage).toBe(0);
    expect((state?.persons as unknown[])[8]).toMatchObject({ friendship: 61 });
    expect((state?.personDistribution as number[][])[4]).toEqual([
      5, 8, -1, -1, -1,
    ]);
    expect(
      buildMonteCarloState({
        data: { ...packet.data, unchecked_event_array: [{ story_id: 1 }] },
      }),
    ).toBeNull();
    commands.forEach((cmd) => {
      if (cmd.command_type === 1) cmd.is_enable = 0;
    });
    expect(buildMonteCarloState(packet)).toBeNull();
    [12, 74, 76, 78].forEach((turn) => {
      expect(buildMonteCarloState(makeUafPacket(93004, turn))).toBeNull();
    });
  });

  it('keeps the first Ryoka training across the intervening UAF event', () => {
    const mainWindow = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send: jest.fn() },
    } as unknown as BrowserWindow;
    const packet = makeUafPacket(93007, 5);
    const { chara_info: chara, sport_data_set: sport, ...rest } = packet.data;
    Object.assign(chara.evaluation_info_array[0], {
      is_outing: 0,
      story_step: 0,
    });
    const start = {
      data: {
        single_mode_start_common: { chara_info: chara, ...rest },
        sport_data_set: sport,
      },
    };
    expect(buildMonteCarloState(start)?.lianghua_outgoingStage).toBe(0);
    captureMonteCarloPacket(
      { current_turn: 5, command_id: 2101 },
      'request',
      mainWindow,
    );
    expect(
      buildMonteCarloState({
        data: {
          ...packet.data,
          command_result: { command_id: 2101, result_state: 2 },
          unchecked_event_array: [{ story_id: 123 }],
        },
      }),
    ).toBeNull();
    chara.turn = 6;
    expect(buildMonteCarloState(packet)?.lianghua_outgoingStage).toBe(1);
  });

  const healthyUafPacket = () => {
    const packet = makeUafSkillPacket(93006);
    packet.data.home_info.disable_command_id_array = [801];
    packet.data.chara_info.chara_effect_id_array = [];
    return packet;
  };
  it.each([
    ['UmaShowMonteCarlo.exe', 'Mecha', () => makePacket({ runId: 91004 })],
    ['UmaShowMonteCarloUAF.exe', 'builtin', () => makeUafPacket(93005)],
    ['UmaShowMonteCarloUAF.exe', 'policy', healthyUafPacket],
    ['UmaShowMonteCarloUAF.exe', 'last', healthyUafPacket],
    ['UmaShowMonteCarloUAF.exe', 'event', healthyUafPacket],
    ['UmaShowMonteCarloUAF.exe', 'terminalEvent', healthyUafPacket],
    ['UmaShowMonteCarloUAF.exe', 'unsupported', healthyUafPacket],
    ['UmaShowMonteCarloUAF.exe', 'UmaShowMonteCarloUAF.onnx', healthyUafPacket],
    [
      'UmaShowMonteCarloUAF.exe',
      'UAF-V1-residual-frozen128.onnx',
      healthyUafPacket,
    ],
  ] as const)(
    'produces state accepted by %s (%s)',
    async (exe, mode, makeStatePacket) => {
      if (process.platform !== 'win32') return;
      const backend = mode === 'Mecha' || mode === 'builtin' ? mode : 'onnx';
      const targets = [0, 800, 0, 1300, 0];
      const legacyModel = mode.endsWith('.onnx');
      const model = path.join(
        process.cwd(),
        'assets',
        'native',
        'UAF-V3-D256-ppo.onnx',
      );
      const state = buildMonteCarloState(makeStatePacket());
      expect(state).not.toBeNull();
      const late = mode === 'last' || mode === 'event';
      const terminal = mode === 'terminalEvent';
      const event = (mode === 'event' || terminal) && {
        seed: 71,
        slot: -1,
        consumed: terminal,
        remaining: 0,
        outcomes: [0, 40].map((pt) => ({
          stats: [0, 0, 0, 0, 0, pt],
          bonds: Array(9).fill(0),
          vital: 0,
          cap: 0,
          mood: 0,
          rank: 0,
          hint: 0,
          skill: 0,
          fans: 0,
          add: [],
          remove: [],
        })),
      };

      const executable = path.join(process.cwd(), 'assets', 'native', exe);
      const database = path.join(
        process.cwd(),
        'assets',
        'data',
        'monte_carlo.json',
      );
      let unchangedScore: unknown;
      const response = await new Promise<Record<string, unknown>>(
        (resolve, reject) => {
          const child = spawn(executable, [database], { windowsHide: true });
          const timer = setTimeout(() => {
            child.kill();
            reject(new Error('native smoke test timed out'));
          }, 20000);
          let output = '';
          child.stdout.setEncoding('utf8');
          child.stdout.on('data', (chunk: string) => {
            output += chunk;
            const lines = output.split(/\r?\n/);
            output = lines.pop() || '';
            lines.forEach((line) => {
              const marker = line.indexOf('UMASHOW_JSON:');
              if (marker < 0) return;
              const message = JSON.parse(
                line.slice(marker + 'UMASHOW_JSON:'.length),
              ) as Record<string, unknown>;
              if (message.type === 'ready') {
                if (mode === 'event') {
                  const baseline = {
                    id: 'unchanged',
                    state: { ...state, turn: 76 },
                    options: { uafTargets: targets },
                  };
                  child.stdin.write(`${JSON.stringify(baseline)}\n`);
                }
                child.stdin.write(
                  `${JSON.stringify({
                    id: 'state-smoke',
                    state: {
                      ...state,
                      ...(late && { turn: 76 }),
                      ...(terminal && { turn: 77 }),
                      ...(event && { uafEventSearch: event }),
                    },
                    options: {
                      ...(mode === 'unsupported'
                        ? { targetStamina: 850 }
                        : backend === 'onnx' && { uafTargets: targets }),
                      ...(mode === 'last' && { uafSearchMode: 'tree' }),
                      ...(legacyModel && {
                        modelPath: path.join(
                          process.cwd(),
                          'training',
                          'teachers',
                          mode,
                        ),
                      }),
                      searchSingleMax: 16,
                      searchGroupSize: 16,
                      threadNum: 2,
                      maxDepth: 1,
                    },
                  })}\n`,
                );
              } else if (message.id === 'unchanged') {
                unchangedScore = message.predictedScore;
              } else if (message.id === 'state-smoke') {
                clearTimeout(timer);
                child.kill();
                resolve(message);
              }
            });
          });
          child.once('error', (error) => {
            clearTimeout(timer);
            reject(error);
          });
          child.once('exit', (code) => {
            if (code && code !== 0) {
              clearTimeout(timer);
              reject(new Error(`native process exited with code ${code}`));
            }
          });
        },
      );

      expect(response).toMatchObject({ ok: true, id: 'state-smoke' });
      if (event) {
        expect(response).toMatchObject({
          backend: 'onnx',
          eventScores: [expect.any(Number), expect.any(Number)],
          eventBatchSize: terminal ? 0 : 2,
          searchStats: { simulations: 0, nodes: 0 },
        });
        const [before, after] = response.eventScores as number[];
        if (terminal) expect(after).toBeGreaterThan(before);
        else expect(before).toBeCloseTo(unchangedScore as number, 1);
        return;
      }
      if (mode === 'unsupported' || legacyModel) {
        expect(response).toMatchObject({
          backend: 'builtin',
          modelLoaded: false,
        });
        expect(response.fallbackReason).toBeTruthy();
        if (legacyModel) expect(response.fallbackReason).toContain('V3');
        return;
      }
      if (backend === 'onnx') {
        expect(response).toMatchObject({
          resolvedModelPath: model,
          fallbackReason: '',
          options: {
            uafSearchMode: 'policy',
            uafTargets: targets,
          },
          backend: 'onnx',
          searchStats: { simulations: 0 },
          actions: [{ id: response.bestActionId, searches: 0 }],
        });
        return;
      }
      if (backend === 'Mecha') return;
      expect(response).toMatchObject({
        scenarioId: 7,
        backend,
        modelLoaded: false,
        actions: expect.arrayContaining([
          expect.objectContaining({ id: 0, train: 0, failRate: 2 }),
          expect.objectContaining({ xiangtanType: 1 }),
        ]),
      });
      const actions = response.actions as { id: number }[];
      expect(actions.some(({ id }) => id === 53)).toBe(state?.isIll);
    },
    30000,
  );

  it('produces state accepted by UmaShowMonteCarloLArc.exe', async () => {
    if (process.platform !== 'win32') return;
    const graphModelPath = process.env.UMASHOW_TEST_GRAPH_MODEL;
    const state = buildMonteCarloState(makeLArcPacket({ runId: 92003 }));
    expect(state).not.toBeNull();

    const executable = path.join(
      process.cwd(),
      'assets',
      'native',
      'UmaShowMonteCarloLArc.exe',
    );
    const database = path.join(
      process.cwd(),
      'assets',
      'data',
      'monte_carlo.json',
    );
    let diagnostic = '';
    const response = await new Promise<Record<string, unknown>>(
      (resolve, reject) => {
        const child = spawn(executable, [database], { windowsHide: true });
        const timer = setTimeout(() => {
          child.kill();
          reject(new Error('LArc native smoke test timed out'));
        }, 30000);
        let output = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          output += chunk;
          const lines = output.split(/\r?\n/);
          output = lines.pop() || '';
          lines.forEach((line) => {
            const marker = line.indexOf('UMASHOW_JSON:');
            if (marker < 0) {
              diagnostic += `${line}\n`;
              return;
            }
            const message = JSON.parse(
              line.slice(marker + 'UMASHOW_JSON:'.length),
            ) as Record<string, unknown>;
            if (message.type === 'ready') {
              child.stdin.write(
                `${JSON.stringify({
                  id: 'larc-state-smoke',
                  state,
                  options: {
                    searchSingleMax: 1,
                    threadNum: 1,
                    modelPath:
                      graphModelPath ||
                      path.join(
                        process.cwd(),
                        'missing-recommendation-model.onnx',
                      ),
                    graphSearchNodes: 32,
                    graphSearchDepth: 2,
                    graphSearchTimeMs: 300,
                    exportGraphFeatures: true,
                  },
                })}\n`,
              );
            } else if (message.id === 'larc-state-smoke') {
              clearTimeout(timer);
              child.kill();
              resolve(message);
            }
          });
        });
        child.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once('exit', (code) => {
          if (code && code !== 0) {
            clearTimeout(timer);
            reject(new Error(`LArc native process exited with code ${code}`));
          }
        });
      },
    );

    if (!response.ok)
      throw new Error(`${String(response.error)}\n${diagnostic}`);
    if (graphModelPath && response.backend !== 'graph') {
      throw new Error(`${String(response.fallbackReason)}\n${diagnostic}`);
    }
    expect(response).toMatchObject({
      ok: true,
      id: 'larc-state-smoke',
      scenarioId: 6,
      backend: graphModelPath ? 'graph' : 'builtin',
      modelLoaded: Boolean(graphModelPath),
      ...(graphModelPath
        ? {
            inferenceProvider: graphModelPath
              .toLowerCase()
              .endsWith('.fp16.onnx')
              ? 'directml'
              : 'cpu',
            resolvedModelPath: path.resolve(graphModelPath),
          }
        : {}),
    });
    const fallbackMatches = graphModelPath
      ? response.fallbackReason === ''
      : String(response.fallbackReason).includes('已使用内置推荐逻辑');
    expect(fallbackMatches).toBe(true);
    expect(response.graphFeatures).toMatchObject({ schemaVersion: 2 });
    const graphFeatures = response.graphFeatures as Record<string, unknown>;
    expect(graphFeatures.globalFeatures).toHaveLength(96);
    expect(graphFeatures.personFeatures).toHaveLength(18);
    expect(graphFeatures.trainingFeatures).toHaveLength(5);
    expect(graphFeatures.actionFeatures).toHaveLength(48);
  }, 40000);
});
