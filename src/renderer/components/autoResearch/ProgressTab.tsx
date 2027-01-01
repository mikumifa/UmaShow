/* eslint-disable no-nested-ternary */
import { memo, useEffect, useMemo, useState } from 'react';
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
    <section className="cursor-text select-text">
      {displayedRunnerLog.map((row) => (
        <div
          key={`${runner?.run_id || 'legacy'}:${row.id}`}
          className="grid gap-1 border-b border-slate-100 px-1 py-3 text-sm last:border-0 md:grid-cols-[210px_110px_minmax(0,1fr)] md:gap-3"
        >
          <span className="whitespace-nowrap font-medium text-indigo-600">
            {turnDateLabel(row.turn)}
          </span>
          <span className="font-semibold text-slate-700">
            {describeLogAction(row.action)}
          </span>
          <span className="text-slate-500">
            {describeLogDetail(row.detail)}
          </span>
        </div>
      ))}
      {!showAllLogs && runnerLog.length > INITIAL_LOG_LIMIT ? (
        <div className="flex justify-center py-3">
          <button
            type="button"
            onClick={() => setShowAllLogs(true)}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-caption font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
          >
            展开全部日志（共 {runnerLog.length} 条）
          </button>
        </div>
      ) : null}
      {!runnerLog.length ? (
        <p className="p-10 text-center text-data text-slate-600">
          暂无流程记录
        </p>
      ) : null}
    </section>
  );
}

export default memo(ProgressTab);
