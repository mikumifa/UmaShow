import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, RefreshCw, Search, Star } from 'lucide-react';
import { copyText } from 'autouma/clipboard';
import { PlannerButton } from 'renderer/components/succession/PlannerComponents';
import { storedPlayerToDashboardParent } from 'renderer/utils/bilibiliUmaLibrary';
import { useFavoriteParents } from 'renderer/utils/favoriteParents';
import { sameTrainedUmaInstance } from 'renderer/utils/trainedUmaIdentity';
import {
  matchesParentFactorFilters,
  type ParentFactorFilter,
} from 'renderer/utils/parentFactorFilters';
import { countReferenceG1Saddles } from 'renderer/utils/saddleSchedule';
import { useSuccessionScanQueue } from 'renderer/utils/successionScanQueue';
import { loadUMDB } from 'renderer/utils/umdb';
import ParentFactorFilters, {
  PARENT_APTITUDE_FACTOR_GROUPS,
} from './ParentFactorFilters';
import ScanQueueDialog from './ScanQueueDialog';
import { ParentChoiceCard } from './SelectionCards';
import type { Dashboard } from './types';
import useScrollLoadMore from './useScrollLoadMore';

type Parent = Dashboard['parents'][number];
type LibraryTab = 'favorites' | 'own' | 'rental' | 'scanned';
type LocalSort = 'score' | 'g1' | 'blue' | 'aptitude';

const INITIAL_VISIBLE_LIMIT = 48;
const VISIBLE_BATCH_SIZE = 60;

const APTITUDE_GROUP_IDS = new Set(
  PARENT_APTITUDE_FACTOR_GROUPS.flatMap((group) =>
    group.factors.map((factor) => factor.factor_group_id),
  ),
);

function factorStarsOf(parent: Parent, kind: 'blue' | 'aptitude') {
  return Math.max(
    0,
    ...(parent.factors || [])
      .filter((factor) =>
        kind === 'blue'
          ? factor.factor_type === 1 || factor.category === 'stat'
          : factor.factor_type === 2 ||
            factor.category === 'distance' ||
            factor.category === 'aptitude' ||
            APTITUDE_GROUP_IDS.has(factor.factor_group_id),
      )
      .map((factor) => factor.stars),
  );
}

type Props = {
  parents: Parent[];
  accountId?: string;
  onRefreshParents?: () => void;
  refreshingParents?: boolean;
};

export default function BreedingLibraryApp({
  parents,
  accountId = '',
  onRefreshParents,
  refreshingParents = false,
}: Props) {
  const [tab, setTab] = useState<LibraryTab>('favorites');
  const [search, setSearch] = useState('');
  const [factorFilters, setFactorFilters] = useState<ParentFactorFilter[]>([]);
  const [sort, setSort] = useState<LocalSort>('score');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_LIMIT);
  const [copiedId, setCopiedId] = useState('');
  const [scanOpen, setScanOpen] = useState(false);

  const {
    entries: favoriteEntries,
    isFavorite,
    toggleFavorite,
  } = useFavoriteParents();
  const scanQueue = useSuccessionScanQueue();

  useEffect(() => {
    loadUMDB().catch(() => undefined);
  }, []);

  const ownParents = useMemo(
    () => parents.filter((parent) => parent.source === 'own'),
    [parents],
  );
  const rentalParents = useMemo(
    () =>
      parents.filter(
        (parent) =>
          parent.source === 'rental' &&
          (parent.friend_state === undefined ||
            [1, 3].includes(parent.friend_state)),
      ),
    [parents],
  );
  const scannedParents = useMemo(
    () =>
      scanQueue.players
        .map((player) => storedPlayerToDashboardParent(player))
        .filter((item): item is Parent => Boolean(item)),
    [scanQueue.players],
  );

  const allLocalBySelectionId = useMemo(() => {
    const map = new Map<string, Parent>();
    [...ownParents, ...rentalParents, ...scannedParents].forEach((item) => {
      if (!map.has(item.selection_id)) map.set(item.selection_id, item);
    });
    return map;
  }, [ownParents, rentalParents, scannedParents]);

  const favoriteParents = useMemo(() => {
    const list: Parent[] = [];
    const seen = new Set<string>();
    Object.values(favoriteEntries)
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
      .forEach((entry) => {
        const live =
          allLocalBySelectionId.get(entry.selectionId) ||
          (entry.source === 'own'
            ? [...allLocalBySelectionId.values()].find((item) =>
                sameTrainedUmaInstance(entry.selectionId, item.selection_id),
              )
            : undefined);
        const resolved = live || entry.snapshot;
        if (resolved && !seen.has(resolved.selection_id)) {
          seen.add(resolved.selection_id);
          list.push(resolved);
        }
      });
    return list;
  }, [allLocalBySelectionId, favoriteEntries]);

  const deferredSearch = useDeferredValue(search);
  const normalizedSearch = deferredSearch.trim().toLowerCase();

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_LIMIT);
  }, [factorFilters, normalizedSearch, sort, tab]);

  const currentLocalList = useMemo(() => {
    let sourceList: Parent[] = [];
    if (tab === 'favorites') sourceList = favoriteParents;
    else if (tab === 'own') sourceList = ownParents;
    else if (tab === 'rental') sourceList = rentalParents;
    else sourceList = scannedParents;

    const filtered = sourceList.filter((parent) => {
      if (!matchesParentFactorFilters(parent, factorFilters)) return false;
      if (!normalizedSearch) return true;
      const factorText = [
        ...(parent.factors || []),
        ...(parent.ancestors || []).flatMap(
          (ancestor) => ancestor.factors || [],
        ),
      ]
        .map((factor) => factor.name)
        .join(' ');
      return `${parent.name} ${parent.card_id} ${parent.viewer_id || ''} ${parent.owner_name || ''} ${factorText}`
        .toLowerCase()
        .includes(normalizedSearch);
    });

    const sortVal = (parent: Parent) => {
      if (sort === 'g1') return countReferenceG1Saddles(parent.win_saddle_ids);
      if (sort === 'blue') return factorStarsOf(parent, 'blue');
      if (sort === 'aptitude') return factorStarsOf(parent, 'aptitude');
      return parent.rank_score;
    };
    return [...filtered].sort(
      (left, right) =>
        sortVal(right) - sortVal(left) ||
        right.rank_score - left.rank_score ||
        right.rank - left.rank,
    );
  }, [
    factorFilters,
    favoriteParents,
    normalizedSearch,
    ownParents,
    rentalParents,
    scannedParents,
    sort,
    tab,
  ]);

  const visibleLocalList = currentLocalList.slice(0, visibleLimit);
  const loadMoreRef = useScrollLoadMore({
    enabled: Boolean(currentLocalList.length > visibleLimit),
    onLoadMore: () =>
      setVisibleLimit((current) => current + VISIBLE_BATCH_SIZE),
    itemCount: visibleLocalList.length,
    resetKey: `${tab}:${currentLocalList.length}`,
  });

  const handleCopyViewerId = async (viewerIdText: string) => {
    if (!viewerIdText) return;
    try {
      await copyText(viewerIdText);
      setCopiedId(viewerIdText);
      window.setTimeout(() => {
        setCopiedId((current) => (current === viewerIdText ? '' : current));
      }, 1500);
    } catch {
      setCopiedId('');
    }
  };

  const tabItems: Array<{ id: LibraryTab; label: string; count: number }> = [
    { id: 'favorites', label: '收藏', count: favoriteParents.length },
    { id: 'own', label: '我的', count: ownParents.length },
    { id: 'rental', label: '借用', count: rentalParents.length },
    { id: 'scanned', label: '本地', count: scannedParents.length },
  ];

  const emptyMessage = (() => {
    if (tab === 'favorites') return '暂无收藏';
    if (tab === 'scanned') return '暂无本地爬取数据';
    return '没有符合当前筛选条件的种马';
  })();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="种马库分类"
          className="flex max-w-full flex-wrap items-center gap-1.5"
        >
          {tabItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 py-1.5 text-label font-semibold transition-colors ${
                tab === item.id
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
              }`}
            >
              {item.id === 'favorites' ? (
                <Star
                  size={13}
                  className={
                    tab === item.id ? 'fill-amber-400 text-amber-500' : ''
                  }
                />
              ) : null}
              <span>{item.label}</span>
              <span className="rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">
                {item.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {onRefreshParents && tab !== 'scanned' ? (
            <PlannerButton
              size="small"
              variant="secondary"
              disabled={refreshingParents}
              onClick={onRefreshParents}
            >
              <RefreshCw
                size={13}
                className={refreshingParents ? 'animate-spin' : ''}
              />
              刷新
            </PlannerButton>
          ) : null}
          <PlannerButton
            size="small"
            variant="secondary"
            onClick={() => setScanOpen(true)}
          >
            <Plus size={14} />
            搜刮队列
            {scanQueue.pendingCount > 0 ? (
              <span className="rounded-full bg-indigo-600 px-1.5 text-[11px] tabular-nums text-white">
                {scanQueue.pendingCount}
              </span>
            ) : null}
          </PlannerButton>
        </div>
      </div>

      <section className="space-y-3">
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                aria-label="搜索种马"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索马娘、因子、玩家或玩家 ID"
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-data text-slate-800 outline-none focus:border-indigo-400"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['score', '评价'],
                  ['g1', 'G1'],
                  ['blue', '蓝星'],
                  ['aptitude', '红星'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sort === value}
                  onClick={() => setSort(value)}
                  className={`rounded-md border px-2.5 py-1 text-caption font-medium ${
                    sort === value
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <ParentFactorFilters
            filters={factorFilters}
            setFilters={setFactorFilters}
          />
        </div>

        {visibleLocalList.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibleLocalList.map((parent) => {
              const fav = isFavorite(parent);
              const g1Count = countReferenceG1Saddles(parent.win_saddle_ids);
              const viewerIdStr =
                parent.viewer_id > 0 ? String(parent.viewer_id) : '';
              return (
                <ParentChoiceCard
                  key={parent.selection_id}
                  parent={parent}
                  selected={false}
                  disabled={false}
                  viewOnly
                  favorite={fav}
                  showHeadingFavorite={false}
                  onToggleFavorite={() =>
                    toggleFavorite(
                      {
                        ...parent,
                        origin: tab === 'scanned' ? 'scanned' : 'local',
                      },
                      parent,
                    )
                  }
                  onSelect={() => undefined}
                  headingActions={
                    <div className="flex items-center gap-1.5">
                      {viewerIdStr ? (
                        <PlannerButton
                          size="small"
                          variant="secondary"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleCopyViewerId(viewerIdStr).catch(
                              () => undefined,
                            );
                          }}
                        >
                          {copiedId === viewerIdStr ? (
                            <>
                              <Check size={12} />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy size={12} />
                              复制 ID
                            </>
                          )}
                        </PlannerButton>
                      ) : null}
                      <button
                        type="button"
                        aria-label={fav ? '取消收藏' : '收藏此种马'}
                        aria-pressed={fav}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleFavorite(
                            {
                              ...parent,
                              origin: tab === 'scanned' ? 'scanned' : 'local',
                            },
                            parent,
                          );
                        }}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                          fav
                            ? 'border-amber-300 bg-amber-50 text-amber-500'
                            : 'border-slate-200 bg-white text-slate-400 hover:text-amber-500'
                        }`}
                      >
                        <Star
                          size={14}
                          className={fav ? 'fill-current' : ''}
                        />
                      </button>
                    </div>
                  }
                  extra={
                    g1Count > 0 ? (
                      <span className="successionCapturedCompatibility">
                        <span>
                          <strong>G1 胜鞍 {g1Count}</strong>
                        </span>
                      </span>
                    ) : null
                  }
                />
              );
            })}
            {currentLocalList.length > visibleLimit ? (
              <div
                ref={loadMoreRef}
                className="col-span-full h-4"
                aria-hidden="true"
              />
            ) : null}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-data text-slate-500">
            {emptyMessage}
          </div>
        )}
      </section>

      <ScanQueueDialog
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        defaultAccountId={accountId}
      />
    </div>
  );
}
