import log from 'electron-log';
import { resolveEventRule } from 'constant/events';
import { extractUafData, uafTarget } from 'constant/uaf';
import { uafStoryDetail } from 'constant/uafEventData';
import { uafEventBonus } from 'constant/uafEventForecast';
import { uafMenuOutcomes } from 'constant/uafRaceEvents';
import {
  COMMAND_TO_MASTER_BONUS,
  SPECIALTY_RATE_PLUS_FIVE_EFFECT_IDS,
} from 'constant/live/liveSchedule';
import { BrowserWindow } from 'electron';
import {
  type ArcData,
  type CharInfo,
  COMMAND_TARGET_TYPE_MAP,
  CharStats,
  type CharaEffect,
  type EventOption,
  type GameEvent,
  GameStats,
  NoteStat,
  type PartnerStat,
  type ScenarioType,
  SongStat,
  StoryDetail,
  type VenusData,
} from 'types/gameTypes';
import { isUMASingleModelResponse } from 'types/ingame/UMASingleModelResponse';
import { UMDB } from './Data';
import { fetchStoryDetail } from './StoryDetail';
import { observeUafPanel, rememberUafEvents } from './UafEventRewards';
import { buildUafEventState } from './MonteCarloState';
import {
  capturePartnerStoryProgress,
  resolvePartnerStoryStep,
} from './PartnerStoryProgress';

const PERF_TYPE_TO_NOTE_KEY: Record<number, keyof NoteStat> = {
  1: 'da',
  2: 'pa',
  3: 'vo',
  4: 'vi',
  5: 'me',
};

// Some partial event packets omit both the scenario ID and sport_data_set.
// Only carry UAF forward for a positively identified, unchanged career.
const uafRuns = new WeakMap<BrowserWindow, string>();

const formatColorHtml = (input: string) => {
  return input
    .replace(/<color=([^>]+)>/g, '<span style="color:$1">')
    .replace(/<\/color>/g, '</span>');
};

const resolveScenarioType = (
  data: Record<string, unknown> | null | undefined,
): ScenarioType => {
  if (
    data?.sport_data_set != null ||
    data?.sport_data_set_load != null ||
    Number((data?.chara_info as { scenario_id?: number })?.scenario_id) === 7
  ) {
    return 'uaf';
  }
  if (
    data?.arc_data_set != null ||
    (data?.chara_info as { scenario_id?: number } | undefined)?.scenario_id ===
      6
  ) {
    return 'arc';
  }
  if (data?.venus_data_set != null) {
    return 'venusCup';
  }
  if (data?.live_data_set != null) {
    return 'idolCup';
  }
  return 'unknown';
};

const extractArcData = (
  arcDataSet: Record<string, any> | null | undefined,
): ArcData | undefined => {
  if (!arcDataSet) {
    return undefined;
  }

  const arcInfo = arcDataSet.arc_info ?? {};
  const selection = arcDataSet.selection_info;
  return {
    approvalRate: arcInfo.approval_rate ?? 0,
    globalExp: arcInfo.global_exp ?? 0,
    spTagBoostType: arcInfo.sp_tag_boost_type ?? 0,
    ssMatchWinCount: arcInfo.ss_match_win_count ?? 0,
    specialSsMatchWinCount: arcInfo.special_ss_match_win_count ?? 0,
    potentials: (arcInfo.potential_array ?? []).map((item: any) => ({
      potentialId: item.potential_id ?? 0,
      level: item.level ?? 0,
      progress: (item.progress_array ?? []).map((progress: any) => ({
        conditionId: progress.condition_id ?? 0,
        totalCount: progress.total_count ?? 0,
        currentCount: progress.current_count ?? 0,
      })),
    })),
    rivals: (arcDataSet.arc_rival_array ?? []).map((item: any) => ({
      charaId: item.chara_id ?? 0,
      speed: item.speed ?? 0,
      stamina: item.stamina ?? 0,
      power: item.power ?? 0,
      guts: item.guts ?? 0,
      wiz: item.wiz ?? 0,
      commandId: item.command_id ?? 0,
      rivalBoost: item.rival_boost ?? 0,
      starLevel: item.star_lv ?? 0,
      rank: item.rank ?? 0,
      approvalPoint: item.approval_point ?? 0,
      potentials: (item.potential_array ?? []).map((potential: any) => ({
        potentialId: potential.potential_id ?? 0,
        level: potential.level ?? 0,
      })),
      selectionEffects: (item.selection_peff_array ?? []).map(
        (effect: any) => ({
          effectNum: effect.effect_num ?? 0,
          effectGroupId: effect.effect_group_id ?? 0,
          effectValue: effect.effect_value ?? 0,
        }),
      ),
    })),
    rivalRaceInfo: (arcDataSet.rival_race_info_array ?? []).map(
      (item: any) => ({
        programId: item.program_id ?? 0,
        charaId: item.chara_id ?? 0,
      }),
    ),
    selectionInfo: selection
      ? {
          allWinApprovalPoint: selection.all_win_approval_point ?? 0,
          params: (selection.params_inc_dec_info_array ?? []).map(
            (param: any) => ({
              targetType: param.target_type ?? 0,
              value: param.value ?? 0,
            }),
          ),
          rivals: (selection.selection_rival_info_array ?? []).map(
            (item: any) => ({
              charaId: item.chara_id ?? 0,
              mark: item.mark ?? 0,
              winApprovalPoint: item.win_approval_point ?? 0,
              loseApprovalPoint: item.lose_approval_point ?? 0,
              rivalWinApprovalPoint: item.rival_win_approval_point ?? 0,
              rivalLoseApprovalPoint: item.rival_lose_approval_point ?? 0,
            }),
          ),
          isSpecialMatch:
            selection.is_special_match === 1 ||
            selection.is_special_match === true,
          bonusParams: (selection.bonus_params_inc_dec_info_array ?? []).map(
            (param: any) => ({
              targetType: param.target_type ?? 0,
              value: param.value ?? 0,
            }),
          ),
        }
      : undefined,
    raceHistory: (arcDataSet.race_history_array ?? []).map((item: any) => ({
      raceNum: item.race_num ?? 0,
      turn: item.turn ?? 0,
      resultRank: item.result_rank ?? 0,
    })),
    commandInfo: (arcDataSet.command_info_array ?? []).map((item: any) => ({
      commandId: item.command_id ?? 0,
      commandType: item.command_type ?? 0,
      params: (item.params_inc_dec_info_array ?? []).map((param: any) => ({
        targetType: param.target_type ?? 0,
        value: param.value ?? 0,
      })),
      addGlobalExp: item.add_global_exp ?? 0,
    })),
    evaluationInfo: (arcDataSet.evaluation_info_array ?? []).map(
      (item: any) => ({
        targetId: item.target_id ?? 0,
        charaId: item.chara_id ?? 0,
      }),
    ),
    rivalBoostBlockedCharaIds:
      arcDataSet.not_up_arc_parameter_info?.rival_boost_chara_id_array ?? [],
    allRivalBoostBlocked:
      arcDataSet.not_up_arc_parameter_info?.all_rival_boost_flag === true ||
      arcDataSet.not_up_arc_parameter_info?.all_rival_boost_flag === 1,
  };
};

const getTrainingCharaIconPath = (charaId: number) =>
  charaId === 9043
    ? './icons/chara/chr_icon_training_9043.png'
    : (UMDB.charas[charaId]?.iconUrl ?? '');

const extractVenusData = (
  venusDataSet: Record<string, any> | null | undefined,
): VenusData | undefined => {
  if (!venusDataSet) {
    return undefined;
  }

  return {
    commandInfo: (venusDataSet.command_info_array ?? []).map((cmd: any) => ({
      commandId: cmd.command_id,
      commandType: cmd.command_type,
      params: (cmd.params_inc_dec_info_array ?? []).map((param: any) => ({
        targetType: param.target_type,
        value: param.value,
      })),
    })),
    evaluationInfo: (venusDataSet.evaluation_info_array ?? []).map(
      (item: any) => ({
        targetId: item.target_id,
        trainingPartnerId: item.training_partner_id,
        evaluation: item.evaluation,
        charaId: item.chara_id,
        memberState: item.member_state,
        isOuting: item.is_outing,
        storyStep: item.story_step,
        isAppear: item.is_appear,
        groupOutingInfo: (item.group_outing_info_array ?? []).map(
          (groupItem: any) => ({
            charaId: groupItem.chara_id,
            isOuting: groupItem.is_outing,
            storyStep: groupItem.story_step,
          }),
        ),
      }),
    ),
    spiritInfo: (venusDataSet.spirit_info_array ?? []).map((item: any) => ({
      spiritNum: item.spirit_num,
      spiritId: item.spirit_id,
      effectGroupId: item.effect_group_id,
    })),
    activeEffectInfo: (
      venusDataSet.venus_spirit_active_effect_info_array ?? []
    ).map((item: any) => ({
      charaId: item.chara_id,
      effectGroupId: item.effect_group_id,
      beginTurn: item.begin_turn,
      endTurn: item.end_turn,
    })),
    charaInfo: (venusDataSet.venus_chara_info_array ?? []).map((item: any) => ({
      charaId: item.chara_id,
      venusLevel: item.venus_level,
    })),
    charaCommandInfo: (venusDataSet.venus_chara_command_info_array ?? []).map(
      (item: any) => ({
        commandId: item.command_id,
        commandType: item.command_type,
        spiritId: item.spirit_id,
        isBoost: item.is_boost,
      }),
    ),
    liveItemId: venusDataSet.live_item_id ?? 0,
  };
};

const normalizeSingleModeData = (data: Record<string, any>) => {
  const common = data.single_mode_load_common;
  if (!common || typeof common !== 'object') {
    return data;
  }

  const normalized = { ...common } as Record<string, any>;
  const dataSetKey = Object.keys(data).find((key) => key.endsWith('_data_set'));
  if (dataSetKey && normalized[dataSetKey] == null) {
    normalized[dataSetKey] = data[dataSetKey];
  }
  const dataSetLoadKey = Object.keys(data).find((key) =>
    key.endsWith('_data_set_load'),
  );
  if (dataSetLoadKey && normalized[dataSetLoadKey] == null) {
    normalized[dataSetLoadKey] = data[dataSetLoadKey];
  }

  const venusDataSet = normalized.venus_data_set;
  if (venusDataSet && typeof venusDataSet === 'object') {
    if (Array.isArray(venusDataSet.race_start_info)) {
      venusDataSet.race_start_info = null;
    }
    if (Array.isArray(venusDataSet.venus_race_condition)) {
      venusDataSet.venus_race_condition = null;
    }
  }

  return normalized;
};

// eslint-disable-next-line import/prefer-default-export
export async function extractCoreInfo(
  decodedData: unknown,
  _mainWindow: BrowserWindow,
  packetType?: 'request' | 'response',
  baseUrl?: string,
  viewerHeader?: string,
) {
  observeUafPanel(_mainWindow, decodedData, packetType, baseUrl, viewerHeader);
  if (!isUMASingleModelResponse(decodedData)) {
    return;
  }
  const decoded = decodedData;
  const rawData = decoded.data;
  const normalizedData = normalizeSingleModeData(rawData) as Partial<
    typeof rawData
  > & {
    arc_data_set_load?: Record<string, unknown>;
  };
  const chara = normalizedData.chara_info;
  if (!chara) return;
  const eventArrayIncluded =
    Object.prototype.hasOwnProperty.call(
      normalizedData,
      'unchecked_event_array',
    ) || Object.prototype.hasOwnProperty.call(rawData, 'unchecked_event_array');
  const homeStateIncluded = Boolean(
    normalizedData.home_info ?? rawData.home_info,
  );
  // Event display has its own lifecycle. Calculation/result packets must not
  // clear it; only an explicit event state or the next home state may do so.
  const eventStateIncluded = eventArrayIncluded || homeStateIncluded;
  let scenarioType = resolveScenarioType(
    normalizedData as Record<string, unknown>,
  );
  const runKey =
    chara.single_mode_chara_id || chara.start_time
      ? JSON.stringify([
          decoded.data_headers?.viewer_id,
          chara.single_mode_chara_id,
          chara.start_time,
          chara.card_id,
        ])
      : null;
  if (
    scenarioType === 'unknown' &&
    !chara.scenario_id &&
    runKey &&
    uafRuns.get(_mainWindow) === runKey
  ) {
    scenarioType = 'uaf';
  }
  if (scenarioType === 'uaf' && runKey) uafRuns.set(_mainWindow, runKey);
  else uafRuns.delete(_mainWindow);
  const home = normalizedData.home_info ?? rawData.home_info;
  const stats: CharStats = {
    speed: { value: chara.speed, max: chara.max_speed },
    stamina: { value: chara.stamina, max: chara.max_stamina },
    power: { value: chara.power, max: chara.max_power },
    wiz: { value: chara.wiz, max: chara.max_wiz },
    guts: { value: chara.guts, max: chara.max_guts },
    vital: { value: chara.vital, max: chara.max_vital },
    skillPoint: chara.skill_point,
  };
  const freeData = normalizedData.free_data_set;
  const liveData = normalizedData.live_data_set;
  const venusData = extractVenusData(normalizedData.venus_data_set);
  const arcData = extractArcData(
    normalizedData.arc_data_set ?? normalizedData.arc_data_set_load,
  );
  const uafData = extractUafData(
    normalizedData.sport_data_set ?? normalizedData.sport_data_set_load,
  );
  const charaEffects: CharaEffect[] = (chara.chara_effect_id_array ?? [])
    .filter((id: unknown): id is number => typeof id === 'number')
    .map((id: number) => ({
      id,
      text: UMDB.charaEffectTexts[id] ?? `状态 ${id}`,
    }));
  const skillTips = (chara.skill_tips_array ?? []).map((tip: any) => ({
    groupId: Number(tip?.group_id ?? 0),
    rarity: Number(tip?.rarity ?? 0),
    level: Number(tip?.level ?? 0),
  }));
  const skills = (chara.skill_array ?? []).map((skill: any) => ({
    skillId: Number(skill?.skill_id ?? 0),
    level: Number(skill?.level ?? 0),
  }));
  const disabledSkillIds = (chara.disable_skill_id_array ?? [])
    .map((skillId: unknown) => Number(skillId))
    .filter((skillId: number) => Number.isFinite(skillId) && skillId > 0);
  const effectedLiveIds = Array.from(
    new Set(
      (liveData?.effected_live_id_array ?? [])
        .map((id) => COMMAND_TO_MASTER_BONUS[id] ?? id)
        .filter((id): id is number => typeof id === 'number'),
    ),
  );
  log.info('effectedLiveIds:', effectedLiveIds);
  const specialtyEffectIds = new Set(
    (liveData?.effected_live_id_array ?? []).filter((id) =>
      SPECIALTY_RATE_PLUS_FIVE_EFFECT_IDS.includes(id),
    ),
  );
  const specialtyLiveEffectCount = specialtyEffectIds.size;
  const homeCommandInfoArray = home?.command_info_array ?? [];
  const allTrainingPartners = homeCommandInfoArray.flatMap(
    (cmd) => cmd.training_partner_array || [],
  );
  const gameStats: GameStats = {
    turn: chara.turn,
    coinNum: freeData?.coin_num ?? 0,
    motivation: chara.motivation,
    startTime: chara.start_time,
    liveMasterIds: liveData?.master_live_id_array ?? [],
    nextLiveIds: liveData?.next_live_id_array ?? [],
    effectedLiveIds,
    specialtyLiveEffectCount,
    specialtyLiveEffectRate: specialtyLiveEffectCount * 5,
    currentTrainingPartnerCount: allTrainingPartners.length,
    currentTrainingPartnerUniqueCount: new Set(allTrainingPartners).size,
  };
  const livePerf = liveData?.live_performance_info;
  const noteStat: NoteStat | undefined = livePerf
    ? {
        da: { value: livePerf.dance, max: livePerf.max_dance },
        pa: { value: livePerf.passion, max: livePerf.max_passion },
        vo: { value: livePerf.vocal, max: livePerf.max_vocal },
        vi: { value: livePerf.visual, max: livePerf.max_visual },
        me: { value: livePerf.mental, max: livePerf.max_mental },
      }
    : undefined;

  const songStats: SongStat[] | undefined = liveData?.next_square_info_array
    ?.map((square) => {
      const song = UMDB.liveSongs[square.square_id];
      if (!song) {
        return undefined;
      }
      const notes = { da: 0, pa: 0, vo: 0, vi: 0, me: 0 };
      song.perfType.forEach((type, idx) => {
        const rawValue = song.perfValue[idx] ?? 0;
        const key = PERF_TYPE_TO_NOTE_KEY[type];
        if (key) {
          notes[key] = rawValue;
        }
      });
      const rawContent = song.squareContent ?? '无';
      const normalized = rawContent.replace(/\\n/g, ' | '); // Windows → Unix
      const contentLabel = '';
      const attributes = [
        {
          label: contentLabel,
          value: formatColorHtml(normalized),
          tone: 'neutral' as const,
        },
        {
          label: '',
          value: song.liveShowContext ?? '无',
          tone: 'neutral' as const,
        },
      ];
      return {
        id: song.id ?? square.square_id,
        title: song.squareTitle ?? `Song ${square.square_id}`,
        tag: '歌曲',
        attributes,
        notes,
      };
    })
    .filter(Boolean) as SongStat[] | undefined;

  // ---------- command Stats ----------
  const commands = homeCommandInfoArray.map((cmd) => ({
    commandId: cmd.command_id,
    commandType: cmd.command_type,
    isEnable: cmd.is_enable,
    failureRate: cmd.failure_rate,
    level: cmd.level,
    trainingPartners: cmd.training_partner_array || [],
    tipsPartners: cmd.tips_event_partner_array || [],
    params: (cmd.params_inc_dec_info_array || []).map((p) => ({
      targetType: p.target_type,
      value: p.value,
    })),
  }));
  if (scenarioType === 'uaf') {
    const disabled = new Set(home?.disable_command_id_array ?? []);
    commands.forEach((cmd) => {
      const target = COMMAND_TARGET_TYPE_MAP[cmd.commandId];
      const originalId = cmd.commandId;
      if (!uafTarget(cmd.commandId) && target >= 1 && target <= 5) {
        const sport = uafData?.commandInfo.find(
          (item) => uafTarget(item.commandId) === target,
        );
        if (sport) cmd.commandId = sport.commandId;
      }
      if (disabled.has(originalId) || disabled.has(cmd.commandId)) {
        cmd.isEnable = 0;
      }
    });
    commands.sort((a, b) => uafTarget(a.commandId) - uafTarget(b.commandId));
  }
  // ---------- live add Stats ----------
  const liveCommands = (liveData?.command_info_array ?? []).map((cmd) => ({
    commandId: cmd.command_id,
    commandType: cmd.command_type,
    performance: (cmd.performance_inc_dec_info_array || []).map((p) => ({
      performanceType: p.performance_type,
      value: p.value,
    })),
    params: (cmd.params_inc_dec_info_array || []).map((p: any) => ({
      targetType: p.target_type,
      value: p.value,
    })),
  }));
  const livePurchasedIds = Array.from(
    new Set(
      (liveData?.master_live_id_array ?? [])
        .map((id) => COMMAND_TO_MASTER_BONUS[id])
        .filter((id): id is number => typeof id === 'number'),
    ),
  );

  // ---------- partner Stats ----------
  const supportCards = chara.support_card_array || [];
  const evaluations = chara.evaluation_info_array || [];
  const storyProgress = capturePartnerStoryProgress(
    normalizedData,
    decoded.data_headers?.viewer_id,
  );

  const partnerStats = evaluations.map((evalEntry) => {
    const position = evalEntry.training_partner_id ?? evalEntry.target_id;
    const matchedCard = supportCards.find((card) => card.position === position);
    const arcCharaId = arcData?.evaluationInfo.find(
      (item) => item.targetId === position,
    )?.charaId;
    const result: PartnerStat = {
      position,
      evaluation: evalEntry.evaluation ?? 0,
      storyStep: evalEntry.story_step,
      isAppear:
        evalEntry.is_appear == null
          ? undefined
          : evalEntry.is_appear === 1 || evalEntry.is_appear === true,
      supportCardId: 0,
      charaPath: '',
      limitBreak: 0,
      exp: 0,
    };
    if (matchedCard) {
      result.supportCardId = matchedCard.support_card_id;
      const supportCard = UMDB.supportCards[matchedCard.support_card_id];
      result.charaId = supportCard?.charaId;
      result.charaPath = supportCard
        ? (UMDB.charas[supportCard.charaId!]?.iconUrl ?? '')
        : '';
      result.limitBreak = matchedCard.limit_break_count;
      result.exp = matchedCard.exp;
    }
    if (!matchedCard && arcCharaId) {
      result.charaId = arcCharaId;
      result.charaPath = getTrainingCharaIconPath(arcCharaId);
    }
    if (scenarioType === 'uaf' && position === 111) {
      result.charaId = 9044;
      result.charaPath = getTrainingCharaIconPath(9044);
    }
    if (position >= 1000) {
      result.charaId = position;
      result.charaPath = getTrainingCharaIconPath(position);
    }
    result.storyStep = resolvePartnerStoryStep(
      storyProgress,
      result.supportCardId,
      result.charaId,
      evalEntry.story_step,
    );
    return result;
  });

  const rawEvents =
    normalizedData?.unchecked_event_array ??
    rawData.unchecked_event_array ??
    [];
  const isUaf = scenarioType === 'uaf';
  const gameEvents: GameEvent[] = rawEvents.flatMap((ev: any) => {
    const storyId = ev.story_id;
    const choiceArray = ev.event_contents_info?.choice_array || [];
    const source = Number(ev.event_contents_info?.support_card_id ?? 0);
    const matches =
      isUaf && source
        ? supportCards.filter((card) => card.support_card_id === source)
        : [];
    const support = matches.length === 1 ? matches[0] : undefined;

    log.info('story_id:', storyId);
    log.info('choice_array:');
    choiceArray.forEach((choice: any) => {
      log.info('  -', choice);
    });
    const rule = isUaf ? null : resolveEventRule(storyId);
    const options: EventOption[] = choiceArray.map(
      (choice: any, position: number) => {
        const idx = choice.select_index;
        const matched = rule?.options?.[position]?.[idx];
        return {
          ...(matched ?? {
            desp: isUaf ? `选项${position + 1}` : '事件选项',
            detail: '',
            type: 'unknown',
          }),
          selectIndex: Number.isFinite(Number(idx)) ? Number(idx) : undefined,
          ...(isUaf
            ? {
                choiceNumber:
                  choice.gain_select_id_index > 0
                    ? choice.gain_select_id_index
                    : position + 1,
              }
            : {}),
        };
      },
    );

    const storyName = UMDB.stories.find((story) => story.id === storyId)?.name;
    return [
      {
        eventId: storyId,
        ...(isUaf
          ? {
              uafEventId: Number(ev.event_id ?? 0),
              uafPlayTiming: Number(ev.play_timing ?? 0),
              uafSupportCardId: source,
              uafSupportBonus: support
                ? uafEventBonus(
                    source,
                    support.limit_break_count,
                    support.exp,
                    support.level,
                  )
                : undefined,
            }
          : {}),
        eventName: rule?.name ?? storyName ?? `事件 ${storyId}`,
        options,
      },
    ];
  });
  const firstChoice =
    isUaf && gameEvents.find((event) => event.options.length > 1);
  if (firstChoice) {
    try {
      const board = buildUafEventState(decodedData);
      if (board) firstChoice.uafBoard = board;
    } catch (error) {
      // A partial board must not suppress the available local event details.
      log.info('UAF event board unavailable', error);
    }
  }
  const uniqueStoryIds = Array.from(
    new Set(gameEvents.map((event) => event.eventId)),
  );
  const detailResults = isUaf
    ? gameEvents.map((event) =>
        uafStoryDetail(event.eventId, uafMenuOutcomes(event)),
      )
    : await Promise.all(
        uniqueStoryIds.map((storyId) => fetchStoryDetail(storyId)),
      );
  const eventDetails: Record<number, StoryDetail> = {};
  detailResults.forEach((detail) => {
    if (detail) {
      eventDetails[detail.storyId] = detail;
    }
  });
  const info: CharInfo = {
    scenarioType,
    ...(isUaf && supportCards.length
      ? {
          uafDeckKey: JSON.stringify(
            supportCards
              .map((card) => [
                card.position,
                card.support_card_id,
                card.limit_break_count,
                card.exp,
                card.level,
              ])
              .sort(([a], [b]) => Number(a) - Number(b)),
          ),
        }
      : {}),
    gameStats,
    stats,
    charaEffects,
    commands,
    liveCommands: scenarioType === 'idolCup' ? liveCommands : undefined,
    livePurchasedIds: scenarioType === 'idolCup' ? livePurchasedIds : undefined,
    partnerStats,
    gameEvents,
    eventDetails,
    eventStateIncluded,
    cardId: Number(chara.card_id ?? 0),
    talentLevel: Number(chara.talent_level ?? 0),
    skills,
    skillTips,
    disabledSkillIds,
    venusData: scenarioType === 'venusCup' ? venusData : undefined,
    arcData: scenarioType === 'arc' ? arcData : undefined,
    uafData: scenarioType === 'uaf' ? uafData : undefined,
    noteStat: scenarioType === 'idolCup' ? noteStat : undefined,
    songStats: scenarioType === 'idolCup' ? songStats : undefined,
  };
  rememberUafEvents(
    _mainWindow,
    info,
    decoded.data_headers?.viewer_id,
    chara.single_mode_chara_id,
  );
  _mainWindow.webContents.send('core-info-update', info);
}
