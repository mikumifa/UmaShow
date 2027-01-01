/* eslint-disable no-nested-ternary */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronRight,
  CircleStop,
  Database,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import { useReducedMotion } from 'renderer/utils/motion';
import {
  CREDENTIAL_REFRESH_GUIDANCE,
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

type AnimatedStatValueProps = {
  label: string;
  value?: number;
  resetKey: string;
  tone?: 'sky' | 'rose' | 'amber' | 'pink' | 'emerald' | 'indigo';
};

type AnimatedStatNumberProps = {
  value?: number;
  resetKey: string;
  className?: string;
};

function FloatingStatDelta({
  delta,
  onFinished,
}: {
  delta: StatDelta;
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

    const animation = element.animate(
      [
        { opacity: 0, transform: 'translate(-50%, 0)' },
        { opacity: 1, offset: 0.12, transform: 'translate(-50%, -3px)' },
        { opacity: 1, offset: 0.75, transform: 'translate(-50%, -6px)' },
        { opacity: 0, transform: 'translate(-50%, -10px)' },
      ],
      {
        duration: 900,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
        fill: 'forwards',
      },
    );
    const finish = () => onFinished(delta.id);
    animation.addEventListener('finish', finish);
    return () => {
      animation.removeEventListener('finish', finish);
      animation.cancel();
    };
  }, [delta.id, onFinished, reducedMotion]);

  return (
    <span
      ref={elementRef}
      className={`pointer-events-none absolute bottom-5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap text-label font-bold tabular-nums ${
        delta.amount > 0 ? 'text-emerald-600' : 'text-red-600'
      }`}
    >
      {delta.amount > 0 ? '+' : ''}
      {delta.amount}
    </span>
  );
}

function AnimatedStatNumber({
  value,
  resetKey,
  className,
}: AnimatedStatNumberProps) {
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

  return (
    <span className="relative inline-flex min-h-7 items-end">
      {deltas.map((delta) => (
        <FloatingStatDelta
          key={delta.id}
          delta={delta}
          onFinished={removeDelta}
        />
      ))}
      <span
        ref={valueElementRef}
        className={
          className ||
          'origin-bottom text-xl font-bold tabular-nums text-slate-800'
        }
      >
        {normalizedValue ?? '-'}
      </span>
    </span>
  );
}

const STAT_TONE_CLASSES = {
  sky: {
    container: 'border-sky-200 bg-sky-100',
    label: 'text-sky-600',
    value: 'text-sky-950',
  },
  rose: {
    container: 'border-rose-200 bg-rose-100',
    label: 'text-rose-600',
    value: 'text-rose-950',
  },
  amber: {
    container: 'border-amber-200 bg-amber-100',
    label: 'text-amber-600',
    value: 'text-amber-950',
  },
  pink: {
    container: 'border-pink-200 bg-pink-100',
    label: 'text-pink-600',
    value: 'text-pink-950',
  },
  emerald: {
    container: 'border-emerald-200 bg-emerald-100',
    label: 'text-emerald-600',
    value: 'text-emerald-950',
  },
  indigo: {
    container: 'border-blue-200 bg-blue-100',
    label: 'text-indigo-600',
    value: 'text-indigo-950',
  },
};

function AnimatedStatValue({
  label,
  value,
  resetKey,
  tone = 'sky',
}: AnimatedStatValueProps) {
  const toneClasses = STAT_TONE_CLASSES[tone];
  return (
    <div
      className={`relative min-w-0 rounded-xl border px-3 py-3 ${toneClasses.container}`}
    >
      <p className={`text-caption font-semibold ${toneClasses.label}`}>
        {label}
      </p>
      <div className="mt-0.5">
        <AnimatedStatNumber
          value={value}
          resetKey={resetKey}
          className={`origin-bottom text-2xl font-bold tabular-nums ${toneClasses.value}`}
        />
      </div>
    </div>
  );
}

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
  // Unified task display props (previously in a separate ProgressTab card)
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
  const schedule = automation?.schedule;
  const observation = automation?.observation;
  const runnerClosing = busy === 'stop';
  const items = schedule?.items || [];
  const activeItemIndex = Math.max(
    0,
    Math.min(Math.max(0, observation?.current_index ?? 0), Math.max(0, items.length - 1)),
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
        ? '正在执行日常'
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

  const formattedEndsAt = formatEndsAtLabel(idleSingleMode?.ends_at);
  const statusDetailText = runnerStopping
    ? runnerClosing
      ? '正在等待服务端关闭计划'
      : '正在等待服务端保存暂停状态'
    : runnerPaused
      ? '计划进度已保存并暂停执行'
      : observation?.phase === 'daily_tasks'
        ? '正在执行每日任务'
        : offlineMode
          ? idleSingleMode?.active
            ? formattedEndsAt
              ? `预计 ${formattedEndsAt} 完成`
              : '离线育成进行中'
            : observation?.reason === 'daily_complete'
              ? '今日计划已完成，等待下次调度时段'
              : observation?.reason === 'scheduled_start' &&
                  observation?.wake_at
                ? `预约 ${formatScheduledDateTimeLabel(observation.wake_at)} 启动`
                : '等待服务端开启育成'
          : queuedPlan
            ? liveActivityLabel || '计划已提交，等待服务端推进'
            : observation?.phase === 'blocked' ||
                observation?.phase === 'recovering'
              ? observation.reason || describeRunnerAction(runner?.last_action)
              : liveActivityLabel || describeRunnerAction(runner?.last_action);

  const canOpenSettings = Boolean(schedule?.revision && !runnerStopping);

  if (restricted) {
    return (
      <section className="uma-task-card flex flex-wrap items-center justify-between gap-3 p-4 text-data">
        <span>当前账号尚未获得此计划的使用权限。</span>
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
      {/* 1. Unified Header: status pills + Add / Settings / Pause / Close */}
      <div className="automationControlCardHeader flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={statusBadgeClass(primaryBadgeTone)}>
              {primaryBadgeText}
            </span>
            {items.length > 1 ? (
              <span className={statusBadgeClass('slate')}>
                队列 {Math.min(activeItemIndex + 1, items.length)}/{items.length}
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
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-indigo-700 hover:shadow-sm disabled:opacity-40 sm:h-7"
          >
            <Plus size={14} />
            添加
          </button>
          <button
            type="button"
            onClick={() => openScheduleSettings(activeItem?.id)}
            disabled={!canOpenSettings || Boolean(busy)}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-indigo-700 hover:shadow-sm disabled:opacity-40 sm:h-7"
          >
            <SlidersHorizontal size={14} />
            设置
          </button>
          {!readOnly && activeSetting && activeSetting.mode !== 'offline' ? (
            <button
              type="button"
              onClick={() => editPreset(activeSetting.id)}
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-indigo-700 hover:shadow-sm sm:h-7"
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
              className="flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50 sm:h-7"
            >
              <Play size={14} />
              {busy === 'resume' ? '恢复中…' : '恢复'}
            </button>
          ) : (
            <button
              type="button"
              onClick={pauseCareer}
              disabled={runnerStopping || busy === 'pause'}
              className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-amber-700 hover:shadow-sm disabled:opacity-50 sm:h-7"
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
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-red-600 hover:shadow-sm disabled:opacity-50 sm:h-7"
          >
            <CircleStop size={14} />
            {runnerClosing ? '关闭中…' : '关闭'}
          </button>
        </div>
      </div>

      {/* 2. Unified Current Task Identity & Progress */}
      <div className="mt-3.5 border-t border-slate-100 pt-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div className="flex w-full min-w-0 flex-1 items-center gap-3 sm:w-auto sm:gap-3.5">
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
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="max-w-full min-w-0 truncate text-base font-bold text-slate-900 sm:text-lg">
                  {currentSettingName}
                </h2>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-indigo-700 sm:text-sm">
                  {activeGoalLabel}
                </span>
              </div>

              {!offlineMode && currentCareerActive ? (
                <p className="mt-0.5 truncate text-xs font-medium text-indigo-600 sm:text-sm">
                  {turnDateLabel(currentCareerTurn)}
                </p>
              ) : null}

              <p className="mt-1 flex items-center gap-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
                {runnerStopping || runnerPaused ? (
                  <RefreshCw
                    size={14}
                    className={`flex-none ${
                      runnerStopping
                        ? 'animate-spin text-amber-500'
                        : 'text-amber-500'
                    }`}
                  />
                ) : waitingForCareerStart ? (
                  <RefreshCw
                    size={14}
                    className="flex-none animate-spin text-indigo-500"
                  />
                ) : (
                  <Activity size={14} className="flex-none text-indigo-500" />
                )}
                <span className="min-w-0 truncate tabular-nums">
                  {statusDetailText}
                </span>
              </p>

              {activeScheduleWindowText ? (
                <p className="mt-1 text-xs tabular-nums text-slate-500">
                  <span
                    className={
                      activeItemCadence === 'daily'
                        ? 'font-medium text-violet-700'
                        : 'text-slate-500'
                    }
                  >
                    {activeScheduleWindowText}
                  </span>
                </p>
              ) : null}

              {!offlineMode && !waitingForCareerStart && currentCareerActive ? (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-slate-500">
                  <span>
                    体力 {currentRunnerStats.hp ?? activeCareer?.vital ?? 0}/
                    {currentRunnerStats.max_hp ??
                      activeCareer?.max_vital ??
                      100}
                  </span>
                  <span>干劲 {currentRunnerStats.motivation ?? '-'}</span>
                  {runner?.burn_clocks && runner.clock_use_limit ? (
                    <span>
                      闹钟 {runner.clocks_used || 0}/{runner.clock_use_limit} 次
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {!serverHostedMode &&
          !runnerPaused &&
          !offlineMode &&
          currentCareerActive ? (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <button
                type="button"
                onClick={abandonCareer}
                disabled={[
                  'abandon',
                  'stop',
                  'idle-single-mode-abandon',
                ].includes(busy)}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 sm:w-auto"
              >
                <Trash2 size={16} />
                {['abandon', 'stop', 'idle-single-mode-abandon'].includes(busy)
                  ? '正在放弃…'
                  : '放弃本次育成'}
              </button>
            </div>
          ) : null}
        </div>

        {credentialExpired ? (
          <div className="mt-3.5 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm font-medium leading-6 text-amber-900">
            <CircleStop size={18} className="mt-0.5 flex-none" />
            <p>{CREDENTIAL_REFRESH_GUIDANCE}</p>
          </div>
        ) : runnerErrors.length ? (
          <div className="mt-3.5 flex items-start gap-2 border-t border-red-100 pt-3 text-sm text-red-700">
            <CircleStop size={16} className="mt-0.5 flex-none" />
            <div className="min-w-0 space-y-1">
              {runnerErrors.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          </div>
        ) : null}

        {!offlineMode && !waitingForCareerStart && currentCareerActive ? (
          <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(440px,0.65fr)]">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3 2xl:grid-cols-6">
              {[
                ['速度', currentRunnerStats.speed, 'sky'],
                ['耐力', currentRunnerStats.stamina, 'rose'],
                ['力量', currentRunnerStats.power, 'amber'],
                ['毅力', currentRunnerStats.guts, 'pink'],
                ['智力', currentRunnerStats.wit, 'emerald'],
                ['PT', currentRunnerStats.skill_point, 'indigo'],
              ].map(([label, value, tone]) => (
                <AnimatedStatValue
                  key={String(label)}
                  label={String(label)}
                  value={typeof value === 'number' ? value : undefined}
                  resetKey={statAnimationResetKey}
                  tone={tone as AnimatedStatValueProps['tone']}
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3">
                <p className="text-caption font-semibold text-amber-700">大差</p>
                <div className="mt-1 flex min-h-7 items-end gap-1 whitespace-nowrap text-amber-700">
                  <AnimatedStatNumber
                    value={runner?.large_margin_count || 0}
                    resetKey={statAnimationResetKey}
                    className="origin-bottom text-2xl font-bold tabular-nums text-amber-800"
                  />
                  <span className="pb-0.5 text-xs">/</span>
                  <span className="pb-px text-lg font-bold tabular-nums text-amber-950">
                    {runnerG123RaceCount}
                  </span>
                  <span className="pb-0.5 text-xs">场</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <p className="text-caption font-semibold text-slate-600">
                  本局宝石
                </p>
                <div className="mt-1 flex min-h-7 items-end gap-1 whitespace-nowrap text-slate-500">
                  <AnimatedStatNumber
                    value={runner?.jewel_drop_count || 0}
                    resetKey={statAnimationResetKey}
                    className="origin-bottom text-2xl font-bold tabular-nums text-slate-900"
                  />
                  <span className="pb-0.5 text-xs">次 /</span>
                  <AnimatedStatNumber
                    value={runner?.jewels_earned || 0}
                    resetKey={statAnimationResetKey}
                    className="origin-bottom text-lg font-bold tabular-nums text-slate-900"
                  />
                  <span className="pb-0.5 text-xs">个</span>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <p className="text-caption font-semibold text-emerald-700">
                  今日宝石
                </p>
                <div className="mt-1 flex min-h-7 items-end gap-1 whitespace-nowrap text-emerald-600">
                  <AnimatedStatNumber
                    value={observation?.daily_jewel_drops || 0}
                    resetKey={statAnimationResetKey}
                    className="origin-bottom text-2xl font-bold tabular-nums text-emerald-900"
                  />
                  <span className="pb-0.5 text-xs">次</span>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* 3. Integrated Queue List (shown when 2+ items exist) */}
      {items.length > 1 ? (
        <div className="mt-3.5 border-t border-slate-100 pt-3">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">执行队列</span>
            <span className="tabular-nums">
              点击条目可修改设置或顺序
            </span>
          </div>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {items.map((item, index) => {
              const progress = observation?.item_progress?.find(
                (candidate) => candidate.id === item.id,
              );
              const itemCadence = effectiveItemCadence(item, schedule);
              const itemStart = effectiveItemStartTime(item, schedule);
              const itemEnd = effectiveItemEndTime(item, schedule);
              const isCurrent = index === activeItemIndex;
              const timingLabel =
                itemCadence === 'daily'
                  ? formatDailyJewelScheduleWindow(itemStart, itemEnd)
                  : isScheduledDateTimeValue(itemStart)
                    ? formatScheduledDateTimeLabel(itemStart)
                    : '';
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!canOpenSettings || Boolean(busy)}
                    onClick={() => openScheduleSettings(item.id)}
                    className={`automationTaskQueueRow flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs disabled:opacity-60 ${
                      isCurrent
                        ? 'border-indigo-300 bg-indigo-50/90 text-indigo-950'
                        : 'border-slate-200/90 bg-slate-50/50 text-slate-700 hover:border-indigo-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="flex-none font-semibold tabular-nums text-slate-400">
                        {index + 1}.
                      </span>
                      <span className="min-w-0 truncate font-semibold">
                        {item.career_setting_name || '未命名详设'}
                      </span>
                      <span
                        className={`flex-none rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                          itemCadence === 'daily'
                            ? 'bg-violet-100 text-violet-700'
                            : 'bg-sky-100 text-sky-700'
                        }`}
                      >
                        {itemCadence === 'daily' ? '每日' : '单次'}
                      </span>
                      {timingLabel ? (
                        <span className="hidden truncate text-[11px] tabular-nums text-slate-400 sm:inline">
                          {timingLabel}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-none items-center gap-1 font-semibold tabular-nums">
                      <span>
                        {formatScheduleItemGoalProgress(
                          item,
                          progress,
                          itemCadence,
                          rentalSuccession,
                        )}
                      </span>
                      <ChevronRight size={13} className="text-slate-400" />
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
