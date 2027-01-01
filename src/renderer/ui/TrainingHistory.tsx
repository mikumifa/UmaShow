import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motionScrollBehavior } from 'renderer/utils/motion';
import {
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Database,
  FolderOpen,
  Heart,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import {
  COMMAND_NAME_MAP,
  COMMAND_TARGET_TYPE_MAP,
  TARGET_TYPE,
  TrainingHistoryConfig,
  TrainingHistoryRecord,
  TrainingHistoryTurnDelta,
  TrainingHistoryTurnEntry,
  TrainingHistoryTurnSnapshot,
} from 'types/gameTypes';
import {
  getTrainingEventLabelByTurn,
  getTrainingTurnInfo,
} from 'constant/gameStat';
import RacePageLayout, {
  raceHeaderButtonClass,
} from 'renderer/components/RacePageLayout';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import SupportCardDetail from 'renderer/components/trainingHistory/SupportCardDetail';
import TrainingEstimateCard from 'renderer/components/trainingHistory/TrainingEstimateCard';
import UafEventDecisionCard, {
  decisionSummary,
} from 'renderer/components/trainingHistory/UafEventDecisionCard';
import { loadUMDB, UMDB } from 'renderer/utils/umdb';
import { motivationLabels } from 'umdb/UMDatabaseUtils';
import { supportCardName } from 'renderer/utils/trainingHistorySupportCard';

function formatDate(value?: string | number | Date) {
  if (value == null) return '未知时间';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function getHistoryCharaId(cardId: number) {
  if (!Number.isFinite(cardId) || cardId <= 0) return undefined;
  const cardIdText = String(cardId);
  if (cardIdText.length < 4) return undefined;
  return Number(cardIdText.slice(0, 4));
}

function getHistoryHorseIconPath(cardId: number) {
  const charaId = getHistoryCharaId(cardId);
  if (charaId == null) return undefined;
  return UMDB.charaIconPath(charaId) || undefined;
}

function getHistoryHorseName(cardId: number) {
  const charaId = getHistoryCharaId(cardId);
  if (charaId == null) {
    return UMDB.cardName(cardId);
  }
  return UMDB.charaName(charaId);
}

type TrainingAggregateRow = {
  key: TARGET_TYPE;
  label: string;
  count: number;
  speed: number;
  stamina: number;
  power: number;
  guts: number;
  wiz: number;
  skillPoint: number;
  vital: number;
  motivation: number;
};

type EventAggregateRow = {
  key: string;
  label: string;
  count: number;
  speed: number;
  stamina: number;
  power: number;
  guts: number;
  wiz: number;
  skillPoint: number;
  vital: number;
  motivation: number;
};

type GlobalAggregateTableRow = {
  key: string;
  category: '训练' | '事件' | '总计';
  label: string;
  count: number;
  speed: number;
  stamina: number;
  power: number;
  guts: number;
  wiz: number;
  skillPoint: number;
  vital: number;
};

let storyNameMapSourceLength = -1;
let storyNameMap = new Map<number, string>();

function storyName(storyId?: number) {
  if (storyId == null) return '未知事件';
  if (UMDB.stories.length !== storyNameMapSourceLength) {
    storyNameMapSourceLength = UMDB.stories.length;
    storyNameMap = new Map(
      UMDB.stories.map((item: any) => [
        Number(item.id),
        String(item.name || ''),
      ]),
    );
  }
  return storyNameMap.get(storyId) || `事件 ${storyId}`;
}

function commandLabel(commandResult: any) {
  const commandId = commandResult?.command_id;
  if (commandId == null) return '未知操作';
  return COMMAND_NAME_MAP[commandId] ?? `指令 ${commandId}`;
}

function commandResultLabel(resultState: number | undefined) {
  if (resultState === 1) return '失败';
  if (resultState === 2) return '成功';
  return '未知';
}

function formatSignedValue(value: number) {
  if (value > 0) return `+${value}`;
  return String(value);
}

function deltaTone(value: number) {
  if (value > 0) return 'text-emerald-700';
  if (value < 0) return 'text-red-700';
  return 'text-gray-500';
}

function effectName(effectId: number) {
  return UMDB.charaEffectTexts[effectId] ?? `状态 ${effectId}`;
}

function trainingPeriodShortLabel(
  period: ReturnType<typeof getTrainingTurnInfo>['period'],
) {
  if (period === 'junior') return '初级';
  if (period === 'classic') return '经典';
  if (period === 'senior') return '高级';
  return 'URA';
}

function venusSpiritLabel(spiritNum: number) {
  return `碎片${spiritNum}`;
}

function venusGoddessLabel(charaId: number) {
  return UMDB.charaName(charaId);
}

function isTrackedVenusFragment(spiritNum: number) {
  return spiritNum >= 1 && spiritNum <= 8;
}

function formatVenusSpiritAssetId(spiritId: number) {
  return String(spiritId).padStart(2, '0');
}

function getVenusFragmentIconPath(spiritId: number) {
  return `./icons/venusCup/fragement/utx_ico_fragment_${formatVenusSpiritAssetId(spiritId)}.png`;
}

function trainingTypeLabel(targetType: TARGET_TYPE) {
  switch (targetType) {
    case TARGET_TYPE.SPEED:
      return '速度训练';
    case TARGET_TYPE.STAMINA:
      return '耐力训练';
    case TARGET_TYPE.POWER:
      return '力量训练';
    case TARGET_TYPE.GUTS:
      return '毅力训练';
    case TARGET_TYPE.WIZ:
      return '智力训练';
    case TARGET_TYPE.VITAL:
      return '休息';
    default:
      return '未知训练';
  }
}

function aggregateTrainingStats(record: TrainingHistoryRecord) {
  const rows = new Map<TARGET_TYPE, TrainingAggregateRow>();

  const ensureRow = (targetType: TARGET_TYPE) => {
    const existing = rows.get(targetType);
    if (existing) return existing;
    const next: TrainingAggregateRow = {
      key: targetType,
      label: trainingTypeLabel(targetType),
      count: 0,
      speed: 0,
      stamina: 0,
      power: 0,
      guts: 0,
      wiz: 0,
      skillPoint: 0,
      vital: 0,
      motivation: 0,
    };
    rows.set(targetType, next);
    return next;
  };

  record.analysis.turns.forEach((turn) => {
    turn.entries.forEach((entry) => {
      if (entry.type !== 'command') return;

      const commandResult = entry.commandResult as any;
      const commandId = Number(commandResult?.command_id ?? 0);
      let targetType =
        COMMAND_TARGET_TYPE_MAP[commandId] ?? TARGET_TYPE.UNKNOWN;
      if (commandId === 302) {
        targetType = TARGET_TYPE.UNKNOWN;
      }
      if (commandId === 390) {
        targetType = TARGET_TYPE.UNKNOWN;
      }
      if (
        targetType !== TARGET_TYPE.SPEED &&
        targetType !== TARGET_TYPE.STAMINA &&
        targetType !== TARGET_TYPE.POWER &&
        targetType !== TARGET_TYPE.GUTS &&
        targetType !== TARGET_TYPE.WIZ &&
        targetType !== TARGET_TYPE.VITAL &&
        commandId !== 302 &&
        commandId !== 390
      ) {
        return;
      }

      const row = ensureRow(
        commandId === 302 || commandId === 390
          ? (commandId as TARGET_TYPE)
          : targetType,
      );
      if (commandId === 302) {
        row.label = '外出';
      } else if (commandId === 390) {
        row.label = '友人卡外出';
      } else if (commandId === 701) {
        row.label = '休息';
      }
      row.count += 1;

      const { delta } = entry;
      if (!delta) return;
      row.speed += delta.speed;
      row.stamina += delta.stamina;
      row.power += delta.power;
      row.guts += delta.guts;
      row.wiz += delta.wiz;
      row.skillPoint += delta.skillPoint;
      row.vital += delta.vital;
      row.motivation += delta.motivation;
    });
  });

  return [
    TARGET_TYPE.SPEED,
    TARGET_TYPE.STAMINA,
    TARGET_TYPE.POWER,
    TARGET_TYPE.GUTS,
    TARGET_TYPE.WIZ,
    TARGET_TYPE.VITAL,
    302 as TARGET_TYPE,
  ]
    .map((targetType) => rows.get(targetType))
    .filter((row): row is TrainingAggregateRow => row != null);
}

function aggregateEventStats(record: TrainingHistoryRecord) {
  const rows = new Map<string, EventAggregateRow>();
  const supportCardRows = record.summary.supportCards
    .filter((card) => card.supportCardId > 0)
    .map((card) => ({
      key: `support-${card.position}-${card.supportCardId}`,
      supportCardId: Number(card.supportCardId),
      label: supportCardName(card.supportCardId),
    }));

  supportCardRows.forEach((row) => {
    rows.set(row.key, {
      key: row.key,
      label: row.label,
      count: 0,
      speed: 0,
      stamina: 0,
      power: 0,
      guts: 0,
      wiz: 0,
      skillPoint: 0,
      vital: 0,
      motivation: 0,
    });
  });

  rows.set('other', {
    key: 'other',
    label: '其他事件',
    count: 0,
    speed: 0,
    stamina: 0,
    power: 0,
    guts: 0,
    wiz: 0,
    skillPoint: 0,
    vital: 0,
    motivation: 0,
  });

  record.analysis.turns.forEach((turn) => {
    turn.entries.forEach((entry) => {
      if (entry.type !== 'event') return;

      const event = entry.event as any;
      const eventSupportCardId = Number(
        event?.event_contents_info?.support_card_id ?? 0,
      );
      const matchedSupportCard = supportCardRows.find(
        (row) =>
          row.supportCardId > 0 && row.supportCardId === eventSupportCardId,
      );
      const row = rows.get(matchedSupportCard?.key ?? 'other');
      if (!row) return;
      row.count += 1;

      const { delta } = entry;
      if (!delta) return;
      row.speed += delta.speed;
      row.stamina += delta.stamina;
      row.power += delta.power;
      row.guts += delta.guts;
      row.wiz += delta.wiz;
      row.skillPoint += delta.skillPoint;
      row.vital += delta.vital;
      row.motivation += delta.motivation;
    });
  });

  return [
    ...supportCardRows
      .map((row) => rows.get(row.key))
      .filter((row): row is EventAggregateRow => row != null),
    rows.get('other'),
  ].filter((row): row is EventAggregateRow => row != null);
}

function VenusFragmentIcon({
  spiritId,
  spiritNum,
  className,
}: {
  spiritId: number;
  spiritNum: number;
  className: string;
}) {
  return (
    <img
      src={getVenusFragmentIconPath(spiritId)}
      alt={venusSpiritLabel(spiritNum)}
      className={className}
      draggable={false}
      title={venusSpiritLabel(spiritNum)}
    />
  );
}

function DeltaSummary({ delta }: { delta?: TrainingHistoryTurnDelta | null }) {
  if (!delta) {
    return <div className="text-xs text-gray-400">无可用收益</div>;
  }
  const addedEffectIds = delta.addedEffectIds ?? [];
  const removedEffectIds = delta.removedEffectIds ?? [];
  const addedVenusSpirits = (delta.addedVenusSpirits ?? []).filter((item) =>
    isTrackedVenusFragment(item.spiritNum),
  );
  const removedVenusSpirits = (delta.removedVenusSpirits ?? []).filter((item) =>
    isTrackedVenusFragment(item.spiritNum),
  );
  const venusLevelChanges = delta.venusLevelChanges ?? [];

  const fields = [
    ['速', delta.speed],
    ['耐', delta.stamina],
    ['力', delta.power],
    ['根', delta.guts],
    ['智', delta.wiz],
    ['PT', delta.skillPoint],
    ['体', delta.vital],
    ['心', delta.motivation],
  ] as const;

  const changedFields = fields.filter(([, value]) => value !== 0);
  const hasEffectChange =
    addedEffectIds.length > 0 ||
    removedEffectIds.length > 0 ||
    addedVenusSpirits.length > 0 ||
    removedVenusSpirits.length > 0 ||
    venusLevelChanges.length > 0;

  if (changedFields.length === 0 && !hasEffectChange) {
    return <div className="text-xs text-gray-400">收益 0</div>;
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2 text-xs">
      {changedFields.map(([label, value]) => (
        <span
          key={label}
          className={`rounded bg-white/80 px-2 py-1 ${deltaTone(value)}`}
        >
          {label} {formatSignedValue(value)}
        </span>
      ))}
      {addedEffectIds.map((effectId) => (
        <span
          key={`add-${effectId}`}
          className="rounded bg-emerald-50 px-2 py-1 text-emerald-700"
        >
          +{effectName(effectId)}
        </span>
      ))}
      {removedEffectIds.map((effectId) => (
        <span
          key={`remove-${effectId}`}
          className="rounded bg-red-50 px-2 py-1 text-red-700"
        >
          -{effectName(effectId)}
        </span>
      ))}
      {addedVenusSpirits.map((item) => (
        <span
          key={`venus-add-${item.spiritNum}`}
          className="inline-flex items-center gap-1 rounded bg-fuchsia-50 px-2 py-1 text-fuchsia-700"
          title={venusSpiritLabel(item.spiritNum)}
        >
          <span>+</span>
          <VenusFragmentIcon
            spiritId={item.spiritId}
            spiritNum={item.spiritNum}
            className="h-4 w-4 object-contain"
          />
        </span>
      ))}
      {removedVenusSpirits.map((item) => (
        <span
          key={`venus-remove-${item.spiritNum}`}
          className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-slate-600"
          title={venusSpiritLabel(item.spiritNum)}
        >
          <span>-</span>
          <VenusFragmentIcon
            spiritId={item.spiritId}
            spiritNum={item.spiritNum}
            className="h-4 w-4 object-contain"
          />
        </span>
      ))}
      {venusLevelChanges.map((item) => (
        <span
          key={`venus-level-${item.charaId}`}
          className="rounded bg-amber-50 px-2 py-1 text-amber-700"
        >
          {venusGoddessLabel(item.charaId)} Lv{item.beforeLevel}
          {'->'}
          {item.afterLevel}
        </span>
      ))}
    </div>
  );
}

function DeltaText({ delta }: { delta?: TrainingHistoryTurnDelta | null }) {
  if (!delta) {
    return <span className="text-xs text-gray-400">无可用收益</span>;
  }
  const addedEffectIds = delta.addedEffectIds ?? [];
  const removedEffectIds = delta.removedEffectIds ?? [];
  const addedVenusSpirits = (delta.addedVenusSpirits ?? []).filter((item) =>
    isTrackedVenusFragment(item.spiritNum),
  );
  const removedVenusSpirits = (delta.removedVenusSpirits ?? []).filter((item) =>
    isTrackedVenusFragment(item.spiritNum),
  );
  const venusLevelChanges = delta.venusLevelChanges ?? [];

  const fields = [
    ['速度', delta.speed],
    ['耐力', delta.stamina],
    ['力量', delta.power],
    ['根性', delta.guts],
    ['智力', delta.wiz],
    ['PT', delta.skillPoint],
    ['体力', delta.vital],
    ['心情', delta.motivation],
  ] as const;

  const hasAnyChange =
    fields.some(([, value]) => value !== 0) ||
    addedEffectIds.length > 0 ||
    removedEffectIds.length > 0 ||
    addedVenusSpirits.length > 0 ||
    removedVenusSpirits.length > 0 ||
    venusLevelChanges.length > 0;

  if (!hasAnyChange) {
    return <span className="text-xs text-gray-400">无变化</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-gray-700">
      {fields
        .filter(([, value]) => value !== 0)
        .map(([label, value]) => (
          <span
            key={label}
            className={`rounded bg-white/80 px-1.5 py-0.5 ${deltaTone(value)}`}
          >
            {label}
            {formatSignedValue(value)}
          </span>
        ))}
      {addedEffectIds.map((effectId) => (
        <span
          key={`delta-text-add-effect-${effectId}`}
          className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700"
        >
          +{effectName(effectId)}
        </span>
      ))}
      {removedEffectIds.map((effectId) => (
        <span
          key={`delta-text-remove-effect-${effectId}`}
          className="rounded bg-red-50 px-1.5 py-0.5 text-red-700"
        >
          -{effectName(effectId)}
        </span>
      ))}
      {addedVenusSpirits.map((item) => (
        <span
          key={`delta-text-add-fragment-${item.spiritNum}`}
          className="inline-flex items-center gap-1 rounded bg-fuchsia-50 px-1.5 py-0.5 text-fuchsia-700"
          title={venusSpiritLabel(item.spiritNum)}
        >
          <span>+</span>
          <VenusFragmentIcon
            spiritId={item.spiritId}
            spiritNum={item.spiritNum}
            className="h-3.5 w-3.5 object-contain"
          />
        </span>
      ))}
      {removedVenusSpirits.map((item) => (
        <span
          key={`delta-text-remove-fragment-${item.spiritNum}`}
          className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600"
          title={venusSpiritLabel(item.spiritNum)}
        >
          <span>-</span>
          <VenusFragmentIcon
            spiritId={item.spiritId}
            spiritNum={item.spiritNum}
            className="h-3.5 w-3.5 object-contain"
          />
        </span>
      ))}
      {venusLevelChanges.map((item) => (
        <span
          key={`delta-text-venus-level-${item.charaId}`}
          className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700"
        >
          {venusGoddessLabel(item.charaId)} Lv{item.beforeLevel}
          {'->'}
          {item.afterLevel}
        </span>
      ))}
    </span>
  );
}

function vitalFillClass(vitalPercent: number) {
  if (vitalPercent >= 55) return 'bg-emerald-500';
  if (vitalPercent >= 30) return 'bg-amber-500';
  return 'bg-rose-500';
}

function moodBadgeClass(motivation: number) {
  if (motivation >= 5) return 'border-rose-200 bg-rose-50 text-rose-700';
  if (motivation === 4) return 'border-amber-200 bg-amber-50 text-amber-700';
  if (motivation === 3) return 'border-yellow-200 bg-yellow-50 text-yellow-800';
  return 'border-sky-200 bg-sky-50 text-sky-700';
}

function monthNavHoverClass(key: string) {
  if (key.startsWith('junior')) {
    return 'hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800';
  }
  if (key.startsWith('classic')) {
    return 'hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800';
  }
  if (key.startsWith('senior')) {
    return 'hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800';
  }
  return 'hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800';
}

function TurnSnapshotCard({
  snapshot,
}: {
  snapshot: TrainingHistoryTurnSnapshot;
}) {
  const [skillsOpen, setSkillsOpen] = useState(false);
  const venusGoddessLevels = snapshot.venusGoddessLevels ?? [];
  const venusSpirits = (snapshot.venusSpirits ?? []).filter((item) =>
    isTrackedVenusFragment(item.spiritNum),
  );
  const stats = [
    [
      '速',
      snapshot.speed,
      'bg-sky-500',
      'text-sky-800 bg-sky-50/80 border-sky-200/70',
    ],
    [
      '耐',
      snapshot.stamina,
      'bg-rose-500',
      'text-rose-800 bg-rose-50/80 border-rose-200/70',
    ],
    [
      '力',
      snapshot.power,
      'bg-amber-500',
      'text-amber-800 bg-amber-50/80 border-amber-200/70',
    ],
    [
      '根',
      snapshot.guts,
      'bg-pink-500',
      'text-pink-800 bg-pink-50/80 border-pink-200/70',
    ],
    [
      '智',
      snapshot.wiz,
      'bg-emerald-500',
      'text-emerald-800 bg-emerald-50/80 border-emerald-200/70',
    ],
    [
      'PT',
      snapshot.skillPoint,
      'bg-indigo-500',
      'text-indigo-800 bg-indigo-50/80 border-indigo-200/70',
    ],
  ] as const;
  const vitalMax = Math.max(1, snapshot.maxVital || 100);
  const vitalPercent = Math.min(
    100,
    Math.max(0, Math.round((snapshot.vital / vitalMax) * 100)),
  );
  const vitalFill = vitalFillClass(vitalPercent);
  const moodBadge = moodBadgeClass(snapshot.motivation);
  const goddessLevels = [...venusGoddessLevels].sort(
    (left, right) => left.charaId - right.charaId,
  );
  const spiritItems = [...venusSpirits].sort(
    (left, right) => left.spiritNum - right.spiritNum,
  );

  return (
    <div className="mb-3 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 tabular-nums">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {stats.map(([label, value, dot, tone]) => (
          <span
            key={label}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${tone}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${dot}`}
            />
            <span className="font-normal opacity-80">{label}</span>
            <span className="text-slate-900">{value}</span>
          </span>
        ))}
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${moodBadge}`}
        >
          {motivationLabels[snapshot.motivation] ??
            `干劲 ${snapshot.motivation}`}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/80 bg-white px-2 py-0.5 text-slate-700">
          <span className="text-slate-500">体力</span>
          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-200">
            <span
              className={`block h-full rounded-full ${vitalFill}`}
              style={{ width: `${vitalPercent}%` }}
            />
          </span>
          <strong className="font-semibold text-slate-900">
            {snapshot.vital}
          </strong>
          <span className="text-slate-400">/{snapshot.maxVital}</span>
        </span>
        {snapshot.effectIds.map((effectId) => (
          <span
            key={effectId}
            className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-700"
          >
            {effectName(effectId)}
          </span>
        ))}
      </div>
      {(goddessLevels.length > 0 || spiritItems.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
          {goddessLevels.length > 0 && (
            <span className="rounded-md border border-amber-200/70 bg-amber-50/90 px-2 py-0.5 text-amber-800">
              女神{' '}
              {goddessLevels
                .map(
                  (item) =>
                    `${venusGoddessLabel(item.charaId)} Lv${item.venusLevel}`,
                )
                .join(' / ')}
            </span>
          )}
          {spiritItems.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-md border border-fuchsia-200/70 bg-fuchsia-50/90 px-2 py-0.5 text-fuchsia-800">
              <span>碎片</span>
              {spiritItems.map((item) => (
                <VenusFragmentIcon
                  key={`snapshot-fragment-${item.spiritNum}`}
                  spiritId={item.spiritId}
                  spiritNum={item.spiritNum}
                  className="h-4 w-4 object-contain"
                />
              ))}
            </span>
          )}
        </div>
      )}

      <details
        className="group mt-2"
        onToggle={(event) => setSkillsOpen(event.currentTarget.open)}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300">
          <span className="flex items-center gap-1.5">
            <Sparkles size={13} className="text-amber-500" />
            技能与提示
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
              {snapshot.skills.length} / {snapshot.skillTips.length}
            </span>
          </span>
          <ChevronDown
            size={14}
            className="text-slate-400 transition-transform group-open:rotate-180"
          />
        </summary>
        {skillsOpen ? (
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
              <div className="mb-1.5 text-xs font-semibold text-slate-500">
                已有技能
              </div>
              <div className="flex flex-wrap gap-1.5">
                {snapshot.skills.length === 0 ? (
                  <span className="text-xs text-slate-400">无</span>
                ) : (
                  snapshot.skills.map((skill) => (
                    <span
                      key={`${skill.skillId}-${skill.level}`}
                      className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800"
                    >
                      {UMDB.skillName(skill.skillId)} Lv.{skill.level}
                    </span>
                  ))
                )}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
              <div className="mb-1.5 text-xs font-semibold text-slate-500">
                技能提示
              </div>
              <div className="flex flex-wrap gap-1.5">
                {snapshot.skillTips.length === 0 ? (
                  <span className="text-xs text-slate-400">无</span>
                ) : (
                  snapshot.skillTips.map((tip, index) => (
                    <span
                      key={`${tip.groupId}-${tip.rarity}-${tip.level}-${index}`}
                      className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"
                    >
                      {UMDB.skillTipName(tip.groupId, tip.rarity)} · Lv.
                      {tip.level}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : null}
      </details>
    </div>
  );
}

function TrainingEntryCard({ entry }: { entry: TrainingHistoryTurnEntry }) {
  const [open, setOpen] = useState(false);
  if (entry.type === 'delta') {
    return (
      <details
        className="group rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <span className="shrink-0 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
              变动
            </span>
            <span className="shrink-0 text-label font-semibold text-slate-800">
              {entry.title}
            </span>
            <span className="min-w-0 truncate">
              <DeltaText delta={entry.delta} />
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-caption tabular-nums text-slate-400">
            <span>#{entry.packetIndex + 1}</span>
            <ChevronDown
              size={14}
              className="transition-transform group-open:rotate-180"
            />
          </div>
        </summary>
        {open ? (
          <div className="mt-2.5 space-y-2 border-t border-slate-200/60 pt-2">
            <DeltaSummary delta={entry.delta} />
            <div className="text-caption tabular-nums text-slate-500">
              {formatDate(entry.receivedAt)}
            </div>
          </div>
        ) : null}
      </details>
    );
  }

  if (entry.type === 'command') {
    const commandResult = entry.commandResult as any;
    const resultState = commandResult?.result_state;
    return (
      <details
        className="group rounded-xl border border-sky-200/75 bg-sky-50/55 px-3 py-2.5"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <span className="shrink-0 rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800">
              指令
            </span>
            <span className="shrink-0 text-label font-semibold text-slate-900">
              {commandLabel(commandResult)}
            </span>
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                resultState === 1
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-emerald-100/90 text-emerald-800'
              }`}
            >
              {commandResultLabel(resultState)}
            </span>
            <span className="min-w-0 truncate">
              <DeltaText delta={entry.delta} />
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-caption tabular-nums text-sky-600/80">
            <span>#{entry.packetIndex + 1}</span>
            <ChevronDown
              size={14}
              className="transition-transform group-open:rotate-180"
            />
          </div>
        </summary>
        {open ? (
          <div className="mt-2.5 space-y-2 border-t border-sky-200/60 pt-2 text-xs text-slate-800">
            <DeltaSummary delta={entry.delta} />
            <TrainingEstimateCard estimate={entry.trainingEstimate} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-slate-500">
              <span className="tabular-nums">
                {formatDate(entry.receivedAt)}
              </span>
            </div>
            <details className="rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-1.5">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-caption font-medium text-slate-500 hover:text-slate-800">
                <Code2 size={12} aria-hidden="true" />
                原始数据
              </summary>
              <pre className="mt-1.5 overflow-x-auto rounded bg-slate-50 p-2 text-caption leading-5 text-slate-700">
                {JSON.stringify(commandResult, null, 2)}
              </pre>
            </details>
          </div>
        ) : null}
      </details>
    );
  }

  const event = entry.event as any;

  return (
    <details
      className="group rounded-xl border border-amber-200/75 bg-amber-50/55 px-3 py-2.5"
      onToggle={(eventElement) => setOpen(eventElement.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
            事件
          </span>
          <span className="shrink-0 truncate text-label font-semibold text-amber-950">
            {storyName(entry.storyId)}
          </span>
          {entry.uafEvent && (
            <span className="shrink-0 rounded-md bg-white/90 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200/70">
              {decisionSummary(entry)}
            </span>
          )}
          <span className="min-w-0 truncate">
            <DeltaText delta={entry.delta} />
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-caption tabular-nums text-amber-700/80">
          <span>#{entry.packetIndex + 1}</span>
          <ChevronDown
            size={14}
            className="transition-transform group-open:rotate-180"
          />
        </div>
      </summary>
      {open ? (
        <div className="mt-2.5 space-y-2 border-t border-amber-200/60 pt-2 text-xs text-slate-800">
          <UafEventDecisionCard entry={entry} storyName={storyName} />
          <DeltaSummary delta={entry.delta} />
          <div className="text-caption tabular-nums text-slate-500">
            {formatDate(entry.receivedAt)}
          </div>
          <details className="rounded-lg border border-amber-200/70 bg-white/80 px-2.5 py-1.5">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-caption font-medium text-slate-500 hover:text-slate-800">
              <Code2 size={12} aria-hidden="true" />
              原始数据
            </summary>
            <pre className="mt-1.5 overflow-x-auto rounded bg-slate-50 p-2 text-caption leading-5 text-slate-700">
              {JSON.stringify(event, null, 2)}
            </pre>
          </details>
        </div>
      ) : null}
    </details>
  );
}

export default function TrainingHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  const locationState = location.state as {
    recordId?: string;
    returnTo?: string;
  } | null;
  const returnTo = locationState?.returnTo;
  const [items, setItems] = useState<TrainingHistoryRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] =
    useState<TrainingHistoryRecord | null>(null);
  const [selectedLoading, setSelectedLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [, setConfig] = useState<TrainingHistoryConfig>({
    maxCachedRuns: 50,
    favoriteIds: [],
  });
  const [draftMax, setDraftMax] = useState('50');
  const [ready, setReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingLabel, setLoadingLabel] = useState('正在准备养成记录...');
  const [recalculating, setRecalculating] = useState(false);

  const selectedSummary = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  );
  const selected = useMemo(
    () => (selectedRecord?.id === selectedId ? selectedRecord : null),
    [selectedId, selectedRecord],
  );
  const selectedTrainingStats = useMemo(
    () => (selected ? aggregateTrainingStats(selected) : []),
    [selected],
  );
  const selectedTrainingSummary = useMemo(() => {
    const countOf = (label: string) =>
      selectedTrainingStats.find((row) => row.label === label)?.count ?? 0;
    return {
      restCount: countOf('休息'),
      outingCount: countOf('外出'),
    };
  }, [selectedTrainingStats]);
  const selectedEventStats = useMemo(
    () => (selected ? aggregateEventStats(selected) : []),
    [selected],
  );
  const selectedGlobalStats = useMemo<GlobalAggregateTableRow[]>(
    () => [
      ...selectedTrainingStats.map((row) => ({
        key: `training-${row.key}`,
        category: '训练' as const,
        label: row.label,
        count: row.count,
        speed: row.speed,
        stamina: row.stamina,
        power: row.power,
        guts: row.guts,
        wiz: row.wiz,
        skillPoint: row.skillPoint,
        vital: row.vital,
      })),
      ...selectedEventStats.map((row) => ({
        key: `event-${row.key}`,
        category: '事件' as const,
        label: row.label,
        count: row.count,
        speed: row.speed,
        stamina: row.stamina,
        power: row.power,
        guts: row.guts,
        wiz: row.wiz,
        skillPoint: row.skillPoint,
        vital: row.vital,
      })),
    ],
    [selectedEventStats, selectedTrainingStats],
  );
  const selectedGlobalSummaryRow =
    useMemo<GlobalAggregateTableRow | null>(() => {
      if (!selected || selected.analysis.turns.length === 0) return null;
      const firstSnapshot = selected.analysis.turns[0]?.snapshot;
      const lastSnapshot =
        selected.analysis.turns[selected.analysis.turns.length - 1]?.snapshot;
      if (!firstSnapshot || !lastSnapshot) return null;

      return {
        key: 'summary-total',
        category: '总计',
        label: '总和（相对首轮）',
        count: selectedGlobalStats.reduce((sum, row) => sum + row.count, 0),
        speed: lastSnapshot.speed - firstSnapshot.speed,
        stamina: lastSnapshot.stamina - firstSnapshot.stamina,
        power: lastSnapshot.power - firstSnapshot.power,
        guts: lastSnapshot.guts - firstSnapshot.guts,
        wiz: lastSnapshot.wiz - firstSnapshot.wiz,
        skillPoint: lastSnapshot.skillPoint - firstSnapshot.skillPoint,
        vital: lastSnapshot.vital - firstSnapshot.vital,
      };
    }, [selected, selectedGlobalStats]);
  const selectedMonthNav = useMemo(() => {
    if (!selected) {
      return {
        anchors: [] as Array<{ key: string; label: string; anchorId: string }>,
        turnAnchorIdMap: {} as Record<number, string>,
      };
    }

    const seen = new Set<string>();
    const anchors: Array<{ key: string; label: string; anchorId: string }> = [];
    const turnAnchorIdMap: Record<number, string> = {};

    selected.analysis.turns.forEach((turn) => {
      const info = getTrainingTurnInfo(turn.turn);
      const key =
        info.period === 'ura'
          ? 'ura'
          : `${info.period}-${info.month ?? 'unknown'}`;
      if (seen.has(key)) return;
      seen.add(key);

      const label =
        info.period === 'ura'
          ? 'URA'
          : `${trainingPeriodShortLabel(info.period)} ${info.month}月`;
      const anchorId = `training-history-${selected.id}-${key}`;
      anchors.push({ key, label, anchorId });
      turnAnchorIdMap[turn.turn] = anchorId;
    });

    return { anchors, turnAnchorIdMap };
  }, [selected]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadingProgress(8);
    setLoadingLabel('正在读取养成记录…');

    const configPromise = window.electron.trainingHistory.getConfig();
    const list = await window.electron.trainingHistory.list();

    setLoadingProgress(48);
    setLoadingLabel('正在读取配置…');

    const nextConfig = await configPromise;

    setLoadingProgress(68);
    setLoadingLabel('正在加载资料…');

    await loadUMDB();

    setLoadingProgress(88);
    setLoadingLabel('正在整理列表…');

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });

    startTransition(() => {
      setItems((list ?? []) as TrainingHistoryRecord[]);
      setConfig(nextConfig ?? { maxCachedRuns: 50, favoriteIds: [] });
      setDraftMax(String(nextConfig?.maxCachedRuns ?? 50));
      setReady(true);
      setLoadingProgress(100);
      setLoadingLabel('加载完成');
      setIsLoading(false);
    });
  }, []);

  useEffect(() => {
    load();
    const unsubscribe = window.electron.trainingHistory.onNew(() => load());
    return () => unsubscribe?.();
  }, [load]);

  useEffect(() => {
    const requestedId = String(locationState?.recordId || '');
    if (requestedId && items.some((item) => item.id === requestedId)) {
      setSelectedId(requestedId);
    }
  }, [items, location.key, locationState?.recordId]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const next = new Set(
        [...prev].filter((id) => items.some((item) => item.id === id)),
      );
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedRecord(null);
      setSelectedLoading(false);
      return undefined;
    }

    let cancelled = false;
    setSelectedLoading(true);
    setSelectedRecord((prev) => (prev?.id === selectedId ? prev : null));

    const loadSelectedRecord = async () => {
      try {
        const record = await window.electron.trainingHistory.get(selectedId);
        if (cancelled) return;
        setSelectedRecord(record ?? null);
      } catch {
        if (cancelled) return;
        setSelectedRecord(null);
      } finally {
        if (!cancelled) {
          setSelectedLoading(false);
        }
      }
    };

    loadSelectedRecord();

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const saveConfig = async () => {
    const maxCachedRuns = Math.max(1, Math.floor(Number(draftMax) || 50));
    const next = await window.electron.trainingHistory.setConfig({
      maxCachedRuns,
    });
    setConfig(next);
    setDraftMax(String(next.maxCachedRuns));
    await load();
  };

  const toggleFavorite = async (record: TrainingHistoryRecord) => {
    const updated = await window.electron.trainingHistory.setFavorite(
      record.id,
      !record.favorite,
    );
    if (!updated) return;
    setItems((prev) =>
      prev.map((item) => (item.id === record.id ? updated : item)),
    );
    setSelectedRecord((prev) =>
      prev?.id === record.id ? { ...prev, favorite: updated.favorite } : prev,
    );
  };

  const openRecordFolder = async (record: TrainingHistoryRecord) => {
    const opened = await window.electron.trainingHistory.openFolder(record.id);
    if (!opened) {
      alert('养成记录文件不存在');
    }
  };

  const deleteRecord = async (record: TrainingHistoryRecord) => {
    if (!confirm(`确定删除这局养成记录？`)) return;
    await window.electron.trainingHistory.delete([record.id]);
    setSelectedId(null);
    setSelectedRecord(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(record.id);
      return next;
    });
    await load();
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllSelected = () => {
    setSelectedIds((prev) => {
      if (prev.size === items.length) return new Set();
      return new Set(items.map((item) => item.id));
    });
  };

  const deleteSelectedRecords = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`确定删除 ${selectedIds.size} 条养成记录？`)) return;
    const ids = [...selectedIds];
    await window.electron.trainingHistory.delete(ids);
    if (selectedId && selectedIds.has(selectedId)) {
      setSelectedId(null);
      setSelectedRecord(null);
    }
    setItems((prev) => prev.filter((item) => !selectedIds.has(item.id)));
    setSelectedIds(new Set());
  };

  const recalculateRecords = async (ids?: string[]) => {
    setRecalculating(true);
    try {
      await window.electron.trainingHistory.recalculate(ids);
      await load();
      if (selectedId && (!ids || ids.includes(selectedId))) {
        const refreshed = await window.electron.trainingHistory.get(selectedId);
        setSelectedRecord(refreshed ?? null);
      }
    } finally {
      setRecalculating(false);
    }
  };

  const closeRecord = () => {
    setSelectedId(null);
    setSelectedRecord(null);
    if (returnTo) {
      navigate(returnTo);
    }
  };

  if (selectedId && (selectedLoading || !selected)) {
    const previewRecord = selectedSummary ?? selectedRecord;
    const horseName = previewRecord
      ? getHistoryHorseName(previewRecord.summary.cardId)
      : '养成记录';
    const horseIconPath = previewRecord
      ? getHistoryHorseIconPath(previewRecord.summary.cardId)
      : undefined;
    return (
      <RacePageLayout
        title={horseName}
        actions={
          <button
            type="button"
            onClick={closeRecord}
            className={raceHeaderButtonClass}
          >
            <ArrowLeft size={16} />
            返回
          </button>
        }
      >
        <div className="space-y-4">
          {previewRecord && (
            <div className="uma-task-card flex items-center gap-3.5 p-4">
              {horseIconPath && (
                <AssetIcon
                  path={horseIconPath}
                  alt={horseName}
                  className="h-16 w-16 flex-none object-contain"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-lg font-bold text-slate-900">
                  {horseName}
                </div>
                <div className="mt-1 text-caption tabular-nums text-slate-500">
                  {previewRecord.summary.packetCount} 个包 ·{' '}
                  {previewRecord.summary.turnCount} 回合
                </div>
              </div>
            </div>
          )}
          <div className="uma-task-card p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="text-data font-medium text-slate-800">
                {selectedLoading
                  ? '正在读取完整养成记录…'
                  : '这局记录已经不存在或读取失败'}
              </div>
              <div className="shrink-0 text-caption font-semibold text-emerald-700">
                {selectedLoading ? '读取中…' : '未找到'}
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="uma-progress-fill h-full rounded-full bg-emerald-600"
                style={{ transform: `scaleX(${selectedLoading ? 2 / 3 : 1})` }}
              />
            </div>
          </div>
        </div>
      </RacePageLayout>
    );
  }

  if (selected) {
    const horseName = getHistoryHorseName(selected.summary.cardId);
    const horseIconPath = getHistoryHorseIconPath(selected.summary.cardId);
    return (
      <RacePageLayout
        title={horseName}
        actions={
          <>
            <button
              type="button"
              onClick={closeRecord}
              className={raceHeaderButtonClass}
            >
              <ArrowLeft size={16} />
              返回
            </button>
            <button
              type="button"
              onClick={() => toggleFavorite(selected)}
              className={raceHeaderButtonClass}
            >
              <Heart
                size={16}
                fill={selected.favorite ? 'currentColor' : 'none'}
                className={selected.favorite ? 'text-red-500' : ''}
              />
              收藏
            </button>
            {document.documentElement.dataset.umashow !== 'true' && (
              <button
                type="button"
                onClick={() => openRecordFolder(selected)}
                className={raceHeaderButtonClass}
              >
                <FolderOpen size={16} />
                打开文件夹
              </button>
            )}
            <button
              type="button"
              onClick={() => recalculateRecords([selected.id])}
              className={raceHeaderButtonClass}
              disabled={recalculating}
            >
              <RotateCcw
                size={16}
                className={recalculating ? 'animate-spin' : undefined}
              />
              {recalculating ? '计算中…' : '重新计算'}
            </button>
          </>
        }
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 uma-task-card p-4">
          <div className="flex min-w-0 items-center gap-3.5">
            {horseIconPath && (
              <AssetIcon
                path={horseIconPath}
                alt={horseName}
                className="h-16 w-16 flex-none object-contain"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-bold text-slate-900">
                  {horseName}
                </h2>
                {selected.favorite && (
                  <Heart
                    size={15}
                    className="shrink-0 text-rose-500"
                    fill="currentColor"
                  />
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption tabular-nums">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                  {selected.summary.turnCount} 回合
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
                  休息 {selectedTrainingSummary.restCount} 次
                </span>
                <span className="rounded-md bg-sky-50 px-2 py-0.5 text-sky-700">
                  外出 {selectedTrainingSummary.outingCount} 次
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Clock size={12} aria-hidden="true" />
                  {formatDate(selected.updatedAt)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mb-4 uma-task-card p-3.5 sm:p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-data font-semibold text-slate-800">支援卡</h3>
            <span className="text-caption tabular-nums text-slate-500">
              {selected.summary.supportCards.length} 张
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {selected.summary.supportCards.map((card) => (
              <SupportCardDetail
                key={`${card.position}-${card.supportCardId}`}
                supportCardId={card.supportCardId}
                limitBreak={card.limitBreak}
                exp={card.exp}
              />
            ))}
          </div>
        </div>

        {selectedGlobalStats.length > 0 && (
          <div className="mb-4 uma-task-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3">
              <h3 className="text-data font-semibold text-slate-800">
                全局统计
              </h3>
              <div className="flex flex-wrap gap-1.5 text-caption tabular-nums">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                  休息 {selectedTrainingSummary.restCount} 次
                </span>
                <span className="rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
                  外出 {selectedTrainingSummary.outingCount} 次
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-label tabular-nums">
                <thead className="border-b border-slate-200/80 bg-slate-50/90 text-caption text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">分类</th>
                    <th className="px-3 py-2.5 text-left font-medium">名称</th>
                    <th className="px-2.5 py-2.5 text-right font-medium">
                      次数
                    </th>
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
                    <th className="px-2.5 py-2.5 text-right font-medium text-emerald-700">
                      智
                    </th>
                    <th className="px-2.5 py-2.5 text-right font-medium text-indigo-700">
                      PT
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">体</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedGlobalStats.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/80">
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-caption font-semibold ${
                            row.category === '训练'
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {row.category}
                        </span>
                      </td>
                      <td
                        className="max-w-[300px] truncate px-3 py-2 font-medium text-slate-800"
                        title={row.label}
                      >
                        {row.label}
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-700">
                        {row.count}
                      </td>
                      {[
                        row.speed,
                        row.stamina,
                        row.power,
                        row.guts,
                        row.wiz,
                        row.skillPoint,
                        row.vital,
                      ].map((value, index) => (
                        <td
                          key={`${row.key}-${index}`}
                          className={`px-2.5 py-2 text-right font-medium ${deltaTone(value)}`}
                        >
                          {formatSignedValue(value)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {selectedGlobalSummaryRow && (
                    <tr className="border-t border-slate-200 bg-slate-50/90 font-semibold">
                      <td className="px-3 py-2.5">
                        <span className="rounded-md bg-slate-200 px-2 py-0.5 text-caption font-semibold text-slate-800">
                          {selectedGlobalSummaryRow.category}
                        </span>
                      </td>
                      <td
                        className="max-w-[300px] truncate px-3 py-2.5 font-semibold text-slate-900"
                        title={selectedGlobalSummaryRow.label}
                      >
                        {selectedGlobalSummaryRow.label}
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-slate-800">
                        {selectedGlobalSummaryRow.count}
                      </td>
                      {[
                        selectedGlobalSummaryRow.speed,
                        selectedGlobalSummaryRow.stamina,
                        selectedGlobalSummaryRow.power,
                        selectedGlobalSummaryRow.guts,
                        selectedGlobalSummaryRow.wiz,
                        selectedGlobalSummaryRow.skillPoint,
                        selectedGlobalSummaryRow.vital,
                      ].map((value, index) => (
                        <td
                          key={`summary-${index}`}
                          className={`px-2.5 py-2.5 text-right ${deltaTone(value)}`}
                        >
                          {formatSignedValue(value)}
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {selectedMonthNav.anchors.length > 0 && (
          <div className="sticky top-0 z-20 mb-4 rounded-2xl border border-slate-200/90 bg-white px-3 py-2 shadow-sm">
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
              <span className="shrink-0 text-caption font-semibold text-slate-500">
                跳转
              </span>
              {selectedMonthNav.anchors.map((anchor) => {
                const periodTone = monthNavHoverClass(anchor.key);
                return (
                  <button
                    key={anchor.key}
                    type="button"
                    className={`shrink-0 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-caption font-medium text-slate-700 transition-colors ${periodTone}`}
                    onClick={() =>
                      document.getElementById(anchor.anchorId)?.scrollIntoView({
                        behavior: motionScrollBehavior(),
                        block: 'start',
                      })
                    }
                  >
                    {anchor.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-3">
          {selected.analysis.turns.map((turn) => {
            const turnInfo = getTrainingTurnInfo(turn.turn);
            const eventLabel = getTrainingEventLabelByTurn(turn.turn);
            const anchorId = selectedMonthNav.turnAnchorIdMap[turn.turn];

            return (
              <div
                key={turn.turn}
                id={anchorId}
                className="scroll-mt-14 uma-task-card p-3.5 sm:p-4"
              >
                <div className="mb-2.5 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-data font-semibold text-slate-900">
                      {turnInfo.timeLabel}
                    </span>
                    {eventLabel !== turnInfo.timeLabel && (
                      <span className="truncate rounded-md bg-amber-50 px-2 py-0.5 text-caption font-medium text-amber-800">
                        {eventLabel}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-caption font-medium tabular-nums text-slate-500">
                    {turn.entries.length} 条
                  </div>
                </div>
                <TurnSnapshotCard snapshot={turn.snapshot} />
                <div className="space-y-2">
                  {turn.entries.map((entry, index) => (
                    <TrainingEntryCard
                      key={`${entry.type}-${entry.packetIndex}-${index}`}
                      entry={entry}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </RacePageLayout>
    );
  }

  return (
    <RacePageLayout
      title="养成记录"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAllSelected}
            className={raceHeaderButtonClass}
          >
            {selectedIds.size === items.length && items.length > 0 ? (
              <CheckSquare size={18} className="text-blue-600" />
            ) : (
              <Square size={18} />
            )}
            全选
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={deleteSelectedRecords}
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-100"
            >
              <Trash2 size={16} />
              删除 ({selectedIds.size})
            </button>
          )}
          <button
            type="button"
            onClick={() => recalculateRecords()}
            className={raceHeaderButtonClass}
            disabled={recalculating}
          >
            <RotateCcw
              size={15}
              className={recalculating ? 'animate-spin' : undefined}
            />
            {recalculating ? '计算中…' : '重算全部'}
          </button>
          <div className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white/80 px-2 py-0.5 text-caption text-slate-600">
            <span>上限</span>
            <input
              aria-label="缓存上限"
              value={draftMax}
              onChange={(event) => setDraftMax(event.target.value)}
              className="w-12 bg-transparent text-right font-semibold tabular-nums text-slate-800 outline-none"
              type="number"
              min={1}
            />
            <button
              type="button"
              onClick={saveConfig}
              className="!min-h-0 rounded px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              保存
            </button>
          </div>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {isLoading && (
          <div className="uma-task-card p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="text-data font-medium text-slate-800">
                {loadingLabel}
              </div>
              <div className="shrink-0 text-caption font-semibold tabular-nums text-emerald-700">
                {Math.max(0, Math.min(100, Math.round(loadingProgress)))}%
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="uma-progress-fill h-full rounded-full bg-emerald-600"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, loadingProgress / 100))})`,
                }}
              />
            </div>
          </div>
        )}

        {ready && items.length === 0 && (
          <div className="uma-task-card flex flex-1 flex-col items-center justify-center py-20">
            <Database size={40} className="mb-3 text-slate-300" />
            <div className="text-data font-medium text-slate-500">
              暂无养成记录
            </div>
          </div>
        )}

        {items.map((item) => {
          const horseName = getHistoryHorseName(item.summary.cardId);
          const horseIconPath = getHistoryHorseIconPath(item.summary.cardId);
          const checked = selectedIds.has(item.id);
          return (
            <div
              key={item.id}
              className={`uma-task-card group flex items-center gap-3 p-3.5 transition-colors sm:gap-4 sm:p-4 ${
                checked
                  ? 'border-emerald-400 bg-emerald-50/25'
                  : 'hover:border-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleSelected(item.id)}
                className="self-start rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                title={checked ? '取消选择' : '选择'}
              >
                {checked ? (
                  <CheckSquare size={18} className="text-emerald-700" />
                ) : (
                  <Square size={18} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(item.id)}
                className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
              >
                {horseIconPath && (
                  <AssetIcon
                    path={horseIconPath}
                    alt={horseName}
                    className="h-14 w-14 flex-none object-contain sm:h-16 sm:w-16"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-data font-bold text-slate-900 sm:text-base">
                      {horseName}
                    </span>
                    {item.favorite && (
                      <Heart
                        size={14}
                        className="shrink-0 text-rose-500"
                        fill="currentColor"
                      />
                    )}
                    <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-caption font-semibold tabular-nums text-amber-800">
                      ★{item.summary.rarity}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-caption font-medium tabular-nums text-slate-700">
                      {item.summary.turnCount} 回合
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {item.summary.supportCards.map((card) => (
                      <AssetIcon
                        key={`${item.id}-${card.position}-${card.supportCardId}`}
                        path={`support_card_s/${card.supportCardId}.png`}
                        alt={supportCardName(card.supportCardId)}
                        className="h-9 w-9 rounded-md object-cover ring-1 ring-slate-200/70"
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption tabular-nums text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} aria-hidden="true" />
                      {formatDate(item.summary.startTime ?? item.createdAt)}
                    </span>
                    <span className="text-slate-400">
                      {item.summary.packetCount} 包
                    </span>
                  </div>
                </div>
                <ChevronRight
                  size={16}
                  aria-hidden="true"
                  className="hidden shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-700 sm:block"
                />
              </button>

              <div className="flex shrink-0 items-center gap-1 self-start">
                <button
                  type="button"
                  onClick={() => toggleFavorite(item)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-rose-500"
                  title="收藏"
                >
                  <Heart
                    size={16}
                    fill={item.favorite ? 'currentColor' : 'none'}
                    className={item.favorite ? 'text-rose-500' : ''}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => deleteRecord(item)}
                  className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-rose-600"
                  title="删除"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </RacePageLayout>
  );
}
