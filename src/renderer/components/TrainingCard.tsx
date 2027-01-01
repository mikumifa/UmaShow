/* eslint-disable no-nested-ternary */
import { AlertTriangle, TrendingUp } from 'lucide-react';
import { type ComponentType } from 'react';
import { uafTarget, type UafData } from '../../constant/uaf';
import { getUafSportIconPath } from '../../constant/uafIcons';
import { UafAdvice, type uafTrainingPreview } from './scenarios/uaf/UafStatus';
import {
  TrainingCommand,
  COMMAND_NAME_MAP,
  PartnerStats,
  COMMAND_TARGET_TYPE_MAP,
  LiveCommands,
  type ArcData,
  type CharStats,
  type NoteStat,
} from '../../types/gameTypes';
import { UMDB } from '../utils/umdb';
import assetUrl from '../utils/assetUrl';
import {
  formatArcSelectionEffect,
  getArcSelectionEffectIconPath,
} from '../../constant/arc';
import { getSupportCardSpecialtySummary } from '../../utils/supportCardSpecialty';
import FailureRateBadge from './FailureRateBadge';
import createImageIcon from './Icon';
import { NOTE_STYLES, type NoteType } from './scenarios/idolCup/NoteStyles';
import MinNoteTransfer, {
  getMinNoteTypes,
} from './scenarios/idolCup/MinNoteTransfer';
import { useMonteCarloRecommendation } from './MonteCarloProvider';
import {
  RecommendationScoreFooter,
  rankRecommendationActions,
} from './RecommendationRank';

const UMA_AI_TRAIN_INDEX = new Map<number, number>([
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
  [1101, 0],
  [1102, 1],
  [1103, 2],
  [1104, 3],
  [1105, 4],
  [901, 0],
  [902, 2],
  [906, 4],
]);

export interface TargetConfig {
  label: string;
  icon: ComponentType<any>;
  color: string;
  bg: string;
}
export enum TARGET_TYPE {
  SPEED = 1,
  STAMINA = 2,
  POWER = 3,
  GUTS = 4,
  WIZ = 5,
  VITAL = 10,
  SKILL_PTS = 30,
  UNKNOWN = 0,
}

export const getStatConfig = (typeId: number) => {
  switch (typeId) {
    case TARGET_TYPE.SPEED:
      return {
        label: '速度',
        icon: createImageIcon('./icons/status/speed.png'),
        color: 'blue',
        bg: 'bg-blue-500',
        text: 'text-blue-600',
        border: 'border-blue-300',
      };
    case TARGET_TYPE.STAMINA:
      return {
        label: '耐力',
        icon: createImageIcon('./icons/status/stamina.png'),
        color: 'rose',
        bg: 'bg-rose-400',
        text: 'text-rose-600',
        border: 'border-rose-300',
      };
    case TARGET_TYPE.POWER:
      return {
        label: '力量',
        icon: createImageIcon('./icons/status/power.png'),
        color: 'orange',
        bg: 'bg-orange-500',
        text: 'text-orange-600',
        border: 'border-orange-300',
      };
    case TARGET_TYPE.GUTS:
      return {
        label: '毅力',
        icon: createImageIcon('./icons/status/guts.png'),
        color: 'pink',
        bg: 'bg-pink-500',
        text: 'text-pink-600',
        border: 'border-pink-300',
      };
    case TARGET_TYPE.WIZ:
      return {
        label: '智力',
        icon: createImageIcon('./icons/status/wiz.png'),
        color: 'emerald',
        bg: 'bg-emerald-500',
        text: 'text-emerald-600',
        border: 'border-emerald-300',
      };
    case TARGET_TYPE.SKILL_PTS:
      return {
        label: 'PT',
        icon: createImageIcon('./icons/status/vital.png'),
        color: 'amber',
        bg: 'bg-amber-400',
        text: 'text-amber-700',
        border: 'border-amber-200',
      };
    case TARGET_TYPE.VITAL:
      return {
        label: '体力',
        icon: TrendingUp,
        color: 'green',
        bg: 'bg-green-500',
        text: 'text-green-600',
        border: 'border-green-300',
      };
    default:
      return {
        label: '未知',
        icon: AlertTriangle,
        color: 'gray',
        bg: 'bg-gray-500',
        text: 'text-gray-600',
        border: 'border-gray-300',
      };
  }
};

const PERFORMANCE_TYPE_MAP: Record<number, NoteType> = {
  1: 'da',
  2: 'pa',
  3: 'vo',
  4: 'vi',
  5: 'me',
};

const formatSigned = (value: number) => (value > 0 ? `+${value}` : `${value}`);
const formatPercent = (value: number) => `${(value * 100).toFixed(1)}%`;
const ARC_STAR_GAUGE_MAX = 3;

const clampArcStarGauge = (value: number) =>
  Math.min(ARC_STAR_GAUGE_MAX, Math.max(0, value));

const arcGainFontSize = (value: number) => {
  if (value >= 10) return 'text-2xl';
  if (value >= 8) return 'text-xl';
  if (value >= 6) return 'text-lg';
  if (value >= 4) return 'text-base';
  return 'text-data';
};

function ArcStarGauge({
  current,
  preview,
  blocked,
}: {
  current: number;
  preview: number;
  blocked: boolean;
}) {
  const safeCurrent = clampArcStarGauge(current);
  const safePreview = clampArcStarGauge(preview);
  const gain = safePreview - safeCurrent;
  const title = blocked
    ? `群星槽 ${safeCurrent}/${ARC_STAR_GAUGE_MAX}（本次训练无法提升）`
    : `群星槽 ${safeCurrent} → ${safePreview}（本次训练 +${gain}）`;

  return (
    <div
      className="flex h-10 w-3 shrink-0 flex-col-reverse gap-1"
      title={title}
    >
      {Array.from({ length: ARC_STAR_GAUGE_MAX }, (_, index) => {
        const previewStyles = [
          'border-[#FFD53C] bg-[#FFD53C]',
          'border-[#FFAB30] bg-[#FFAB30]',
          'border-[#FF852C] bg-[#FF852C]',
        ];
        let fill = 'border-[#EBEAEF] bg-[#EBEAEF]';
        if (index < safeCurrent) {
          fill = previewStyles[index];
        } else if (index < safePreview) {
          fill = blocked
            ? 'border-[#EBEAEF] bg-[#EBEAEF]'
            : 'border-[#33F116] bg-[#33F116]';
        }
        return (
          <span
            key={index}
            className={`w-full flex-1 rounded-[2px] border ${fill}`}
          />
        );
      })}
    </div>
  );
}

const getFiveStatStrength = (
  params: Array<{ targetType: number; value: number }>,
) =>
  params
    .filter(
      (param) =>
        param.targetType >= TARGET_TYPE.SPEED &&
        param.targetType <= TARGET_TYPE.WIZ &&
        param.value > 0,
    )
    .reduce((sum, param) => sum + param.value, 0);

const getStatKeyNameByTarget = (targetType: number) => {
  switch (targetType) {
    case TARGET_TYPE.SPEED:
      return 'speed';
    case TARGET_TYPE.STAMINA:
      return 'stamina';
    case TARGET_TYPE.POWER:
      return 'power';
    case TARGET_TYPE.GUTS:
      return 'guts';
    case TARGET_TYPE.WIZ:
      return 'wiz';
    case TARGET_TYPE.SKILL_PTS:
      return 'skillPoint';
    default:
      return null;
  }
};

export function StatTile({ value }: { value: number }) {
  return (
    <div className="flex flex-col w-auto min-w-[64px]">
      <div className="rounded-lg px-2 py-1 h-12 flex items-center justify-end">
        <span className="text-xl font-bold tabular-nums text-gray-700 leading-none">
          {value}
        </span>
      </div>
    </div>
  );
}

export function arcTrainingPreview(
  command: TrainingCommand,
  partnerStats: PartnerStats,
  arcData?: ArcData,
) {
  const arcCharaIdByTargetId = new Map(
    (arcData?.evaluationInfo ?? []).map((item) => [
      item.targetId,
      item.charaId,
    ]),
  );
  const arcRivalByCharaId = new Map(
    (arcData?.rivals ?? []).map((rival) => [rival.charaId, rival]),
  );
  const getArcCharaId = (position: number) =>
    arcCharaIdByTargetId.get(position) ??
    (position >= 1000 ? position : undefined);
  const isTagTrainingPartner = (position: number) => {
    const partner = partnerStats.find((item) => item.position === position);
    const supportCard = partner?.supportCardId
      ? UMDB.supportCards[partner.supportCardId]
      : undefined;
    return Boolean(
      partner &&
        supportCard &&
        partner.evaluation >= 80 &&
        COMMAND_TARGET_TYPE_MAP[supportCard.commandId ?? 0] ===
          COMMAND_TARGET_TYPE_MAP[command.commandId],
    );
  };
  const tagTrainingPartnerCount =
    command.trainingPartners.filter(isTagTrainingPartner).length;
  const hasRainbowSupport =
    command.isEnable !== 0 && tagTrainingPartnerCount > 0;
  const getArcGaugeState = (position: number) => {
    const arcCharaId = getArcCharaId(position);
    const arcRival = arcCharaId ? arcRivalByCharaId.get(arcCharaId) : undefined;
    if (!arcRival) return null;
    const blocked = Boolean(
      arcData?.allRivalBoostBlocked ||
        arcData?.rivalBoostBlockedCharaIds.includes(arcRival.charaId),
    );
    let gain = 1;
    if (blocked || arcRival.rivalBoost >= ARC_STAR_GAUGE_MAX) {
      gain = 0;
    } else if (arcData?.spTagBoostType === 1) {
      gain = isTagTrainingPartner(position) ? 2 : 1;
    } else if (arcData?.spTagBoostType === 2) {
      gain = tagTrainingPartnerCount > 0 ? 2 : 1;
    } else if (arcData?.spTagBoostType === 3) {
      gain = tagTrainingPartnerCount > 0 ? tagTrainingPartnerCount + 1 : 1;
    }
    const preview = clampArcStarGauge(arcRival.rivalBoost + gain);
    return {
      arcCharaId,
      arcRival,
      blocked,
      preview,
      gain: preview - clampArcStarGauge(arcRival.rivalBoost),
    };
  };
  return {
    getArcCharaId,
    getArcGaugeState,
    hasRainbowSupport,
    isTagTrainingPartner,
  };
}

export default function TrainingCard({
  command,
  partnerStats,
  liveCommands,
  onHoverChange,
  currentStats,
  currentNoteStat,
  warningNoteTypes,
  liveSpecialtyRateBonus,
  arcData,
  uafData,
  uafPreview,
  currentBoard = true,
}: {
  command: TrainingCommand;
  partnerStats: PartnerStats;
  liveCommands?: LiveCommands;
  onHoverChange?: (command: TrainingCommand, isHovering: boolean) => void;
  currentStats?: CharStats;
  currentNoteStat?: NoteStat;
  warningNoteTypes?: NoteType[];
  liveSpecialtyRateBonus?: number;
  arcData?: ArcData;
  uafData?: UafData;
  uafPreview?: ReturnType<typeof uafTrainingPreview>;
  currentBoard?: boolean;
}) {
  const { settings, capturedState, result } = useMonteCarloRecommendation();
  const isDisabled = command.isEnable === 0;
  const name = COMMAND_NAME_MAP[command.commandId] || `禁用`;
  const arcCommand = arcData?.commandInfo.find(
    (item) => item.commandId === command.commandId,
  );
  const sport = uafTarget(command.commandId);
  const uafCommand = uafData?.commandInfo.find(
    (item) => item.commandId === command.commandId,
  );
  // UAF can add attributes not present in home_info (same-color links),
  // as well as change the cost. Show the complete net outcome once.
  const params = sport
    ? [1, 2, 3, 4, 5, 30, 10].map((targetType) => ({
        targetType,
        value: [...command.params, ...(uafCommand?.params ?? [])]
          .filter((p) => p.targetType === targetType)
          .reduce((n, p) => n + p.value, 0),
      }))
    : command.params;
  const arcParamsByTarget = new Map(
    (arcCommand?.params ?? []).map((param) => [param.targetType, param.value]),
  );

  const gains = params.filter((p) => p.value > 0 && p.targetType !== 10);
  const costs = params.filter((p) => p.value < 0);
  const recovery = params.filter((p) => p.targetType === 10 && p.value > 0);
  const fiveStatStrength =
    getFiveStatStrength(params) + getFiveStatStrength(arcCommand?.params ?? []);
  const mainConfig = getStatConfig(COMMAND_TARGET_TYPE_MAP[command.commandId]);

  // live command info
  const liveCommand = liveCommands?.find(
    (live) => live.commandId === command.commandId,
  );
  const liveParamsByTarget = new Map(
    (liveCommand?.params ?? []).map((p) => [p.targetType, p.value]),
  );
  const performanceGains = (liveCommand?.performance ?? []).filter(
    (p) => p.value !== 0,
  );
  const previewNoteStat =
    currentNoteStat && performanceGains.length > 0
      ? {
          da: { ...currentNoteStat.da },
          pa: { ...currentNoteStat.pa },
          vo: { ...currentNoteStat.vo },
          vi: { ...currentNoteStat.vi },
          me: { ...currentNoteStat.me },
        }
      : null;
  performanceGains.forEach((p) => {
    const noteType = PERFORMANCE_TYPE_MAP[p.performanceType];
    if (!noteType || !previewNoteStat) return;
    previewNoteStat[noteType].value += p.value;
  });
  const currentMinNotes = getMinNoteTypes(currentNoteStat);
  const previewMinNotes = getMinNoteTypes(previewNoteStat ?? currentNoteStat);
  const hasPositiveImpact = gains.length > 0 || performanceGains.length > 0;
  const mainStatKey =
    getStatKeyNameByTarget(COMMAND_TARGET_TYPE_MAP[command.commandId]) ??
    getStatKeyNameByTarget(
      command.params.find((p) => p.value > 0)?.targetType ??
        TARGET_TYPE.UNKNOWN,
    );
  type MainStatKey = Exclude<keyof CharStats, 'skillPoint'>;
  let mainStatValue: number | undefined;
  if (!currentStats || !mainStatKey) {
    mainStatValue = undefined;
  } else if (mainStatKey === 'skillPoint') {
    mainStatValue = currentStats.skillPoint;
  } else {
    mainStatValue = currentStats[mainStatKey as MainStatKey].value;
  }

  const { getArcCharaId, getArcGaugeState, hasRainbowSupport } =
    arcTrainingPreview(command, partnerStats, arcData);
  const hasArcFriend9043 = Boolean(
    arcData &&
      command.trainingPartners.some(
        (position) => getArcCharaId(position) === 9043,
      ),
  );
  const arcChargeGain = command.trainingPartners.reduce(
    (sum, position) => sum + (getArcGaugeState(position)?.gain ?? 0),
    0,
  );
  const arcFullCount = command.trainingPartners.reduce((count, position) => {
    const gaugeState = getArcGaugeState(position);
    return (
      count +
      (gaugeState &&
      gaugeState.gain > 0 &&
      gaugeState.preview === ARC_STAR_GAUGE_MAX
        ? 1
        : 0)
    );
  }, 0);
  const recommendationAvailable = Boolean(
    currentBoard &&
      settings.enabled &&
      capturedState &&
      result?.ok &&
      !isDisabled &&
      (sport
        ? capturedState.scenarioId === 7
        : capturedState.scenarioId === 6 || capturedState.scenarioId === 9),
  );
  const trainIndex = sport
    ? sport - 1
    : UMA_AI_TRAIN_INDEX.get(command.commandId);
  const rankedRecommendations = recommendationAvailable
    ? rankRecommendationActions(result)
    : [];
  const recommendation = rankedRecommendations.find(
    ({ action }) => action.train === trainIndex,
  );
  let cardStateClass = `border-white hover:border-${mainConfig.color}-300 hover:-translate-y-1 shadow-md hover:shadow-xl bg-gradient-to-br from-gray-50 to-gray-100`;
  if (isDisabled) {
    cardStateClass =
      'border-gray-300 bg-gray-100 grayscale cursor-not-allowed opacity-60';
  } else if (sport && recommendation?.isBest) {
    cardStateClass = 'border-amber-400 bg-amber-50 shadow-md';
  }

  const card = (
    <button
      disabled={isDisabled}
      type="button"
      onMouseEnter={() => onHoverChange?.(command, true)}
      onMouseLeave={() => onHoverChange?.(command, false)}
      className={`
        relative z-10 group flex h-full w-full flex-col items-stretch text-left
        border-4 rounded-xl transition-ui duration-150
        ${cardStateClass}
      `}
    >
      {/* Level Badge */}
      {command.level > 0 && (
        <div className="absolute -top-3 -left-3 bg-yellow-400 text-yellow-900 border-2 border-white rounded-full w-8 h-8 flex items-center justify-center font-bold text-data shadow z-10">
          Lv{command.level}
        </div>
      )}

      {/* Failure Rate */}
      {command.failureRate > 0 && (
        <FailureRateBadge failureRate={command.failureRate} />
      )}

      <div
        className={`h-20 rounded-t-lg flex items-center justify-center overflow-hidden relative ${mainConfig.bg} bg-opacity-10`}
      >
        {sport ? (
          <img
            src={getUafSportIconPath(command.commandId)}
            alt={name}
            className="mb-5 h-12 w-16 object-contain"
          />
        ) : (
          <mainConfig.icon
            size={48}
            className={`opacity-20 ${mainConfig.text}`}
          />
        )}
        <span
          className={`absolute bottom-1 text-body font-semibold ${mainConfig.text}`}
        >
          {sport ? `${mainConfig.label} · ${name}` : name}
        </span>
        {mainStatKey && typeof mainStatValue === 'number' ? (
          <div className="absolute top-1 right-1">
            <StatTile value={mainStatValue} />
          </div>
        ) : null}
        {hasArcFriend9043 ? (
          <img
            src={UMDB.charaIconPath(9043)}
            alt="友人 9043"
            title="友人参与本次训练（9043）"
            className="absolute bottom-1 left-1 z-20 h-8 w-8 object-contain drop-shadow-sm"
          />
        ) : null}
      </div>

      {/* Stats Impact List */}
      <div
        className={`flex-1 space-y-2 bg-white p-3 ${
          command.trainingPartners.length > 0 || recommendation
            ? ''
            : 'rounded-b-lg'
        }`}
      >
        {/* Gains */}
        <div className="space-y-1">
          <MinNoteTransfer
            fromNotes={currentMinNotes}
            toNotes={previewMinNotes}
            warningNotes={warningNoteTypes}
            className="mb-1"
            tooltipMode="training"
          />
          {fiveStatStrength > 0 && (
            <div className="flex items-center justify-between rounded-md border border-sky-100 bg-sky-50/70 px-2 py-1 text-data">
              <div className="flex items-center gap-1 text-sky-700">
                <span className="text-caption font-semibold">
                  {sport && recommendation?.action.xiangtanType
                    ? '换色前总计'
                    : '总'}
                </span>
              </div>
              <span className="text-base font-bold text-sky-700 tabular-nums">
                {formatSigned(fiveStatStrength)}
              </span>
            </div>
          )}
          {arcData ? (
            <div
              className={`grid overflow-visible rounded-md text-data ${
                (arcCommand?.addGlobalExp ?? 0) > 0
                  ? 'grid-cols-3'
                  : 'grid-cols-2'
              }`}
            >
              <div className="flex items-center justify-between gap-1 bg-[#B1EE16] px-2 py-1 text-[#3CA2FF]">
                <span className="text-caption font-semibold">充电</span>
                <span
                  className={`font-bold tabular-nums text-[#FD763C] ${arcGainFontSize(
                    arcChargeGain,
                  )}`}
                >
                  +{arcChargeGain}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 bg-[#FBD8E3] px-2 py-1 text-[#3CA2FF]">
                <span className="text-caption font-semibold">充满</span>
                <span
                  className={`font-bold tabular-nums text-[#FD763C] ${arcGainFontSize(
                    arcFullCount,
                  )}`}
                >
                  +{arcFullCount}
                </span>
              </div>
              {(arcCommand?.addGlobalExp ?? 0) > 0 ? (
                <div className="flex items-center justify-between gap-1 bg-white px-2 py-1 text-[#3CA2FF]">
                  <span className="text-caption font-semibold">适性</span>
                  <span
                    className={`relative z-20 whitespace-nowrap font-bold tabular-nums text-[#FD763C] ${arcGainFontSize(
                      arcCommand?.addGlobalExp ?? 0,
                    )}`}
                  >
                    +{arcCommand?.addGlobalExp ?? 0}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
          {uafPreview && !isDisabled && (
            <div className="flex flex-wrap items-center justify-between gap-1 rounded-md bg-slate-100 px-2 py-1 text-label font-semibold text-slate-700">
              <span>{uafPreview.links} 连携</span>
              <span>竞技 +{uafPreview.gain}</span>
            </div>
          )}
          {sport && isDisabled ? (
            <p className="text-caption">暂不可用</p>
          ) : null}
          {gains.map((p, idx) => {
            const conf = getStatConfig(p.targetType);
            const liveValue = liveParamsByTarget.get(p.targetType) ?? 0;
            const arcValue = arcParamsByTarget.get(p.targetType) ?? 0;
            const scenarioValue = liveValue + arcValue;
            const finalValue = p.value + scenarioValue;
            return (
              <div
                key={idx}
                className="flex items-center justify-between text-data"
              >
                <div className="flex items-center text-gray-600">
                  <span className="text-caption">{conf.label}</span>
                </div>
                {scenarioValue !== 0 ? (
                  <div className="flex items-baseline gap-.5">
                    <span className="text-caption font-semibold text-[#AA6533] tabular-nums">
                      {formatSigned(p.value)}
                    </span>
                    <span className="text-caption font-semibold text-[#9673D7] tabular-nums">
                      {formatSigned(scenarioValue)}
                    </span>
                    <span className="text-caption text-gray-400">=</span>
                    <span className="text-base font-bold text-green-600 tabular-nums">
                      {formatSigned(finalValue)}
                    </span>
                  </div>
                ) : (
                  <span className="font-bold tabular-nums text-green-600">
                    {formatSigned(p.value)}
                  </span>
                )}
              </div>
            );
          })}
          {[...performanceGains]
            .sort((a, b) => a.performanceType - b.performanceType)
            .map((p, idx) => {
              const noteType = PERFORMANCE_TYPE_MAP[p.performanceType];
              const style = noteType ? NOTE_STYLES[noteType] : null;
              const label = style?.label ?? 'Perf';
              return (
                <div
                  key={`perf-${idx}`}
                  className="flex items-center justify-between text-data"
                >
                  <div className="flex items-center gap-1 text-gray-600">
                    <span
                      className={`w-5 h-5 flex-shrink-0 rounded-full bg-white border flex items-center justify-center ring-2 text-caption font-bold ${
                        style
                          ? `${style.border} ${style.ring} ${style.text}`
                          : 'border-gray-200 ring-gray-200 text-gray-500'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                  <div className="flex items-baseline">
                    <span className="text-base font-bold text-green-600 tabular-nums">
                      {formatSigned(p.value)}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Divider */}
        {hasPositiveImpact && (costs.length > 0 || recovery) && (
          <hr className="border-dashed border-gray-200" />
        )}

        {/* Costs / Recovery */}
        <div className="space-y-1">
          {costs.map((p, idx) => {
            const conf = getStatConfig(p.targetType);
            return (
              <div
                key={`cost-${idx}`}
                className="flex items-center justify-between text-caption"
              >
                <span className="text-gray-500">{conf.label}</span>
                <span className="font-bold tabular-nums text-red-500">
                  {p.value}
                </span>
              </div>
            );
          })}
          {recovery.length > 0 && (
            <div className="flex items-center justify-between text-caption">
              <span className="text-gray-500">体力</span>
              <span className="font-bold tabular-nums text-green-500">
                +{recovery[0].value}
              </span>
            </div>
          )}
        </div>
      </div>
      {/* Partners Footer */}
      {command.trainingPartners.length > 0 && (
        <div
          className={`min-h-[54px] flex flex-wrap justify-start gap-1.5 border-t border-gray-100 bg-gray-50 p-2 ${
            recommendation ? '' : 'rounded-b-lg'
          }`}
        >
          {command.trainingPartners.map((p) => {
            const partner = partnerStats.find((c) => c.position === p);
            const arcCharaId = getArcCharaId(p);
            const arcGaugeState = getArcGaugeState(p);
            const arcRival = arcGaugeState?.arcRival;
            const supportCard = partner?.supportCardId
              ? UMDB.supportCards[partner.supportCardId]
              : undefined;
            const progress =
              partner?.supportCardId === 0 && partner?.position >= 1000
                ? null // not a support card but a person -> no progress bar
                : Math.min(100, Math.max(0, partner?.evaluation ?? 0));
            const specialtySummary =
              partner && supportCard
                ? getSupportCardSpecialtySummary({
                    supportCard,
                    exp: partner.exp,
                    limitBreakCount: partner.limitBreak,
                    supportCardLevels: UMDB.supportCardLevels,
                    liveSpecialtyRateBonus,
                  })
                : null;

            const isMatchingTraining =
              COMMAND_TARGET_TYPE_MAP[supportCard?.commandId ?? 0] ===
              COMMAND_TARGET_TYPE_MAP[command.commandId];
            const isMotivated =
              progress !== null && progress >= 80 && isMatchingTraining;
            const rainbowRate = specialtySummary
              ? specialtySummary.targetAppearanceRate
              : null;
            const otherTrainingRate = specialtySummary
              ? specialtySummary.otherAppearanceRate
              : null;
            const absentRate = specialtySummary
              ? specialtySummary.absentRate
              : null;
            const partnerProbabilityLabel =
              rainbowRate !== null &&
              otherTrainingRate !== null &&
              absentRate !== null &&
              specialtySummary
                ? `擅长率 ${specialtySummary.totalRate}\nLive擅长 +${specialtySummary.liveBonusRate}\n彩圈概率 ${formatPercent(rainbowRate)}\n他训概率 ${formatPercent(otherTrainingRate)}\n外出概率 ${formatPercent(absentRate)}`
                : null;
            const isTip = command.tipsPartners?.includes(p);
            const progressColor =
              progress !== null &&
              // eslint-disable-next-line no-nested-ternary
              (progress >= 80
                ? 'bg-[#FFAD1E]'
                : progress >= 60
                  ? 'bg-[#A2E61E]'
                  : 'bg-[#2AC0FF]');
            const arcGaugeBlocked = arcGaugeState?.blocked ?? false;
            const arcGaugePreview = arcGaugeState?.preview ?? 0;
            const trainingCharaId =
              arcRival?.charaId ??
              arcCharaId ??
              supportCard?.charaId ??
              (p >= 1000 ? p : undefined);
            const fallbackCharaPath = partner?.charaPath || '';
            const charaPath =
              (trainingCharaId != null
                ? UMDB.charaIconPath(trainingCharaId)
                : '') || fallbackCharaPath;
            const currentArcReward = arcRival?.selectionEffects
              .slice()
              .sort((left, right) => left.effectNum - right.effectNum)[0];
            const currentArcRewardIcon = currentArcReward
              ? getArcSelectionEffectIconPath(currentArcReward.effectGroupId)
              : null;
            const currentArcRewardLabel = currentArcReward
              ? formatArcSelectionEffect(
                  currentArcReward.effectGroupId,
                  currentArcReward.effectValue,
                )
              : '';
            return (
              <div
                key={p}
                className={`relative group/partner ${
                  arcData
                    ? `box-border flex h-[54px] w-[68px] items-start gap-1 rounded-lg p-1 ${
                        arcRival ? 'justify-start' : 'justify-center'
                      } ${
                        (arcRival?.rivalBoost ?? 0) >= ARC_STAR_GAUGE_MAX
                          ? 'border-0 bg-gradient-to-r from-[#FFC2D3] via-[#FFE8EF] to-white ring-0'
                          : 'border border-slate-300 bg-white'
                      }`
                    : 'flex flex-col items-center'
                }`}
              >
                {arcRival ? (
                  <ArcStarGauge
                    current={arcRival.rivalBoost}
                    preview={arcGaugePreview}
                    blocked={arcGaugeBlocked}
                  />
                ) : null}
                <div className="relative flex flex-col items-center">
                  {/* Rainbow ring */}
                  {isMotivated && (
                    <div className="absolute -top-[3px] left-1/2 z-0 h-[46px] w-[46px] -translate-x-1/2 rounded-full">
                      <div className="h-full w-full rounded-full bg-[conic-gradient(from_0deg,theme(colors.blue.400),theme(colors.green.400),theme(colors.yellow.400),theme(colors.red.400),theme(colors.pink.500),theme(colors.blue.400))] opacity-90 blur-[1px]" />
                    </div>
                  )}

                  <div className="relative z-10 flex h-10 w-10 items-center justify-center text-caption transition-transform fine-hover:scale-110">
                    {charaPath ? (
                      <img
                        src={assetUrl(charaPath)}
                        className="h-full w-full object-contain"
                        alt="support card"
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = assetUrl(
                            partner?.charaPath || fallbackCharaPath,
                          );
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center rounded-full bg-orange-300 font-bold text-orange-800">
                        P
                      </div>
                    )}
                  </div>

                  {/* Progress Bar (Below Circle) */}
                  {progress !== null && (
                    <div className="relative z-20 -mt-1 h-2 w-9 overflow-hidden rounded-[3px] border border-gray-600 bg-gray-700 box-border">
                      <div
                        className={`uma-progress-fill h-full ${progressColor}`}
                        style={{
                          transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})`,
                        }}
                      />

                      <div className="pointer-events-none absolute inset-0 grid h-full w-full grid-cols-5">
                        <div className="h-full border-r border-black/20" />
                        <div className="h-full border-r border-black/20" />
                        <div className="h-full border-r border-black/20" />
                        <div className="h-full border-r border-black/20" />
                        <div />
                      </div>
                    </div>
                  )}
                  {progress === null && arcData ? (
                    <div
                      className="-mt-1 h-2 w-9 shrink-0"
                      aria-hidden="true"
                    />
                  ) : null}
                  {/* Exclamation Mark Alert */}
                  {isTip && (
                    <div className="absolute -right-0.5 -top-0.5 z-20 flex h-4 w-4 items-center justify-center rounded-full border-[1.5px] border-white bg-red-500 shadow-sm">
                      <span className="text-[10px] font-bold text-white">
                        !
                      </span>
                    </div>
                  )}
                </div>
                {partnerProbabilityLabel && (
                  <div className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 hidden -translate-x-1/2 whitespace-pre rounded bg-gray-900/90 px-2 py-1 text-caption font-semibold text-white shadow-lg group-hover/partner:block">
                    {partnerProbabilityLabel}
                  </div>
                )}
                {currentArcRewardIcon ? (
                  <img
                    src={currentArcRewardIcon}
                    alt={currentArcRewardLabel}
                    title={`当前轮转奖励：${currentArcRewardLabel}`}
                    className="absolute -bottom-1 -right-1 z-30 h-[18px] w-[18px] object-contain drop-shadow-sm"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {sport && recommendation ? (
        <UafAdvice action={recommendation.action} stats={currentStats} />
      ) : null}
      {recommendation ? (
        <RecommendationScoreFooter recommendation={recommendation} />
      ) : null}
    </button>
  );

  if (!hasRainbowSupport) return card;

  return (
    <div className="relative min-w-0 rounded-xl p-[3px] shadow-[0_0_10px_rgba(217,70,239,0.65)]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
        <div className="absolute -inset-[120%] bg-[conic-gradient(from_0deg,theme(colors.blue.400),theme(colors.green.400),theme(colors.yellow.400),theme(colors.red.400),theme(colors.pink.500),theme(colors.blue.400))]" />
      </div>
      {card}
    </div>
  );
}
