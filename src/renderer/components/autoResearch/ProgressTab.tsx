/* eslint-disable no-nested-ternary */
import { memo, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Trophy } from 'lucide-react';
import { UAF_SPORT_NAMES, uafColor, uafTarget } from 'constant/uaf';
import { localAutoResearchSkillByName } from './catalog';
import DailyTasksProgress from './DailyTasksProgress';
import {
  describeLogAction,
  describeLogDetail,
  HIDDEN_RUNNER_LOG_ACTIONS,
  isRedundantRacePlan,
  turnDateLabel,
} from './shared';
import { AccountAutomation, Runner, SessionAccount } from './types';

type ProgressTabProps = {
  currentCareerActive: boolean;
  runner?: Runner;
  runnerStopping: boolean;
  runnerPaused: boolean;
  automationActive: boolean;
  automation?: AccountAutomation;
  offlineMode: boolean;
  idleSingleMode?: SessionAccount['idle_single_mode'];
};

function visibleRunnerLog(runner?: Runner) {
  const visibleRows = (runner?.log || []).filter(
    (row) =>
      !HIDDEN_RUNNER_LOG_ACTIONS.has(row.action) &&
      !isRedundantRacePlan(row.action, row.detail),
  );

  return visibleRows.filter((row, index) => {
    if (row.action !== 'skills' || index === 0) return true;
    const previous = visibleRows[index - 1];
    return !(
      previous.action === row.action &&
      previous.turn === row.turn &&
      previous.detail === row.detail
    );
  });
}

const INITIAL_LOG_LIMIT = 80;
const COLLAPSED_SKILLS_LIMIT = 14;

function actionBadgeClass(action: string) {
  if (action === 'skills' || action === 'skill_purchase_time') {
    return 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200/70';
  }
  if (action === 'finish' || action === 'finish_reconciled') {
    return 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/70';
  }
  if (action === 'g123_eight_length_win' || action === '比赛大差') {
    return 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/80';
  }
  if (action === 'error' || action === 'race_clock_failed') {
    return 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/80';
  }
  if (
    action === 'race_rank' ||
    action === 'race_entry' ||
    action === 'sport_competition' ||
    action === 'sport_competition_live'
  ) {
    return 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70';
  }
  if (action === 'sport_use_item') {
    return 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/70';
  }
  return 'bg-slate-100 text-slate-600';
}

function SkillLogChips({ detail }: { detail: string }) {
  const [expanded, setExpanded] = useState(false);
  const names = useMemo(
    () =>
      String(detail || '')
        .split(/[、,，]/)
        .map((item) => item.trim())
        .filter(Boolean),
    [detail],
  );

  if (!names.length) {
    return <span className="text-slate-400">-</span>;
  }

  const collapsible = names.length > COLLAPSED_SKILLS_LIMIT;
  const shown =
    collapsible && !expanded ? names.slice(0, COLLAPSED_SKILLS_LIMIT) : names;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((name, index) => {
        const skill = localAutoResearchSkillByName.get(name);
        const isGold = skill?.rarity === 2;
        return (
          <span
            key={`${name}-${index}`}
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium leading-5 ${
              isGold
                ? 'border-amber-300/90 bg-amber-50 text-amber-900'
                : 'border-slate-200/90 bg-slate-50/90 text-slate-700'
            }`}
          >
            {name}
          </span>
        );
      })}
      {collapsible ? (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="inline-flex items-center gap-0.5 rounded-md border border-indigo-200/80 bg-white px-2 py-0.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
        >
          {expanded ? (
            <>
              收起 <ChevronUp size={12} />
            </>
          ) : (
            <>
              +{names.length - COLLAPSED_SKILLS_LIMIT} 项{' '}
              <ChevronDown size={12} />
            </>
          )}
        </button>
      ) : null}
    </div>
  );
}

const UAF_DOT_CLASS: Record<number, string> = {
  1: 'bg-sky-500',
  2: 'bg-rose-500',
  3: 'bg-amber-500',
};

function ProgressLogDetail({
  action,
  detail,
}: {
  action: string;
  detail: string;
}) {
  const raw = String(detail || '').trim();

  if (action === 'skills') {
    return <SkillLogChips detail={raw} />;
  }

  if (action === 'g123_eight_length_win' || action === '比赛大差') {
    const match = raw.match(/margin_lengths ([\d.]+)/);
    const margin = match?.[1];
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200/80 bg-amber-50/80 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-900">
        <Trophy size={12} className="text-amber-600" aria-hidden="true" />
        {margin ? `领先 ${margin} 马身` : describeLogDetail(raw)}
      </span>
    );
  }

  if (action === 'finish' && (raw === 'finished' || raw === 'ready to finish')) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 size={14} aria-hidden="true" />
        育成已结算
      </span>
    );
  }

  const sportMatch = raw.match(/^UAF command 1:(\d+)$/);
  if (sportMatch) {
    const id = Number(sportMatch[1]);
    const sportName = UAF_SPORT_NAMES[id];
    if (sportName) {
      const attribute = ['', '速度', '耐力', '力量', '毅力', '智力'][
        uafTarget(id)
      ];
      const color = uafColor(id);
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-700">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${UAF_DOT_CLASS[color] || 'bg-slate-400'}`}
          />
          <span className="font-semibold text-slate-800">{attribute}训练</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
            {sportName}
          </span>
        </span>
      );
    }
  }

  if (action === 'race_rank' && /^rank \d+/.test(raw)) {
    const rank = raw.match(/^rank (\d+)/)?.[1];
    const margin = raw.match(/margin_lengths ([\d.]+)/)?.[1];
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums">
        <span
          className={`rounded-md px-2 py-0.5 font-semibold ${
            rank === '1'
              ? 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/80'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          第 {rank} 名
        </span>
        {margin ? (
          <span className="text-slate-500">{margin} 马身</span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="text-xs leading-5 text-slate-600 sm:text-sm">
      {describeLogDetail(raw)}
    </span>
  );
}

function ProgressTab({
  currentCareerActive,
  runner,
  runnerStopping,
  runnerPaused,
  automationActive,
  automation,
  offlineMode,
  idleSingleMode,
}: ProgressTabProps) {
  const observation = automation?.observation;
  const [showAllLogs, setShowAllLogs] = useState(false);

  useEffect(() => {
    setShowAllLogs(false);
  }, [runner?.run_id]);

  const runnerLog = useMemo(() => visibleRunnerLog(runner), [runner]);
  const displayedRunnerLog = useMemo(() => {
    const reversed = runnerLog.slice().reverse();
    return showAllLogs ? reversed : reversed.slice(0, INITIAL_LOG_LIMIT);
  }, [runnerLog, showAllLogs]);

  const waitingForCareerStart = Boolean(
    currentCareerActive &&
      automationActive &&
      !runnerStopping &&
      !runnerPaused &&
      !runner?.running &&
      !idleSingleMode?.active &&
      !runner?.finished,
  );

  if (observation?.phase === 'daily_tasks') {
    return <DailyTasksProgress daily={automation?.daily_tasks} />;
  }

  if (!currentCareerActive || waitingForCareerStart || offlineMode) {
    return null;
  }

  return (
    <section className="uma-task-card cursor-text select-text overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 sm:px-5">
        <h3 className="text-xs font-semibold text-slate-700 sm:text-sm">
          运行日志
        </h3>
        {runnerLog.length ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500">
            {runnerLog.length} 条
          </span>
        ) : null}
      </div>

      {displayedRunnerLog.length ? (
        <div className="divide-y divide-slate-100">
          {displayedRunnerLog.map((row) => (
            <div
              key={`${runner?.run_id || 'legacy'}:${row.id}`}
              className="grid gap-1.5 px-4 py-2.5 sm:px-5 md:grid-cols-[152px_92px_minmax(0,1fr)] md:items-start md:gap-3"
            >
              <div className="flex items-center gap-2 md:contents">
                <span className="whitespace-nowrap pt-0.5 text-xs font-medium tabular-nums text-slate-500">
                  {turnDateLabel(row.turn)}
                </span>
                <span
                  className={`inline-flex w-fit items-center justify-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${actionBadgeClass(
                    row.action,
                  )}`}
                >
                  {describeLogAction(row.action)}
                </span>
              </div>
              <div className="min-w-0">
                <ProgressLogDetail action={row.action} detail={row.detail} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="p-8 text-center text-data text-slate-500">暂无日志</p>
      )}

      {!showAllLogs && runnerLog.length > INITIAL_LOG_LIMIT ? (
        <div className="flex justify-center border-t border-slate-100 py-2.5">
          <button
            type="button"
            onClick={() => setShowAllLogs(true)}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-200 hover:text-indigo-700"
          >
            展开全部（共 {runnerLog.length} 条）
          </button>
        </div>
      ) : null}
    </section>
  );
}

export default memo(ProgressTab);
