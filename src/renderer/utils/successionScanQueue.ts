import { useEffect, useState } from 'react';

export type StoredSuccessionPlayerRecord = {
  viewerId: string;
  name: string;
  fetchedAt: string;
  userInfo: Record<string, any>;
  practicePartner: Record<string, any>;
};

export type ScanQueueItemStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'skipped'
  | 'error';

export type ScanQueueItem = {
  id: string;
  viewerId: string;
  accountId: string;
  updateExisting: boolean;
  status: ScanQueueItemStatus;
  detail?: string;
  playerName?: string;
  addedAt: number;
};

type QueueSnapshot = {
  items: ScanQueueItem[];
  running: boolean;
  players: StoredSuccessionPlayerRecord[];
  loaded: boolean;
  lastError: string;
};

const listeners = new Set<() => void>();
let state: QueueSnapshot = {
  items: [],
  running: false,
  players: [],
  loaded: false,
  lastError: '',
};
let workerRunning = false;
let itemSeq = 0;

function emit() {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<QueueSnapshot>) {
  state = { ...state, ...patch };
  emit();
}

export function parsePlayerIdsInput(raw: string): string[] {
  const seen = new Set<string>();
  const matches = String(raw || '').match(/\d{6,16}/g) || [];
  return matches.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export async function refreshScannedPlayersList(): Promise<
  StoredSuccessionPlayerRecord[]
> {
  const api = window.electron?.successionPlayerScan;
  if (!api?.list) {
    setState({ loaded: true });
    return state.players;
  }
  try {
    const list = (await api.list()) as StoredSuccessionPlayerRecord[];
    setState({
      players: Array.isArray(list) ? list : [],
      loaded: true,
    });
    return state.players;
  } catch {
    setState({ loaded: true });
    return state.players;
  }
}

export function setScannedPlayersSnapshot(
  players: StoredSuccessionPlayerRecord[],
) {
  setState({ players, loaded: true });
}

async function runQueueWorker() {
  if (workerRunning) return;
  const api = window.electron?.successionPlayerScan;
  if (!api?.scan) {
    setState({ lastError: '当前环境不支持玩家搜刮接口' });
    return;
  }
  workerRunning = true;
  setState({ running: true, lastError: '' });

  try {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const next = state.items.find((item) => item.status === 'pending');
      if (!next) break;

      setState({
        items: state.items.map((item) =>
          item.id === next.id
            ? { ...item, status: 'running', detail: '正在搜刮…' }
            : item,
        ),
      });

      try {
        // eslint-disable-next-line no-await-in-loop
        const result = (await api.scan(
          next.accountId,
          next.viewerId,
          next.updateExisting,
        )) as {
          players: StoredSuccessionPlayerRecord[];
          added: StoredSuccessionPlayerRecord[];
          errors: Array<{ viewerId: string; message: string }>;
          skipped: string[];
        };

        const addedItem = result.added?.[0];
        const errorItem = result.errors?.[0];
        const wasSkipped = result.skipped?.includes(next.viewerId);

        let status: ScanQueueItemStatus = 'done';
        let detail = '已入库';
        if (errorItem) {
          status = 'error';
          detail = errorItem.message || '搜刮失败';
        } else if (wasSkipped) {
          status = 'skipped';
          detail = '已有记录，已跳过';
        } else if (addedItem) {
          detail = addedItem.name || `玩家 ${next.viewerId}`;
        }

        setState({
          players: Array.isArray(result.players)
            ? result.players
            : state.players,
          loaded: true,
          items: state.items.map((item) =>
            item.id === next.id
              ? {
                  ...item,
                  status,
                  detail,
                  playerName: addedItem?.name,
                }
              : item,
          ),
        });
      } catch (error) {
        const message = (error as Error)?.message || '搜刮失败';
        setState({
          lastError: message,
          items: state.items.map((item) =>
            item.id === next.id
              ? { ...item, status: 'error', detail: message }
              : item,
          ),
        });
      }
    }
  } finally {
    workerRunning = false;
    setState({ running: false });
  }
}

export function enqueueSuccessionPlayerScan(
  accountId: string,
  rawPlayerIds: string,
  updateExisting = true,
): { addedCount: number; duplicateCount: number } {
  if (!accountId) {
    setState({ lastError: '请先选择一个可用账号' });
    return { addedCount: 0, duplicateCount: 0 };
  }
  const ids = parsePlayerIdsInput(rawPlayerIds);
  if (!ids.length) {
    setState({ lastError: '请至少填写一个有效的玩家 ID' });
    return { addedCount: 0, duplicateCount: 0 };
  }
  const activeIds = new Set(
    state.items
      .filter((item) => item.status === 'pending' || item.status === 'running')
      .map((item) => item.viewerId),
  );
  const newItems: ScanQueueItem[] = [];
  let duplicateCount = 0;
  ids.forEach((viewerId) => {
    if (activeIds.has(viewerId)) {
      duplicateCount += 1;
      return;
    }
    activeIds.add(viewerId);
    itemSeq += 1;
    newItems.push({
      id: `scan-${Date.now()}-${itemSeq}`,
      viewerId,
      accountId,
      updateExisting,
      status: 'pending',
      detail: '排队等待中',
      addedAt: Date.now(),
    });
  });

  if (newItems.length > 0) {
    setState({
      items: [...state.items, ...newItems],
      lastError: '',
    });
    void runQueueWorker();
  }
  return { addedCount: newItems.length, duplicateCount };
}

export function removePendingScanItem(id: string) {
  setState({
    items: state.items.filter(
      (item) => !(item.id === id && item.status === 'pending'),
    ),
  });
}

export function clearFinishedScanItems() {
  setState({
    items: state.items.filter(
      (item) => item.status === 'pending' || item.status === 'running',
    ),
  });
}

export function clearPendingScanItems() {
  setState({
    items: state.items.filter((item) => item.status !== 'pending'),
  });
}

export function resetScanQueueForTests() {
  workerRunning = false;
  state = {
    items: [],
    running: false,
    players: [],
    loaded: false,
    lastError: '',
  };
  emit();
}

export function useSuccessionScanQueue() {
  const [snapshot, setSnapshot] = useState<QueueSnapshot>(() => state);

  useEffect(() => {
    const sync = () => setSnapshot(state);
    listeners.add(sync);
    if (!state.loaded) {
      void refreshScannedPlayersList();
    }
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const pendingCount = snapshot.items.filter(
    (item) => item.status === 'pending' || item.status === 'running',
  ).length;
  const doneCount = snapshot.items.filter(
    (item) => item.status === 'done',
  ).length;
  const skippedCount = snapshot.items.filter(
    (item) => item.status === 'skipped',
  ).length;
  const errorCount = snapshot.items.filter(
    (item) => item.status === 'error',
  ).length;

  return {
    ...snapshot,
    pendingCount,
    doneCount,
    skippedCount,
    errorCount,
    enqueue: enqueueSuccessionPlayerScan,
    removePending: removePendingScanItem,
    clearFinished: clearFinishedScanItems,
    clearPending: clearPendingScanItems,
    refreshPlayers: refreshScannedPlayersList,
    setPlayers: setScannedPlayersSnapshot,
  };
}
