import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { copyText } from 'autouma/clipboard';
import {
  PlannerButton,
  PlannerFactorBadge,
  PlannerPortrait,
} from 'renderer/components/succession/PlannerComponents';
import {
  type AdaptedBilibiliParent,
  adaptBilibiliRecordToDashboardParent,
  type BilibiliUmaAuthInfo,
  type BilibiliUmaFactorFilter,
  getBilibiliUmaBridge,
  storedPlayerToDashboardParent,
} from 'renderer/utils/bilibiliUmaLibrary';
import { useFavoriteParents } from 'renderer/utils/favoriteParents';
import {
  matchesParentFactorFilters,
  type ParentFactorFilter,
} from 'renderer/utils/parentFactorFilters';
import { PLANNER_CATALOG } from 'renderer/utils/racePlannerCatalog';
import { countReferenceG1Saddles } from 'renderer/utils/saddleSchedule';
import { useSuccessionScanQueue } from 'renderer/utils/successionScanQueue';
import { loadUMDB, UMDB } from 'renderer/utils/umdb';
import BilibiliLoginModal from './BilibiliLoginModal';
import ParentFactorFilters, {
  PARENT_APTITUDE_FACTOR_GROUPS,
} from './ParentFactorFilters';
import ScanQueueDialog from './ScanQueueDialog';
import { ParentChoiceCard, umaSkinIconPath } from './SelectionCards';
import type { Dashboard } from './types';
import useScrollLoadMore from './useScrollLoadMore';

type Parent = Dashboard['parents'][number];
type LibraryTab = 'favorites' | 'own' | 'rental' | 'scanned' | 'bilibili';
type LocalSort = 'score' | 'g1' | 'blue' | 'aptitude';

const INITIAL_VISIBLE_LIMIT = 48;
const VISIBLE_BATCH_SIZE = 60;

const BLUE_OPTIONS = [
  { num: 1, label: '速度' },
  { num: 2, label: '耐力' },
  { num: 3, label: '力量' },
  { num: 4, label: '毅力' },
  { num: 5, label: '智力' },
];

const RED_OPTIONS = [
  { num: 11, label: '草地' },
  { num: 12, label: '泥地' },
  { num: 31, label: '短距离' },
  { num: 32, label: '英里' },
  { num: 33, label: '中距离' },
  { num: 34, label: '长距离' },
  { num: 21, label: '领跑' },
  { num: 22, label: '跟前' },
  { num: 23, label: '居中' },
  { num: 24, label: '后追' },
];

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

  // Bilibili state
  const [biliAuth, setBiliAuth] = useState<BilibiliUmaAuthInfo>({
    loggedIn: false,
    dedeUserId: '',
    updatedAt: '',
  });
  const [biliLoginOpen, setBiliLoginOpen] = useState(false);
  const [biliCharaId, setBiliCharaId] = useState(0);
  const [biliBlueNum, setBiliBlueNum] = useState(0);
  const [biliBlueStars, setBiliBlueStars] = useState(9);
  const [biliRedNum, setBiliRedNum] = useState(0);
  const [biliRedStars, setBiliRedStars] = useState(7);
  const [biliMinWins, setBiliMinWins] = useState('');
  const [biliFilterFull, setBiliFilterFull] = useState(true);
  const [biliPage, setBiliPage] = useState(1);
  const [biliTotal, setBiliTotal] = useState(0);
  const [biliHasNext, setBiliHasNext] = useState(false);
  const [biliRecords, setBiliRecords] = useState<AdaptedBilibiliParent[]>([]);
  const [biliLoading, setBiliLoading] = useState(false);
  const [biliError, setBiliError] = useState('');

  const { entries: favoriteEntries, isFavorite, toggleFavorite } =
    useFavoriteParents();
  const scanQueue = useSuccessionScanQueue();

  useEffect(() => {
    void loadUMDB().catch(() => undefined);
    const bridge = getBilibiliUmaBridge();
    bridge
      ?.getAuth?.()
      .then((info) => {
        if (info) setBiliAuth(info);
      })
      .catch(() => undefined);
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
          (entry.viewerId > 0 && entry.cardId > 0
            ? [...allLocalBySelectionId.values()].find(
                (item) =>
                  item.viewer_id === entry.viewerId &&
                  item.card_id === entry.cardId,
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
    else if (tab === 'scanned') sourceList = scannedParents;
    else return [];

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
    enabled: Boolean(
      tab !== 'bilibili' && currentLocalList.length > visibleLimit,
    ),
    onLoadMore: () =>
      setVisibleLimit((current) => current + VISIBLE_BATCH_SIZE),
    itemCount: visibleLocalList.length,
    resetKey: `${tab}:${currentLocalList.length}`,
  });

  const runBilibiliSearch = useCallback(
    async (pageNum = 1) => {
      const bridge = getBilibiliUmaBridge();
      if (!bridge) {
        setBiliError('当前环境不支持 B 站种马库接口');
        return;
      }
      setBiliLoading(true);
      setBiliError('');
      try {
        const cardIds = biliCharaId
          ? Object.keys(UMDB.cards || {})
              .map(Number)
              .filter((id) => id > 0 && Math.floor(id / 100) === biliCharaId)
          : undefined;
        const filters: BilibiliUmaFactorFilter[] = [];
        if (biliBlueNum > 0) {
          filters.push({
            type: 1,
            values: [{ num: biliBlueNum, rarity: biliBlueStars }],
          });
        }
        if (biliRedNum > 0) {
          filters.push({
            type: 2,
            values: [{ num: biliRedNum, rarity: biliRedStars }],
          });
        }
        const res = await bridge.search({
          cardIds: cardIds?.length ? cardIds : undefined,
          filterFollowReachLimit: biliFilterFull ? 1 : 0,
          minWinRaceCount: biliMinWins.trim() || undefined,
          factorFilters: filters.length ? filters : undefined,
          pageNum,
          pageSize: 20,
        });
        setBiliRecords(res.records.map(adaptBilibiliRecordToDashboardParent));
        setBiliTotal(res.total);
        setBiliHasNext(res.hasNextPage);
        setBiliPage(res.pageNum);
      } catch (caught) {
        const msg = (caught as Error).message || '查询失败';
        setBiliError(msg);
        if (msg.includes('登录已失效')) {
          setBiliAuth({ loggedIn: false, dedeUserId: '', updatedAt: '' });
        }
      } finally {
        setBiliLoading(false);
      }
    },
    [
      biliBlueNum,
      biliBlueStars,
      biliCharaId,
      biliFilterFull,
      biliMinWins,
      biliRedNum,
      biliRedStars,
    ],
  );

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

  const handleClearBiliAuth = async () => {
    const bridge = getBilibiliUmaBridge();
    if (!bridge) return;
    const cleared = await bridge.clearAuth();
    setBiliAuth(cleared);
    setBiliRecords([]);
    setBiliTotal(0);
  };

  const tabItems: Array<{ id: LibraryTab; label: string; count?: number }> = [
    { id: 'favorites', label: '收藏', count: favoriteParents.length },
    { id: 'own', label: '我的种马', count: ownParents.length },
    { id: 'rental', label: '好友借用', count: rentalParents.length },
    { id: 'scanned', label: '本地爬取', count: scannedParents.length },
    { id: 'bilibili', label: 'B站种马库' },
  ];

  return (
    <div className="space-y-4">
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
              {item.id === 'bilibili' ? <Globe size={13} /> : null}
              <span>{item.label}</span>
              {item.count !== undefined ? (
                <span className="rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">
                  {item.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {onRefreshParents && tab !== 'bilibili' && tab !== 'scanned' ? (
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

      {tab === 'bilibili' ? (
        <section className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <strong className="text-data font-semibold text-slate-900">
                  B 站官方种马库（game.bilibili.com/tool/pd）
                </strong>
                <p className="mt-0.5 text-caption text-slate-500">
                  {biliAuth.loggedIn
                    ? `已登录 B 站账号${biliAuth.dedeUserId ? `（UID ${biliAuth.dedeUserId}）` : ''}`
                    : '需要登录 B 站账号后查询，结果可复制玩家 ID、收藏或一键加入搜刮队列'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {biliAuth.loggedIn ? (
                  <>
                    <PlannerButton
                      size="small"
                      variant="secondary"
                      onClick={() => setBiliLoginOpen(true)}
                    >
                      切换账号
                    </PlannerButton>
                    <PlannerButton
                      size="small"
                      variant="ghost"
                      onClick={() => void handleClearBiliAuth()}
                    >
                      <LogOut size={13} />
                      退出
                    </PlannerButton>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBiliLoginOpen(true)}
                    className="uma-clay-button-primary inline-flex min-h-9 items-center gap-1.5 px-3.5 py-1.5 text-label font-semibold"
                  >
                    <LogIn size={14} />
                    <span>登录 B 站</span>
                  </button>
                )}
              </div>
            </div>

            {biliAuth.loggedIn ? (
              <div className="mt-3 space-y-3">
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="text-caption text-slate-600">
                    指定马娘
                    <select
                      value={biliCharaId}
                      onChange={(event) =>
                        setBiliCharaId(Number(event.target.value))
                      }
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-data text-slate-800"
                    >
                      <option value={0}>全部马娘</option>
                      {PLANNER_CATALOG.characters.map((uma) => (
                        <option key={uma.id} value={uma.id}>
                          {uma.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="grid grid-cols-[1fr_5.5rem] gap-1.5">
                    <label className="text-caption text-slate-600">
                      蓝因子
                      <select
                        value={biliBlueNum}
                        onChange={(event) =>
                          setBiliBlueNum(Number(event.target.value))
                        }
                        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-data text-slate-800"
                      >
                        <option value={0}>不限</option>
                        {BLUE_OPTIONS.map((opt) => (
                          <option key={opt.num} value={opt.num}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-caption text-slate-600">
                      总星数
                      <select
                        value={biliBlueStars}
                        disabled={!biliBlueNum}
                        onChange={(event) =>
                          setBiliBlueStars(Number(event.target.value))
                        }
                        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-data text-slate-800 disabled:opacity-50"
                      >
                        {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((s) => (
                          <option key={s} value={s}>
                            {s}★+
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-[1fr_5.5rem] gap-1.5">
                    <label className="text-caption text-slate-600">
                      红因子
                      <select
                        value={biliRedNum}
                        onChange={(event) =>
                          setBiliRedNum(Number(event.target.value))
                        }
                        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-data text-slate-800"
                      >
                        <option value={0}>不限</option>
                        {RED_OPTIONS.map((opt) => (
                          <option key={opt.num} value={opt.num}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-caption text-slate-600">
                      总星数
                      <select
                        value={biliRedStars}
                        disabled={!biliRedNum}
                        onChange={(event) =>
                          setBiliRedStars(Number(event.target.value))
                        }
                        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-data text-slate-800 disabled:opacity-50"
                      >
                        {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((s) => (
                          <option key={s} value={s}>
                            {s}★+
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="text-caption text-slate-600">
                    最小胜场
                    <input
                      type="number"
                      min={0}
                      value={biliMinWins}
                      placeholder="例如 20"
                      onChange={(event) => setBiliMinWins(event.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-data text-slate-800"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-caption text-slate-600">
                    <input
                      type="checkbox"
                      checked={biliFilterFull}
                      onChange={(event) =>
                        setBiliFilterFull(event.target.checked)
                      }
                    />
                    <span>过滤关注已满的玩家</span>
                  </label>
                  <button
                    type="button"
                    disabled={biliLoading}
                    onClick={() => void runBilibiliSearch(1)}
                    className="uma-clay-button-primary inline-flex min-h-9 items-center gap-1.5 px-4 py-1.5 text-label font-semibold disabled:opacity-50"
                  >
                    <Search size={14} />
                    <span>{biliLoading ? '搜索中…' : '搜索 B 站种马库'}</span>
                  </button>
                </div>
              </div>
            ) : null}

            {biliError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-caption text-red-700"
              >
                {biliError}
              </p>
            ) : null}
          </div>

          {biliRecords.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-slate-600">
                <span className="tabular-nums">
                  共找到 {biliTotal >= 999 ? '999+' : biliTotal} 条 · 第{' '}
                  {biliPage} 页
                </span>
                <div className="flex items-center gap-1.5">
                  <PlannerButton
                    size="small"
                    disabled={biliLoading || biliPage <= 1}
                    onClick={() => void runBilibiliSearch(biliPage - 1)}
                  >
                    上一页
                  </PlannerButton>
                  <PlannerButton
                    size="small"
                    disabled={biliLoading || !biliHasNext}
                    onClick={() => void runBilibiliSearch(biliPage + 1)}
                  >
                    下一页
                  </PlannerButton>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {biliRecords.map((horse) => {
                  const fav = isFavorite(horse);
                  const skinPath = umaSkinIconPath(horse.card_id, 3, 0);
                  return (
                    <article
                      key={horse.selection_id}
                      className="flex flex-col rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <PlannerPortrait
                          path={skinPath}
                          src={!skinPath ? horse.iconUrl : undefined}
                          alt={horse.name}
                          size="large"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-1.5">
                            <strong className="truncate text-data font-semibold text-slate-900">
                              {horse.name}
                            </strong>
                            <button
                              type="button"
                              aria-label={fav ? '取消收藏' : '收藏此种马'}
                              aria-pressed={fav}
                              onClick={() =>
                                toggleFavorite(
                                  {
                                    ...horse,
                                    roleId: horse.roleId,
                                    origin: 'bili',
                                  },
                                  horse,
                                )
                              }
                              className={`shrink-0 rounded-md p-1 transition-colors ${
                                fav
                                  ? 'text-amber-500 hover:bg-amber-50'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-amber-500'
                              }`}
                            >
                              <Star
                                size={16}
                                className={fav ? 'fill-current' : ''}
                              />
                            </button>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-slate-500">
                            <span className="font-mono tabular-nums">
                              ID {horse.roleId}
                            </span>
                            {horse.winRaceCount > 0 ? (
                              <span className="tabular-nums">
                                本体 {horse.winRaceCount} 胜
                              </span>
                            ) : null}
                          </div>
                          {horse.parentIconUrls?.some(Boolean) ? (
                            <div className="mt-1.5 flex items-center gap-1.5">
                              {horse.parentIconUrls.map((url, idx) =>
                                url ? (
                                  <img
                                    key={`${horse.selection_id}-p-${idx}`}
                                    src={url}
                                    alt={`父辈 ${idx + 1}`}
                                    className="h-7 w-7 rounded-full border border-slate-200 object-cover"
                                    loading="lazy"
                                  />
                                ) : null,
                              )}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {horse.biliFactors.slice(0, 12).map((factor) => {
                          const tone =
                            factor.type === 1
                              ? 'stat'
                              : factor.type === 2
                                ? 'aptitude'
                                : factor.type === 3
                                  ? 'unique'
                                  : 'white';
                          return (
                            <PlannerFactorBadge
                              key={`${horse.selection_id}:${factor.factor_id}:${factor.num}`}
                              compact
                              factor={{
                                id: factor.factor_id || factor.num,
                                name:
                                  factor.rarity > 0
                                    ? `${factor.name}(本体${factor.rarity})`
                                    : factor.name,
                                stars: factor.total_rarity,
                                tone,
                              }}
                            />
                          );
                        })}
                        {horse.biliFactors.length > 12 ? (
                          <span className="px-1 text-caption text-slate-400">
                            +{horse.biliFactors.length - 12} 项
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyViewerId(horse.roleId)}
                          className="inline-flex min-h-8 flex-1 items-center justify-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-caption font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          {copiedId === horse.roleId ? (
                            <>
                              <Check size={13} />
                              已复制 ID
                            </>
                          ) : (
                            <>
                              <Copy size={13} />
                              复制 ID
                            </>
                          )}
                        </button>
                        {accountId ? (
                          <button
                            type="button"
                            onClick={() => {
                              scanQueue.enqueue(accountId, horse.roleId, true);
                              setScanOpen(true);
                            }}
                            className="inline-flex min-h-8 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                          >
                            <Plus size={13} />
                            加入搜刮
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : biliAuth.loggedIn && !biliLoading ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-data text-slate-500">
              设置筛选条件后点击「搜索 B 站种马库」查找在线种马。
            </div>
          ) : null}
        </section>
      ) : (
        <section className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索马娘、因子、玩家或玩家 ID"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-data text-slate-800 outline-none focus:border-indigo-400"
                />
              </label>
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
                    onSelect={() => undefined}
                    heading={
                      <span className="truncate">
                        {UMDB.cards?.[parent.card_id]?.name || parent.name}
                      </span>
                    }
                    headingActions={
                      <div className="flex items-center gap-1">
                        {viewerIdStr ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleCopyViewerId(viewerIdStr);
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-caption font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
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
                          </button>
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
                                origin:
                                  tab === 'scanned' ? 'scanned' : 'local',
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
              {tab === 'favorites'
                ? '还没有收藏任何种马，可以在其他分类或选马界面点击星标收藏。'
                : tab === 'scanned'
                  ? '本地爬取库为空，点击右上角「搜刮队列」添加玩家 ID。'
                  : '没有符合当前筛选条件的种马。'}
            </div>
          )}
        </section>
      )}

      <BilibiliLoginModal
        open={biliLoginOpen}
        onClose={() => setBiliLoginOpen(false)}
        onLoggedIn={(next) => {
          setBiliAuth(next);
          setBiliError('');
        }}
      />
      <ScanQueueDialog
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        defaultAccountId={accountId}
      />
    </div>
  );
}
