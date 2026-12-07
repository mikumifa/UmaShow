import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { SuccessionPickerDialog } from 'renderer/components/succession/SuccessionPicker';
import {
  type StoredSuccessionPlayerRecord,
  useSuccessionScanQueue,
} from 'renderer/utils/successionScanQueue';

type ScanAccount = {
  id: string;
  uid: string;
  label: string;
  source: string;
  accessKeyPreview: string;
  updatedAt: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  defaultAccountId?: string;
  onPlayersChange?: (players: StoredSuccessionPlayerRecord[]) => void;
};

export default function ScanQueueDialog({
  open,
  onClose,
  defaultAccountId = '',
  onPlayersChange,
}: Props) {
  const queue = useSuccessionScanQueue();
  const [accounts, setAccounts] = useState<ScanAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState(
    () => defaultAccountId || localStorage.getItem('succession.playerScan.account') || '',
  );
  const [playerIdsText, setPlayerIdsText] = useState('');
  const [updateExisting, setUpdateExisting] = useState(
    () => localStorage.getItem('succession.playerScan.updateExisting') !== 'false',
  );
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onPlayersChange?.(queue.players);
  }, [onPlayersChange, queue.players]);

  useEffect(() => {
    if (!open) return;
    window.electron?.autoResearch
      ?.accounts?.()
      .then((list) => {
        const items = Array.isArray(list) ? (list as ScanAccount[]) : [];
        setAccounts(items);
        setSelectedAccountId((current) => {
          const preferred =
            (defaultAccountId &&
              items.some((a) => a.id === defaultAccountId) &&
              defaultAccountId) ||
            (current && items.some((a) => a.id === current) && current) ||
            items[0]?.id ||
            '';
          if (preferred) {
            localStorage.setItem('succession.playerScan.account', preferred);
          }
          return preferred;
        });
      })
      .catch(() => undefined);
  }, [defaultAccountId, open]);

  const handleEnqueue = () => {
    setError('');
    setNotice('');
    if (!selectedAccountId) {
      setError('请先选择一个可用账号');
      return;
    }
    const { addedCount, duplicateCount } = queue.enqueue(
      selectedAccountId,
      playerIdsText,
      updateExisting,
    );
    if (!addedCount && !duplicateCount) {
      setError('请粘贴至少一个 6–16 位玩家 ID');
      return;
    }
    // Clear input immediately so user can keep pasting incrementally.
    setPlayerIdsText('');
    if (addedCount > 0) {
      setNotice(
        `已加入 ${addedCount} 个任务到队列${duplicateCount ? `（忽略队列中重复 ${duplicateCount} 个）` : ''}`,
      );
    } else if (duplicateCount > 0) {
      setNotice(`输入的 ${duplicateCount} 个 ID 已在队列中`);
    }
  };

  const handleRefreshAll = () => {
    if (!selectedAccountId || !queue.players.length) return;
    setError('');
    const { addedCount } = queue.enqueue(
      selectedAccountId,
      queue.players.map((p) => p.viewerId).join('\n'),
      true,
    );
    if (addedCount > 0) {
      setNotice(`已将 ${addedCount} 位已入库玩家加入刷新队列`);
    }
  };

  const handleExport = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            version: 1,
            exportedAt: new Date().toISOString(),
            players: queue.players,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `umashow-succession-players-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File) => {
    setError('');
    setNotice('');
    try {
      const payload = JSON.parse(await file.text());
      const result = (await window.electron.successionPlayerScan.importPlayers(
        payload,
      )) as {
        players: StoredSuccessionPlayerRecord[];
        importedCount: number;
      };
      queue.setPlayers(result.players);
      setNotice(
        `已导入 ${result.importedCount} 位玩家，当前共 ${result.players.length} 位`,
      );
    } catch (caught) {
      setError(`导入失败：${(caught as Error).message}`);
    }
  };

  const handleClearStored = async () => {
    if (queue.running) {
      setError('请等待当前队列执行完毕后再清空已入库数据');
      return;
    }
    if (
      !window.confirm(
        `确定删除全部 ${queue.players.length} 位玩家的已搜刮数据吗？`,
      )
    ) {
      return;
    }
    setError('');
    try {
      const next =
        (await window.electron.successionPlayerScan.clear()) as StoredSuccessionPlayerRecord[];
      queue.setPlayers(next);
      setNotice('已删除全部已搜刮数据');
    } catch (caught) {
      setError((caught as Error).message);
    }
  };

  if (!open) return null;

  return (
    <SuccessionPickerDialog
      ariaLabel="增加更多马娘"
      title="玩家搜刮队列"
      description="支持持续追加玩家 ID，加入后自动清空输入框并按 0.5 秒间隔依次搜刮。"
      onClose={onClose}
      overlayClassName="plannerElevatedOverlay"
      dialogClassName="successionPlayerScanDialog max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-caption text-slate-600">
            <input
              type="checkbox"
              checked={updateExisting}
              onChange={(event) => {
                const { checked } = event.target;
                setUpdateExisting(checked);
                localStorage.setItem(
                  'succession.playerScan.updateExisting',
                  String(checked),
                );
              }}
            />
            <span>已有玩家时更新数据（关闭则跳过）</span>
          </label>
          <button
            type="button"
            disabled={!selectedAccountId || !playerIdsText.trim()}
            onClick={handleEnqueue}
            className="uma-clay-button-primary inline-flex min-h-9 items-center gap-1.5 px-4 py-1.5 text-data font-semibold disabled:opacity-50"
          >
            <Plus size={15} />
            <span>{queue.running ? '追加到队列' : '开始搜刮'}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
        <section>
          <div className="mb-1.5 flex items-center justify-between text-caption text-slate-500">
            <strong className="text-label font-semibold text-slate-800">
              搜刮账号
            </strong>
            <span>优先复用已登录会话</span>
          </div>
          {accounts.length ? (
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => {
                    setSelectedAccountId(account.id);
                    localStorage.setItem(
                      'succession.playerScan.account',
                      account.id,
                    );
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-caption transition-colors ${
                    selectedAccountId === account.id
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
                  }`}
                >
                  <strong className="block font-semibold">
                    {account.label || `UID ${account.uid}`}
                  </strong>
                  <span className="text-[11px] opacity-75">{account.uid}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-caption text-slate-500">
              暂无可用账号，请先在账号与登录中添加账号。
            </p>
          )}
        </section>

        <section>
          <div className="mb-1.5 flex items-center justify-between text-caption text-slate-500">
            <strong className="text-label font-semibold text-slate-800">
              玩家 ID
            </strong>
            <span>可换行、空格或逗号分隔，加入后自动清空</span>
          </div>
          <textarea
            value={playerIdsText}
            rows={3}
            placeholder={'245749415802\n426751416382\n196682775987'}
            onChange={(event) => setPlayerIdsText(event.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-data text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
          {notice ? (
            <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-caption text-emerald-800">
              {notice}
            </p>
          ) : null}
          {error || queue.lastError ? (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-caption text-red-700"
            >
              {error || queue.lastError}
            </p>
          ) : null}
        </section>

        {queue.items.length > 0 ? (
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-caption">
                <strong className="text-label font-semibold text-slate-800">
                  搜刮任务队列
                </strong>
                <span className="tabular-nums text-slate-600">
                  待处理 {queue.pendingCount} · 完成 {queue.doneCount}
                  {queue.skippedCount ? ` · 跳过 ${queue.skippedCount}` : ''}
                  {queue.errorCount ? ` · 失败 ${queue.errorCount}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {queue.items.some((item) => item.status === 'pending') ? (
                  <button
                    type="button"
                    onClick={() => queue.clearPending()}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-caption text-slate-600 hover:border-red-200 hover:text-red-600"
                  >
                    清空排队
                  </button>
                ) : null}
                {queue.items.some(
                  (item) =>
                    item.status === 'done' ||
                    item.status === 'skipped' ||
                    item.status === 'error',
                ) ? (
                  <button
                    type="button"
                    onClick={() => queue.clearFinished()}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-caption text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
                  >
                    清除已完成
                  </button>
                ) : null}
              </div>
            </div>
            <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {queue.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-caption"
                >
                  {item.status === 'running' ? (
                    <Loader2
                      size={14}
                      className="shrink-0 animate-spin text-indigo-600"
                    />
                  ) : item.status === 'done' ? (
                    <CheckCircle2
                      size={14}
                      className="shrink-0 text-emerald-600"
                    />
                  ) : item.status === 'error' ? (
                    <XCircle size={14} className="shrink-0 text-red-500" />
                  ) : (
                    <Clock size={14} className="shrink-0 text-slate-400" />
                  )}
                  <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-800">
                    {item.viewerId}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate ${
                      item.status === 'error'
                        ? 'text-red-600'
                        : item.status === 'done'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {item.detail ||
                      (item.status === 'pending' ? '排队等待中' : '')}
                  </span>
                  {item.status === 'pending' ? (
                    <button
                      type="button"
                      aria-label={`移除队列中的 ${item.viewerId}`}
                      onClick={() => queue.removePending(item.id)}
                      className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-label font-semibold text-slate-800">
              已入库 {queue.players.length} 位玩家
            </strong>
            <div className="flex flex-wrap items-center gap-1.5">
              {queue.players.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={!selectedAccountId}
                    onClick={handleRefreshAll}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50"
                  >
                    <RefreshCw size={12} />
                    全部刷新
                  </button>
                  <button
                    type="button"
                    onClick={handleExport}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                  >
                    <Download size={12} />
                    导出 JSON
                  </button>
                </>
              ) : null}
              <button
                type="button"
                disabled={queue.running}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50"
              >
                <Upload size={12} />
                导入 JSON
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleImport(file);
                  event.target.value = '';
                }}
              />
              {queue.players.length > 0 ? (
                <button
                  type="button"
                  disabled={queue.running}
                  onClick={() => void handleClearStored()}
                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-caption font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={12} />
                  全部删除
                </button>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </SuccessionPickerDialog>
  );
}
