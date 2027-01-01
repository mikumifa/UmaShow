import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useActivate } from 'react-activation';
import { RaceArchive, RaceHorseInfo, RaceRecord } from 'types/gameTypes';
import { deserializeFromBase64 } from 'umdb/RaceDataParser';
import { loadUMDB, UMDB } from 'renderer/utils/umdb';
import * as UMDatabaseUtils from 'umdb/UMDatabaseUtils';
import { RaceSimulateEventData_SimulateEventType } from 'umdb/race_data_pb';
import {
  getCharaActivatedSkillIds,
  getCharaSkillImpactSummary,
  type SkillImpactSummary,
} from 'umdb/RaceDataUtils';
import { CharaSkill, fromRaceHorseData } from 'umdb/TrainedCharaData';
import { isInterferenceSkill } from 'renderer/utils/skillConditionEvaluator';
import { statsHorseKey } from 'renderer/utils/racePositionAnalysis';
import RacePositionAnalysis from 'renderer/components/RacePositionAnalysis';
import SkillNameCell from 'renderer/components/RaceSkillName';
import RacePageLayout, {
  raceHeaderButtonClass,
} from 'renderer/components/RacePageLayout';

type HorseStatusItem = {
  label: string;
  value: string | number;
};

type HorseProperGroup = {
  label: string;
  items: HorseStatusItem[];
};

type ProcStatAccumulator = {
  key: string;
  label: string;
  totalCount: number;
  triggeredCount: number;
  winCount: number;
  winTriggeredCount: number;
};

type ProcStatRow = ProcStatAccumulator & {
  triggerRate: number;
  winTriggerRate: number;
  winRateLift?: number;
  informationGain?: number;
};

type SkillStatRow = ProcStatRow & {
  skillId: number;
};

type InterferenceSkillStatAccumulator = ProcStatAccumulator & {
  skillId: number;
  activationCount: number;
  affectedHorseCount: number;
};

type InterferenceSkillStatRow = ProcStatRow &
  InterferenceSkillStatAccumulator & {
    averageAffectedCount?: number;
  };

type HorseSummaryData = {
  key: string;
  name: string;
  trainerName: string;
  status: HorseStatusItem[];
  properGroups: HorseProperGroup[];
  finalHpTotal: number;
  finalHpCount: number;
  winFinalHpTotal: number;
  winFinalHpCount: number;
  appearances: number;
  winAppearances: number;
  procStats: ProcStatRow[];
  skillStats: SkillStatRow[];
  interferenceSkillStats: InterferenceSkillStatRow[];
  iconPath?: string;
};

type HorseEntry = {
  identityKey: string;
  typeKey: string;
  summary: HorseSummaryData;
  finalHp?: number;
  finishRank?: number;
  isWin: boolean;
  trainedSkills: CharaSkill[];
  activatedSkillIds: Set<number>;
  activatedEventTypes: Set<number>;
  skillImpacts: Map<number, SkillImpactSummary>;
};

type MutableHorseSummary = Omit<
  HorseSummaryData,
  'procStats' | 'skillStats'
> & {
  procStatMap: Map<string, ProcStatAccumulator>;
  skillStatMap: Map<number, ProcStatAccumulator & { skillId: number }>;
  interferenceSkillStatMap: Map<number, InterferenceSkillStatAccumulator>;
};

type StatRow = {
  key: string;
  label: string;
  horses: HorseSummaryData[];
  wins: number;
  top2: number;
  top3: number;
  total: number;
  winRate: number;
  top2Rate: number;
  top3Rate: number;
};

type StatConfig = {
  key: 'single' | 'double' | 'triple';
  title: string;
  size: number;
};

type ProcStatDefinition = {
  key: string;
  label: string;
  matches: (entry: HorseEntry) => boolean;
};

type ArchiveStatsBundle = {
  rowsBySize: Record<StatConfig['key'], StatRow[]>;
};

type StatsCachePayload = {
  archiveId: string;
  archiveUpdatedAt: number;
  cachedArchiveUpdatedAt: number;
  cacheUpdatedAt: number;
  version: number;
  data: ArchiveStatsBundle | null;
};

type SortDirection = 'asc' | 'desc';

type TableSort<Key extends string> = {
  key: Key;
  direction: SortDirection;
};

const statConfigs: StatConfig[] = [
  { key: 'single', title: '单马', size: 1 },
  { key: 'double', title: '双马组合', size: 2 },
  { key: 'triple', title: '三马组合', size: 3 },
];

const fallbackArchives: RaceArchive[] = [
  {
    id: 'default',
    name: '默认',
    createdAt: 0,
  },
];

const STATS_CACHE_VERSION = 7;

const horseEventDefinitions: ProcStatDefinition[] = [
  {
    key: 'compete-fight',
    label: '追比',
    matches: (entry) =>
      entry.activatedEventTypes.has(
        RaceSimulateEventData_SimulateEventType.COMPETE_FIGHT,
      ),
  },
  {
    key: 'final-hp-empty',
    label: '空耐',
    matches: (entry) => entry.finalHp === 0,
  },
];

const iconUrlCache = new Map<string, Promise<string | null>>();
const winRateLiftTooltip = '胜率提升 = P(胜利 | 发生) - P(胜利 | 未发生)';
const informationGainTooltip = '信息增益 = H(胜负) - H(胜负 | 事件是否发生)';

function emptyBundle(): ArchiveStatsBundle {
  return {
    rowsBySize: {
      single: [],
      double: [],
      triple: [],
    },
  };
}

function numberValue(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function horseField(horse: RaceHorseInfo, field: string): unknown {
  return horse[field];
}

function resolveFrameOrder(horse: RaceHorseInfo, fallbackIndex: number) {
  const frameOrder = numberValue(horseField(horse, 'frame_order'));
  if (frameOrder != null && frameOrder > 0) return frameOrder - 1;

  const rank = numberValue(horseField(horse, 'rank'));
  return rank != null && rank > 0 ? rank - 1 : fallbackIndex;
}

function getHorseFinishRankFromFields(
  horse: RaceHorseInfo,
): number | undefined {
  return (
    numberValue(horseField(horse, 'rank')) ??
    numberValue(horseField(horse, 'result_rank')) ??
    numberValue(horseField(horse, 'final_rank'))
  );
}

function getHorseLabel(horse: RaceHorseInfo) {
  const charaId = numberValue(horseField(horse, 'chara_id'));
  const cardId = numberValue(horseField(horse, 'card_id'));
  const charaName = charaId != null ? UMDB.charas[charaId]?.name : undefined;
  const cardName = cardId != null ? UMDB.cards[cardId]?.name : undefined;

  if (charaName && cardName) return `${charaName} / ${cardName}`;
  if (charaName) return charaName;
  if (cardName) return cardName;

  const singleModeCharaId = numberValue(
    horseField(horse, 'single_mode_chara_id'),
  );
  return `Unknown ${singleModeCharaId ?? cardId ?? charaId ?? '-'}`;
}

function shouldExcludeHorseFromStats(horse: RaceHorseInfo) {
  const charaId = numberValue(horseField(horse, 'chara_id'));
  const cardId = numberValue(horseField(horse, 'card_id'));
  const charaName = charaId != null ? UMDB.charas[charaId]?.name : undefined;
  const cardName = cardId != null ? UMDB.cards[cardId]?.name : undefined;
  return !charaName && !cardName;
}

function properRank(value: unknown) {
  const rank = numberValue(value);
  return rank == null ? '-' : (UMDatabaseUtils.charaProperLabels[rank] ?? '-');
}

function getHorseStatusItems(horse: RaceHorseInfo): HorseStatusItem[] {
  return [
    { label: '速', value: numberValue(horseField(horse, 'speed')) ?? '-' },
    { label: '耐', value: numberValue(horseField(horse, 'stamina')) ?? '-' },
    {
      label: '力',
      value:
        numberValue(horseField(horse, 'pow')) ??
        numberValue(horseField(horse, 'power')) ??
        '-',
    },
    { label: '根', value: numberValue(horseField(horse, 'guts')) ?? '-' },
    { label: '智', value: numberValue(horseField(horse, 'wiz')) ?? '-' },
  ];
}

function getHorseProperGroups(horse: RaceHorseInfo): HorseProperGroup[] {
  return [
    {
      label: '距',
      items: [
        {
          label: '短',
          value: properRank(horseField(horse, 'proper_distance_short')),
        },
        {
          label: '英',
          value: properRank(horseField(horse, 'proper_distance_mile')),
        },
        {
          label: '中',
          value: properRank(horseField(horse, 'proper_distance_middle')),
        },
        {
          label: '长',
          value: properRank(horseField(horse, 'proper_distance_long')),
        },
      ],
    },
    {
      label: '脚',
      items: [
        {
          label: '逃',
          value: properRank(horseField(horse, 'proper_running_style_nige')),
        },
        {
          label: '先',
          value: properRank(horseField(horse, 'proper_running_style_senko')),
        },
        {
          label: '差',
          value: properRank(horseField(horse, 'proper_running_style_sashi')),
        },
        {
          label: '追',
          value: properRank(horseField(horse, 'proper_running_style_oikomi')),
        },
      ],
    },
    {
      label: '场',
      items: [
        {
          label: '草',
          value: properRank(horseField(horse, 'proper_ground_turf')),
        },
        {
          label: '泥',
          value: properRank(horseField(horse, 'proper_ground_dirt')),
        },
      ],
    },
  ];
}

function getHorseIconPath(charaId?: number, raceDressId?: number) {
  if (charaId == null || raceDressId == null) return undefined;
  return `trained_chr_icon/${charaId}_${raceDressId}.png`;
}

function getSkillDisplayLabel(skillId: number) {
  return UMDB.skillName(skillId);
}
function getHorseSummary(
  horse: RaceHorseInfo,
  identityKey: string,
  charaId?: number,
  raceDressId?: number,
): HorseSummaryData {
  return {
    key: identityKey,
    name: getHorseLabel(horse),
    trainerName: String(
      horseField(horse, 'owner_trainer_name') ||
        horseField(horse, 'trainer_name'),
    ),
    status: getHorseStatusItems(horse),
    properGroups: getHorseProperGroups(horse),
    finalHpTotal: 0,
    finalHpCount: 0,
    winFinalHpTotal: 0,
    winFinalHpCount: 0,
    appearances: 0,
    winAppearances: 0,
    procStats: [],
    skillStats: [],
    interferenceSkillStats: [],
    iconPath: getHorseIconPath(charaId, raceDressId),
  };
}

function createMutableHorseSummary(
  summary: HorseSummaryData,
): MutableHorseSummary {
  return {
    ...summary,
    procStatMap: new Map(),
    skillStatMap: new Map(),
    interferenceSkillStatMap: new Map(),
  };
}

function createProcStatAccumulator(
  key: string,
  label: string,
): ProcStatAccumulator {
  return {
    key,
    label,
    totalCount: 0,
    triggeredCount: 0,
    winCount: 0,
    winTriggeredCount: 0,
  };
}

function bumpProcStat(
  stat: ProcStatAccumulator,
  triggered: boolean,
  isWin: boolean,
) {
  stat.totalCount += 1;
  if (triggered) stat.triggeredCount += 1;
  if (isWin) {
    stat.winCount += 1;
    if (triggered) stat.winTriggeredCount += 1;
  }
}

function bumpInterferenceSkillStats(
  summary: MutableHorseSummary,
  entry: HorseEntry,
  isWin: boolean,
) {
  entry.trainedSkills.forEach((skill) => {
    const skillId = Number(skill.skillId);
    const impact = entry.skillImpacts.get(skillId);
    if (
      !isInterferenceSkill(skillId) &&
      (impact?.affectedHorseCount ?? 0) === 0
    ) {
      return;
    }

    const stat = summary.interferenceSkillStatMap.get(skillId) ?? {
      ...createProcStatAccumulator(
        `interference-skill-${skillId}`,
        getSkillDisplayLabel(skillId),
      ),
      skillId,
      activationCount: 0,
      affectedHorseCount: 0,
    };
    bumpProcStat(stat, entry.activatedSkillIds.has(skillId), isWin);
    stat.activationCount += impact?.activationCount ?? 0;
    stat.affectedHorseCount += impact?.affectedHorseCount ?? 0;
    summary.interferenceSkillStatMap.set(skillId, stat);
  });
}

function binaryEntropy(probability: number) {
  if (probability <= 0 || probability >= 1) return 0;
  return (
    -probability * Math.log2(probability) -
    (1 - probability) * Math.log2(1 - probability)
  );
}

function finalizeProcStat<T extends ProcStatAccumulator>(
  stat: T,
): T & ProcStatRow {
  const nonTriggeredCount = stat.totalCount - stat.triggeredCount;
  const nonTriggeredWinCount = stat.winCount - stat.winTriggeredCount;
  const triggeredWinRate =
    stat.triggeredCount > 0
      ? stat.winTriggeredCount / stat.triggeredCount
      : undefined;
  const nonTriggeredWinRate =
    nonTriggeredCount > 0
      ? nonTriggeredWinCount / nonTriggeredCount
      : undefined;
  const totalWinRate =
    stat.totalCount > 0 ? stat.winCount / stat.totalCount : undefined;
  const totalEntropy =
    totalWinRate != null ? binaryEntropy(totalWinRate) : undefined;
  const triggeredEntropy =
    triggeredWinRate != null ? binaryEntropy(triggeredWinRate) : undefined;
  const nonTriggeredEntropy =
    nonTriggeredWinRate != null
      ? binaryEntropy(nonTriggeredWinRate)
      : undefined;
  const conditionalEntropy =
    totalEntropy != null
      ? (stat.triggeredCount / Math.max(stat.totalCount, 1)) *
          (triggeredEntropy ?? 0) +
        (nonTriggeredCount / Math.max(stat.totalCount, 1)) *
          (nonTriggeredEntropy ?? 0)
      : undefined;

  return {
    ...stat,
    triggerRate:
      stat.totalCount > 0 ? stat.triggeredCount / stat.totalCount : 0,
    winTriggerRate:
      stat.winCount > 0 ? stat.winTriggeredCount / stat.winCount : 0,
    winRateLift:
      triggeredWinRate != null && nonTriggeredWinRate != null
        ? triggeredWinRate - nonTriggeredWinRate
        : undefined,
    informationGain:
      totalEntropy != null && conditionalEntropy != null
        ? totalEntropy - conditionalEntropy
        : undefined,
  };
}

function getHorseEntries(item: RaceRecord): HorseEntry[] {
  if (!Array.isArray(item.horses) || item.horses.length === 0) return [];

  let finishOrderByFrame = new Map<number, number>();
  let finalHpByFrame = new Map<number, number>();
  let activatedSkillIdsByFrame = new Map<number, Set<number>>();
  let activatedEventTypesByFrame = new Map<number, Set<number>>();
  let skillImpactsByFrame = new Map<number, Map<number, SkillImpactSummary>>();

  if (item.scenario) {
    try {
      const raceData = deserializeFromBase64(item.scenario.trim());
      finishOrderByFrame = new Map(
        raceData.horseResult.map((result, frameOrder) => [
          frameOrder,
          result.finishOrder ?? -1,
        ]),
      );
      const lastFrame = raceData.frame[raceData.frame.length - 1];
      finalHpByFrame = new Map(
        (lastFrame?.horseFrame ?? []).map((horseFrame, frameOrder) => [
          frameOrder,
          horseFrame.hp ?? 0,
        ]),
      );
      activatedSkillIdsByFrame = new Map(
        raceData.horseResult.map((_, frameOrder) => [
          frameOrder,
          getCharaActivatedSkillIds(raceData, frameOrder),
        ]),
      );
      activatedEventTypesByFrame = new Map(
        raceData.horseResult.map((_, frameOrder) => [
          frameOrder,
          new Set(
            raceData.event
              .map((eventWrapper) => eventWrapper.event)
              .filter(
                (event): event is NonNullable<typeof event> =>
                  !!event && event.param[0] === frameOrder,
              )
              .map((event) => event.type ?? -1),
          ),
        ]),
      );
      skillImpactsByFrame = new Map(
        raceData.horseResult.map((_, frameOrder) => [
          frameOrder,
          getCharaSkillImpactSummary(raceData, frameOrder),
        ]),
      );
    } catch {
      finishOrderByFrame = new Map<number, number>();
      finalHpByFrame = new Map<number, number>();
      activatedSkillIdsByFrame = new Map<number, Set<number>>();
      activatedEventTypesByFrame = new Map<number, Set<number>>();
      skillImpactsByFrame = new Map<number, Map<number, SkillImpactSummary>>();
    }
  }

  return item.horses.flatMap((horse, index) => {
    if (shouldExcludeHorseFromStats(horse)) return [];

    const identityKey = statsHorseKey(horse);
    const trainedCharaId = numberValue(horseField(horse, 'trained_chara_id'));
    const charaId = numberValue(horseField(horse, 'chara_id'));
    const cardId = numberValue(horseField(horse, 'card_id')) ?? trainedCharaId;
    const raceDressId = numberValue(horseField(horse, 'race_dress_id'));

    if (!identityKey || trainedCharaId == null) return [];

    const frameOrder = resolveFrameOrder(horse, index);
    const finishOrder = finishOrderByFrame.get(frameOrder);
    const finishRank =
      finishOrder != null
        ? finishOrder + 1
        : getHorseFinishRankFromFields(horse);
    const finalHp = finalHpByFrame.get(frameOrder);
    const trainedCharaData = fromRaceHorseData(horse, UMDB.skills);

    return [
      {
        identityKey,
        typeKey: `${charaId ?? 'unknown'}|${cardId ?? trainedCharaId}`,
        summary: getHorseSummary(horse, identityKey, charaId, raceDressId),
        finalHp,
        finishRank,
        isWin: finishRank === 1 || getHorseFinishRankFromFields(horse) === 1,
        trainedSkills: trainedCharaData.skills,
        activatedSkillIds:
          activatedSkillIdsByFrame.get(frameOrder) ?? new Set<number>(),
        activatedEventTypes:
          activatedEventTypesByFrame.get(frameOrder) ?? new Set<number>(),
        skillImpacts:
          skillImpactsByFrame.get(frameOrder) ??
          new Map<number, SkillImpactSummary>(),
      },
    ];
  });
}

function combineEntries(entries: HorseEntry[], size: number) {
  const results: HorseEntry[][] = [];

  const walk = (start: number, selected: HorseEntry[]) => {
    if (selected.length === size) {
      results.push(selected);
      return;
    }

    for (let i = start; i < entries.length; i += 1) {
      walk(i + 1, [...selected, entries[i]]);
    }
  };

  walk(0, []);
  return results;
}

function hasDistinctHorseTypes(entries: HorseEntry[]) {
  return new Set(entries.map((entry) => entry.typeKey)).size === entries.length;
}

function rowLabel(entries: HorseEntry[]) {
  return entries.map((entry) => entry.summary.name).join(' + ');
}

function finalizeHorseSummary(horse: MutableHorseSummary): HorseSummaryData {
  return {
    key: horse.key,
    name: horse.name,
    trainerName: horse.trainerName,
    status: horse.status,
    properGroups: horse.properGroups,
    finalHpTotal: horse.finalHpTotal,
    finalHpCount: horse.finalHpCount,
    winFinalHpTotal: horse.winFinalHpTotal,
    winFinalHpCount: horse.winFinalHpCount,
    appearances: horse.appearances,
    winAppearances: horse.winAppearances,
    procStats: [...horse.procStatMap.values()]
      .map((stat) => finalizeProcStat(stat))
      .sort(
        (a, b) =>
          b.triggerRate - a.triggerRate ||
          b.totalCount - a.totalCount ||
          a.label.localeCompare(b.label),
      ),
    skillStats: [...horse.skillStatMap.values()]
      .map((stat) => finalizeProcStat(stat))
      .sort(
        (a, b) =>
          b.triggerRate - a.triggerRate ||
          b.totalCount - a.totalCount ||
          a.label.localeCompare(b.label),
      ),
    interferenceSkillStats: [...horse.interferenceSkillStatMap.values()]
      .map((stat) => ({
        ...finalizeProcStat(stat),
        averageAffectedCount:
          stat.activationCount > 0
            ? stat.affectedHorseCount / stat.activationCount
            : undefined,
      }))
      .sort(
        (a, b) =>
          b.triggerRate - a.triggerRate ||
          (b.averageAffectedCount ?? 0) - (a.averageAffectedCount ?? 0) ||
          a.label.localeCompare(b.label),
      ),
    iconPath: horse.iconPath,
  };
}

function buildStatsForSize(items: RaceRecord[], size: number) {
  const stats = new Map<
    string,
    Pick<StatRow, 'key' | 'label' | 'wins' | 'top2' | 'top3' | 'total'> & {
      horses: MutableHorseSummary[];
    }
  >();

  items.forEach((item) => {
    const entries = getHorseEntries(item);
    const combinations = combineEntries(entries, size).filter(
      hasDistinctHorseTypes,
    );

    combinations.forEach((combination) => {
      const sorted = [...combination].sort((a, b) =>
        a.identityKey.localeCompare(b.identityKey),
      );
      const key = sorted.map((entry) => entry.identityKey).join(' + ');
      const isWin = sorted.some((entry) => entry.isWin);
      const row = stats.get(key) ?? {
        key,
        label: rowLabel(sorted),
        horses: sorted.map((entry) => createMutableHorseSummary(entry.summary)),
        wins: 0,
        top2: 0,
        top3: 0,
        total: 0,
      };

      const hasTop2 = sorted.some(
        (entry) => (entry.finishRank ?? Number.POSITIVE_INFINITY) <= 2,
      );
      const hasTop3 = sorted.some(
        (entry) => (entry.finishRank ?? Number.POSITIVE_INFINITY) <= 3,
      );
      row.total += 1;
      if (isWin) row.wins += 1;
      if (hasTop2) row.top2 += 1;
      if (hasTop3) row.top3 += 1;

      sorted.forEach((entry, index) => {
        const horse = row.horses[index];
        horse.appearances += 1;
        if (isWin) {
          horse.winAppearances += 1;
        }

        horseEventDefinitions.forEach((definition) => {
          const stat =
            horse.procStatMap.get(definition.key) ??
            createProcStatAccumulator(definition.key, definition.label);
          bumpProcStat(stat, definition.matches(entry), isWin);
          horse.procStatMap.set(definition.key, stat);
        });

        entry.trainedSkills.forEach((skill) => {
          const skillId = Number(skill.skillId);
          const stat = horse.skillStatMap.get(skillId) ?? {
            ...createProcStatAccumulator(
              `skill-${skillId}`,
              getSkillDisplayLabel(skillId),
            ),
            skillId,
          };
          bumpProcStat(stat, entry.activatedSkillIds.has(skillId), isWin);
          horse.skillStatMap.set(skillId, stat);
        });
        bumpInterferenceSkillStats(horse, entry, isWin);

        if (entry.finalHp != null) {
          horse.finalHpTotal += entry.finalHp;
          horse.finalHpCount += 1;
          if (isWin) {
            horse.winFinalHpTotal += entry.finalHp;
            horse.winFinalHpCount += 1;
          }
        }
      });

      stats.set(key, row);
    });
  });

  return [...stats.values()]
    .map((row) => ({
      ...row,
      horses: row.horses.map((horse) => finalizeHorseSummary(horse)),
      winRate: row.total > 0 ? row.wins / row.total : 0,
      top2Rate: row.total > 0 ? row.top2 / row.total : 0,
      top3Rate: row.total > 0 ? row.top3 / row.total : 0,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.total - a.total);
}

function buildArchiveStatsBundle(items: RaceRecord[]): ArchiveStatsBundle {
  return {
    rowsBySize: {
      single: buildStatsForSize(items, 1),
      double: buildStatsForSize(items, 2),
      triple: buildStatsForSize(items, 3),
    },
  };
}

function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function signedPercent(value: number | undefined) {
  if (value == null) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${(value * 100).toFixed(1)}%`;
}

function formatBits(value: number | undefined) {
  if (value == null) return '-';
  return value.toFixed(4);
}

function toRateText(numerator: number, denominator: number) {
  if (denominator <= 0) return '-';
  return `${numerator}/${denominator} = ${percent(numerator / denominator)}`;
}

function winRateLiftDetail(
  stat: Pick<
    ProcStatRow,
    | 'triggeredCount'
    | 'winTriggeredCount'
    | 'totalCount'
    | 'winCount'
    | 'winRateLift'
  >,
) {
  const nonTriggeredCount = stat.totalCount - stat.triggeredCount;
  const nonTriggeredWinCount = stat.winCount - stat.winTriggeredCount;

  return [
    winRateLiftTooltip,
    `P(胜利 | 发生) = ${toRateText(stat.winTriggeredCount, stat.triggeredCount)}`,
    `P(胜利 | 未发生) = ${toRateText(nonTriggeredWinCount, nonTriggeredCount)}`,
    `胜率提升 = ${signedPercent(stat.winRateLift)}`,
  ].join('\n');
}

function entropyText(value: number | undefined) {
  if (value == null) return '-';
  return value.toFixed(4);
}

function informationGainDetail(
  stat: Pick<
    ProcStatRow,
    | 'triggeredCount'
    | 'winTriggeredCount'
    | 'totalCount'
    | 'winCount'
    | 'informationGain'
  >,
) {
  const nonTriggeredCount = stat.totalCount - stat.triggeredCount;
  const nonTriggeredWinCount = stat.winCount - stat.winTriggeredCount;
  const totalWinRate =
    stat.totalCount > 0 ? stat.winCount / stat.totalCount : undefined;
  const triggeredWinRate =
    stat.triggeredCount > 0
      ? stat.winTriggeredCount / stat.triggeredCount
      : undefined;
  const nonTriggeredWinRate =
    nonTriggeredCount > 0
      ? nonTriggeredWinCount / nonTriggeredCount
      : undefined;
  const totalEntropy =
    totalWinRate != null ? binaryEntropy(totalWinRate) : undefined;
  const triggeredEntropy =
    triggeredWinRate != null ? binaryEntropy(triggeredWinRate) : undefined;
  const nonTriggeredEntropy =
    nonTriggeredWinRate != null
      ? binaryEntropy(nonTriggeredWinRate)
      : undefined;
  const conditionalEntropy =
    totalEntropy != null
      ? (stat.triggeredCount / Math.max(stat.totalCount, 1)) *
          (triggeredEntropy ?? 0) +
        (nonTriggeredCount / Math.max(stat.totalCount, 1)) *
          (nonTriggeredEntropy ?? 0)
      : undefined;

  return [
    informationGainTooltip,
    `H(胜负) = H(${toRateText(stat.winCount, stat.totalCount)}) = ${entropyText(totalEntropy)}`,
    `H(胜负 | 发生) = H(${toRateText(stat.winTriggeredCount, stat.triggeredCount)}) = ${entropyText(triggeredEntropy)}`,
    `H(胜负 | 未发生) = H(${toRateText(nonTriggeredWinCount, nonTriggeredCount)}) = ${entropyText(nonTriggeredEntropy)}`,
    `H(胜负 | 事件) = (${stat.triggeredCount}/${stat.totalCount}) * ${entropyText(triggeredEntropy)} + (${nonTriggeredCount}/${stat.totalCount}) * ${entropyText(nonTriggeredEntropy)} = ${entropyText(conditionalEntropy)}`,
    `信息增益 = ${entropyText(totalEntropy)} - ${entropyText(conditionalEntropy)} = ${formatBits(stat.informationGain)}`,
  ].join('\n');
}

function liftTone(value: number | undefined) {
  if (value == null || value === 0) return 'text-slate-500';
  return value > 0
    ? 'rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700'
    : 'rounded-md bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700';
}

function WinRateLiftValue({
  value,
  detail,
  className = '',
  withPrefix = false,
}: {
  value: number | undefined;
  detail?: string;
  className?: string;
  withPrefix?: boolean;
}) {
  return (
    <span
      className={`${liftTone(value)} ${className}`.trim()}
      title={detail ?? winRateLiftTooltip}
    >
      {withPrefix ? `提升 ${signedPercent(value)}` : signedPercent(value)}
    </span>
  );
}

function InformationGainValue({
  value,
  detail,
  className = '',
}: {
  value: number | undefined;
  detail?: string;
  className?: string;
}) {
  return (
    <span className={className} title={detail ?? informationGainTooltip}>
      {formatBits(value)}
    </span>
  );
}

function average(total: number, count: number) {
  return count > 0 ? total / count : undefined;
}

function hpText(value: number | undefined) {
  return value == null ? '-' : Math.round(value).toString();
}

function ratioText(numerator: number, denominator: number) {
  return `${numerator}/${denominator}`;
}

function valueTone(value: string | number) {
  if (typeof value === 'number') return 'text-blue-700';

  return (
    {
      S: 'text-yellow-700',
      A: 'text-orange-600',
      B: 'text-amber-600',
      C: 'text-lime-700',
      D: 'text-emerald-700',
      E: 'text-cyan-700',
      F: 'text-sky-700',
      G: 'text-gray-500',
    }[value] ?? 'text-gray-700'
  );
}

function valueBadgeTone(value: string | number) {
  return value === 'S'
    ? 'bg-yellow-300 text-yellow-900 ring-1 ring-yellow-500'
    : '';
}

function getIconUrl(path: string) {
  const cached = iconUrlCache.get(path);
  if (cached) return cached;

  const promise = window.electron.utils.getFile(path) as Promise<string | null>;
  iconUrlCache.set(path, promise);
  return promise;
}

function compareValues(
  a: string | number | undefined,
  b: string | number | undefined,
  direction: SortDirection,
) {
  const modifier = direction === 'asc' ? 1 : -1;
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * modifier;
  }
  return String(a).localeCompare(String(b)) * modifier;
}

function sortRows(
  rows: StatRow[],
  sort: TableSort<
    'label' | 'winRate' | 'top2Rate' | 'top3Rate' | 'wins' | 'total'
  >,
) {
  return [...rows].sort((a, b) => {
    const value =
      sort.key === 'label'
        ? compareValues(a.label, b.label, sort.direction)
        : compareValues(a[sort.key], b[sort.key], sort.direction);
    if (value !== 0) return value;
    return compareValues(a.label, b.label, 'asc');
  });
}

function sortProcStats(
  rows: ProcStatRow[],
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'winRateLift'
    | 'informationGain'
  >,
) {
  return [...rows].sort((a, b) => {
    const value =
      sort.key === 'label'
        ? compareValues(a.label, b.label, sort.direction)
        : compareValues(a[sort.key], b[sort.key], sort.direction);
    if (value !== 0) return value;
    return compareValues(a.label, b.label, 'asc');
  });
}

function sortSkillStats(
  rows: SkillStatRow[],
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'winRateLift'
    | 'informationGain'
  >,
) {
  return [...rows].sort((a, b) => {
    const value =
      sort.key === 'label'
        ? compareValues(a.label, b.label, sort.direction)
        : compareValues(a[sort.key], b[sort.key], sort.direction);
    if (value !== 0) return value;
    return compareValues(a.label, b.label, 'asc');
  });
}

function sortInterferenceSkillStats(
  rows: InterferenceSkillStatRow[],
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'averageAffectedCount'
    | 'winRateLift'
    | 'informationGain'
  >,
) {
  return [...rows].sort((a, b) => {
    const value =
      sort.key === 'label'
        ? compareValues(a.label, b.label, sort.direction)
        : compareValues(a[sort.key], b[sort.key], sort.direction);
    if (value !== 0) return value;
    return compareValues(a.label, b.label, 'asc');
  });
}

function SortHeader({
  label,
  active,
  onClick,
  align = 'left',
  title,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  align?: 'left' | 'right';
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1 ${
        align === 'right' ? 'justify-end w-full' : ''
      }`}
    >
      <span>{label}</span>
      <ArrowUpDown
        size={13}
        className={active ? 'text-blue-600' : 'text-gray-400'}
      />
    </button>
  );
}

function HorseIcon({
  path,
  name,
  compact = false,
}: {
  path?: string;
  name: string;
  compact?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    if (!path) {
      setUrl(null);
      return () => {
        mounted = false;
      };
    }

    getIconUrl(path)
      .then((value) => {
        if (mounted) setUrl(value);
        return undefined;
      })
      .catch(() => {
        if (mounted) setUrl(null);
      });

    return () => {
      mounted = false;
    };
  }, [path]);

  const size = compact ? 'h-9 w-9' : 'h-14 w-14';
  if (!url) {
    return (
      <span
        className={`${size} flex shrink-0 items-center justify-center text-xs font-medium text-slate-500`}
      >
        {compact ? name.slice(0, 2) : ''}
      </span>
    );
  }

  return (
    <img src={url} alt={name} className={`${size} shrink-0 object-contain`} />
  );
}

function StatPill({ item }: { item: HorseStatusItem }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/90 px-1.5 py-0.5">
      <span className="text-slate-500">{item.label}</span>
      <span
        className={`rounded px-1 font-mono font-semibold ${valueTone(
          item.value,
        )} ${valueBadgeTone(item.value)}`}
      >
        {item.value}
      </span>
    </span>
  );
}

function HorseSummary({
  horse,
  groupSize,
  onClick,
}: {
  horse: HorseSummaryData;
  groupSize: number;
  onClick: () => void;
}) {
  let widthClass = 'min-w-[260px] max-w-[360px]';
  if (groupSize === 1) {
    widthClass = 'min-w-[260px] sm:min-w-[420px] max-w-[780px] flex-1';
  } else if (groupSize === 2) {
    widthClass = 'min-w-[260px] sm:min-w-[340px] max-w-[500px] flex-1';
  } else if (groupSize === 3) {
    widthClass = 'w-[280px] min-w-[280px] max-w-[290px] shrink-0';
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${widthClass} rounded-xl border border-slate-200/85 bg-white p-2.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/25`}
    >
      <div className="flex items-center gap-2.5">
        <HorseIcon path={horse.iconPath} name={horse.name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div
              className="truncate text-data font-semibold text-slate-900"
              title={horse.name}
            >
              {horse.name}
            </div>
            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-caption font-medium tabular-nums text-slate-600">
              {horse.winAppearances}/{horse.appearances} 胜
            </span>
          </div>
          <div className="truncate text-caption text-slate-500">
            {horse.trainerName || '-'}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1 text-xs">
            {horse.status.map((item) => (
              <StatPill key={item.label} item={item} />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5 text-xs">
        {horse.properGroups.map((group) => (
          <div key={group.label} className="flex items-center gap-1.5">
            <span className="w-4 text-slate-400">{group.label}</span>
            <div className="flex flex-wrap gap-1">
              {group.items.map((item) => (
                <StatPill key={`${group.label}-${item.label}`} item={item} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </button>
  );
}

function StatTable({
  rows,
  sort,
  onSort,
  onHorseClick,
  showTopRates,
}: {
  rows: StatRow[];
  sort: TableSort<
    'label' | 'winRate' | 'top2Rate' | 'top3Rate' | 'wins' | 'total'
  >;
  onSort: (
    key: 'label' | 'winRate' | 'top2Rate' | 'top3Rate' | 'wins' | 'total',
  ) => void;
  onHorseClick: (horse: HorseSummaryData) => void;
  showTopRates: boolean;
}) {
  const emptyColSpan = showTopRates ? 6 : 4;

  return (
    <div className="uma-task-card min-h-0 flex-1 overflow-hidden">
      <div className="h-full overflow-auto overscroll-contain">
        <table className="min-w-full text-label tabular-nums">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-caption text-slate-500">
            <tr>
              <th className="px-3.5 py-2.5 text-left font-medium">
                <SortHeader
                  label="对象"
                  active={sort.key === 'label'}
                  onClick={() => onSort('label')}
                />
              </th>
              <th className="px-3 py-2.5 text-right font-medium">
                <SortHeader
                  label="胜率"
                  active={sort.key === 'winRate'}
                  onClick={() => onSort('winRate')}
                  align="right"
                />
              </th>
              {showTopRates && (
                <>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <SortHeader
                      label="前2率"
                      active={sort.key === 'top2Rate'}
                      onClick={() => onSort('top2Rate')}
                      align="right"
                    />
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    <SortHeader
                      label="前3率"
                      active={sort.key === 'top3Rate'}
                      onClick={() => onSort('top3Rate')}
                      align="right"
                    />
                  </th>
                </>
              )}
              <th className="px-3 py-2.5 text-right font-medium">
                <SortHeader
                  label="胜场"
                  active={sort.key === 'wins'}
                  onClick={() => onSort('wins')}
                  align="right"
                />
              </th>
              <th className="px-3.5 py-2.5 text-right font-medium">
                <SortHeader
                  label="场次"
                  active={sort.key === 'total'}
                  onClick={() => onSort('total')}
                  align="right"
                />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.key} className="align-top hover:bg-slate-50/75">
                <td className="px-3.5 py-3 text-slate-700">
                  <div
                    className={`flex gap-2 ${
                      row.horses.length >= 3
                        ? 'min-w-fit flex-nowrap'
                        : 'flex-wrap'
                    }`}
                    title={row.label}
                  >
                    {row.horses.map((horse) => (
                      <HorseSummary
                        key={horse.key}
                        horse={horse}
                        groupSize={row.horses.length}
                        onClick={() => onHorseClick(horse)}
                      />
                    ))}
                  </div>
                </td>
                <td className="px-3 py-3 text-right">
                  <div className="font-mono text-data font-bold text-emerald-800">
                    {percent(row.winRate)}
                  </div>
                  <div className="ml-auto mt-1.5 h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{
                        width: `${Math.min(100, Math.round(row.winRate * 100))}%`,
                      }}
                    />
                  </div>
                </td>
                {showTopRates && (
                  <>
                    <td className="px-3 py-3 text-right font-mono text-indigo-700">
                      <div>{percent(row.top2Rate)}</div>
                      <div className="text-caption text-slate-400">
                        {row.top2} 场
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-violet-700">
                      <div>{percent(row.top3Rate)}</div>
                      <div className="text-caption text-slate-400">
                        {row.top3} 场
                      </div>
                    </td>
                  </>
                )}
                <td className="px-3 py-3 text-right font-mono font-semibold text-emerald-700">
                  {row.wins}
                </td>
                <td className="px-3.5 py-3 text-right font-mono text-slate-600">
                  {row.total}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  className="px-3 py-12 text-center text-slate-400"
                  colSpan={emptyColSpan}
                >
                  暂无可统计数据
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProcStatsTable({
  rows,
  sort,
  onSort,
}: {
  rows: ProcStatRow[];
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'winRateLift'
    | 'informationGain'
  >;
  onSort: (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain',
  ) => void;
}) {
  const sortedRows = useMemo(() => sortProcStats(rows, sort), [rows, sort]);

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">
              <SortHeader
                label="事件"
                active={sort.key === 'label'}
                onClick={() => onSort('label')}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="全部场次"
                active={sort.key === 'triggerRate'}
                onClick={() => onSort('triggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜利场次"
                active={sort.key === 'winTriggerRate'}
                onClick={() => onSort('winTriggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="信息增益"
                active={sort.key === 'informationGain'}
                onClick={() => onSort('informationGain')}
                align="right"
                title={informationGainTooltip}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜率提升"
                active={sort.key === 'winRateLift'}
                onClick={() => onSort('winRateLift')}
                align="right"
                title={winRateLiftTooltip}
              />
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {sortedRows.map((row) => (
            <tr key={row.key}>
              <td className="px-3 py-2 text-gray-800">{row.label}</td>
              <td className="px-3 py-2 text-right font-mono text-amber-700">
                {percent(row.triggerRate)} (
                {ratioText(row.triggeredCount, row.totalCount)})
              </td>
              <td className="px-3 py-2 text-right font-mono text-rose-700">
                {percent(row.winTriggerRate)} (
                {ratioText(row.winTriggeredCount, row.winCount)})
              </td>
              <td className="px-3 py-2 text-right font-mono text-cyan-700">
                <InformationGainValue
                  value={row.informationGain}
                  detail={informationGainDetail(row)}
                />
              </td>
              <td className="px-3 py-2 text-right font-mono">
                <WinRateLiftValue
                  value={row.winRateLift}
                  detail={winRateLiftDetail(row)}
                />
              </td>
            </tr>
          ))}
          {sortedRows.length === 0 && (
            <tr>
              <td className="px-3 py-8 text-center text-gray-400" colSpan={5}>
                暂无事件统计
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function SkillStatsTable({
  rows,
  sort,
  onSort,
}: {
  rows: SkillStatRow[];
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'winRateLift'
    | 'informationGain'
  >;
  onSort: (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain',
  ) => void;
}) {
  const sortedRows = useMemo(() => sortSkillStats(rows, sort), [rows, sort]);

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">
              <SortHeader
                label="技能"
                active={sort.key === 'label'}
                onClick={() => onSort('label')}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="全部场次"
                active={sort.key === 'triggerRate'}
                onClick={() => onSort('triggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜利场次"
                active={sort.key === 'winTriggerRate'}
                onClick={() => onSort('winTriggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="信息增益"
                active={sort.key === 'informationGain'}
                onClick={() => onSort('informationGain')}
                align="right"
                title={informationGainTooltip}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜率提升"
                active={sort.key === 'winRateLift'}
                onClick={() => onSort('winRateLift')}
                align="right"
                title={winRateLiftTooltip}
              />
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {sortedRows.map((row) => (
            <tr key={row.skillId}>
              <td className="px-3 py-2 text-gray-800">
                <SkillNameCell skillId={row.skillId} label={row.label} />
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-amber-700">
                {percent(row.triggerRate)} (
                {ratioText(row.triggeredCount, row.totalCount)})
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-rose-700">
                {percent(row.winTriggerRate)} (
                {ratioText(row.winTriggeredCount, row.winCount)})
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-cyan-700">
                <InformationGainValue
                  value={row.informationGain}
                  detail={informationGainDetail(row)}
                />
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums">
                <WinRateLiftValue
                  value={row.winRateLift}
                  detail={winRateLiftDetail(row)}
                />
              </td>
            </tr>
          ))}
          {sortedRows.length === 0 && (
            <tr>
              <td className="px-3 py-8 text-center text-gray-400" colSpan={5}>
                暂无技能统计
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function InterferenceSkillStatsTable({
  rows,
  sort,
  onSort,
}: {
  rows: InterferenceSkillStatRow[];
  sort: TableSort<
    | 'label'
    | 'triggerRate'
    | 'winTriggerRate'
    | 'averageAffectedCount'
    | 'winRateLift'
    | 'informationGain'
  >;
  onSort: (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'averageAffectedCount'
      | 'winRateLift'
      | 'informationGain',
  ) => void;
}) {
  const sortedRows = useMemo(
    () => sortInterferenceSkillStats(rows, sort),
    [rows, sort],
  );

  return (
    <div className="overflow-x-auto rounded-lg border border-rose-200">
      <table className="min-w-full text-sm">
        <thead className="bg-rose-50 text-xs text-rose-900">
          <tr>
            <th className="px-3 py-2 text-left font-medium">
              <SortHeader
                label="闸技能"
                active={sort.key === 'label'}
                onClick={() => onSort('label')}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="全部场次"
                active={sort.key === 'triggerRate'}
                onClick={() => onSort('triggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜利场次"
                active={sort.key === 'winTriggerRate'}
                onClick={() => onSort('winTriggerRate')}
                align="right"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="平均影响马娘"
                active={sort.key === 'averageAffectedCount'}
                onClick={() => onSort('averageAffectedCount')}
                align="right"
                title="实际命中的马娘总数 ÷ 技能发动次数"
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="信息增益"
                active={sort.key === 'informationGain'}
                onClick={() => onSort('informationGain')}
                align="right"
                title={informationGainTooltip}
              />
            </th>
            <th className="px-3 py-2 text-right font-medium">
              <SortHeader
                label="胜率提升"
                active={sort.key === 'winRateLift'}
                onClick={() => onSort('winRateLift')}
                align="right"
                title={winRateLiftTooltip}
              />
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rose-100 bg-white">
          {sortedRows.map((row) => (
            <tr key={row.skillId}>
              <td className="px-3 py-2 text-gray-800">
                <SkillNameCell skillId={row.skillId} label={row.label} />
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-amber-700">
                {percent(row.triggerRate)} (
                {ratioText(row.triggeredCount, row.totalCount)})
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-rose-700">
                {percent(row.winTriggerRate)} (
                {ratioText(row.winTriggeredCount, row.winCount)})
              </td>
              <td
                className="px-3 py-2 text-right font-mono text-fuchsia-700"
                title={`${row.affectedHorseCount} 次命中 / ${row.activationCount} 次发动`}
              >
                {row.averageAffectedCount == null
                  ? '-'
                  : row.averageAffectedCount.toFixed(2)}
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums text-cyan-700">
                <InformationGainValue
                  value={row.informationGain}
                  detail={informationGainDetail(row)}
                />
              </td>
              <td className="px-3 py-2 text-right font-sans tabular-nums">
                <WinRateLiftValue
                  value={row.winRateLift}
                  detail={winRateLiftDetail(row)}
                />
              </td>
            </tr>
          ))}
          {sortedRows.length === 0 && (
            <tr>
              <td className="px-3 py-8 text-center text-gray-400" colSpan={6}>
                暂无闸技能统计
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const detailPages = {
  overview: '发动概览',
  position: '途中位次',
};

function HorseSwitcher({
  rows,
  horse,
  onSelect,
}: {
  rows: StatRow[];
  horse: HorseSummaryData;
  onSelect: (next: HorseSummaryData) => void;
}) {
  const current = rows.findIndex((row) => row.horses[0].key === horse.key);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selected.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  if (rows.length < 2 || current < 0) return null;
  const arrow =
    'shrink-0 rounded-md px-1 py-3 text-gray-600 enabled:hover:bg-gray-100 disabled:text-gray-300';
  return (
    <div
      role="group"
      aria-label="切换马娘"
      className="order-last flex w-full min-w-0 items-center gap-1 self-center md:order-none md:w-[62%]"
    >
      <button
        type="button"
        aria-label="上一匹"
        title="上一匹"
        className={arrow}
        disabled={current === 0}
        onClick={() => onSelect(rows[current - 1].horses[0])}
      >
        <ChevronLeft size={16} />
      </button>
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-contain py-1 [scrollbar-width:thin]">
        {rows.map(({ horses: [item] }, i) => {
          const active = i === current;
          const speed = item.status.find((s) => s.label === '速')?.value ?? '-';
          const label = `${i + 1}. ${item.name} · ${item.trainerName || '-'} · 速 ${speed} · ${item.winAppearances}/${item.appearances} 胜`;
          return (
            <button
              type="button"
              key={item.key}
              ref={active ? selected : undefined}
              aria-label={label}
              title={label}
              aria-pressed={active}
              onClick={() => onSelect(item)}
              className={`flex w-12 shrink-0 flex-col items-center rounded-md border py-0.5 text-xs tabular-nums ${active ? 'border-blue-600 bg-blue-50 font-semibold text-blue-700' : 'border-transparent text-gray-600 hover:bg-gray-100'}`}
            >
              <HorseIcon path={item.iconPath} name={item.name} compact />
              <span>{speed}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="下一匹"
        title="下一匹"
        className={arrow}
        disabled={current === rows.length - 1}
        onClick={() => onSelect(rows[current + 1].horses[0])}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function HorseSkillsModal({
  horse: initialHorse,
  rows,
  archiveId,
  onClose,
}: {
  horse: HorseSummaryData;
  rows: StatRow[];
  archiveId?: string;
  onClose: () => void;
}) {
  const [horse, setHorse] = useState(initialHorse);
  const [page, setPage] = useState<keyof typeof detailPages>('overview');
  const [openedAnalysis, setOpenedAnalysis] = useState(false);
  const horses = useMemo(
    () => (archiveId ? rows.map((row) => row.horses[0]) : []),
    [archiveId, rows],
  );
  const showPage = (next: keyof typeof detailPages) => {
    if (next === 'position') setOpenedAnalysis(true);
    setPage(next);
  };
  const [eventSort, setEventSort] = useState<
    TableSort<
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain'
    >
  >({
    key: 'informationGain',
    direction: 'desc',
  });
  const [skillSort, setSkillSort] = useState<
    TableSort<
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain'
    >
  >({
    key: 'informationGain',
    direction: 'desc',
  });
  const [interferenceSkillSort, setInterferenceSkillSort] = useState<
    TableSort<
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'averageAffectedCount'
      | 'winRateLift'
      | 'informationGain'
    >
  >({
    key: 'triggerRate',
    direction: 'desc',
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const toggleEventSort = (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain',
  ) => {
    setEventSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  const toggleSkillSort = (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'winRateLift'
      | 'informationGain',
  ) => {
    setSkillSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  const toggleInterferenceSkillSort = (
    key:
      | 'label'
      | 'triggerRate'
      | 'winTriggerRate'
      | 'averageAffectedCount'
      | 'winRateLift'
      | 'informationGain',
  ) => {
    setInterferenceSkillSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  const winRateText =
    horse.appearances > 0
      ? percent(horse.winAppearances / horse.appearances)
      : '-';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button
        type="button"
        aria-label="关闭弹窗背景"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-slate-950/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={horse.name}
        className="relative z-10 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl"
      >
        <div className="flex shrink-0 flex-wrap items-start gap-2 border-b border-slate-200/80 px-3.5 py-3 sm:px-5 sm:py-3.5 md:flex-nowrap">
          <div className="min-w-0 flex-1" aria-live="polite">
            <div
              title={horse.name}
              className="truncate text-section font-bold text-slate-900"
            >
              {horse.name}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-slate-500">
              <span>{horse.trainerName || '-'}</span>
              <span>·</span>
              <span>
                出场 {horse.appearances} 场，胜场 {horse.winAppearances}
              </span>
            </div>
          </div>
          {archiveId && (
            <HorseSwitcher rows={rows} horse={horse} onSelect={setHorse} />
          )}
          <button
            type="button"
            aria-label="关闭马娘详情"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        {archiveId && (
          <div className="flex shrink-0 gap-1 border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-1.5 sm:px-5">
            {(Object.keys(detailPages) as (keyof typeof detailPages)[]).map(
              (key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={page === key}
                  className={`rounded-lg px-3 py-1.5 text-label font-semibold transition-colors ${
                    page === key
                      ? 'bg-white text-emerald-800 shadow-sm ring-1 ring-inset ring-slate-200/80'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                  onClick={() => showPage(key)}
                >
                  {detailPages[key]}
                </button>
              ),
            )}
          </div>
        )}
        {archiveId && openedAnalysis && (
          <RacePositionAnalysis
            archiveId={archiveId}
            horseKey={horse.key}
            horses={horses}
            page={page}
          />
        )}
        <div
          hidden={page !== 'overview'}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-3.5 sm:px-5 sm:py-4"
        >
          <div className="grid grid-cols-3 divide-x divide-slate-200/80 rounded-xl border border-slate-200/80 bg-slate-50/70 tabular-nums">
            <div className="px-3.5 py-2.5">
              <div className="text-caption text-slate-500">胜率</div>
              <div className="mt-0.5 text-lg font-bold text-emerald-800">
                {winRateText}
              </div>
              <div className="text-caption text-slate-400">
                {horse.winAppearances}/{horse.appearances} 场
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-caption text-slate-500">平均剩余 HP</div>
              <div className="mt-0.5 text-lg font-bold text-violet-700">
                {hpText(average(horse.finalHpTotal, horse.finalHpCount))}
              </div>
              <div className="text-caption text-slate-400">
                {horse.finalHpCount} 场样本
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-caption text-slate-500">胜场剩余 HP</div>
              <div className="mt-0.5 text-lg font-bold text-fuchsia-700">
                {hpText(average(horse.winFinalHpTotal, horse.winFinalHpCount))}
              </div>
              <div className="text-caption text-slate-400">
                {horse.winFinalHpCount} 场样本
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-label font-semibold text-slate-800">
              <span>事件发动率</span>
              <span className="text-caption font-normal text-slate-400">
                {horse.procStats.length} 项
              </span>
            </div>
            <ProcStatsTable
              rows={horse.procStats}
              sort={eventSort}
              onSort={toggleEventSort}
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-label font-semibold text-slate-800">
              <span>闸技能发动率</span>
              <span className="text-caption font-normal text-slate-400">
                {horse.interferenceSkillStats.length} 项
              </span>
            </div>
            <InterferenceSkillStatsTable
              rows={horse.interferenceSkillStats}
              sort={interferenceSkillSort}
              onSort={toggleInterferenceSkillSort}
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-label font-semibold text-slate-800">
              <span>技能发动率</span>
              <span className="text-caption font-normal text-slate-400">
                {horse.skillStats.length} 项
              </span>
            </div>
            <SkillStatsTable
              rows={horse.skillStats}
              sort={skillSort}
              onSort={toggleSkillSort}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RaceStats() {
  const navigate = useNavigate();
  const location = useLocation();
  const requestedArchiveId =
    (location.state as { archiveId?: string } | null)?.archiveId ?? 'default';

  const [archives, setArchives] = useState<RaceArchive[]>([]);
  const [activeArchiveId, setActiveArchiveId] = useState(requestedArchiveId);
  const [umdbReady, setUmdbReady] = useState(false);
  const [activeConfig, setActiveConfig] = useState<StatConfig['key']>('single');
  const [statsBundle, setStatsBundle] =
    useState<ArchiveStatsBundle>(emptyBundle);
  const [cacheInfo, setCacheInfo] = useState<StatsCachePayload | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [selectedHorse, setSelectedHorse] = useState<HorseSummaryData | null>(
    null,
  );
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [tableSort, setTableSort] = useState<
    TableSort<'label' | 'winRate' | 'top2Rate' | 'top3Rate' | 'wins' | 'total'>
  >({
    key: 'winRate',
    direction: 'desc',
  });

  const active = statConfigs.find((config) => config.key === activeConfig)!;
  const rows = useMemo(
    () => sortRows(statsBundle.rowsBySize[active.key] ?? [], tableSort),
    [statsBundle, active.key, tableSort],
  );

  const loadArchives = useCallback(async () => {
    try {
      const config = await window.electron.race.archives();
      const nextArchives: RaceArchive[] = config.archives ?? fallbackArchives;
      setArchives(nextArchives);
      setActiveArchiveId((prev) => {
        if (nextArchives.some((archive) => archive.id === requestedArchiveId)) {
          return requestedArchiveId;
        }
        return nextArchives.some((archive) => archive.id === prev)
          ? prev
          : 'default';
      });
    } catch {
      setArchives(fallbackArchives);
      setActiveArchiveId('default');
    }
  }, [requestedArchiveId]);

  useEffect(() => {
    loadArchives();

    loadUMDB()
      .then(() => setUmdbReady(true))
      .catch(() => setUmdbReady(true));
  }, [loadArchives]);

  useActivate(() => {
    loadArchives();
  });

  useEffect(() => {
    if (!umdbReady) return undefined;

    let cancelled = false;

    const loadStats = async () => {
      setLoadingStats(true);
      try {
        const cache = (await window.electron.race.getStatsCache(
          activeArchiveId,
        )) as StatsCachePayload;
        if (cancelled) return;

        const canUseCache =
          refreshNonce === 0 &&
          cache.version === STATS_CACHE_VERSION &&
          !!cache.data &&
          cache.cachedArchiveUpdatedAt === cache.archiveUpdatedAt &&
          cache.archiveUpdatedAt <= cache.cacheUpdatedAt;

        if (canUseCache && cache.data) {
          setStatsBundle(cache.data);
          setCacheInfo(cache);
          return;
        }

        const list = (await window.electron.race.list(
          activeArchiveId,
        )) as RaceRecord[];
        if (cancelled) return;

        const nextBundle = buildArchiveStatsBundle(list ?? []);
        setStatsBundle(nextBundle);

        const saved = (await window.electron.race.setStatsCache(
          activeArchiveId,
          {
            version: STATS_CACHE_VERSION,
            archiveUpdatedAt: cache.archiveUpdatedAt,
            data: nextBundle,
          },
        )) as StatsCachePayload;
        if (!cancelled) {
          setCacheInfo(saved);
        }
      } catch {
        if (!cancelled) {
          setStatsBundle(emptyBundle());
          setCacheInfo(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingStats(false);
        }
      }
    };

    loadStats();

    return () => {
      cancelled = true;
    };
  }, [activeArchiveId, refreshNonce, umdbReady]);

  useEffect(() => {
    setSelectedHorse(null);
    setTableSort({ key: 'winRate', direction: 'desc' });
  }, [activeArchiveId, activeConfig]);

  const refreshStats = () => {
    setRefreshNonce((prev) => prev + 1);
  };

  const toggleTableSort = (
    key: 'label' | 'winRate' | 'top2Rate' | 'top3Rate' | 'wins' | 'total',
  ) => {
    setTableSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }));
  };

  return (
    <RacePageLayout
      title="比赛统计"
      actions={
        <>
          <button
            type="button"
            onClick={() =>
              navigate('/races', { state: { archiveId: activeArchiveId } })
            }
            className={raceHeaderButtonClass}
          >
            <ArrowLeft size={16} />
            返回
          </button>
          <button
            type="button"
            onClick={refreshStats}
            disabled={loadingStats}
            className={raceHeaderButtonClass}
          >
            <RefreshCw
              size={16}
              className={loadingStats ? 'animate-spin' : undefined}
            />
            {loadingStats ? '刷新中…' : '刷新统计'}
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {archives.map((archive) => {
            const isCurrent = activeArchiveId === archive.id;
            return (
              <button
                key={archive.id}
                type="button"
                onClick={() => setActiveArchiveId(archive.id)}
                className={`rounded-xl border px-3 py-1.5 text-label font-semibold transition-colors ${
                  isCurrent
                    ? 'border-emerald-300 bg-emerald-50/90 text-emerald-800'
                    : 'border-transparent bg-white/75 text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900'
                }`}
              >
                {archive.name}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          {statConfigs.map((config) => (
            <button
              key={config.key}
              type="button"
              onClick={() => setActiveConfig(config.key)}
              className={`rounded-lg px-3.5 py-1 text-label font-semibold transition-colors ${
                activeConfig === config.key
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {config.title}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption tabular-nums text-slate-500">
        <span className="font-medium text-slate-700">
          {archives.find((archive) => archive.id === activeArchiveId)?.name ??
            '默认'}
        </span>
        <span>·</span>
        <span>共 {rows.length} 个对象</span>
        {cacheInfo?.cacheUpdatedAt ? (
          <>
            <span>·</span>
            <span>
              更新于 {new Date(cacheInfo.cacheUpdatedAt).toLocaleString()}
            </span>
          </>
        ) : null}
      </div>

      {loadingStats ? (
        <div className="uma-task-card px-4 py-12 text-center text-data text-slate-500">
          正在计算统计…
        </div>
      ) : (
        <StatTable
          rows={rows}
          sort={tableSort}
          onSort={toggleTableSort}
          onHorseClick={setSelectedHorse}
          showTopRates={active.key === 'single'}
        />
      )}

      {selectedHorse && (
        <HorseSkillsModal
          key={activeArchiveId}
          rows={rows}
          archiveId={activeConfig === 'single' ? activeArchiveId : undefined}
          horse={selectedHorse}
          onClose={() => setSelectedHorse(null)}
        />
      )}
    </RacePageLayout>
  );
}
