import EChartsReactCore from 'echarts-for-react/lib/core';
import { LineChart, LineSeriesOption } from 'echarts/charts';
import {
  DataZoomComponentOption,
  DataZoomSliderComponent,
  GridComponent,
  GridComponentOption,
  LegendComponent,
  LegendComponentOption,
  MarkAreaComponent,
  MarkAreaComponentOption,
  MarkLineComponent,
  MarkLineComponentOption,
  TooltipComponent,
  TooltipComponentOption,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { ComposeOption } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import type { MarkArea2DDataItemOption } from 'echarts/types/src/component/marker/MarkAreaModel';
import type { MarkLine1DDataItemOption } from 'echarts/types/src/component/marker/MarkLineModel';
import _ from 'lodash';
import memoize from 'memoize-one';
import React from 'react';
import type { RaceMetaInfo } from 'types/gameTypes';
import courseDataJson from '../../../assets/data/course_data.json';
import skillDataJson from '../../../assets/data/skill_data.json';
import { RaceInstance_GroundType } from '../../umdb/data_pb';
import { Chara } from '../../umdb/data_pb';
import {
  RaceSimulateData,
  RaceSimulateEventData_SimulateEventType,
  RaceSimulateHorseFrameData_TemptationMode,
  RaceSimulateHorseResultData,
  RaceSimulateHorseResultData_RunningStyle,
} from '../../umdb/race_data_pb';
import {
  filterCharaSkills,
  filterCharaTargetedSkills,
  filterRaceEvents,
  getCharaActivatedSkillIds,
} from '../../umdb/RaceDataUtils';
import {
  fromRaceHorseData,
  TrainedCharaData,
} from '../../umdb/TrainedCharaData';
import * as UMDatabaseUtils from '../../umdb/UMDatabaseUtils';
import RaceTelemetryOverview from './RaceTelemetryOverview';
import AssetIcon from './trainingHistory/AssetIcon';
// import FoldCard from './FoldCard'; // Removed FoldCard
import { UMDB } from '../utils/umdb';
import { UI_FONT_FAMILY } from '../utils/typography';

const unknownCharaTag = '未知角色 / 路人';
const supportedRaceDataVersion = 100000002;

// 类型定义保持不变
type CompeteTableData = {
  time: number;
  type: string;
  charas: {
    displayName: string;
  }[];
};

type ECOption = ComposeOption<
  | LineSeriesOption
  | TooltipComponentOption
  | GridComponentOption
  | MarkLineComponentOption
  | MarkAreaComponentOption
  | LegendComponentOption
  | DataZoomComponentOption
>;

echarts.use([
  LineChart,
  TooltipComponent,
  GridComponent,
  MarkLineComponent,
  MarkAreaComponent,
  LegendComponent,
  SVGRenderer,
  DataZoomSliderComponent,
]);

// Helper functions for table rendering
const runningStyleLabel = (
  horseResultData: RaceSimulateHorseResultData,
  activatedSkills: Set<number>,
) => {
  if (activatedSkills.has(202051)) {
    return '大逃げ';
  }
  return UMDatabaseUtils.runningStyleLabels[horseResultData.runningStyle!];
};

const otherRaceEventLabels = new Map([
  [RaceSimulateEventData_SimulateEventType.COMPETE_TOP, '位置争取'],
  [RaceSimulateEventData_SimulateEventType.COMPETE_FIGHT, '追比'],
  [RaceSimulateEventData_SimulateEventType.RELEASE_CONSERVE_POWER, '脚色十分'],
  [
    RaceSimulateEventData_SimulateEventType.STAMINA_LIMIT_BREAK_BUFF,
    '比拼耐力',
  ],
  [RaceSimulateEventData_SimulateEventType.COMPETE_BEFORE_SPURT, '取位调整'],
  [RaceSimulateEventData_SimulateEventType.STAMINA_KEEP, '耐力保存'],
  [RaceSimulateEventData_SimulateEventType.SECURE_LEAD, '确保领先'],
]);

const courseData = courseDataJson as Record<string, CourseDataEntry>;
const skillData = skillDataJson as Record<
  string,
  {
    alternatives?: Array<{
      effects?: Array<{ type?: number; modifier?: number }>;
    }>;
  }
>;

const passiveGreenSkillTypeToStatKey: Partial<Record<number, StatKey>> = {
  1: 'speed',
  2: 'stamina',
  3: 'pow',
  4: 'guts',
  5: 'wiz',
};

const motivationMultipliers: Record<number, number> = {
  1: 0.96,
  2: 0.98,
  3: 1.0,
  4: 1.02,
  5: 1.04,
};

const runningStyleProperMultipliers: Record<number, number> = {
  1: 0.1,
  2: 0.2,
  3: 0.4,
  4: 0.6,
  5: 0.75,
  6: 0.85,
  7: 1.0,
  8: 1.1,
};

const courseStatusLabels: Record<number, string> = {
  1: '速',
  2: '耐',
  3: '力',
  4: '根',
  5: '智',
};

const courseStatusToStatKey: Record<number, StatKey> = {
  1: 'speed',
  2: 'stamina',
  3: 'pow',
  4: 'guts',
  5: 'wiz',
};

function toPanelStat(value: number): number {
  if (value <= 1200) return value;
  return 1200 + (value - 1200) / 2;
}

function formatStatValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

function createEmptyGreenSkillBonuses(): GreenSkillBonuses {
  return {
    total: {
      speed: 0,
      stamina: 0,
      pow: 0,
      guts: 0,
      wiz: 0,
    },
    details: {
      speed: [],
      stamina: [],
      pow: [],
      guts: [],
      wiz: [],
    },
  };
}

function getCourseSpeedBonusRate(baseStat: number): number {
  if (baseStat <= 300) return 0.05;
  if (baseStat <= 600) return 0.1;
  if (baseStat <= 900) return 0.15;
  return 0.2;
}

function getSpeedGroundAdjustment(
  groundType: RaceInstance_GroundType,
  groundCondition: number,
): number {
  if (groundCondition !== 4) return 0;
  if (
    groundType === RaceInstance_GroundType.TURF ||
    groundType === RaceInstance_GroundType.DIRT
  ) {
    return -50;
  }
  return 0;
}

function getPowerGroundAdjustment(
  groundType: RaceInstance_GroundType,
  groundCondition: number,
): number {
  if (groundType === RaceInstance_GroundType.TURF) {
    if (groundCondition === 2 || groundCondition === 3 || groundCondition === 4)
      return -50;
    return 0;
  }

  if (groundType === RaceInstance_GroundType.DIRT) {
    if (groundCondition === 2) return -50;
    if (
      groundCondition === 1 ||
      groundCondition === 3 ||
      groundCondition === 4
    ) {
      return -100;
    }
  }

  return 0;
}

function resolveCourseData(
  umdb: typeof UMDB,
  raceInstanceId: number | undefined,
) {
  if (raceInstanceId == null) return undefined;
  const courseSet = umdb.raceInstances[raceInstanceId]?.courseSet;
  if (courseSet == null) return undefined;
  return courseData[String(courseSet)];
}

function resolveGroundType(
  raceInstanceGroundType: RaceInstance_GroundType | undefined,
  course: CourseDataEntry | undefined,
): RaceInstance_GroundType {
  if (raceInstanceGroundType != null) return raceInstanceGroundType;
  if (course?.surface === 1) return RaceInstance_GroundType.TURF;
  if (course?.surface === 2) return RaceInstance_GroundType.DIRT;
  return RaceInstance_GroundType.UNKNOWN_GROUND_TYPE;
}

function collectGreenSkillBonuses(
  raceData: RaceSimulateData,
  frameOrder: number,
  umdb: typeof UMDB,
): GreenSkillBonuses {
  const bonuses = createEmptyGreenSkillBonuses();

  filterCharaSkills(raceData, frameOrder)
    .filter((event) => (event.frameTime ?? -1) === 0)
    .forEach((event) => {
      const skillId = Number(event.param[1]);
      if (!Number.isFinite(skillId)) return;

      const effects =
        skillData[String(skillId)]?.alternatives?.[0]?.effects ?? [];
      effects.forEach((effect) => {
        const statKey = passiveGreenSkillTypeToStatKey[effect.type ?? -1];
        if (!statKey) return;

        const amount = Number(effect.modifier ?? 0) / 10000;
        bonuses.total[statKey] += amount;
        bonuses.details[statKey].push({
          skillId,
          skillName: umdb.skillName(skillId),
          amount,
        });
      });
    });

  return bonuses;
}

function calculateAdjustedHorseStats(
  trainedChara: TrainedCharaData,
  motivation: number,
  runningStyle: RaceSimulateHorseResultData_RunningStyle | undefined,
  groundType: RaceInstance_GroundType,
  groundCondition: number,
  course: CourseDataEntry | undefined,
  greenSkillBonuses: GreenSkillBonuses,
): AdjustedHorseStats {
  const panel = {
    speed: toPanelStat(trainedChara.speed),
    stamina: toPanelStat(trainedChara.stamina),
    pow: toPanelStat(trainedChara.pow),
    guts: toPanelStat(trainedChara.guts),
    wiz: toPanelStat(trainedChara.wiz),
  };
  const motivationMultiplier = motivationMultipliers[motivation] ?? 1;
  const base = {
    speed: panel.speed * motivationMultiplier,
    stamina: panel.stamina * motivationMultiplier,
    pow: panel.pow * motivationMultiplier,
    guts: panel.guts * motivationMultiplier,
    wiz: panel.wiz * motivationMultiplier,
  };
  const speedCourseStatuses = (course?.courseSetStatus ?? []).filter(
    (statusId) => courseStatusToStatKey[statusId] != null,
  );
  const speedCourseBonus =
    speedCourseStatuses.length > 0
      ? (_.meanBy(speedCourseStatuses, (statusId) =>
          getCourseSpeedBonusRate(base[courseStatusToStatKey[statusId]]),
        ) ?? 0)
      : 0;
  const speedGroundAdjustment = getSpeedGroundAdjustment(
    groundType,
    groundCondition,
  );
  const powerGroundAdjustment = getPowerGroundAdjustment(
    groundType,
    groundCondition,
  );
  const runningStyleProper =
    runningStyle != null ? trainedChara.properRunningStyles[runningStyle] : 7;
  const runningStyleCoefficient =
    runningStyleProperMultipliers[runningStyleProper] ?? 1;
  const adjustedBeforeGreen = {
    speed: base.speed * (1 + speedCourseBonus) + speedGroundAdjustment,
    stamina: base.stamina,
    pow: base.pow + powerGroundAdjustment,
    guts: base.guts,
    wiz: base.wiz * runningStyleCoefficient,
  };

  return {
    panel,
    base,
    adjustedBeforeGreen,
    adjusted: {
      speed: adjustedBeforeGreen.speed + greenSkillBonuses.total.speed,
      stamina: adjustedBeforeGreen.stamina + greenSkillBonuses.total.stamina,
      pow: adjustedBeforeGreen.pow + greenSkillBonuses.total.pow,
      guts: adjustedBeforeGreen.guts + greenSkillBonuses.total.guts,
      wiz: adjustedBeforeGreen.wiz + greenSkillBonuses.total.wiz,
    },
    motivationMultiplier,
    greenSkillBonuses,
    speedCourseBonus,
    speedGroundAdjustment,
    powerGroundAdjustment,
    runningStyleCoefficient,
  };
}

// Data preparation interfaces
type CharaTableData = {
  trainedChara: TrainedCharaData;
  chara: Chara | undefined;
  iconPath?: string;
  frameOrder: number;
  finishOrder: number;
  finalHp: number;
  horseResultData: RaceSimulateHorseResultData;
  popularity: number;
  popularityMarks: number[];
  motivation: number;
  activatedSkills: Set<number>;
  adjustedStats: AdjustedHorseStats;
};

type RaceDataPresenterProps = {
  raceHorseInfo: any[];
  raceData: RaceSimulateData;
  raceMetaInfo?: RaceMetaInfo;
  umdb: typeof UMDB;
  showLegacyPage?: boolean;
};

type CourseDataEntry = {
  distance?: number;
  turn?: number;
  courseSetStatus?: number[];
  surface?: number;
  raceTrackId?: number;
  corners?: Array<{
    start: number;
    length: number;
  }>;
  straights?: Array<{
    start: number;
    end: number;
  }>;
  slopes?: Array<{
    start: number;
    length: number;
    slope: number;
  }>;
};

type StatKey = 'speed' | 'stamina' | 'pow' | 'guts' | 'wiz';

type GreenSkillBonusDetail = {
  skillId: number;
  skillName: string;
  amount: number;
};

type GreenSkillBonuses = {
  total: Record<StatKey, number>;
  details: Record<StatKey, GreenSkillBonusDetail[]>;
};

type AdjustedHorseStats = {
  panel: Record<StatKey, number>;
  base: Record<StatKey, number>;
  adjustedBeforeGreen: Record<StatKey, number>;
  adjusted: Record<StatKey, number>;
  motivationMultiplier: number;
  greenSkillBonuses: GreenSkillBonuses;
  speedCourseBonus: number;
  speedGroundAdjustment: number;
  powerGroundAdjustment: number;
  runningStyleCoefficient: number;
};

// 定义 Tab 类型
type TabType =
  | 'telemetry'
  | 'summary'
  | 'diff'
  | 'speed'
  | 'hp'
  | 'events'
  | 'detail_analysis';

type RaceDataPresenterState = {
  activeTab: TabType; // 新增 activeTab 状态
  selectedCharaFrameOrder: number | undefined;
  showSkills: boolean;
  showTargetedSkills: boolean;
  showBlocks: boolean;
  showTemptationMode: boolean;
  showOtherRaceEvents: boolean;
  diffGraphUseDistanceAsXAxis: boolean;
};

function defaultWinnerFrameOrder(raceData: RaceSimulateData) {
  const winnerIndex = raceData.horseResult.findIndex(
    (result) => (result.finishOrder ?? Number.MAX_SAFE_INTEGER) === 0,
  );
  if (winnerIndex >= 0) return winnerIndex;
  return raceData.horseResult.length > 0 ? 0 : undefined;
}

function finishRankBadgeClass(finishOrder: number) {
  if (finishOrder === 1) {
    return 'bg-amber-100 text-amber-900 ring-1 ring-amber-300/80';
  }
  if (finishOrder === 2) {
    return 'bg-slate-200 text-slate-800 ring-1 ring-slate-300';
  }
  if (finishOrder === 3) {
    return 'bg-orange-100 text-orange-900 ring-1 ring-orange-200';
  }
  return 'bg-slate-100 text-slate-600';
}

class RaceDataPresenter extends React.PureComponent<
  RaceDataPresenterProps,
  RaceDataPresenterState
> {
  buildStatTooltipLines(
    rawValue: number,
    adjustedStats: AdjustedHorseStats,
    statKey: StatKey,
    extraLabel?: string,
  ) {
    const statLabel: Record<StatKey, string> = {
      speed: '速度',
      stamina: '耐力',
      pow: '力量',
      guts: '根性',
      wiz: '智力',
    };
    const panelValue = adjustedStats.panel[statKey];
    const baseValue = adjustedStats.base[statKey];
    const adjustedBeforeGreen = adjustedStats.adjustedBeforeGreen[statKey];
    const adjustedValue = adjustedStats.adjusted[statKey];
    const greenBonus = adjustedStats.greenSkillBonuses.total[statKey];
    const greenBonusDetails = adjustedStats.greenSkillBonuses.details[statKey];
    const motivationPercent = Math.round(
      adjustedStats.motivationMultiplier * 100,
    );
    const lines = [
      `${statLabel[statKey]}计算`,
      `1. 原始属性: ${rawValue}`,
      rawValue <= 1200
        ? `2. 面板属性: ${formatStatValue(rawValue)} (1200以下不衰减)`
        : `2. 面板属性: 1200 + (${formatStatValue(rawValue)} - 1200) / 2 = ${formatStatValue(panelValue)}`,
      `3. 干劲修正: ${formatStatValue(panelValue)} x ${motivationPercent}% = ${formatStatValue(baseValue)}`,
    ];

    if (statKey === 'speed') {
      const speedAfterCourse = baseValue * (1 + adjustedStats.speedCourseBonus);
      lines.push(
        `4. 赛场加成: ${formatStatValue(baseValue)} x (1 + ${(adjustedStats.speedCourseBonus * 100).toFixed(0)}%) = ${formatStatValue(speedAfterCourse)}`,
      );
      lines.push(
        `5. 场地修正: ${formatStatValue(speedAfterCourse)} ${adjustedStats.speedGroundAdjustment >= 0 ? '+' : '-'} ${formatStatValue(Math.abs(adjustedStats.speedGroundAdjustment))} = ${formatStatValue(adjustedBeforeGreen)}`,
      );
    } else if (statKey === 'pow') {
      lines.push(
        `4. 场地修正: ${formatStatValue(baseValue)} ${adjustedStats.powerGroundAdjustment >= 0 ? '+' : '-'} ${formatStatValue(Math.abs(adjustedStats.powerGroundAdjustment))} = ${formatStatValue(adjustedBeforeGreen)}`,
      );
    } else if (statKey === 'wiz') {
      lines.push(
        `4. 跑法适性修正: ${formatStatValue(baseValue)} x ${formatStatValue(adjustedStats.runningStyleCoefficient)} = ${formatStatValue(adjustedBeforeGreen)}`,
      );
    } else {
      lines.push(`4. 其他修正后: ${formatStatValue(adjustedBeforeGreen)}`);
    }

    if (greenBonusDetails.length > 0) {
      lines.push(
        `${lines.length}. 绿技能加成: ${greenBonusDetails
          .map(
            (detail) =>
              `${detail.skillName} ${detail.amount >= 0 ? '+' : ''}${formatStatValue(detail.amount)}`,
          )
          .join(
            '，',
          )} = ${greenBonus >= 0 ? '+' : ''}${formatStatValue(greenBonus)}`,
      );
    } else {
      lines.push(`${lines.length}. 绿技能加成: 无`);
    }

    lines.push(`${lines.length}. 最终值: ${formatStatValue(adjustedValue)}`);

    if (extraLabel) {
      lines.push(`备注: ${extraLabel}`);
    }

    return lines;
  }

  constructor(props: RaceDataPresenterProps) {
    super(props);
    this.state = {
      activeTab: 'summary',
      selectedCharaFrameOrder: defaultWinnerFrameOrder(props.raceData),
      showSkills: true,
      showTargetedSkills: true,
      showBlocks: true,
      showTemptationMode: true,
      showOtherRaceEvents: true,
      diffGraphUseDistanceAsXAxis: true,
    };
  }

  componentDidUpdate(prevProps: RaceDataPresenterProps) {
    if (prevProps.raceData !== this.props.raceData) {
      this.setState({
        selectedCharaFrameOrder: defaultWinnerFrameOrder(this.props.raceData),
      });
    }
  }

  renderAxisModeSwitch() {
    return (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="横轴单位"
          className="inline-flex rounded-xl bg-slate-200/70 p-1"
        >
          <button
            type="button"
            aria-pressed={this.state.diffGraphUseDistanceAsXAxis}
            onClick={() => this.setState({ diffGraphUseDistanceAsXAxis: true })}
            className={`rounded-lg px-3 py-1 text-caption font-semibold transition-colors ${
              this.state.diffGraphUseDistanceAsXAxis
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            按基准距离 (m)
          </button>
          <button
            type="button"
            aria-pressed={!this.state.diffGraphUseDistanceAsXAxis}
            onClick={() =>
              this.setState({ diffGraphUseDistanceAsXAxis: false })
            }
            className={`rounded-lg px-3 py-1 text-caption font-semibold transition-colors ${
              !this.state.diffGraphUseDistanceAsXAxis
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            按时间 (s)
          </button>
        </div>
      </div>
    );
  }

  renderStatCell(
    rawValue: number,
    adjustedStats: AdjustedHorseStats,
    statKey: StatKey,
    extraLabel?: string,
  ) {
    const tooltipLines = this.buildStatTooltipLines(
      rawValue,
      adjustedStats,
      statKey,
      extraLabel,
    );

    return (
      <div
        className="cursor-help py-0.5 text-right tabular-nums"
        title={tooltipLines.join('\n')}
      >
        <div className="font-mono text-data font-semibold text-slate-900">
          {rawValue}
        </div>
        <div className="text-caption font-medium text-emerald-700">
          {formatStatValue(adjustedStats.adjusted[statKey])}
        </div>
      </div>
    );
  }

  renderCourseProfile(compact = false) {
    return null;
  }

  buildFlatSlopeSegments(
    distance: number,
    slopes: Array<{ start: number; length: number; slope: number }>,
  ) {
    const sortedSlopes = [...slopes].sort((a, b) => a.start - b.start);
    const segments: Array<{ start: number; length: number }> = [];
    let cursor = 0;

    sortedSlopes.forEach((slope) => {
      if (slope.start > cursor) {
        segments.push({ start: cursor, length: slope.start - cursor });
      }
      cursor = Math.max(cursor, slope.start + slope.length);
    });

    if (cursor < distance) {
      segments.push({ start: cursor, length: distance - cursor });
    }

    return segments.filter((segment) => segment.length > 0);
  }

  resolveFrameOrder = (horseData: any, fallbackIndex: number) => {
    const frameOrderRaw = Number(horseData?.frame_order);
    if (Number.isFinite(frameOrderRaw) && frameOrderRaw > 0) {
      return frameOrderRaw - 1;
    }

    const rankRaw = Number(horseData?.rank);
    if (Number.isFinite(rankRaw) && rankRaw > 0) {
      const foundIndex = this.props.raceData.horseResult.findIndex(
        (result) => (result.finishOrder ?? -1) + 1 === rankRaw,
      );
      if (foundIndex >= 0) return foundIndex;
    }

    return fallbackIndex;
  };

  displayNames = memoize((raceHorseInfo: any[], raceData: RaceSimulateData) => {
    const nameFromRaceHorseInfo: Record<number, string> = {};
    if (
      Array.isArray(raceHorseInfo) &&
      raceHorseInfo.length === raceData.horseResult.length
    ) {
      raceHorseInfo.forEach((d: any, index: number) => {
        const trainedCharaData = fromRaceHorseData(d, UMDB.skills);
        const frameOrder = this.resolveFrameOrder(d, index);
        const charaId = d['chara_id'];
        const cardName = this.props.umdb.cards[d['card_id']]?.name;
        const charaDisplayName =
          typeof charaId === 'number' && charaId in this.props.umdb.charas
            ? this.props.umdb.charas[charaId].name
            : (cardName ?? unknownCharaTag);

        const trainerName = d['owner_trainer_name'] || d['trainer_name'];
        const trainerNameSuffix = trainerName ? trainerName : '';
        nameFromRaceHorseInfo[frameOrder] =
          ` ${charaDisplayName}-${trainedCharaData.rankScore}${trainerNameSuffix}`;
      });
    }

    const m: Record<number, string> = {};
    for (
      let frameOrder = 0;
      frameOrder < raceData.horseResult.length;
      frameOrder++
    ) {
      const finishOrder = raceData.horseResult[frameOrder].finishOrder! + 1;
      m[frameOrder] =
        `[${frameOrder + 1} 号 ${finishOrder} 名]${nameFromRaceHorseInfo[frameOrder] ?? ''}`;
    }
    return m;
  });

  telemetryIconPathByFrameOrder = memoize((raceHorseInfo: any[]) => {
    const iconPathByFrameOrder: Record<number, string | undefined> = {};
    if (!Array.isArray(raceHorseInfo)) return iconPathByFrameOrder;

    raceHorseInfo.forEach((data: any, index: number) => {
      const frameOrder = this.resolveFrameOrder(data, index);
      const charaId = Number(data?.['chara_id']);
      const raceDressId = Number(data?.['race_dress_id']);

      if (Number.isFinite(charaId) && Number.isFinite(raceDressId)) {
        iconPathByFrameOrder[frameOrder] =
          `trained_chr_icon/${charaId}_${raceDressId}.png`;
      }
    });

    return iconPathByFrameOrder;
  });

  renderTelemetryOverview() {
    const raceInstanceId = this.props.raceMetaInfo?.race_instance_id;
    const course = resolveCourseData(this.props.umdb, raceInstanceId);

    return (
      <RaceTelemetryOverview
        displayNames={this.displayNames(
          this.props.raceHorseInfo,
          this.props.raceData,
        )}
        raceData={this.props.raceData}
        raceMetaInfo={this.props.raceMetaInfo}
        umdb={this.props.umdb}
        courseDistance={course?.distance}
        iconPathByFrameOrder={this.telemetryIconPathByFrameOrder(
          this.props.raceHorseInfo,
        )}
      />
    );
  }

  // ... renderGraphs logic ...
  renderGraphs() {
    const raceHorseInfo = this.props.raceHorseInfo;
    const raceData = this.props.raceData;
    const frameOrder = this.state.selectedCharaFrameOrder;
    if (
      frameOrder == null ||
      !raceData.frame?.length ||
      !raceData.horseResult?.[frameOrder]
    ) {
      return (
        <div className="uma-task-card py-12 text-center text-data text-slate-500">
          当前比赛暂无可用的单马帧数据
        </div>
      );
    }
    const displayNames = this.displayNames(raceHorseInfo, raceData);

    const skillPlotLines = filterCharaSkills(raceData, frameOrder).map(
      (event) =>
        ({
          xAxis: event.frameTime,
          name: this.props.umdb.skillName(event.param[1]),
          label: { show: true, position: 'insideStartBottom' },
          lineStyle: { color: '#666' },
          emphasis: {
            label: {
              show: true,
              fontSize: 16,
              fontWeight: 'bold',
              backgroundColor: 'rgba(255,255,255,0.9)',
              padding: [3, 5],
              borderRadius: 3,
            },
            lineStyle: { width: 3, color: '#000' },
          },
        }) as MarkLine1DDataItemOption,
    );
    const skillTargetedSkillPlotLines = filterCharaTargetedSkills(
      raceData,
      frameOrder,
    ).map(
      (event) =>
        ({
          xAxis: event.frameTime,
          name: `${this.props.umdb.skillName(event.param[1])}（来自 ${displayNames[event.param[0]]}）`,
          label: { show: true, position: 'insideStartBottom' },
          lineStyle: { color: 'rgba(255, 0, 0, 0.6)' },
          emphasis: {
            label: {
              show: true,
              fontSize: 16,
              fontWeight: 'bold',
              backgroundColor: 'rgba(255,255,255,0.9)',
              padding: [3, 5],
              borderRadius: 3,
            },
            lineStyle: { width: 3, color: '#000' },
          },
        }) as MarkLine1DDataItemOption,
    );

    const otherEventsPlotLines = Array.from(otherRaceEventLabels).flatMap(
      ([eventType, name]) =>
        filterRaceEvents(raceData, frameOrder, eventType).map(
          (event) =>
            ({
              xAxis: event.frameTime,
              name: name,
              label: { show: true, position: 'insideStartBottom' },
              lineStyle: { color: 'rgba(0, 255, 0, 0.6)' },
              emphasis: {
                label: {
                  show: true,
                  fontSize: 16,
                  fontWeight: 'bold',
                  backgroundColor: 'rgba(255,255,255,0.9)',
                  padding: [3, 5],
                  borderRadius: 3,
                },
                lineStyle: { width: 3, color: '#000' },
              },
            }) as MarkLine1DDataItemOption,
        ),
    );

    const lastSpurtStartDistance =
      raceData.horseResult[frameOrder].lastSpurtStartDistance!;
    let lastSpurtStartTime = 0;

    function makeBlockedPlotArea(
      from: number,
      to: number,
      blockedByIndex: number,
    ): MarkArea2DDataItemOption {
      return [
        {
          name: `阻挡 · ${displayNames[blockedByIndex]}`,
          xAxis: from,
          itemStyle: { color: 'rgba(225, 29, 72, 0.1)' },
        },
        { xAxis: to },
      ];
    }
    function makeTemptationModePlotArea(
      from: number,
      to: number,
      mode: RaceSimulateHorseFrameData_TemptationMode,
    ): MarkArea2DDataItemOption {
      return [
        {
          name: `焦躁 ${RaceSimulateHorseFrameData_TemptationMode[mode] ?? mode}`,
          xAxis: from,
          itemStyle: { color: 'rgba(245, 158, 11, 0.14)' },
        },
        { xAxis: to },
      ];
    }

    const blockFrontPlotAreas: MarkArea2DDataItemOption[] = [];
    const temptationModePlotAreas: MarkArea2DDataItemOption[] = [];
    const deltaSpeed: [number, number][] = [];
    const deltaHp: [number, number][] = [];
    let lastBlockFrontHorseIndexChangedTime = 0;
    let lastBlockFrontHorseIndex = -1;
    let lastTemptationModeChangedTime = 0;
    let lastTemptationMode = 0;

    for (let i = 0; i < raceData.frame.length; i++) {
      const frame = raceData.frame[i];
      const time = frame.time!;
      const horseFrame = frame.horseFrame[frameOrder];
      const previousFrame = raceData.frame[i - 1];
      const previousTime = i === 0 ? 0 : previousFrame.time!;
      const previousHorseFrame = previousFrame?.horseFrame[frameOrder];

      if (horseFrame.blockFrontHorseIndex !== lastBlockFrontHorseIndex) {
        if (lastBlockFrontHorseIndex !== -1) {
          blockFrontPlotAreas.push(
            makeBlockedPlotArea(
              lastBlockFrontHorseIndexChangedTime,
              previousTime,
              lastBlockFrontHorseIndex,
            ),
          );
        }
        lastBlockFrontHorseIndexChangedTime = previousTime;
        lastBlockFrontHorseIndex = horseFrame.blockFrontHorseIndex!;
      }
      if (horseFrame.temptationMode !== lastTemptationMode) {
        if (lastTemptationMode !== 0) {
          temptationModePlotAreas.push(
            makeTemptationModePlotArea(
              lastTemptationModeChangedTime,
              previousTime,
              lastTemptationMode,
            ),
          );
        }
        lastTemptationModeChangedTime = previousTime;
        lastTemptationMode = horseFrame.temptationMode!;
      }
      const distance = horseFrame.distance!;
      if (
        lastSpurtStartDistance > 0 &&
        lastSpurtStartTime === 0 &&
        lastSpurtStartDistance <= distance
      ) {
        if (i > 0) {
          const previousFrameDistance = previousHorseFrame.distance!;
          lastSpurtStartTime =
            previousTime +
            ((lastSpurtStartDistance - previousFrameDistance) /
              (distance - previousFrameDistance)) *
              (time - previousTime);
        }
      }
      if (i === 0) {
        deltaSpeed.push([0, 0]);
        deltaHp.push([0, 0]);
      } else {
        deltaSpeed.push([time, horseFrame.speed! - previousHorseFrame.speed!]);
        deltaHp.push([time, horseFrame.hp! - previousHorseFrame.hp!]);
      }
    }
    const lastFrameTime = _.last(raceData.frame)!.time!;
    if (lastBlockFrontHorseIndex !== -1)
      blockFrontPlotAreas.push(
        makeBlockedPlotArea(
          lastBlockFrontHorseIndexChangedTime,
          lastFrameTime,
          lastBlockFrontHorseIndex,
        ),
      );
    if (lastTemptationMode !== 0)
      temptationModePlotAreas.push(
        makeTemptationModePlotArea(
          lastTemptationModeChangedTime,
          lastFrameTime,
          lastTemptationMode,
        ),
      );

    const plotLines: MarkLine1DDataItemOption[] = [
      {
        xAxis: raceData.horseResult[frameOrder!].finishTimeRaw,
        name: '完赛',
        lineStyle: { color: '#dc2626', type: [8, 3, 1, 3] },
      },
    ];
    if (lastSpurtStartDistance > 0) {
      plotLines.push({
        xAxis: lastSpurtStartTime,
        name: '终盘冲刺',
        lineStyle: { color: '#0f766e', type: [8, 3] },
      });
    }

    const options: ECOption = {
      grid: [{ height: '45%' }, { top: '60%', height: '30%' }],
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      xAxis: [
        {
          name: '时间 (s)',
          nameLocation: 'middle',
          nameGap: 26,
          type: 'value',
          min: 'dataMin',
          max: 'dataMax',
        },
        {
          gridIndex: 1,
          type: 'value',
          position: 'top',
          min: 'dataMin',
          max: 'dataMax',
        },
      ],
      yAxis: [{ type: 'value' }, { gridIndex: 1, type: 'value' }],
      legend: { show: true },
      series: [
        {
          name: '速度',
          data: raceData.frame.map((frame) => [
            frame.time,
            frame.horseFrame[frameOrder!].speed,
          ]),
          type: 'line',
          markLine: {
            symbol: 'none',
            label: { position: 'end', formatter: '{b}' },
            lineStyle: { type: 'solid' },
            data: [
              ...(this.state.showSkills ? skillPlotLines : []),
              ...(this.state.showTargetedSkills
                ? skillTargetedSkillPlotLines
                : []),
              ...(this.state.showOtherRaceEvents ? otherEventsPlotLines : []),
              ...plotLines,
            ],
          },
          markArea: {
            label: { position: 'inside', rotate: 90 },
            emphasis: { label: { position: 'inside', rotate: 90 } },
            data: [
              ...(this.state.showBlocks ? blockFrontPlotAreas : []),
              ...(this.state.showTemptationMode ? temptationModePlotAreas : []),
            ],
          },
        },
        {
          name: '体力',
          data: raceData.frame.map((frame) => [
            frame.time,
            frame.horseFrame[frameOrder!].hp,
          ]),
          type: 'line',
          smooth: true,
        },
        {
          xAxisIndex: 1,
          yAxisIndex: 1,
          name: '速度变化',
          data: deltaSpeed,
          type: 'line',
          smooth: true,
        },
        {
          xAxisIndex: 1,
          yAxisIndex: 1,
          name: '体力变化',
          data: deltaHp,
          type: 'line',
          smooth: true,
        },
      ],
      tooltip: { trigger: 'axis' },
      dataZoom: { type: 'slider', xAxisIndex: [0, 1] },
    };

    return (
      <div className="uma-task-card p-4">
        <EChartsReactCore
          echarts={echarts}
          option={{
            ...options,
            textStyle: { fontFamily: UI_FONT_FAMILY },
            animation: false,
          }}
          style={{ height: '660px' }}
        />
      </div>
    );
  }

  renderOtherRaceEventsList() {
    const groupedEvents = _.groupBy(
      this.props.raceData.event
        .map((e) => e.event!)
        .filter((e) => otherRaceEventLabels.has(e.type!)),
      (e) => e.frameTime!,
    );

    const data: CompeteTableData[] = _.values(groupedEvents).map((events) => {
      const time = events[0].frameTime!;
      return {
        time: time,
        type: otherRaceEventLabels.get(events[0].type!)!,
        charas: events.map((e) => {
          const frameOrder = e.param[0];
          return {
            displayName: this.displayNames(
              this.props.raceHorseInfo,
              this.props.raceData,
            )[frameOrder],
          };
        }),
      };
    });

    if (data.length === 0)
      return (
        <div className="uma-task-card py-12 text-center text-data text-slate-500">
          本场无特殊比赛事件
        </div>
      );

    return (
      <div className="uma-task-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200/80 tabular-nums">
            <thead className="bg-slate-50/90 text-caption text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  时间 (s)
                </th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  事件类型
                </th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  涉及马娘
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {data.map((row) => (
                <tr key={row.time} className="hover:bg-slate-50/80">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-label font-semibold text-slate-700">
                    {row.time.toFixed(2)}s
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-label">
                    <span className="inline-flex rounded-md border border-teal-200/80 bg-teal-50 px-2 py-0.5 text-caption font-semibold text-teal-800">
                      {row.type}
                    </span>
                  </td>
                  <td className="space-y-1 px-4 py-3 text-label text-slate-700">
                    {row.charas.map((c, idx) => (
                      <div key={idx}>{c.displayName}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  renderCharaList() {
    if (
      !Array.isArray(this.props.raceHorseInfo) ||
      this.props.raceHorseInfo.length === 0
    ) {
      return (
        <div className="uma-task-card py-12 text-center text-data text-slate-500">
          当前记录缺少出赛马娘明细
        </div>
      );
    }

    const raceInstanceId = this.props.raceMetaInfo?.race_instance_id;
    const course = resolveCourseData(this.props.umdb, raceInstanceId);
    const groundType = resolveGroundType(
      raceInstanceId != null
        ? this.props.umdb.raceInstances[raceInstanceId]?.groundType
        : undefined,
      course,
    );
    const groundCondition = this.props.raceMetaInfo?.ground_condition ?? -1;
    const speedCourseText =
      course?.courseSetStatus && course.courseSetStatus.length > 0
        ? course.courseSetStatus
            .map((statusId) => courseStatusLabels[statusId] ?? `${statusId}`)
            .join('/')
        : '无';

    const rows: CharaTableData[] = this.props.raceHorseInfo
      .flatMap((data, index) => {
        const frameOrder = this.resolveFrameOrder(data, index);
        const horseResult = this.props.raceData.horseResult[frameOrder];
        if (!horseResult) return [];
        const trainedCharaData = fromRaceHorseData(data, UMDB.skills);
        const finalHp =
          _.last(this.props.raceData.frame)?.horseFrame?.[frameOrder]?.hp ?? 0;
        const greenSkillBonuses = collectGreenSkillBonuses(
          this.props.raceData,
          frameOrder,
          this.props.umdb,
        );

        return [
          {
            trainedChara: trainedCharaData,
            chara: this.props.umdb.charas[trainedCharaData.charaId],
            iconPath: this.telemetryIconPathByFrameOrder(
              this.props.raceHorseInfo,
            )[frameOrder],
            frameOrder: frameOrder + 1,
            finishOrder: horseResult.finishOrder! + 1,
            finalHp,
            horseResultData: horseResult,
            popularity: data['popularity'] ?? 0,
            popularityMarks: Array.isArray(data['popularity_mark_rank_array'])
              ? data['popularity_mark_rank_array']
              : [],
            motivation: data['motivation'] ?? 0,
            activatedSkills: getCharaActivatedSkillIds(
              this.props.raceData,
              frameOrder,
            ),
            adjustedStats: calculateAdjustedHorseStats(
              trainedCharaData,
              Number(data['motivation'] ?? 0),
              horseResult.runningStyle,
              groundType,
              groundCondition,
              course,
              greenSkillBonuses,
            ),
          },
        ];
      })
      .sort((a, b) => a.finishOrder - b.finishOrder);

    return (
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-caption text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1">
              <span className="text-slate-500">赛道门槛属性</span>
              <strong className="font-semibold text-slate-900">
                {speedCourseText}
              </strong>
            </span>
            <span className="rounded-lg bg-slate-100 px-2 py-1 text-slate-500">
              属性下行为折算实效，悬停看计算明细
            </span>
          </div>
          <span className="tabular-nums text-slate-500">
            共 {rows.length} 匹出赛
          </span>
        </div>
        <div className="uma-task-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80 text-label tabular-nums">
              <thead className="bg-slate-50/90 text-caption text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 text-left font-medium">名次</th>
                  <th className="px-2.5 py-2.5 text-center font-medium">
                    马号
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">角色</th>
                  <th className="px-3 py-2.5 text-left font-medium">训练员</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    完赛时间
                  </th>
                  <th className="px-2.5 py-2.5 text-right font-medium">
                    剩余体力
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">
                    跑法 / 干劲
                  </th>
                  <th className="px-2.5 py-2.5 text-left font-medium">人气</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">评分</th>
                  <th className="px-2.5 py-2.5 text-right font-medium text-sky-700">
                    速
                  </th>
                  <th className="px-2.5 py-2.5 text-right font-medium text-rose-700">
                    耐
                  </th>
                  <th className="px-2.5 py-2.5 text-right font-medium text-amber-700">
                    力
                  </th>
                  <th className="px-2.5 py-2.5 text-right font-medium text-pink-700">
                    根
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium text-emerald-700">
                    智
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {rows.map((row, idx) => {
                  const rankBadgeClass = finishRankBadgeClass(row.finishOrder);
                  return (
                    <tr
                      key={idx}
                      className="transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-caption font-bold ${rankBadgeClass}`}
                        >
                          {row.finishOrder}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-center font-medium text-slate-500">
                        {row.frameOrder}
                      </td>
                      <td className="px-3 py-2 text-slate-900">
                        {row.chara ? (
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="flex h-10 w-10 flex-none items-center justify-center">
                              {row.iconPath ? (
                                <AssetIcon
                                  path={row.iconPath}
                                  alt={row.chara.name ?? ''}
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <div className="h-8 w-8 rounded-full bg-slate-200" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                {row.chara.name}
                              </div>
                              <div className="truncate text-caption text-slate-500">
                                {
                                  this.props.umdb.cards[row.trainedChara.cardId]
                                    ?.name
                                }
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="italic text-slate-400">
                            {unknownCharaTag}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {row.trainedChara.viewerId
                          ? row.trainedChara.viewerName
                          : '-'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="font-mono font-semibold text-slate-800">
                          {UMDatabaseUtils.formatTime(
                            row.horseResultData.finishTime!,
                          )}
                        </div>
                        <div className="font-mono text-caption text-slate-400">
                          {UMDatabaseUtils.formatTime(
                            row.horseResultData.finishTimeRaw!,
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-medium text-slate-700">
                        {Math.round(row.finalHp)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-caption font-medium text-slate-700">
                            {runningStyleLabel(
                              row.horseResultData,
                              row.activatedSkills,
                            )}
                          </span>
                          <span className="text-caption text-slate-500">
                            {UMDatabaseUtils.motivationLabels[row.motivation]}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-slate-600">
                        <span className="mr-1 font-semibold text-slate-800">
                          {row.popularity}
                        </span>
                        <span className="text-caption text-slate-400">
                          {row.popularityMarks
                            .map(UMDatabaseUtils.getPopularityMark)
                            .join(' ')}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-medium text-slate-700">
                        {row.trainedChara.rankScore}
                      </td>
                      <td className="px-2.5 py-2">
                        {this.renderStatCell(
                          row.trainedChara.speed,
                          row.adjustedStats,
                          'speed',
                          `赛道加成 ${(row.adjustedStats.speedCourseBonus * 100).toFixed(0)}% / 场地修正 ${row.adjustedStats.speedGroundAdjustment}`,
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        {this.renderStatCell(
                          row.trainedChara.stamina,
                          row.adjustedStats,
                          'stamina',
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        {this.renderStatCell(
                          row.trainedChara.pow,
                          row.adjustedStats,
                          'pow',
                          `场 ${row.adjustedStats.powerGroundAdjustment}`,
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        {this.renderStatCell(
                          row.trainedChara.guts,
                          row.adjustedStats,
                          'guts',
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {this.renderStatCell(
                          row.trainedChara.wiz,
                          row.adjustedStats,
                          'wiz',
                          `跑法 x${formatStatValue(
                            row.adjustedStats.runningStyleCoefficient,
                          )}`,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- Graph Rendering Helpers ---
  renderGlobalRaceDistanceDiffGraph() {
    const series: Record<number, LineSeriesOption> = _.mapValues(
      this.displayNames(this.props.raceHorseInfo, this.props.raceData),
      (name) =>
        ({
          name: name,
          data: [],
          type: 'line',
          smooth: true,
        }) as LineSeriesOption,
    );

    this.props.raceData.frame.forEach((frame) => {
      const time = frame.time!;
      const minDistance = _.min(frame.horseFrame.map((hf) => hf.distance!))!;
      const maxDistance = _.max(frame.horseFrame.map((hf) => hf.distance!))!;
      const baseDistance = (minDistance + maxDistance) / 2;
      frame.horseFrame.forEach((horseFrame, frameOrder) => {
        series[frameOrder].data!.push([
          this.state.diffGraphUseDistanceAsXAxis ? baseDistance : time,
          horseFrame.distance! - baseDistance,
        ]);
      });
    });

    const options: ECOption = {
      xAxis: {
        name: this.state.diffGraphUseDistanceAsXAxis
          ? '基准距离 (m)'
          : '时间 (s)',
        nameLocation: 'middle',
        nameGap: 26,
        type: 'value',
        min: 'dataMin',
        max: 'dataMax',
      },
      yAxis: { type: 'value', name: '相对距离差 (m)' },
      legend: { show: true, type: 'scroll' },
      series: _.values(series),
      tooltip: { trigger: 'axis' },
      dataZoom: { type: 'slider' },
    };

    return (
      <div>
        {this.renderAxisModeSwitch()}
        <div className="uma-task-card w-full p-4">
          <EChartsReactCore
            echarts={echarts}
            option={{
              ...options,
              textStyle: { fontFamily: UI_FONT_FAMILY },
              animation: false,
            }}
            style={{ height: '440px' }}
          />
        </div>
      </div>
    );
  }

  renderGlobalRaceSpeedGraph() {
    const series: Record<number, LineSeriesOption> = _.mapValues(
      this.displayNames(this.props.raceHorseInfo, this.props.raceData),
      (name) =>
        ({
          name: name,
          data: [],
          type: 'line',
          smooth: true,
          symbol: 'none',
        }) as LineSeriesOption,
    );

    this.props.raceData.frame.forEach((frame) => {
      const time = frame.time!;
      const minDistance = _.min(frame.horseFrame.map((hf) => hf.distance!))!;
      const maxDistance = _.max(frame.horseFrame.map((hf) => hf.distance!))!;
      const baseDistance = (minDistance + maxDistance) / 2;
      frame.horseFrame.forEach((horseFrame, frameOrder) => {
        series[frameOrder].data!.push([
          this.state.diffGraphUseDistanceAsXAxis ? baseDistance : time,
          horseFrame.speed! / 100,
        ]);
      });
    });

    const options: ECOption = {
      xAxis: {
        name: this.state.diffGraphUseDistanceAsXAxis
          ? '基准距离 (m)'
          : '时间 (s)',
        nameLocation: 'middle',
        nameGap: 26,
        type: 'value',
        min: 'dataMin',
        max: 'dataMax',
      },
      yAxis: { type: 'value', name: '速度 (m/s)', scale: true },
      legend: { show: true, type: 'scroll' },
      series: _.values(series),
      tooltip: {
        trigger: 'axis',
        valueFormatter: (value) => (value as number).toFixed(2),
      },
      dataZoom: { type: 'slider' },
    };

    return (
      <div>
        {this.renderAxisModeSwitch()}
        <div className="uma-task-card p-4">
          <EChartsReactCore
            echarts={echarts}
            option={{
              ...options,
              textStyle: { fontFamily: UI_FONT_FAMILY },
              animation: false,
            }}
            style={{ height: '440px' }}
          />
        </div>
      </div>
    );
  }

  renderGlobalRaceHpGraph() {
    const series: Record<number, LineSeriesOption> = _.mapValues(
      this.displayNames(this.props.raceHorseInfo, this.props.raceData),
      (name) =>
        ({
          name: name,
          data: [],
          type: 'line',
          smooth: true,
          symbol: 'none',
        }) as LineSeriesOption,
    );

    this.props.raceData.frame.forEach((frame) => {
      const time = frame.time!;
      const minDistance = _.min(frame.horseFrame.map((hf) => hf.distance!))!;
      const maxDistance = _.max(frame.horseFrame.map((hf) => hf.distance!))!;
      const baseDistance = (minDistance + maxDistance) / 2;
      frame.horseFrame.forEach((horseFrame, frameOrder) => {
        series[frameOrder].data!.push([
          this.state.diffGraphUseDistanceAsXAxis ? baseDistance : time,
          horseFrame.hp!,
        ]);
      });
    });

    const options: ECOption = {
      xAxis: {
        name: this.state.diffGraphUseDistanceAsXAxis
          ? '基准距离 (m)'
          : '时间 (s)',
        nameLocation: 'middle',
        nameGap: 26,
        type: 'value',
        min: 'dataMin',
        max: 'dataMax',
      },
      yAxis: { type: 'value', name: '体力 (HP)' },
      legend: { show: true, type: 'scroll' },
      series: _.values(series),
      tooltip: {
        trigger: 'axis',
        valueFormatter: (value) => (value as number).toFixed(0),
      },
      dataZoom: { type: 'slider' },
    };

    return (
      <div>
        {this.renderAxisModeSwitch()}
        <div className="uma-task-card p-4">
          <EChartsReactCore
            echarts={echarts}
            option={{
              ...options,
              textStyle: { fontFamily: UI_FONT_FAMILY },
              animation: false,
            }}
            style={{ height: '440px' }}
          />
        </div>
      </div>
    );
  }

  renderDetailAnalysis() {
    const toggleItems = [
      { label: '自身技能', key: 'showSkills' as const },
      { label: '受击技能', key: 'showTargetedSkills' as const },
      { label: '前方阻挡', key: 'showBlocks' as const },
      { label: '焦躁状态', key: 'showTemptationMode' as const },
      { label: '赛道事件', key: 'showOtherRaceEvents' as const },
    ];

    return (
      <div className="space-y-4">
        <div className="uma-task-card p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
              <label
                htmlFor="detail-analysis-chara"
                className="shrink-0 text-label font-semibold text-slate-700"
              >
                目标马娘
              </label>
              <select
                id="detail-analysis-chara"
                className="min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-label font-medium text-slate-800 focus:border-emerald-400 focus:bg-white lg:max-w-md"
                onChange={(e) =>
                  this.setState({
                    selectedCharaFrameOrder: e.target.value
                      ? parseInt(e.target.value, 10)
                      : undefined,
                  })
                }
                value={this.state.selectedCharaFrameOrder ?? ''}
              >
                <option value="">请选择马娘</option>
                {Object.entries(
                  this.displayNames(
                    this.props.raceHorseInfo,
                    this.props.raceData,
                  ),
                ).map(([frameOrder, displayName]) => (
                  <option key={frameOrder} value={frameOrder}>
                    {displayName}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {toggleItems.map((item) => {
                const active = this.state[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      this.setState({
                        [item.key]: !active,
                      } as Pick<RaceDataPresenterState, typeof item.key>)
                    }
                    className={`rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
                      active
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {this.state.selectedCharaFrameOrder !== undefined ? (
          this.renderGraphs()
        ) : (
          <div className="uma-task-card py-12 text-center text-data text-slate-500">
            请在上方选择一匹马娘查看详细曲线
          </div>
        )}
      </div>
    );
  }

  renderTabs() {
    const tabs: { id: TabType; label: string }[] = [
      { id: 'summary', label: '出赛表' },
      { id: 'diff', label: '距离差' },
      { id: 'speed', label: '速度曲线' },
      { id: 'hp', label: '体力曲线' },
      { id: 'events', label: '比赛事件' },
      { id: 'detail_analysis', label: '单马分析' },
    ];

    return (
      <div className="border-b border-slate-200/80 pb-2.5">
        <nav
          className="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-200/65 p-1"
          aria-label="比赛详情标签"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={this.state.activeTab === tab.id}
              onClick={() => this.setState({ activeTab: tab.id })}
              className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-label font-semibold transition-colors ${
                this.state.activeTab === tab.id
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>
    );
  }

  render() {
    const raceVersion = this.props.raceData.header?.version ?? 0;
    return (
      <div className="space-y-4">
        {raceVersion > supportedRaceDataVersion && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-label text-amber-900">
            当前 RaceData 版本（{raceVersion}
            ）高于已适配版本（{supportedRaceDataVersion}
            ），部分数据解析可能不完整。
          </div>
        )}

        {this.props.showLegacyPage ? (
          <>
            {this.renderTabs()}

            <div className="min-h-[480px]">
              {this.state.activeTab === 'summary' && this.renderCharaList()}
              {this.state.activeTab === 'diff' &&
                this.renderGlobalRaceDistanceDiffGraph()}
              {this.state.activeTab === 'speed' &&
                this.renderGlobalRaceSpeedGraph()}
              {this.state.activeTab === 'hp' && this.renderGlobalRaceHpGraph()}
              {this.state.activeTab === 'events' &&
                this.renderOtherRaceEventsList()}
              {this.state.activeTab === 'detail_analysis' &&
                this.renderDetailAnalysis()}
            </div>
          </>
        ) : (
          this.renderTelemetryOverview()
        )}
      </div>
    );
  }
}

export default RaceDataPresenter;
