import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Loader2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { SimulationStatus } from 'types/practiceRaceSimulation';

// The main process owns the task; this shared snapshot survives route changes.
let snapshot: SimulationStatus = { running: false, stopping: false };
const listeners = new Set<() => void>();
let disconnect: (() => void) | undefined;

function update(next: SimulationStatus) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!disconnect) {
    let active = true;
    let updated = false;
    const unsubscribe = window.electron.race.onRepeatSimulationStatus(
      (next) => {
        updated = true;
        update(next);
      },
    );
    window.electron.race
      .getRepeatSimulationStatus()
      .then((next) => {
        if (active && !updated) update(next);
        return undefined;
      })
      .catch(console.error);
    disconnect = () => {
      active = false;
      unsubscribe();
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      disconnect?.();
      disconnect = undefined;
    }
  };
}

export function usePracticeRaceSimulation() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export default function PracticeRaceSimulationStatus() {
  const status = usePracticeRaceSimulation();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(false);
  const [stopError, setStopError] = useState('');
  const wasRunning = useRef(false);
  useEffect(() => {
    if (status.running && !wasRunning.current) {
      setDismissed(false);
      setStopError('');
    }
    wasRunning.current = status.running;
  }, [status.running]);
  if (!status.progress || (!status.running && dismissed)) return null;
  const archiveId = status.result?.archiveId ?? status.progress.archiveId;
  const stop = async () => {
    try {
      setStopError('');
      await window.electron.race.stopRepeatSimulation();
    } catch (error) {
      setStopError(`停止失败：${(error as Error).message}`);
    }
  };
  const current = status.progress.current ?? 0;
  const total = status.progress.total ?? 0;
  const progressRatio =
    total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-slate-200/90 bg-white/95 px-4 py-2 text-label text-slate-700 shadow-sm">
      <span className="flex min-w-0 flex-1 items-center gap-2.5" role="status">
        {status.running && (
          <Loader2
            size={15}
            className="shrink-0 animate-spin text-emerald-700"
          />
        )}
        <span className="inline-flex shrink-0 items-center rounded-md bg-emerald-50 px-2 py-0.5 text-caption font-semibold text-emerald-800">
          重复模拟
        </span>
        <span className="min-w-0 break-words tabular-nums">
          <strong className="font-semibold text-slate-900">
            {status.progress.archiveName}
          </strong>{' '}
          ·{' '}
          {status.stopping
            ? '正在停止，等待当前操作结束…'
            : status.progress.detail}{' '}
          （{current}/{total}）
        </span>
        {total > 0 && (
          <span
            aria-hidden="true"
            className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-slate-200/80 md:block"
          >
            <span
              className="uma-progress-fill block h-full rounded-full bg-emerald-600"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </span>
        )}
      </span>
      {stopError && (
        <span role="alert" className="text-caption font-medium text-rose-700">
          {stopError}
        </span>
      )}
      {archiveId && (
        <button
          type="button"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-caption font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          onClick={() => navigate('/races', { state: { archiveId } })}
        >
          查看存档
        </button>
      )}
      {status.running ? (
        <button
          type="button"
          disabled={status.stopping}
          onClick={stop}
          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-caption font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
        >
          {status.stopping ? '正在退出…' : '退出模拟'}
        </button>
      ) : (
        <button
          type="button"
          aria-label="收起模拟结果"
          onClick={() => setDismissed(true)}
          className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
