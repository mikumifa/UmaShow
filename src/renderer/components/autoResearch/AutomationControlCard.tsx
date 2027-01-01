/* eslint-disable no-nested-ternary */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  CircleStop,
  Database,
  Gem,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import { useReducedMotion } from 'renderer/utils/motion';
import { motivationLabels } from 'umdb/UMDatabaseUtils';
import {
  CREDENTIAL_REFRESH_GUIDANCE,
  DAILY_JEWEL_DROP_LIMIT,
  describeRunnerAction,
  effectiveItemCadence,
  effectiveItemEndTime,
  effectiveItemStartTime,
  formatAccountError,
  formatDailyJewelScheduleWindow,
  formatEndsAtLabel,
  formatScheduledDateTimeLabel,
  formatScheduleItemGoalProgress,
  formatScheduleItemWindowSummary,
  isCredentialExpiredError,
  isScheduledDateTimeValue,
  statusBadgeClass,
  turnDateLabel,
} from './shared';
import {
  AccountAutomation,
  CareerSetting,
  Dashboard,
  Runner,
  RunnerStats,
  SessionAccount,
} from './types';
import './AutomationControlCard.css';

type StatDelta = {
  id: number;
  amount: number;
};

type StatTone = 'sky' | 'rose' | 'amber' | 'pink' | 'emerald' | 'indigo';

type AnimatedStatValueProps = {
  label: string;
  value?: number;
  resetKey: string;
  tone?: StatTone;
};

type AnimatedStatNumberProps = {
  value?: number;
  resetKey: string;
  className?: string;
};

function FloatingStatDelta({
  delta,
  placement = 'inline',
  onFinished,
}: {
  delta: StatDelta;
  placement?: 'corner' | 'inline';
  onFinished: (id: number) => void;
}) {
  const elementRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;

    if (reducedMotion || !element.animate || document.hidden) {
      const timeout = window.setTimeout(() => onFinished(delta.id), 900);
      return () => window.clearTimeout(timeout);
    }

    const frames =
      placement === 'corner'
        ? [
            { opacity: 0, transform: 'translateY(4px)' },
            { opacity: 1, offset: 0.14, transform: 'translateY(0)' },
            { opacity: 1, offset: 0.78, transform: 'translateY(-1px)' },
            { opacity: 0, transform: 'translateY(-5px)' },
          ]
        : [
            { opacity: 0, transform: 'translateY(2px)' },
            { opacity: 1, offset: 0.14, transform: 'translateY(0)' },
            { opacity: 1, offset: 0.78, transform: 'translateY(-1px)' },
            { opacity: 0, transform: 'translateY(-4px)' },
          ];

    const animation = element.animate(frames, {
      duration: 950,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      fill: 'forwards',
    });
    const finish = () => onFinished(delta.id);
    animation.addEventListener('finish', finish);
    return () => {
      animation.removeEventListener('finish', finish);
      animation.cancel();
    };
  }, [delta.id, onFinished, placement, reducedMotion]);

  return (
    <span
      ref={elementRef}
      className={`pointer-events-none whitespace-nowrap text-xs font-bold tabular-nums ${
        placement === 'corner' ? 'absolute right-2.5 top-2 z-10' : 'ml-1'
      } ${delta.amount > 0 ? 'text-emerald-600' : 'text-rose-600'}`}
    >
      {delta.amount > 0 ? '+' : ''}
      {delta.amount}
    </span>
  );
}

function useStatDeltas(value: number | undefined, resetKey: string) {
  const normalizedValue =
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const [deltas, setDeltas] = useState<StatDelta[]>([]);
  const resetKeyRef = useRef(resetKey);
  const targetValueRef = useRef(normalizedValue);
  const deltaIdRef = useRef(0);
  const valueElementRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();

  const removeDelta = useCallback((id: number) => {
    setDeltas((current) => current.filter((delta) => delta.id !== id));
  }, []);

  useEffect(() => {
    const reset = resetKeyRef.current !== resetKey;
    const previousTarget = targetValueRef.current;
    resetKeyRef.current = resetKey;
    targetValueRef.current = normalizedValue;

    if (
      reset ||
      previousTarget === undefined ||
      normalizedValue === undefined
    ) {
      setDeltas([]);
      return undefined;
    }

    const amount = normalizedValue - previousTarget;
    if (!amount) return undefined;

    deltaIdRef.current += 1;
    setDeltas([{ id: deltaIdRef.current, amount }]);

    if (reducedMotion || document.hidden) return undefined;

    const animation = valueElementRef.current?.animate?.(
      [{ opacity: 0.65 }, { opacity: 1 }],
      { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    );
    return () => animation?.cancel();
  }, [normalizedValue, resetKey, reducedMotion]);

  return { normalizedValue, deltas, removeDelta, valueElementRef };
}

function AnimatedStatNumber({
  value,
  resetKey,
  className,
}: AnimatedStatNumberProps) {
  const { normalizedValue, deltas, removeDelta, valueElementRef } =
    useStatDeltas(value, resetKey);

  return (
    <span className="inline-flex items-baseline">
      <span
        ref={valueElementRef}
        className={
          className ||
          'origin-bottom text-lg font-bold tabular-nums text-slate-900'
        }
      >
        {normalizedValue ?? '-'}
      </span>
      {deltas.map((delta) => (
        <FloatingStatDelta
          key={delta.id}
          delta={delta}
          placement="inline"
          onFinished={removeDelta}
        />
      ))}
    </span>
  );
}

const STAT_TONE_CLASSES: Record<
  StatTone,
  {
    surface: string;
    dot: string;
    label: string;
    value: string;
  }
> = {
  sky: {
    surface: 'border-sky-200/75 bg-sky-50/60',
    dot: 'bg-sky-500',
    label: 'text-sky-700',
    value: 'text-slate-900',
  },
  rose: {
    surface: 'border-rose-200/75 bg-rose-50/60',
    dot: 'bg-rose-500',
    label: 'text-rose-700',
    value: 'text-slate-900',
  },
  amber: {
    surface: 'border-amber-200/80 bg-amber-50/65',
    dot: 'bg-amber-500',
    label: 'text-amber-700',
    value: 'text-slate-900',
  },
  pink: {
    surface: 'border-pink-200/75 bg-pink-50/60',
    dot: 'bg-pink-500',
    label: 'text-pink-700',
    value: 'text-slate-900',
  },
  emerald: {
    surface: 'border-emerald-200/75 bg-emerald-50/60',
    dot: 'bg-emerald-500',
    label: 'text-emerald-700',
    value: 'text-slate-900',
  },
  indigo: {
    surface: 'border-slate-200/90 bg-white',
    dot: 'bg-indigo-600',
    label: 'text-indigo-700',
    value: 'text-slate-900',
  },
};

function AnimatedStatValue({
  label,
  value,
  resetKey,
  tone = 'sky',
}: AnimatedStatValueProps) {
  const toneClasses = STAT_TONE_CLASSES[tone];
  const { normalizedValue, deltas, removeDelta, valueElementRef } =
    useStatDeltas(value, resetKey);

  return (
    <div
      className={`relative min-w-0 rounded-xl border px-3 py-2.5 ${toneClasses.surface}`}
    >
      {deltas.map((delta) => (
        <FloatingStatDelta
          key={delta.id}
          delta={delta}
          placement="corner"
          onFinished={removeDelta}
        />
      ))}
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={`h-2 w-2 flex-none rounded-full ${toneClasses.dot}`}
        />
        <p className={`truncate text-xs font-semibold ${toneClasses.label}`}>
          {label}
        </p>
      </div>
      <div className="mt-1">
        <span
          ref={valueElementRef}
          className={`block text-xl font-bold leading-none tabular-nums sm:text-2xl ${toneClasses.value}`}
        >
          {normalizedValue ?? '-'}
        </span>
      </div>
    </div>
  );
}

const MOTIVATION_STYLES: Record<
  number,
  { badge: string; Icon: typeof ChevronsUp }
> = {
  5: {
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
    Icon: ChevronsUp,
  },
  4: {
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    Icon: ChevronUp,
  },
  3: {
    badge: 'border-yellow-200 bg-yellow-50 text-yellow-800',
    Icon: Minus,
  },
  2: {
    badge: 'border-sky-200 bg-sky-50 text-sky-700',
    Icon: ChevronDown,
  },
  1: {
    badge: 'border-slate-300 bg-slate-100 text-slate-700',
    Icon: ChevronsDown,
  },
};

function MotivationBadge({ motivation }: { motivation?: number }) {
  const level = typeof motivation === 'number' ? Math.round(motivation) : 0;
  const label = motivationLabels[level];
  const style = MOTIVATION_STYLES[level];
  if (!label || !style) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500">
        干劲 -
      </span>
    );
  }
  const { badge, Icon } = style;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${badge}`}
      title={`干劲 ${level}/5`}
    >
      <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

function VitalityGauge({ hp, maxHp }: { hp: number; maxHp: number }) {
  const safeMax = Math.max(1, maxHp);
  const ratio = Math.max(0, Math.min(1, hp / safeMax));
  const percent = Math.round(ratio * 100);
  const fillClass =
    ratio >= 0.55
      ? 'bg-emerald-500'
      : ratio >= 0.3
        ? 'bg-amber-500'
        : 'bg-rose-500';

  return (
    <div
      className="flex min-w-[148px] flex-col gap-1 rounded-lg border border-slate-200/80 bg-slate-50/75 px-2.5 py-1.5"
      aria-label={`体力 ${hp}/${maxHp}`}
    >
      <div className="flex items-baseline justify-between gap-2 text-xs leading-none">
        <span className="font-medium text-slate-500">体力</span>
        <span className="font-bold tabular-nums text-slate-800">
          {hp}
          <span className="font-normal text-slate-400">/{maxHp}</span>
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/85">
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${fillClass}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

const COLLAPSED_QUEUE_LIMIT = 6;

export type AutomationControlCardProps = {
  readOnly?: boolean;
  restricted?: boolean;
  automation?: AccountAutomation;
  runnerStopping: boolean;
  runnerPaused: boolean;
  busy: string;
  runDailyTasksWithCareer: boolean;
  openScheduleSettings: (itemId?: string) => void;
  pauseCareer: () => Promise<void>;
  resumeCareer: () => Promise<void>;
  closeCareerPlan: () => Promise<void>;
  activeSetting?: CareerSetting;
  editPreset: (settingId: string) => void;
  canAppendCareerPlan: boolean;
  openAppendCareerPlan: () => void;
  currentCareerActive: boolean;
  activeCareerIconPath?: string;
  activeCareerFallbackIconPath?: string;
  activeCareer?: SessionAccount['career'];
  currentCareerUma?: Dashboard['umas'][number];
  runner?: Runner;
  currentRunnerStats: RunnerStats;
  offlineMode: boolean;
  serverHostedMode: boolean;
  idleSingleMode?: SessionAccount['idle_single_mode'];
  rentalSuccession?: SessionAccount['rental_succession'];
  abandonCareer: () => Promise<void>;
};

function AutomationControlCard({
  readOnly = false,
  restricted = false,
  automation,
  runnerStopping,
  runnerPaused,
  busy,
  runDailyTasksWithCareer,
  openScheduleSettings,
  pauseCareer,
  resumeCareer,
  closeCareerPlan,
  activeSetting,
  editPreset,
  canAppendCareerPlan,
  openAppendCareerPlan,
  currentCareerActive,
  activeCareerIconPath,
  activeCareerFallbackIconPath,
  activeCareer,
  currentCareerUma,
  runner,
  currentRunnerStats,
  offlineMode,
  serverHostedMode,
  idleSingleMode,
  rentalSuccession,
  abandonCareer,
}: AutomationControlCardProps) {
  const [queueExpanded, setQueueExpanded] = useState(false);
  const schedule = automation?.schedule;
  const observation = automation?.observation;
  const runnerClosing = busy === 'stop';
  const items = schedule?.items || [];
  const activeItemIndex = Math.max(
    0,
    Math.min(
      Math.max(0, observation?.current_index ?? 0),
      Math.max(0, items.length - 1),
    ),
  );
  const activeItem = items[activeItemIndex] || items[0];
  const activeProgress = observation?.item_progress?.find(
    (progress) => progress.id === activeItem?.id,
  );
  const hasDailyItem = items.some(
    (item) => effectiveItemCadence(item, schedule) === 'daily',
  );
  const hasOnceItem = items.some(
    (item) => effectiveItemCadence(item, schedule) === 'once',
  );
  const mixedCadence = hasDailyItem && hasOnceItem;
  const activeItemCadence = effectiveItemCadence(activeItem, schedule);

  const currentSettingName =
    activeSetting?.name ||
    activeItem?.career_setting_name ||
    activeCareer?.name ||
    currentCareerUma?.name ||
    '当前详设';

  const activeGoalLabel = activeItem
    ? formatScheduleItemGoalProgress(
        activeItem,
        activeProgress,
        activeItemCadence,
        rentalSuccession,
      )
    : '等待计划';

  const activeScheduleWindowText = activeItem
    ? formatScheduleItemWindowSummary(activeItem, schedule)
    : '';
  // Avoid repeating "单次" when the goal badge already says "单次".
  const showScheduleWindowBadge =
    Boolean(activeScheduleWindowText) &&
    !(activeScheduleWindowText === '单次' && activeGoalLabel === '单次');

  const liveRunnerTurn = [
    runner?.turn,
    runner?.current_turn,
    ...(runner?.action_history || []).map((row) => row.turn),
    ...(runner?.log || []).map((row) => row.turn),
  ].reduce<number>((latest, value) => {
    const turn = Number(value);
    return Number.isFinite(turn) && turn > latest ? turn : latest;
  }, 0);
  const currentCareerTurn = liveRunnerTurn || activeCareer?.turn;

  const statAnimationResetKey =
    runner?.run_id ||
    `${activeCareer?.card_id || currentCareerUma?.id || 'career'}:${activeCareer?.scenario_id || 0}`;

  const runnerErrors = [observation?.last_error, runner?.last_error]
    .map(formatAccountError)
    .filter(
      (message, index, messages) =>
        Boolean(message) && messages.indexOf(message) === index,
    );
  const credentialExpired = Boolean(
    (observation?.phase === 'blocked' || runnerPaused) &&
      runnerErrors.some(isCredentialExpiredError),
  );
  const runnerG123RaceCount = Object.values(
    runner?.g123_race_counts || {},
  ).reduce<number>((sum, count) => sum + Number(count || 0), 0);

  const queuedPlan = Boolean(
    schedule &&
      !runner?.running &&
      (observation?.phase === 'recovering' || observation?.phase === 'waiting'),
  );
  const waitingForCareerStart = Boolean(
    currentCareerActive &&
      Boolean(schedule) &&
      !runnerStopping &&
      !runnerPaused &&
      !runner?.running &&
      !idleSingleMode?.active &&
      !runner?.finished,
  );
  const liveActivityLabel =
    schedule && runner?.live_activity?.endpoint
      ? describeRunnerAction(runner.live_activity.endpoint)
      : '';

  const primaryBadgeTone: 'amber' | 'slate' | 'emerald' =
    runnerStopping ||
    runnerPaused ||
    observation?.phase === 'blocked' ||
    observation?.phase === 'recovering'
      ? 'amber'
      : observation?.phase === 'completed'
        ? 'slate'
        : 'emerald';

  const primaryBadgeText = runnerStopping
    ? runnerClosing
      ? '正在关闭…'
      : '正在暂停…'
    : runnerPaused
      ? '已暂停'
      : observation?.phase === 'daily_tasks'
        ? '执行日常中'
        : observation?.phase === 'blocked'
          ? '需要处理'
          : observation?.phase === 'recovering'
            ? '正在恢复'
            : offlineMode && idleSingleMode?.active
              ? '离线育成中'
              : observation?.phase === 'running'
                ? '自动育成中'
                : observation?.phase === 'waiting'
                  ? '等待调度'
                  : observation?.phase === 'completed'
                    ? '已完成'
                    : '等待开始';

  const isLiveRunning =
    !runnerStopping &&
    !runnerPaused &&
    (observation?.phase === 'running' ||
      observation?.phase === 'daily_tasks' ||
      Boolean(offlineMode && idleSingleMode?.active));

  const formattedEndsAt = formatEndsAtLabel(idleSingleMode?.ends_at);
  const statusDetailText = runnerStopping
    ? runnerClosing
      ? '等待关闭计划'
      : '等待保存暂停状态'
    : runnerPaused
      ? '已暂停'
      : observation?.phase === 'daily_tasks'
        ? '正在执行每日任务'
        : offlineMode
          ? idleSingleMode?.active
            ? formattedEndsAt
              ? `预计 ${formattedEndsAt} 完成`
              : '离线育成进行中'
            : observation?.reason === 'daily_complete'
              ? '今日已完成，等待下次调度'
              : observation?.reason === 'scheduled_start' &&
                  observation?.wake_at
                ? `预约 ${formatScheduledDateTimeLabel(observation.wake_at)} 启动`
                : '等待开启育成'
          : queuedPlan
            ? liveActivityLabel || '等待服务端推进'
            : observation?.phase === 'blocked' ||
                observation?.phase === 'recovering'
              ? observation.reason || describeRunnerAction(runner?.last_action)
              : liveActivityLabel || describeRunnerAction(runner?.last_action);

  const canOpenSettings = Boolean(schedule?.revision && !runnerStopping);
  const showOnlineVitals =
    !offlineMode && !waitingForCareerStart && currentCareerActive;
  const currentHp = currentRunnerStats.hp ?? activeCareer?.vital ?? 0;
  const maxHp = currentRunnerStats.max_hp ?? activeCareer?.max_vital ?? 100;
  const dailyJewelDrops = observation?.daily_jewel_drops || 0;
  const dailyJewelPercent = Math.min(
    100,
    Math.round((dailyJewelDrops / DAILY_JEWEL_DROP_LIMIT) * 100),
  );

  // For long queues, collapse to a window around the active item so logs stay above the fold.
  const queueCollapsible = items.length > COLLAPSED_QUEUE_LIMIT;
  const collapsedStart = queueCollapsible
    ? Math.min(
        activeItemIndex,
        Math.max(0, items.length - COLLAPSED_QUEUE_LIMIT),
      )
    : 0;
  const visibleQueueEntries =
    queueCollapsible && !queueExpanded
      ? items
          .slice(collapsedStart, collapsedStart + COLLAPSED_QUEUE_LIMIT)
          .map((item, offset) => ({ item, index: collapsedStart + offset }))
      : items.map((item, index) => ({ item, index }));
  const queueProgressPercent = items.length
    ? Math.min(100, Math.round(((activeItemIndex + 1) / items.length) * 100))
    : 0;

  if (restricted) {
    return (
      <section className="uma-task-card flex flex-wrap items-center justify-between gap-3 p-4 text-data">
        <span>当前账号无此计划权限</span>
        <button
          type="button"
          disabled={runnerStopping || Boolean(busy)}
          onClick={closeCareerPlan}
          className="uma-clay-button px-3 py-2 text-red-600 disabled:opacity-50"
        >
          关闭计划
        </button>
      </section>
    );
  }

  return (
    <section className="automationControlCard uma-task-card p-4 sm:p-5">
      {/* 1. Control Header */}
      <div className="automationControlCardHeader flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`${statusBadgeClass(primaryBadgeTone)} gap-1.5`}>
              {isLiveRunning ? (
                <span
                  aria-hidden="true"
                  className="automationLiveDot h-2 w-2 rounded-full bg-emerald-500"
                />
              ) : null}
              {primaryBadgeText}
            </span>
            {items.length > 1 ? (
              <span className={statusBadgeClass('slate')}>
                队列 {Math.min(activeItemIndex + 1, items.length)}/
                {items.length}
              </span>
            ) : null}
            {mixedCadence ? (
              <span className={statusBadgeClass('violet')}>每日 + 单次</span>
            ) : hasDailyItem ? (
              <span className={statusBadgeClass('violet')}>每日任务</span>
            ) : null}
            {runDailyTasksWithCareer ? (
              <span className={statusBadgeClass('sky')}>日常</span>
            ) : null}
          </div>
        </div>

        <div className="automationControlCardActions flex flex-wrap items-center justify-end gap-0.5 rounded-lg bg-slate-50/90 p-0.5 ring-1 ring-slate-200/70">
          <button
            type="button"
            onClick={openAppendCareerPlan}
            disabled={!canAppendCareerPlan || runnerStopping || Boolean(busy)}
            className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-ui hover:bg-white hover:text-indigo-700 hover:shadow-sm disabled:opacity-40 sm:h-7"
          >
            <Plus size={14} />
            添加
          </button>
          <button
            type="button"
            onClick={() => openScheduleSettings(activeItem?.id)}
            disabled={!canOpenSettings || Boolean(busy)}
            className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-ui hover:bg-white hover:text-indigo-700 hover:shadow-sm disabled:opacity-40 sm:h-7"
          >
            <SlidersHorizontal size={14} />
            设置
          </button>
          {!readOnly && activeSetting && activeSetting.mode !== 'offline' ? (
            <button
              type="button"
              onClick={() => editPreset(activeSetting.id)}
              className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 transition-ui hover:bg-white hover:text-indigo-700 hover:shadow-sm sm:h-7"
            >
              <Settings2 size={14} />
              编辑预设
            </button>
          ) : null}
          {runnerPaused ? (
            <button
              type="button"
              onClick={resumeCareer}
              disabled={Boolean(busy)}
              className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white shadow-sm transition-ui hover:bg-emerald-700 disabled:opacity-50 sm:h-7"
            >
              <Play size={14} />
              {busy === 'resume' ? '恢复中…' : '恢复'}
            </button>
          ) : (
            <button
              type="button"
              onClick={pauseCareer}
              disabled={runnerStopping || busy === 'pause'}
              className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-ui hover:bg-white hover:text-amber-700 hover:shadow-sm disabled:opacity-50 sm:h-7"
            >
              {runnerStopping ? (
                <RefreshCw size={14} className="animate-spin" />
              ) : (
                <Pause size={14} />
              )}
              {runnerStopping && !runnerClosing ? '暂停中…' : '暂停'}
            </button>
          )}
          <button
            type="button"
            onClick={closeCareerPlan}
            disabled={runnerStopping || Boolean(busy)}
            className="automationActionBtn flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-ui hover:bg-white hover:text-red-600 hover:shadow-sm disabled:opacity-50 sm:h-7"
          >
            <CircleStop size={14} />
            {runnerClosing ? '关闭中…' : '关闭'}
          </button>
        </div>
      </div>

      {/* 2. Balanced Trainee Identity + Live Vitals */}
      <div className="mt-3.5 border-t border-slate-100 pt-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3.5">
            <span className="flex h-14 w-14 flex-none items-center justify-center sm:h-16 sm:w-16">
              {activeCareerIconPath ? (
                <AssetIcon
                  path={activeCareerIconPath}
                  alt={
                    activeCareer?.name || currentCareerUma?.name || '当前育成'
                  }
                  className="h-full w-full object-contain"
                  loading="eager"
                  fallback={
                    activeCareerFallbackIconPath ? (
                      <AssetIcon
                        path={activeCareerFallbackIconPath}
                        alt={
                          activeCareer?.name ||
                          currentCareerUma?.name ||
                          '当前育成'
                        }
                        className="h-full w-full object-contain"
                        loading="eager"
                        fallback={
                          <Database size={26} className="text-slate-300" />
                        }
                      />
                    ) : (
                      <Database size={26} className="text-slate-300" />
                    )
                  }
                />
              ) : activeCareerFallbackIconPath ? (
                <AssetIcon
                  path={activeCareerFallbackIconPath}
                  alt={
                    activeCareer?.name || currentCareerUma?.name || '当前育成'
                  }
                  className="h-full w-full object-contain"
                  loading="eager"
                  fallback={<Database size={26} className="text-slate-300" />}
                />
              ) : (
                <Database size={26} className="text-slate-300" />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="max-w-full min-w-0 truncate text-base font-bold text-slate-900 sm:text-lg">
                  {currentSettingName}
                </h2>
                <span className="inline-flex shrink-0 items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-indigo-700 ring-1 ring-inset ring-indigo-200/70">
                  {activeGoalLabel}
                </span>
                {showScheduleWindowBadge ? (
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium tabular-nums ${
                      activeItemCadence === 'daily'
                        ? 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/70'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {activeScheduleWindowText}
                  </span>
                ) : null}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm">
                {!offlineMode && currentCareerActive ? (
                  <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                    {turnDateLabel(currentCareerTurn)}
                  </span>
                ) : null}
                <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
                  {runnerStopping || runnerPaused || waitingForCareerStart ? (
                    <RefreshCw
                      size={13}
                      className={`flex-none ${
                        runnerPaused
                          ? 'text-amber-500'
                          : runnerStopping
                            ? 'animate-spin text-amber-500'
                            : 'animate-spin text-indigo-500'
                      }`}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 flex-none rounded-full bg-indigo-500"
                    />
                  )}
                  <span className="min-w-0 truncate tabular-nums">
                    {statusDetailText}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Right Vitals Cluster + Optional Abandon */}
          {(showOnlineVitals ||
            (!serverHostedMode &&
              !runnerPaused &&
              !offlineMode &&
              currentCareerActive)) && (
            <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
              {showOnlineVitals ? (
                <>
                  <VitalityGauge hp={currentHp} maxHp={maxHp} />
                  <MotivationBadge motivation={currentRunnerStats.motivation} />
                  {runner?.burn_clocks && runner.clock_use_limit ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-600"
                      title="闹钟使用次数"
                    >
                      <AlarmClock size={13} className="text-slate-400" />
                      {runner.clocks_used || 0}/{runner.clock_use_limit}
                    </span>
                  ) : null}
                </>
              ) : null}

              {!serverHostedMode &&
              !runnerPaused &&
              !offlineMode &&
              currentCareerActive ? (
                <button
                  type="button"
                  onClick={abandonCareer}
                  disabled={[
                    'abandon',
                    'stop',
                    'idle-single-mode-abandon',
                  ].includes(busy)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  {['abandon', 'stop', 'idle-single-mode-abandon'].includes(
                    busy,
                  )
                    ? '放弃中…'
                    : '放弃育成'}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {credentialExpired ? (
          <div className="mt-3.5 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium leading-6 text-amber-900">
            <CircleStop size={17} className="mt-0.5 flex-none" />
            <p>{CREDENTIAL_REFRESH_GUIDANCE}</p>
          </div>
        ) : runnerErrors.length ? (
          <div className="mt-3.5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-sm text-red-700">
            <CircleStop size={16} className="mt-0.5 flex-none" />
            <div className="min-w-0 space-y-1">
              {runnerErrors.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. Cohesive Attribute Strip + Compact Run Summary Strip */}
        {showOnlineVitals ? (
          <div className="mt-4 space-y-2.5">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(
                [
                  ['速度', currentRunnerStats.speed, 'sky'],
                  ['耐力', currentRunnerStats.stamina, 'rose'],
                  ['力量', currentRunnerStats.power, 'amber'],
                  ['毅力', currentRunnerStats.guts, 'pink'],
                  ['智力', currentRunnerStats.wit, 'emerald'],
                  ['PT', currentRunnerStats.skill_point, 'indigo'],
                ] as const
              ).map(([label, value, tone]) => (
                <AnimatedStatValue
                  key={label}
                  label={label}
                  value={typeof value === 'number' ? value : undefined}
                  resetKey={statAnimationResetKey}
                  tone={tone}
                />
              ))}
            </div>

            <div className="grid grid-cols-1 divide-y divide-slate-200/75 rounded-xl border border-slate-200/80 bg-slate-50/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Trophy
                    size={14}
                    className="flex-none text-amber-600"
                    aria-hidden="true"
                  />
                  大差
                </span>
                <div className="flex items-baseline gap-1 whitespace-nowrap text-xs text-slate-500">
                  <AnimatedStatNumber
                    value={runner?.large_margin_count || 0}
                    resetKey={statAnimationResetKey}
                    className="text-base font-bold tabular-nums text-amber-800"
                  />
                  <span>/</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-700">
                    {runnerG123RaceCount}
                  </span>
                  <span>场</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Gem
                    size={14}
                    className="flex-none text-sky-600"
                    aria-hidden="true"
                  />
                  本局宝石
                </span>
                <div className="flex items-baseline gap-1 whitespace-nowrap text-xs text-slate-500">
                  <AnimatedStatNumber
                    value={runner?.jewel_drop_count || 0}
                    resetKey={statAnimationResetKey}
                    className="text-base font-bold tabular-nums text-slate-900"
                  />
                  <span>次 ·</span>
                  <AnimatedStatNumber
                    value={runner?.jewels_earned || 0}
                    resetKey={statAnimationResetKey}
                    className="text-sm font-semibold tabular-nums text-slate-800"
                  />
                  <span>个</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Sparkles
                    size={14}
                    className="flex-none text-emerald-600"
                    aria-hidden="true"
                  />
                  今日宝石
                </span>
                <div className="flex items-center gap-2 whitespace-nowrap">
                  <div
                    className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-slate-200/80 md:block"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out"
                      style={{ width: `${dailyJewelPercent}%` }}
                    />
                  </div>
                  <span className="flex items-baseline gap-0.5 text-xs text-slate-500">
                    <AnimatedStatNumber
                      value={dailyJewelDrops}
                      resetKey={statAnimationResetKey}
                      className="text-base font-bold tabular-nums text-emerald-800"
                    />
                    <span>/{DAILY_JEWEL_DROP_LIMIT} 次</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* 4. Compact Collapsible Queue List (shown when 2+ items exist) */}
      {items.length > 1 ? (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="font-semibold text-slate-700">执行队列</span>
              <span className="font-semibold tabular-nums text-slate-500">
                {Math.min(activeItemIndex + 1, items.length)} / {items.length}
              </span>
              <div
                className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-200/75 sm:block"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-indigo-500 transition-[width] duration-300 ease-out"
                  style={{ width: `${queueProgressPercent}%` }}
                />
              </div>
            </div>

            {queueCollapsible ? (
              <button
                type="button"
                onClick={() => setQueueExpanded((open) => !open)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-50"
              >
                <span>
                  {queueExpanded ? '收起队列' : `展开全部 (${items.length})`}
                </span>
                {queueExpanded ? (
                  <ChevronUp size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}
              </button>
            ) : null}
          </div>

          <ol
            className={`grid gap-1.5 sm:grid-cols-2 ${
              queueExpanded && items.length > 10
                ? 'max-h-[300px] overflow-y-auto pr-1'
                : ''
            }`}
          >
            {visibleQueueEntries.map(({ item, index }) => {
              const progress = observation?.item_progress?.find(
                (candidate) => candidate.id === item.id,
              );
              const itemCadence = effectiveItemCadence(item, schedule);
              const itemStart = effectiveItemStartTime(item, schedule);
              const itemEnd = effectiveItemEndTime(item, schedule);
              const isCurrent = index === activeItemIndex;
              const goalLabel = formatScheduleItemGoalProgress(
                item,
                progress,
                itemCadence,
                rentalSuccession,
              );
              const timingLabel =
                itemCadence === 'daily'
                  ? formatDailyJewelScheduleWindow(itemStart, itemEnd)
                  : isScheduledDateTimeValue(itemStart)
                    ? formatScheduledDateTimeLabel(itemStart)
                    : '';
              const showCadenceBadge =
                itemCadence === 'daily' ||
                isScheduledDateTimeValue(itemStart) ||
                (mixedCadence && goalLabel !== '单次');

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!canOpenSettings || Boolean(busy)}
                    onClick={() => openScheduleSettings(item.id)}
                    className={`automationTaskQueueRow group flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs disabled:opacity-60 ${
                      isCurrent
                        ? 'border-indigo-300 bg-indigo-50/85 text-indigo-950 shadow-[inset_3px_0_0_var(--uma-clay-accent,#24783d)]'
                        : 'border-slate-200/80 bg-slate-50/45 text-slate-700 hover:border-indigo-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-5 min-w-5 flex-none items-center justify-center rounded-md px-1 text-[11px] font-bold tabular-nums ${
                          isCurrent
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-200/70 text-slate-500'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="min-w-0 truncate font-medium">
                        {item.career_setting_name || '未命名详设'}
                      </span>
                      {showCadenceBadge ? (
                        <span
                          className={`flex-none rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                            itemCadence === 'daily'
                              ? 'bg-violet-100/90 text-violet-700'
                              : 'bg-sky-100/90 text-sky-700'
                          }`}
                        >
                          {itemCadence === 'daily'
                            ? '每日'
                            : isScheduledDateTimeValue(itemStart)
                              ? '定时'
                              : '单次'}
                        </span>
                      ) : null}
                      {timingLabel ? (
                        <span className="hidden truncate text-[11px] tabular-nums text-slate-400 md:inline">
                          {timingLabel}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-none items-center gap-1 font-semibold tabular-nums text-slate-500">
                      <span className={isCurrent ? 'text-indigo-800' : ''}>
                        {goalLabel}
                      </span>
                      <ChevronRight
                        size={13}
                        className="text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5"
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

export default memo(AutomationControlCard);
