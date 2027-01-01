import type { BrowserWindow } from 'electron';
import type { MonteCarloCapturedState } from 'types/monteCarlo';
import raceGradeCalendar from '../../constant/raceGradeCalendar.json';
import uafSkillTypes from '../../constant/uafSkillTypes.json';
import {
  isUafOutingCard,
  uafCardStories,
  uafStoryChoices,
} from '../../constant/uafEventData';
import { uafDeckEvents, uafEventBonus } from '../../constant/uafEventForecast';
import {
  extractUafData,
  UAF_COMMAND_IDS,
  uafColor,
  uafTarget,
} from '../../constant/uaf';

type PacketObject = Record<string, unknown>;

type PendingChoice = {
  commandId: number;
  currentTurn: number;
  friendAtTrain: boolean;
};

type RunTracker = {
  runKey: string;
  scenarioId: number;
  lastTurn: number;
  lastTrainingLevels: number[];
  trainingLevelRemainders: number[];
  friendClicked: boolean;
  friendPersonId: number;
  personDistribution: number[][];
  pendingChoice: PendingChoice | null;
  lastProcessedAction: string;
  lastProcessedSsEvent: string;
  larcNonSssWins: number;
  larcSpecialBuffs: Map<number, number>;
  uafWins: Map<number, number[]>;
  uafRankBonusTurn: number;
  uafLastTraining?: number;
  uafRaceRanks?: number[];
  uafStories: Map<number, { id: number; turn: number; card: number }>;
  uafStopped: Set<number>;
  uafPending?: { id: number; story: number; card: number };
};

const MECHA_DEFAULT_STATUS_LIMITS = [2300, 2200, 1800, 1400, 1400];
const LARC_DEFAULT_STATUS_LIMITS = [2000, 2000, 1800, 1800, 1400];
const UAF_DEFAULT_STATUS_LIMITS = [2200, 1800, 1800, 1800, 1400];
const MECHA_TRAIN_IDS = [901, 105, 902, 103, 906];
const LARC_TRAIN_IDS = [101, 105, 102, 103, 106];
const LARC_LESSON_MAPPING = [2, 5, 1, 4, 6, 3, 7, 8, 9, 10];
const LARC_ZUOYUE_CARD_IDS = new Set([30160, 10094]);
const UAF_FRIEND_CARD_IDS = new Set([30188, 10104]);
const UAF_NPC_IDS = [102, 103, 111]; // Yayoi, reporter, non-card Ryoka
// Effect 116 (UmaAi type 16), in the order expected by the native worker.
const UAF_SKILL_TYPES = [
  new Set(uafSkillTypes.speed),
  new Set(uafSkillTypes.acceleration),
  new Set(uafSkillTypes.recovery),
];
const FRIEND_CARD_IDS = new Set([30207, 10109, ...UAF_FRIEND_CARD_IDS]);

const TRAIN_INDEX = new Map<number, number>([
  [101, 0],
  [105, 1],
  [102, 2],
  [103, 3],
  [106, 4],
  [601, 0],
  [602, 1],
  [603, 2],
  [604, 3],
  [605, 4],
  [901, 0],
  [902, 2],
  [906, 4],
  [1101, 0],
  [1102, 1],
  [1103, 2],
  [1104, 3],
  [1105, 4],
  ...UAF_COMMAND_IDS.map((id) => [id, uafTarget(id) - 1] as const),
]);

let latestState: MonteCarloCapturedState | null = null;
let tracker: RunTracker | null = null;
let captureSequence = 0;

const asObject = (value: unknown): PacketObject | null =>
  value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as PacketObject)
    : null;

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const numberValue = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const booleanValue = (value: unknown) =>
  value === true || value === 1 || value === '1';

const reviseOver1200 = (value: unknown) => {
  const parsed = numberValue(value);
  return parsed > 1200 ? parsed * 2 - 1200 : parsed;
};

const normalizedSingleModeData = (decoded: unknown): PacketObject | null => {
  const root = asObject(decoded);
  const data = asObject(root?.data);
  if (!data) return null;

  const common =
    asObject(data.single_mode_load_common) ??
    asObject(data.single_mode_start_common);
  if (!common) return data;

  const normalized: PacketObject = { ...common };
  Object.entries(data).forEach(([key, value]) => {
    if (
      (key.endsWith('_data_set') || key.endsWith('_data_set_load')) &&
      normalized[key] == null
    ) {
      normalized[key] = value;
    }
  });
  return normalized;
};

const runKeyFromChara = (chara: PacketObject) => {
  const charaId = numberValue(chara.single_mode_chara_id);
  const startTime = chara.start_time == null ? '' : String(chara.start_time);
  return `${charaId}:${startTime}:${numberValue(chara.card_id)}`;
};

const readTrainingLevels = (chara: PacketObject, scenarioId: number) => {
  const levelByCommand = new Map<number, number>();
  asArray(chara.training_level_info_array).forEach((item) => {
    const info = asObject(item);
    if (!info) return;
    levelByCommand.set(
      numberValue(info.command_id),
      numberValue(info.level, 1),
    );
  });
  const trainIds = scenarioId === 6 ? LARC_TRAIN_IDS : MECHA_TRAIN_IDS;
  return trainIds.map((commandId) => levelByCommand.get(commandId) ?? 1);
};

const createTracker = (
  runKey: string,
  scenarioId: number,
  turn: number,
  trainingLevels: number[],
): RunTracker => ({
  runKey,
  scenarioId,
  lastTurn: turn,
  lastTrainingLevels: trainingLevels,
  trainingLevelRemainders: [0, 0, 0, 0, 0],
  friendClicked: false,
  friendPersonId: -1,
  personDistribution: Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => -1),
  ),
  pendingChoice: null,
  lastProcessedAction: '',
  lastProcessedSsEvent: '',
  larcNonSssWins: 0,
  larcSpecialBuffs: new Map<number, number>(),
  uafWins: new Map(),
  uafRankBonusTurn: 0,
  uafStories: new Map(),
  uafStopped: new Set(),
});

const syncTracker = (data: PacketObject, chara: PacketObject): RunTracker => {
  const runKey = runKeyFromChara(chara);
  const scenarioId =
    numberValue(chara.scenario_id) ||
    (data.sport_data_set || data.sport_data_set_load ? 7 : 0);
  const turn = numberValue(chara.turn, 1);
  const trainingLevels = readTrainingLevels(chara, scenarioId);

  if (
    !tracker ||
    tracker.runKey !== runKey ||
    tracker.scenarioId !== scenarioId ||
    turn < tracker.lastTurn
  ) {
    tracker = createTracker(runKey, scenarioId, turn, trainingLevels);
  } else if (turn > tracker.lastTurn + 1) {
    tracker.trainingLevelRemainders.fill(0);
  }

  if (scenarioId === 7 && data.race_reward_info != null) {
    tracker.uafRankBonusTurn =
      numberValue(chara.playing_state) === 1 ? turn : turn + 1;
  } else if (scenarioId === 7 && data.race_start_info != null) {
    tracker.uafRankBonusTurn = turn + 1;
  }
  if (scenarioId === 7 && Array.isArray(data.race_history)) {
    tracker.uafRaceRanks = data.race_history
      .filter((row) => row?.program_id && row.turn <= turn)
      .slice()
      .sort((a, b) => b.turn - a.turn)
      .map((row) => numberValue(row.result_rank));
  }
  if (scenarioId === 7 && Array.isArray(data.unchecked_event_array)) {
    const run = tracker;
    run.uafPending = undefined;
    data.unchecked_event_array.forEach((row) => {
      const item = asObject(row);
      const id = numberValue(item?.event_id);
      const story = numberValue(item?.story_id);
      const contents = asObject(item?.event_contents_info);
      const card = numberValue(contents?.support_card_id);
      if (!story || !id) return;
      if (!run.uafStories.has(story))
        run.uafStories.set(story, { id, turn, card });
      if (!run.uafPending && asArray(contents?.choice_array).length > 1)
        run.uafPending = { id, story, card };
    });
  }
  const commandResult = asObject(data.command_result);
  if (commandResult && Object.keys(commandResult).length > 0) {
    const pendingActionTurn = tracker.pendingChoice?.currentTurn;
    const commandId = numberValue(
      commandResult.command_id,
      tracker.pendingChoice?.commandId ?? 0,
    );
    const actionTurn = pendingActionTurn ?? Math.max(1, turn - 1);
    const actionKey = `${runKey}:${actionTurn}:${commandId}`;
    if (commandId > 0 && actionKey !== tracker.lastProcessedAction) {
      const trainIndex = TRAIN_INDEX.get(commandId);
      const succeeded = numberValue(commandResult.result_state) !== 1;
      if (scenarioId === 7 && trainIndex != null && succeeded)
        tracker.uafLastTraining = trainIndex;
      // Rest, outing, infirmary and race grant +3 on the next turn. A
      // consultation does not consume a turn and has no command_result.
      if (scenarioId === 7 && trainIndex == null) {
        tracker.uafRankBonusTurn = actionTurn + 1;
      }
      const isSummerCamp =
        scenarioId === 6
          ? (actionTurn >= 37 && actionTurn <= 43) ||
            (actionTurn >= 61 && actionTurn <= 67)
          : (actionTurn >= 37 && actionTurn <= 40) ||
            (actionTurn >= 61 && actionTurn <= 64);

      if (trainIndex != null && succeeded && !isSummerCamp) {
        tracker.trainingLevelRemainders[trainIndex] += 1;
        if (tracker.trainingLevelRemainders[trainIndex] >= 4) {
          tracker.trainingLevelRemainders[trainIndex] = 0;
        }
      }
      if (
        trainIndex != null &&
        succeeded &&
        tracker.friendPersonId >= 0 &&
        (tracker.pendingChoice?.friendAtTrain ||
          tracker.personDistribution[trainIndex]?.includes(
            tracker.friendPersonId,
          ))
      ) {
        tracker.friendClicked = true;
      }
      tracker.lastProcessedAction = actionKey;
    }
    tracker.pendingChoice = null;
  }

  trainingLevels.forEach((level, index) => {
    if (level >= 5 || level < tracker!.lastTrainingLevels[index]) {
      tracker!.trainingLevelRemainders[index] = 0;
    }
  });
  tracker.lastTurn = turn;
  tracker.lastTrainingLevels = trainingLevels;
  return tracker;
};

const captureCommandRequest = (decoded: unknown) => {
  if (!tracker) return;
  const root = asObject(decoded);
  const request = asObject(root?.data) ?? root;
  if (!request) return;
  const pending = tracker.uafPending;
  if (pending && pending.id === numberValue(request.event_id)) {
    const outcomes = uafStoryChoices(pending.story)[
      numberValue(request.choice_number)
    ];
    if (outcomes?.length && outcomes.every((b) => b.breaks_chain))
      tracker.uafStopped.add(pending.card);
  }
  const commandId = numberValue(request.command_id);
  const currentTurn = numberValue(request.current_turn);
  if (commandId <= 0 || currentTurn <= 0) return;
  const trainIndex = TRAIN_INDEX.get(commandId);
  tracker.pendingChoice = {
    commandId,
    currentTurn,
    friendAtTrain:
      trainIndex != null &&
      tracker.friendPersonId >= 0 &&
      tracker.personDistribution[trainIndex]?.includes(tracker.friendPersonId),
  };
};

const supportCards = (chara: PacketObject) => {
  const cardIds = [0, 0, 0, 0, 0, 0];
  asArray(chara.support_card_array).forEach((item) => {
    const card = asObject(item);
    if (!card) return;
    const position = numberValue(card.position) - 1;
    if (position < 0 || position >= cardIds.length) return;
    cardIds[position] =
      numberValue(card.support_card_id) * 10 +
      numberValue(card.limit_break_count);
  });
  return cardIds;
};

const evaluations = (chara: PacketObject) => {
  const result = new Map<number, PacketObject>();
  asArray(chara.evaluation_info_array).forEach((item) => {
    const evaluation = asObject(item);
    if (!evaluation) return;
    result.set(numberValue(evaluation.target_id), evaluation);
  });
  return result;
};

const buildPersons = (
  cardIds: number[],
  evaluationByTarget: Map<number, PacketObject>,
  friendCardIds: Set<number>,
) =>
  cardIds.map((cardId, index) => ({
    personType: friendCardIds.has(Math.floor(cardId / 10)) ? 1 : 2,
    charaId: 0,
    friendship: numberValue(evaluationByTarget.get(index + 1)?.evaluation),
    isHint: false,
    cardRecord: 0,
  }));

const personIdForUmaAi = (partnerId: number) => {
  if (partnerId === 102) return 6;
  if (partnerId === 103) return 7;
  if (partnerId >= 1000) return 8;
  return partnerId - 1;
};

const buildPersonDistribution = (
  home: PacketObject | null,
  persons: Array<{ isHint: boolean }>,
  personIndexForPartner: (partnerId: number) => number,
) => {
  const distribution = Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => -1),
  );
  asArray(home?.command_info_array).forEach((item) => {
    const command = asObject(item);
    if (!command) return;
    const trainIndex = TRAIN_INDEX.get(numberValue(command.command_id));
    if (trainIndex == null) return;

    asArray(command.training_partner_array)
      .map((partner) => personIndexForPartner(numberValue(partner)))
      .filter((index) => index >= 0)
      .slice(0, 5)
      .forEach((personIndex, partnerIndex) => {
        distribution[trainIndex][partnerIndex] = personIndex;
      });
    asArray(command.tips_event_partner_array).forEach((partner) => {
      const personIndex = numberValue(partner) - 1;
      if (personIndex >= 0 && personIndex < persons.length) {
        persons[personIndex].isHint = true;
      }
    });
  });
  return distribution;
};

const resolveLockedTrainingId = (home: PacketObject | null) => {
  let hasLockedTraining = false;
  let enabledId = -1;
  asArray(home?.command_info_array).forEach((item) => {
    const command = asObject(item);
    if (!command || !TRAIN_INDEX.has(numberValue(command.command_id))) return;
    if (numberValue(command.is_enable) !== 1) {
      hasLockedTraining = true;
    } else {
      enabledId = numberValue(command.command_id) % 10;
    }
  });
  return hasLockedTraining ? enabledId : -1;
};

const resolveRacing = (home: PacketObject | null) => {
  const commands = asArray(home?.command_info_array)
    .map(asObject)
    .filter((command): command is PacketObject => command != null)
    .filter((command) => TRAIN_INDEX.has(numberValue(command.command_id)));
  if (commands.length < 5) return false;
  return commands.every((command) => numberValue(command.is_enable) === 0);
};

const resolveBlueFactors = (
  fiveStatusLimit: number[],
  turn: number,
  defaultLimits: number[],
) => {
  let factor = 16;
  if (turn >= 54) factor = 22;
  else if (turn >= 30) factor = 19;
  return fiveStatusLimit.map((limit, index) => {
    const divisor = defaultLimits[index] >= 1200 ? 2 : 1;
    const count = Math.round((limit - defaultLimits[index]) / divisor / factor);
    return Math.max(0, Math.min(6, count)) * 3;
  });
};

const buildMechaUpgrade = (mecha: PacketObject) => {
  const result = Array.from({ length: 3 }, () => [0, 0, 0]);
  asArray(mecha.board_info_array).forEach((item, fallbackIndex) => {
    const board = asObject(item);
    if (!board) return;
    const boardIndex = numberValue(board.board_id, fallbackIndex + 1) - 1;
    if (boardIndex < 0 || boardIndex >= result.length) return;
    const chips = asArray(board.chip_info_array)
      .map(asObject)
      .filter((chip): chip is PacketObject => chip != null);
    const normalChips = chips.filter(
      (chip) => numberValue(chip.chip_id) < 2000,
    );
    (normalChips.length >= 3 ? normalChips : chips)
      .slice(0, 3)
      .forEach((chip, chipIndex) => {
        result[boardIndex][chipIndex] = numberValue(chip.point);
      });
  });
  return result;
};

const resolveMechaEnergy = (mecha: PacketObject) =>
  asArray(mecha.board_info_array).reduce<number>((total, item) => {
    const board = asObject(item);
    const specialChip = asArray(board?.chip_info_array)
      .map(asObject)
      .find((chip) => chip != null && numberValue(chip.chip_id) > 2000);
    return total + numberValue(specialChip?.point);
  }, numberValue(mecha.tuning_point));

const resolveMechaGear = (mecha: PacketObject) => {
  const gear = [false, false, false, false, false];
  asArray(mecha.command_info_array).forEach((item) => {
    const command = asObject(item);
    if (!command) return;
    const trainIndex = TRAIN_INDEX.get(numberValue(command.command_id));
    if (trainIndex != null) {
      gear[trainIndex] = booleanValue(command.is_recommend);
    }
  });
  return gear;
};

const resolveMechaWinHistory = (mecha: PacketObject) => {
  const history = [0, 0, 0, 0, 0];
  asArray(mecha.upgrade_race_result_array).forEach((item) => {
    const race = asObject(item);
    if (!race) return;
    const index = numberValue(race.schedule_id) - 1;
    if (index >= 0 && index < history.length) {
      history[index] = numberValue(race.result_type) - 1;
    }
  });
  return history;
};

const arcDataSetFrom = (data: PacketObject) =>
  asObject(data.arc_data_set) ?? asObject(data.arc_data_set_load);

const updateLArcHistory = (
  data: PacketObject,
  chara: PacketObject,
  currentTracker: RunTracker,
) => {
  if (numberValue(chara.scenario_id) !== 6) return;
  const arc = arcDataSetFrom(data);
  if (!arc) return;

  currentTracker.larcSpecialBuffs.set(1014, 9);
  currentTracker.larcSpecialBuffs.set(1007, 8);
  asArray(arc.arc_rival_array).forEach((item) => {
    const rival = asObject(item);
    if (!rival || asArray(rival.selection_peff_array).length === 0) return;
    const charaId = numberValue(rival.chara_id);
    if (charaId <= 0) return;
    asArray(rival.selection_peff_array).forEach((effectValue) => {
      const effect = asObject(effectValue);
      const effectId = numberValue(effect?.effect_group_id);
      if (effectId === 0 || effectId === 1 || effectId === 11) return;
      const previous = currentTracker.larcSpecialBuffs.get(charaId) ?? 0;
      if (previous === 0 || (previous === 7 && effectId === 9)) {
        currentTracker.larcSpecialBuffs.set(charaId, effectId);
      }
    });
  });

  const hasSsEvent = asArray(data.unchecked_event_array).some(
    (item) => numberValue(asObject(item)?.story_id) === 400006112,
  );
  if (!hasSsEvent) return;
  const eventKey = `${currentTracker.runKey}:${numberValue(
    chara.turn,
  )}:400006112`;
  if (eventKey === currentTracker.lastProcessedSsEvent) return;
  currentTracker.lastProcessedSsEvent = eventKey;

  const selection = asObject(arc.selection_info);
  const selectedCount = asArray(selection?.selection_rival_info_array).length;
  if (numberValue(selection?.is_special_match) === 1) {
    currentTracker.larcNonSssWins = 0;
  } else {
    currentTracker.larcNonSssWins += selectedCount;
  }
};

const emptyLArcPerson = () => ({
  personType: 0,
  charaId: 0,
  cardIdInGame: -1,
  friendship: 0,
  isHint: false,
  cardRecord: 0,
  larc_charge: 0,
  larc_statusType: -1,
  larc_specialBuff: 0,
  larc_level: 0,
  larc_buffLevel: 0,
  larc_nextThreeBuffs: [0, 0, 0],
});

const buildTrainingValues = (
  chara: PacketObject,
  home: PacketObject | null,
  scenario: PacketObject,
) => {
  const trainValue = Array.from({ length: 5 }, () =>
    Array.from({ length: 7 }, () => 0),
  );
  const failRate = [0, 0, 0, 0, 0];
  const rawStatus = [
    numberValue(chara.speed),
    numberValue(chara.stamina),
    numberValue(chara.power),
    numberValue(chara.guts),
    numberValue(chara.wiz),
  ];
  const currentVital = numberValue(chara.vital);
  const maxVital = numberValue(chara.max_vital);
  const homeCommands = asArray(home?.command_info_array)
    .map(asObject)
    .filter((command): command is PacketObject => command != null);
  const allCommands = [
    ...homeCommands,
    ...asArray(scenario.command_info_array)
      .map(asObject)
      .filter((command): command is PacketObject => command != null),
  ];

  for (let trainIndex = 0; trainIndex < 5; trainIndex += 1) {
    const params = new Map<number, number>();
    [1, 2, 3, 4, 5, 30, 10].forEach((target) => params.set(target, 0));
    allCommands.forEach((command) => {
      if (TRAIN_INDEX.get(numberValue(command.command_id)) !== trainIndex)
        return;
      asArray(command.params_inc_dec_info_array).forEach((paramValue) => {
        const param = asObject(paramValue);
        const target = numberValue(param?.target_type);
        if (!params.has(target)) return;
        params.set(
          target,
          (params.get(target) ?? 0) + numberValue(param?.value),
        );
      });
    });

    const abroadCommandId = 1101 + trainIndex;
    const baseCommandId = LARC_TRAIN_IDS[trainIndex];
    const failureCommand =
      homeCommands.find(
        (command) => numberValue(command.command_id) === abroadCommandId,
      ) ??
      homeCommands.find(
        (command) => numberValue(command.command_id) === baseCommandId,
      ) ??
      homeCommands.find(
        (command) =>
          TRAIN_INDEX.get(numberValue(command.command_id)) === trainIndex,
      );
    failRate[trainIndex] = numberValue(failureCommand?.failure_rate);

    for (let statusIndex = 0; statusIndex < 5; statusIndex += 1) {
      const gain = params.get(statusIndex + 1) ?? 0;
      trainValue[trainIndex][statusIndex] =
        reviseOver1200(rawStatus[statusIndex] + gain) -
        reviseOver1200(rawStatus[statusIndex]);
    }
    trainValue[trainIndex][5] = params.get(30) ?? 0;
    trainValue[trainIndex][6] = Math.max(
      -currentVital,
      Math.min(maxVital - currentVital, params.get(10) ?? 0),
    );
  }
  return { trainValue, failRate };
};

const buildLArcState = (
  data: PacketObject,
  chara: PacketObject,
  currentTracker: RunTracker,
): Record<string, unknown> | null => {
  const turnNumber = numberValue(chara.turn, 1);
  const turn = turnNumber - 1;
  const arc = arcDataSetFrom(data) ?? {};
  if (turnNumber >= 3 && Object.keys(arc).length === 0) return null;

  const home = asObject(data.home_info);
  const hasPlayableTraining = asArray(home?.command_info_array).some((item) => {
    const command = asObject(item);
    return (
      command != null &&
      TRAIN_INDEX.has(numberValue(command.command_id)) &&
      numberValue(command.is_enable) === 1
    );
  });
  if (!hasPlayableTraining) return null;
  const cardIds = supportCards(chara);
  if (
    numberValue(chara.card_id) <= 0 ||
    cardIds.some((cardId) => cardId <= 0)
  ) {
    return null;
  }

  const persons = Array.from({ length: 18 }, emptyLArcPerson);
  const headIdConvert = new Map<number, number>();
  const targetByPerson = new Map<number, number>();
  let normalCardCount = 0;
  let zuoyueCardIndex = -1;
  cardIds.forEach((cardId, cardIndex) => {
    const targetId = cardIndex + 1;
    if (LARC_ZUOYUE_CARD_IDS.has(Math.floor(cardId / 10))) {
      zuoyueCardIndex = cardIndex;
      persons[17].cardIdInGame = cardIndex;
      headIdConvert.set(targetId, 17);
      targetByPerson.set(17, targetId);
      return;
    }
    persons[normalCardCount].cardIdInGame = cardIndex;
    headIdConvert.set(targetId, normalCardCount);
    targetByPerson.set(normalCardCount, targetId);
    normalCardCount += 1;
  });

  for (let index = 0; index < normalCardCount; index += 1)
    persons[index].personType = 2;
  for (let index = normalCardCount; index < 15; index += 1)
    persons[index].personType = 3;
  persons[15].personType = 4;
  persons[16].personType = 5;
  persons[17].personType = zuoyueCardIndex >= 0 ? 1 : 6;
  headIdConvert.set(102, 15);
  headIdConvert.set(103, 16);
  targetByPerson.set(15, 102);
  targetByPerson.set(16, 103);
  if (zuoyueCardIndex < 0) {
    headIdConvert.set(110, 17);
    targetByPerson.set(17, 110);
  }

  const arcEvaluations = asArray(arc.evaluation_info_array)
    .map(asObject)
    .filter((evaluation): evaluation is PacketObject => evaluation != null);
  if (turnNumber >= 3) {
    let nextNpc = normalCardCount;
    arcEvaluations.forEach((evaluation) => {
      const charaId = numberValue(evaluation.chara_id);
      const targetId = numberValue(evaluation.target_id);
      if (
        charaId <= 0 ||
        charaId !== targetId ||
        headIdConvert.has(targetId) ||
        nextNpc >= 15
      ) {
        return;
      }
      headIdConvert.set(targetId, nextNpc);
      targetByPerson.set(nextNpc, targetId);
      persons[nextNpc].charaId = charaId;
      nextNpc += 1;
    });
    if (nextNpc !== 15) return null;
  }

  const evaluationByTarget = evaluations(chara);
  evaluationByTarget.forEach((evaluation, targetId) => {
    const personId = headIdConvert.get(targetId);
    if (personId != null)
      persons[personId].friendship = numberValue(evaluation.evaluation);
  });

  const rivalByChara = new Map<number, PacketObject>();
  asArray(arc.arc_rival_array).forEach((item) => {
    const rival = asObject(item);
    if (rival) rivalByChara.set(numberValue(rival.chara_id), rival);
  });
  if (turnNumber >= 3) {
    for (let personId = 0; personId < 15; personId += 1) {
      const targetId = targetByPerson.get(personId);
      const arcEvaluation = arcEvaluations.find(
        (evaluation) => numberValue(evaluation.target_id) === targetId,
      );
      const charaId = numberValue(arcEvaluation?.chara_id);
      const rival = rivalByChara.get(charaId);
      if (!targetId || !arcEvaluation || !rival) return null;
      persons[personId].charaId = charaId;
      persons[personId].larc_charge = numberValue(rival.rival_boost);
      persons[personId].larc_statusType =
        TRAIN_INDEX.get(numberValue(rival.command_id)) ?? -1;
      persons[personId].larc_specialBuff =
        currentTracker.larcSpecialBuffs.get(charaId) || 11;
      persons[personId].larc_level = numberValue(rival.star_lv) + 1;
      const effects = asArray(rival.selection_peff_array)
        .map(asObject)
        .filter((effect): effect is PacketObject => effect != null);
      const effectNumbers = effects
        .map((effect) => numberValue(effect.effect_num))
        .filter((effectNumber) => effectNumber > 0);
      const buffLevel =
        effectNumbers.length > 0 ? Math.min(...effectNumbers) : 0;
      persons[personId].larc_buffLevel = buffLevel;
      persons[personId].larc_nextThreeBuffs = Array.from(
        { length: 3 },
        (_, offset) =>
          numberValue(
            effects.find(
              (effect) => numberValue(effect.effect_num) === buffLevel + offset,
            )?.effect_group_id,
            11,
          ) || 11,
      );
    }
  }

  const personDistribution = Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => -1),
  );
  asArray(home?.command_info_array).forEach((item) => {
    const command = asObject(item);
    const trainIndex = TRAIN_INDEX.get(numberValue(command?.command_id));
    if (!command || trainIndex == null) return;
    asArray(command.training_partner_array)
      .slice(0, 5)
      .forEach((partner, partnerIndex) => {
        const personId = headIdConvert.get(numberValue(partner));
        if (personId != null)
          personDistribution[trainIndex][partnerIndex] = personId;
      });
    asArray(command.tips_event_partner_array).forEach((partner) => {
      const personId = headIdConvert.get(numberValue(partner));
      if (personId != null) persons[personId].isHint = true;
    });
  });
  currentTracker.friendPersonId = zuoyueCardIndex >= 0 ? 17 : -1;
  currentTracker.personDistribution = personDistribution;

  const selection = asObject(arc.selection_info);
  const selectedRivals = asArray(selection?.selection_rival_info_array)
    .map(asObject)
    .filter((rival): rival is PacketObject => rival != null);
  const larcSsPersons = [-1, -1, -1, -1, -1];
  selectedRivals.slice(0, 5).forEach((selected, index) => {
    const charaId = numberValue(selected.chara_id);
    const arcEvaluation = arcEvaluations.find(
      (evaluation) => numberValue(evaluation.chara_id) === charaId,
    );
    const personId = headIdConvert.get(
      numberValue(arcEvaluation?.target_id, -1),
    );
    if (personId != null) larcSsPersons[index] = personId;
  });

  const arcInfo = asObject(arc.arc_info);
  const potentialLevels = new Map<number, number>();
  asArray(arcInfo?.potential_array).forEach((item) => {
    const potential = asObject(item);
    if (potential)
      potentialLevels.set(
        numberValue(potential.potential_id),
        numberValue(potential.level),
      );
  });
  const fiveStatus = [
    reviseOver1200(chara.speed),
    reviseOver1200(chara.stamina),
    reviseOver1200(chara.power),
    reviseOver1200(chara.guts),
    reviseOver1200(chara.wiz),
  ];
  const fiveStatusLimit = [
    reviseOver1200(chara.max_speed),
    reviseOver1200(chara.max_stamina),
    reviseOver1200(chara.max_power),
    reviseOver1200(chara.max_guts),
    reviseOver1200(chara.max_wiz),
  ];
  const effectIds = new Set(
    asArray(chara.chara_effect_id_array).map((effect) => numberValue(effect)),
  );
  let failureRateBias = 0;
  if (effectIds.has(6)) failureRateBias = 2;
  if (effectIds.has(10)) failureRateBias = -2;
  const trainingLevels = readTrainingLevels(chara, 6);
  const { trainValue, failRate } = buildTrainingValues(chara, home, arc);
  const arcRivals = Array.from(rivalByChara.values());
  const zuoyueEvaluation =
    zuoyueCardIndex < 0
      ? null
      : (evaluationByTarget.get(zuoyueCardIndex + 1) ?? null);

  return {
    scenarioId: 6,
    umaId: numberValue(chara.card_id) + numberValue(chara.rarity) * 1000000,
    umaStar: numberValue(chara.rarity),
    turn,
    gameStage: 1,
    vital: numberValue(chara.vital),
    maxVital: numberValue(chara.max_vital),
    isQieZhe: effectIds.has(7),
    isAiJiao: effectIds.has(8),
    failureRateBias,
    fiveStatus,
    fiveStatusLimit,
    skillPt: numberValue(chara.skill_point),
    skillScore: 0,
    motivation: numberValue(chara.motivation),
    isPositiveThinking: effectIds.has(25),
    trainLevelCount: trainingLevels.map((level, index) =>
      level >= 5
        ? 16
        : (level - 1) * 4 + currentTracker.trainingLevelRemainders[index],
    ),
    zhongMaBlueCount: resolveBlueFactors(
      fiveStatusLimit,
      turn,
      LARC_DEFAULT_STATUS_LIMITS,
    ),
    zhongMaExtraBonus: [10, 10, 30, 0, 10, 70],
    normalCardCount,
    cardId: cardIds,
    persons,
    motivationDropCount: 0,
    larc_isAbroad:
      (turnNumber >= 37 && turnNumber <= 43) ||
      (turnNumber >= 61 && turnNumber <= 67),
    larc_supportPtAll: arcRivals.reduce(
      (total, rival) => total + numberValue(rival.approval_point),
      0,
    ),
    larc_shixingPt: numberValue(arcInfo?.global_exp),
    larc_levels: LARC_LESSON_MAPPING.map(
      (potentialId) => potentialLevels.get(potentialId) ?? 0,
    ),
    larc_isSSS: numberValue(selection?.is_special_match) === 1,
    larc_ssWin: arcRivals.reduce(
      (total, rival) => total + numberValue(rival.star_lv),
      0,
    ),
    larc_ssWinSinceLastSSS: currentTracker.larcNonSssWins,
    larc_zuoyueFirstClick: currentTracker.friendClicked,
    larc_zuoyueOutgoingUnlocked: numberValue(zuoyueEvaluation?.is_outing) === 1,
    larc_zuoyueOutgoingRefused: false,
    larc_zuoyueOutgoingUsed: numberValue(zuoyueEvaluation?.story_step),
    personDistribution,
    larc_ssPersonsCount: selectedRivals.length,
    larc_ssPersons: larcSsPersons,
    trainValue,
    failRate,
  };
};

const buildTrainingState = (
  chara: PacketObject,
  home: PacketObject | null,
  currentTracker: RunTracker,
  gameStage: number,
) => {
  const { scenarioId } = currentTracker;
  const isUaf = scenarioId === 7;
  const turn = numberValue(chara.turn, 1) - 1;
  const cardIds = supportCards(chara);
  if (
    numberValue(chara.card_id) <= 0 ||
    cardIds.some((cardId) => cardId <= 0)
  ) {
    return null;
  }
  const evaluationByTarget = evaluations(chara);
  const persons = buildPersons(
    cardIds,
    evaluationByTarget,
    isUaf ? UAF_FRIEND_CARD_IDS : FRIEND_CARD_IDS,
  );
  const friendPersonId = persons.findIndex((person) => person.personType === 1);
  if (isUaf) {
    UAF_NPC_IDS.forEach((id, index) => {
      persons.push({
        personType: id === 111 && friendPersonId >= 0 ? 0 : 4 + index,
        charaId: 0,
        friendship: numberValue(evaluationByTarget.get(id)?.evaluation),
        isHint: false,
        cardRecord: 0,
      });
    });
  }
  const uafPersonId = (id: number) => {
    if (id >= 1 && id <= 6) return id - 1;
    const npcIndex = UAF_NPC_IDS.indexOf(id);
    return npcIndex >= 0 && persons[npcIndex + 6].personType !== 0
      ? npcIndex + 6
      : -1;
  };
  const personDistribution = buildPersonDistribution(
    home,
    persons,
    isUaf ? uafPersonId : personIdForUmaAi,
  );
  const friendEvaluation = evaluationByTarget.get(friendPersonId + 1);
  let friendStage = 0;
  if (friendPersonId >= 0) {
    if (numberValue(friendEvaluation?.is_outing) === 1) friendStage = 2;
    else if (currentTracker.friendClicked) friendStage = 1;
  }

  currentTracker.friendPersonId = friendPersonId;
  currentTracker.personDistribution = personDistribution;

  const effectIds = new Set(
    asArray(chara.chara_effect_id_array).map((effect) => numberValue(effect)),
  );
  const fiveStatus = [
    reviseOver1200(chara.speed),
    reviseOver1200(chara.stamina),
    reviseOver1200(chara.power),
    reviseOver1200(chara.guts),
    reviseOver1200(chara.wiz),
  ];
  const fiveStatusLimit = [
    reviseOver1200(chara.max_speed),
    reviseOver1200(chara.max_stamina),
    reviseOver1200(chara.max_power),
    reviseOver1200(chara.max_guts),
    reviseOver1200(chara.max_wiz),
  ];
  let failureRateBias = 0;
  if (effectIds.has(6)) failureRateBias = 2;
  else if (effectIds.has(10)) failureRateBias = -2;

  const uniqueLevel = isUaf
    ? numberValue(
        asArray(chara.skill_array)
          .map(asObject)
          .find((row) => {
            const id = numberValue(row?.skill_id);
            return id >= 100000 && id < 200000;
          })?.level,
      )
    : 0;
  return {
    scenarioId: scenarioId || 9,
    umaId: numberValue(chara.card_id),
    umaStar: numberValue(chara.rarity),
    islegal: true,
    turn,
    gameStage,
    vital: numberValue(chara.vital),
    maxVital: numberValue(chara.max_vital),
    motivation: numberValue(chara.motivation),
    fiveStatus,
    fiveStatusLimit,
    skillPt: numberValue(chara.skill_point),
    skillScore: 0,
    ptScoreRate: isUaf ? 2.2 : 2,
    ...(uniqueLevel >= 1 &&
      uniqueLevel <= 6 && { uaf_uniqueLevel: uniqueLevel }),
    failureRateBias,
    isQieZhe: effectIds.has(7),
    isAiJiao: effectIds.has(8),
    ...(isUaf && { isCharmingToStaff: effectIds.has(9) }),
    isPositiveThinking: effectIds.has(25),
    isRefreshMind: effectIds.has(32),
    zhongMaBlueCount: resolveBlueFactors(
      fiveStatusLimit,
      turn,
      isUaf ? UAF_DEFAULT_STATUS_LIMITS : MECHA_DEFAULT_STATUS_LIMITS,
    ),
    zhongMaExtraBonus: [10, 10, 30, 0, 10, 70],
    saihou: 0,
    isRacing: resolveRacing(home),
    cardId: cardIds,
    persons,
    personDistribution,
    lockedTrainingId: resolveLockedTrainingId(home),
    friendship_noncard_yayoi: numberValue(
      evaluationByTarget.get(102)?.evaluation,
    ),
    friendship_noncard_reporter: numberValue(
      evaluationByTarget.get(103)?.evaluation,
    ),
    friend_stage: friendStage,
    friend_outgoingUsed:
      friendPersonId < 0 ? 0 : numberValue(friendEvaluation?.story_step),
    playing_state: numberValue(chara.playing_state),
  };
};

// Generated from the same domestic programs as the race planner. For optional
// races, prefer B or better on both axes. Missing aptitudes leave that axis
// unrestricted. Future fan counts are unknown, so gate only this turn by fans.
const uafRaceGrades = (chara: PacketObject, turn: number) => {
  const grades = Array<number>(78).fill(0);
  const suitable = (key: string) =>
    chara[key] == null || numberValue(chara[key]) >= 6;
  const fans = numberValue(chara.fans ?? Infinity, Infinity);
  Object.entries(raceGradeCalendar).forEach(([ground, distances]) => {
    if (!suitable(`proper_ground_${ground}`)) return;
    Object.entries(distances).forEach(([distance, races]) => {
      if (!suitable(`proper_distance_${distance}`)) return;
      races.forEach(([index, grade, requiredFans]) => {
        if (index === turn && fans < requiredFans) return;
        if (!grades[index] || grade < grades[index]) grades[index] = grade;
      });
    });
  });
  return grades;
};

const uafSkillCounts = (chara: PacketObject) => {
  // SingleModeChara.skill_array contains learned skills, not hint discounts.
  // An omitted list leaves the worker's estimate intact. An empty one is known.
  if (!Array.isArray(chara.skill_array)) return undefined;
  const disabled = new Set(asArray(chara.disable_skill_id_array).map(Number));
  const learned = new Set<number>();
  chara.skill_array.forEach((skill) => {
    const id = numberValue(asObject(skill)?.skill_id);
    if (id > 0 && !disabled.has(id)) learned.add(id);
  });
  const ids = [...learned];
  return UAF_SKILL_TYPES.map((kind) => ids.filter((id) => kind.has(id)).length);
};

const uafEventProgress = (
  run: RunTracker,
  cards: number[],
  chara: PacketObject,
) => {
  const stories = run.uafStories;
  const ids = cards.map((key) => Math.floor(key / 10));
  const deck = asArray(chara.support_card_array).map(asObject);
  const bonuses = ids.map((id, index) => {
    const row = deck.find((c) => numberValue(c?.position) === index + 1);
    return uafEventBonus(
      id,
      cards[index] % 10,
      numberValue(row?.exp),
      numberValue(row?.level),
    );
  });
  const singles: number[] = ids.map((id) => (isUafOutingCard(id) ? 1 : 2));
  const scenario = new Set<number>();
  const maskByEvent: Record<number, number> = {
    10001: 1,
    7020: 16,
    7022: 32,
    7023: 64,
  };
  const maskByStory: Record<number, number> = { 517: 2, 518: 4, 519: 8 };
  let mask = 0;
  let extra = false;
  const ranks = run.uafRaceRanks ?? [];
  const last = ranks[0];
  let losses = 0;
  while (losses < 3 && ranks[losses] >= 6 && ranks[losses] <= 18) losses += 1;
  stories.forEach(({ id, turn, card }, story) => {
    if (id === 207200) scenario.add(turn);
    if (id === 7000) extra = true;
    if (id === 20000 && ids.includes(card)) {
      const slot = ids.indexOf(card);
      singles[slot] = Math.max(0, singles[slot] - 1);
    }
    // Each flag represents a story already consumed in this run.
    // eslint-disable-next-line no-bitwise
    mask |= (id === 10012 ? maskByStory[story % 1000] : maskByEvent[id]) ?? 0;
  });
  const unknownRank = run.lastTurn <= 12 ? 0 : -1;
  return {
    uaf_lastRaceRank: last > 0 && last <= 18 ? last : unknownRank,
    uaf_raceLosses: losses,
    uaf_eventStatusBonus: bonuses.map(([status]) => status),
    uaf_eventRecoveryBonus: bonuses.map(([, recovery]) => recovery),
    uaf_deckEvents: ids.map((id, index) =>
      uafDeckEvents(id, index, ...bonuses[index]),
    ),
    uaf_chainRemaining: ids.map((card) => {
      if (isUafOutingCard(card) || run.uafStopped.has(card)) return 0;
      const chain = uafCardStories(card);
      return Math.min(
        3,
        chain.reduce(
          (left, sid, i) =>
            stories.get(sid)?.id === 10002 ? chain.length - i - 1 : left,
          chain.length,
        ),
      );
    }),
    uaf_singleRemaining: singles,
    uaf_scenarioEvents: Math.min(2, scenario.size),
    uaf_extraEventSeen: extra,
    uaf_otherEventMask: mask,
    uaf_friendFirstTurn: (stories.get(809044002)?.turn ?? 0) - 1,
    uaf_friendDeclined: ids.some(
      (card) => UAF_FRIEND_CARD_IDS.has(card) && run.uafStopped.has(card),
    ),
  };
};

const buildUafState = (
  data: PacketObject,
  chara: PacketObject,
  currentTracker: RunTracker,
  event = false,
) => {
  const sport =
    asObject(data.sport_data_set) ?? asObject(data.sport_data_set_load);
  if (!sport) return null;
  const uaf = extractUafData(sport);
  if (!uaf) return null;
  // Competition result packets can arrive before the next playable home.
  uaf.competitions.forEach(({ type, wins }) => {
    if (type >= 1 && type <= 5) currentTracker.uafWins.set(type, wins);
  });
  const turn = numberValue(chara.turn);
  const phase = numberValue(chara.playing_state);
  if (turn < 1 || turn > 78 || data.race_start_info != null) return null;
  if (
    event
      ? ![1, 5].includes(phase)
      : turn === 12 || // Debut and URA finals have no training actions.
        (turn >= 74 && turn % 2 === 0) ||
        phase !== 1 ||
        asArray(data.unchecked_event_array).length > 0
  ) {
    return null;
  }

  // The five active sports may change after a consultation on the same turn.
  // Index by target, never by packet order or by the previous turn's colors.
  const home = asObject(data.home_info);
  const homeCommands = asArray(home?.command_info_array)
    .map(asObject)
    .filter((cmd): cmd is PacketObject => cmd != null);
  const disabled = new Set(asArray(home?.disable_command_id_array).map(Number));
  const isEnabled = (cmd: PacketObject) =>
    booleanValue(cmd.is_enable) && !disabled.has(numberValue(cmd.command_id));
  const commands = homeCommands
    .filter((cmd) => TRAIN_INDEX.has(numberValue(cmd.command_id)))
    .sort(
      (a, b) =>
        TRAIN_INDEX.get(numberValue(a.command_id))! -
        TRAIN_INDEX.get(numberValue(b.command_id))!,
    );
  const commandIds = commands.map((cmd, i) => {
    const id = numberValue(cmd.command_id);
    if (TRAIN_INDEX.get(id) !== i) return 0;
    if (uafColor(id)) return id;
    return (
      uaf.commandInfo.find((item) => uafTarget(item.commandId) === i + 1)
        ?.commandId ?? 0
    );
  });
  const enabledTrainings = commands.map(
    (cmd, index) => isEnabled(cmd) && !disabled.has(commandIds[index]),
  );
  const trainingLevel = UAF_COMMAND_IDS.map((id) => uaf.ranks[id]);
  if (
    commandIds.length !== 5 ||
    commandIds.includes(0) ||
    (!event && !enabledTrainings.some(Boolean)) ||
    trainingLevel.some((rank) => !(rank >= 1 && rank <= 100))
  ) {
    return null;
  }
  const state = buildTrainingState(chara, home, currentTracker, 1);
  if (!state) return null;
  const skillCounts = uafSkillCounts(chara);
  const { trainValue, failRate } = buildTrainingValues(chara, home, sport);
  const hasValues = commands.every(
    (cmd) => asArray(cmd.params_inc_dec_info_array).length > 0,
  );
  const levelGains = commandIds.map(
    (id) => uaf.trainingGains.find((item) => item.commandId === id)?.gain ?? 0,
  );
  const hasGains = levelGains.every((gain) => gain > 0);
  const sportGains = UAF_COMMAND_IDS.map(
    (id) => uaf.trainingGains.find((row) => row.commandId === id)?.gain ?? -1,
  );
  const lockedId = commandIds[enabledTrainings.indexOf(true)];
  const lockedLinks = uaf.commandInfo
    .find((cmd) => cmd.commandId === lockedId)
    ?.gains.some(
      (row) =>
        row.commandId !== lockedId &&
        commandIds.includes(row.commandId) &&
        uafColor(row.commandId) === uafColor(lockedId),
    );
  const skip = event && (phase === 5 || state.isRacing);
  if (event && !skip && !enabledTrainings.some(Boolean)) return null;
  const wins = Array.from({ length: 5 }, (_, index) => {
    const wonCommands = currentTracker.uafWins.get(index + 1);
    return UAF_COMMAND_IDS.map((id) => wonCommands?.includes(id) ?? false);
  });
  const clinic = homeCommands.find(
    (cmd) => numberValue(cmd.command_id) === 801,
  );
  return {
    ...state,
    ...uafEventProgress(currentTracker, state.cardId, chara),
    ...(event ? { lastTraining: currentTracker.uafLastTraining } : {}),
    ...(sportGains.every((n) => n >= 0 && n <= 100)
      ? { uaf_sportRankGains: sportGains }
      : {}),
    ...(lockedLinks ? { uaf_lockedLinks: true } : {}),
    isIll: clinic
      ? isEnabled(clinic)
      : asArray(chara.chara_effect_id_array).some(
          (id) => numberValue(id) >= 1 && numberValue(id) <= 6,
        ),
    canRace: homeCommands.some(
      (cmd) =>
        (numberValue(cmd.command_type) === 4 ||
          numberValue(cmd.command_id) === 401) &&
        isEnabled(cmd),
    ),
    raceGrades: uafRaceGrades(chara, state.turn),
    ...(skillCounts ? { uaf_skillCounts: skillCounts } : {}),
    enabledTrainings: skip ? Array(5).fill(true) : enabledTrainings,
    lockedTrainingId:
      enabledTrainings.filter(Boolean).length === 1
        ? enabledTrainings.indexOf(true)
        : -1,
    lianghua_outgoingStage: state.friend_stage,
    lianghua_outgoingUsed: state.friend_outgoingUsed,
    uaf_trainingColor: commandIds.map(uafColor),
    uaf_trainingLevel: trainingLevel,
    uaf_winHistory: wins.flat(),
    uaf_xiangtanRemain: uaf.consultations,
    uaf_buffNum: uaf.buffs,
    uaf_buffActivated: [0, 5, 10].map((start) =>
      Math.floor(
        trainingLevel.slice(start, start + 5).reduce((a, b) => a + b, 0) / 50,
      ),
    ),
    uaf_rankGainIncreased: hasGains
      ? uaf.rankGainIncreased
      : currentTracker.uafRankBonusTurn === turn,
    ...(hasGains ? { uaf_trainLevelGain: levelGains } : {}),
    ...(hasValues
      ? {
          trainValue: trainValue.map((row) => row.slice(0, 6)),
          trainVitalChange: trainValue.map((row) => row[6]),
        }
      : {}),
    ...(commands.every((cmd) => cmd.failure_rate != null) ? { failRate } : {}),
  };
};

// An event snapshot is private to its story. It must never be published as
// the latest playable training board while the choice is still pending.
export const buildUafEventState = (decoded: unknown): PacketObject | null => {
  const data = normalizedSingleModeData(decoded);
  const chara = asObject(data?.chara_info);
  if (
    !data ||
    !chara ||
    numberValue(chara.scenario_id) !== 7 ||
    !asArray(data.unchecked_event_array).length
  )
    return null;
  return buildUafState(data, chara, syncTracker(data, chara), true);
};

export const buildMonteCarloState = (
  decoded: unknown,
): Record<string, unknown> | null => {
  const data = normalizedSingleModeData(decoded);
  const chara = asObject(data?.chara_info);
  if (!data || !chara) return null;

  const currentTracker = syncTracker(data, chara);
  const { scenarioId } = currentTracker;
  if (scenarioId === 7) return buildUafState(data, chara, currentTracker);
  updateLArcHistory(data, chara, currentTracker);
  if (
    asArray(data.unchecked_event_array).length > 0 ||
    data.race_start_info != null
  ) {
    return null;
  }

  if (scenarioId === 6 || arcDataSetFrom(data)) {
    return buildLArcState(data, chara, currentTracker);
  }

  const mecha =
    asObject(data.mecha_data_set) ?? asObject(data.mecha_data_set_load);
  if (!mecha) return null;

  const playingState = numberValue(chara.playing_state);
  let gameStage = 0;
  if (playingState === 1) gameStage = 1;
  else if (playingState === 26) gameStage = 2;
  if (gameStage === 0) return null;

  const overdriveInfo = asObject(mecha.overdrive_info);
  const mechaOverdriveEnabled =
    numberValue(overdriveInfo?.over_drive_state) > 0;
  if (
    gameStage === 1 &&
    numberValue(overdriveInfo?.is_overdrive_burst) > 0 &&
    !mechaOverdriveEnabled
  ) {
    return null;
  }

  const state = buildTrainingState(
    chara,
    asObject(data.home_info),
    currentTracker,
    gameStage,
  );
  if (!state) return null;
  const trainingLevels = readTrainingLevels(chara, scenarioId);
  const rivalInfo = asObject(mecha.rival_info);
  return {
    ...state,
    trainLevelCount: trainingLevels.map((level, index) =>
      level >= 5
        ? 16
        : (level - 1) * 4 + currentTracker.trainingLevelRemainders[index],
    ),
    mecha_rivalLv: [
      numberValue(rivalInfo?.speed),
      numberValue(rivalInfo?.stamina),
      numberValue(rivalInfo?.power),
      numberValue(rivalInfo?.guts),
      numberValue(rivalInfo?.wiz),
    ],
    mecha_overdrive_energy:
      numberValue(overdriveInfo?.remain_num) * 3 +
      numberValue(overdriveInfo?.energy_num),
    mecha_overdrive_enabled: mechaOverdriveEnabled,
    mecha_EN: resolveMechaEnergy(mecha),
    mecha_upgrade: buildMechaUpgrade(mecha),
    mecha_hasGear: resolveMechaGear(mecha),
    mecha_win_history: resolveMechaWinHistory(mecha),
  };
};

export const captureMonteCarloState = (
  decoded: unknown,
  mainWindow: BrowserWindow,
) => {
  const state = buildMonteCarloState(decoded);
  if (!state) {
    const data = normalizedSingleModeData(decoded);
    const shouldSuspend =
      asArray(data?.unchecked_event_array).length > 0 ||
      data?.race_start_info != null ||
      numberValue(asObject(data?.chara_info)?.scenario_id) === 7 ||
      data?.sport_data_set != null ||
      data?.sport_data_set_load != null;
    // Null pauses active/refinement work without replacing the monitor's
    // currently displayed turn snapshot.
    if (shouldSuspend && latestState != null) {
      latestState = null;
      if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('monte-carlo:state-captured', null);
      }
    }
    return null;
  }
  latestState = {
    sequence: (captureSequence += 1),
    capturedAt: Date.now(),
    scenarioId: numberValue(state.scenarioId),
    turn: numberValue(state.turn),
    gameStage: numberValue(state.gameStage),
    state,
  };
  if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('monte-carlo:state-captured', latestState);
  }
  return latestState;
};

export const captureMonteCarloPacket = (
  decoded: unknown,
  packetType: 'request' | 'response',
  mainWindow: BrowserWindow,
) => {
  if (packetType === 'request') {
    captureCommandRequest(decoded);
    return null;
  }
  return captureMonteCarloState(decoded, mainWindow);
};

export const getLatestMonteCarloState = () => latestState;
