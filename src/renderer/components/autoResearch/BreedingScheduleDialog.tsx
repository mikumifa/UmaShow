import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ChevronRight, UserSearch, Users } from 'lucide-react';
import {
  PlannerButton,
  PlannerPortrait,
} from 'renderer/components/succession/PlannerComponents';
import {
  SuccessionPickerDialog,
  SuccessionPickerFilterSheet,
} from 'renderer/components/succession/SuccessionPicker';
import {
  matchesParentFactorFilters,
  ParentFactorFilter,
} from 'renderer/utils/parentFactorFilters';
import { useFavoriteParents } from 'renderer/utils/favoriteParents';
import { countReferenceG1Saddles } from 'renderer/utils/saddleSchedule';
import ParentFactorFilters, {
  PARENT_APTITUDE_FACTOR_GROUPS,
} from './ParentFactorFilters';
import {
  parentCharaName,
  ParentChoiceCard,
  parentOwnerLabel,
  ParentSourceTabs,
  type ParentSourceTabValue,
  umaSkinIconPath,
} from './SelectionCards';
import { Dashboard } from './types';
import useScrollLoadMore from './useScrollLoadMore';

type Parent = Dashboard['parents'][number];
type PickerSource = ParentSourceTabValue;
type PickerSort = 'score' | 'g1' | 'blue' | 'aptitude';
type PickerSortDirection = 'desc' | 'asc';

const INITIAL_PICKER_LIMIT = 48;
const PICKER_BATCH_SIZE = 60;

const APTITUDE_FACTOR_GROUP_IDS = new Set(
  PARENT_APTITUDE_FACTOR_GROUPS.flatMap((group) =>
    group.factors.map((factor) => factor.factor_group_id),
  ),
);

function parentFactorStars(
  parent: Parent,
  kind: 'blue' | 'aptitude',
  factorGroupIds: number[],
) {
  return Math.max(
    0,
    ...(parent.factors || [])
      .filter((factor) => {
        if (
          factorGroupIds.length &&
          !factorGroupIds.includes(factor.factor_group_id)
        ) {
          return false;
        }
        if (kind === 'blue') {
          return factor.factor_type === 1 || factor.category === 'stat';
        }
        return (
          factor.factor_type === 2 ||
          factor.category === 'distance' ||
          factor.category === 'aptitude' ||
          APTITUDE_FACTOR_GROUP_IDS.has(factor.factor_group_id)
        );
      })
      .map((factor) => factor.stars),
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  parents: Parent[];
  selectedParents: Array<Parent | undefined>;
  onSelectParents: (parents: Parent[]) => void;
  onSelectAncestors?: (horses: Pick<Parent, 'win_saddle_ids'>[]) => void;
  onSelectReferenceHorse: (horse: Parent) => void;
};

export default function BreedingScheduleDialog({
  open,
  onClose,
  parents,
  selectedParents,
  onSelectParents,
  onSelectAncestors,
  onSelectReferenceHorse,
}: Props) {
  const [step, setStep] = useState<'choose' | 'pick-horse'>('choose');
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<PickerSource>('all');
  const { isFavorite: isFavoriteParent, toggleFavorite: toggleFavoriteParent } =
    useFavoriteParents();
  const [factorFilters, setFactorFilters] = useState<ParentFactorFilter[]>([]);
  const [sort, setSort] = useState<PickerSort>('score');
  const [sortDirection, setSortDirection] =
    useState<PickerSortDirection>('desc');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_PICKER_LIMIT);

  useEffect(() => {
    if (open) {
      setStep('choose');
      setVisibleLimit(INITIAL_PICKER_LIMIT);
    }
  }, [open]);

  const blueFactors = useMemo(
    () =>
      factorFilters
        .filter((item) => item.groupId <= 5)
        .map((item) => item.groupId),
    [factorFilters],
  );
  const aptitudeFactors = useMemo(
    () =>
      factorFilters
        .filter((item) => item.groupId > 5)
        .map((item) => item.groupId),
    [factorFilters],
  );

  const deferredSearch = useDeferredValue(search);
  const normalizedSearch = deferredSearch.trim().toLowerCase();

  useEffect(() => {
    if (step === 'pick-horse') {
      setVisibleLimit(INITIAL_PICKER_LIMIT);
    }
  }, [factorFilters, normalizedSearch, sort, sortDirection, source, step]);

  const activeParents = useMemo(
    () => selectedParents.filter((item): item is Parent => Boolean(item)),
    [selectedParents],
  );

  const g1CountBySelectionId = useMemo(
    () =>
      new Map(
        [...parents, ...activeParents].map((parent) => [
          parent.selection_id,
          countReferenceG1Saddles(parent.win_saddle_ids),
        ]),
      ),
    [activeParents, parents],
  );

  const activeParentsHaveG1 = useMemo(
    () =>
      activeParents.some(
        (parent) => (g1CountBySelectionId.get(parent.selection_id) || 0) > 0,
      ),
    [activeParents, g1CountBySelectionId],
  );

  const ancestors = activeParents.flatMap((parent) =>
    parent.ancestors.filter(
      (horse) =>
        (horse.position_id === 10 || horse.position_id === 20) &&
        countReferenceG1Saddles(horse.win_saddle_ids) > 0,
    ),
  );

  const availableHorses = useMemo(
    () =>
      parents.filter(
        (parent) =>
          parent.source !== 'rental' ||
          parent.friend_state === undefined ||
          [1, 3].includes(parent.friend_state),
      ),
    [parents],
  );

  const sourceCounts = useMemo(
    () => ({
      all: availableHorses.length,
      favorite: availableHorses.filter((parent) => isFavoriteParent(parent))
        .length,
      own: availableHorses.filter((parent) => parent.source === 'own').length,
      rental: availableHorses.filter((parent) => parent.source === 'rental')
        .length,
    }),
    [availableHorses, isFavoriteParent],
  );

  const filteredHorses = useMemo(() => {
    if (!open || step !== 'pick-horse') return [];
    const filtered = availableHorses.filter((parent) => {
      if (source === 'favorite') {
        if (!isFavoriteParent(parent)) return false;
      } else if (source !== 'all' && parent.source !== source) {
        return false;
      }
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
    const direction = sortDirection === 'asc' ? 1 : -1;
    const sortValue = (parent: Parent) => {
      if (sort === 'g1') {
        return g1CountBySelectionId.get(parent.selection_id) || 0;
      }
      if (sort === 'blue') {
        return parentFactorStars(parent, 'blue', blueFactors);
      }
      if (sort === 'aptitude') {
        return parentFactorStars(parent, 'aptitude', aptitudeFactors);
      }
      return parent.rank_score;
    };
    return [...filtered].sort(
      (left, right) =>
        (sortValue(left) - sortValue(right)) * direction ||
        (left.rank_score - right.rank_score) * direction ||
        (left.rank - right.rank) * direction,
    );
  }, [
    aptitudeFactors,
    availableHorses,
    blueFactors,
    factorFilters,
    g1CountBySelectionId,
    isFavoriteParent,
    normalizedSearch,
    open,
    sort,
    sortDirection,
    source,
    step,
  ]);

  const visibleHorses = filteredHorses.slice(0, visibleLimit);
  const loadMoreRef = useScrollLoadMore({
    enabled: Boolean(
      open && step === 'pick-horse' && filteredHorses.length > visibleLimit,
    ),
    onLoadMore: () => setVisibleLimit((current) => current + PICKER_BATCH_SIZE),
    itemCount: visibleHorses.length,
    resetKey: `${step}:${filteredHorses.length}`,
  });

  const hasFilters = Boolean(
    source !== 'all' ||
      factorFilters.length ||
      sort !== 'score' ||
      sortDirection !== 'desc',
  );

  if (!open) return null;

  if (step === 'pick-horse') {
    return (
      <SuccessionPickerDialog
        ariaLabel="选择参考马娘"
        title="选择参考马娘"
        onClose={onClose}
        dialogClassName="successionCapturedPickerDialog"
        searchValue={search}
        searchPlaceholder="搜索马娘、因子、玩家或玩家 ID"
        searchAriaLabel="搜索参考马娘"
        onSearchChange={setSearch}
        meta={
          <>
            <span>找到 {filteredHorses.length} 位马娘</span>
            <button type="button" onClick={() => setStep('choose')}>
              返回上一步
            </button>
          </>
        }
      >
        <ParentSourceTabs
          value={source}
          onChange={setSource}
          counts={sourceCounts}
        />
        <SuccessionPickerFilterSheet
          title="筛选参考马娘"
          summary={hasFilters ? '已启用筛选' : '全部已有马娘'}
          onClear={() => {
            setSource('all');
            setFactorFilters([]);
            setSort('score');
            setSortDirection('desc');
          }}
        >
          <div className="successionCapturedPickerFilters border-b border-slate-200 bg-slate-50/80 px-3 py-2">
            <ParentFactorFilters
              filters={factorFilters}
              setFilters={setFactorFilters}
            />
            <section className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2 py-2 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="mr-1 text-caption text-slate-700">
                  排序
                </strong>
                {(
                  [
                    ['score', '养成评价'],
                    ['g1', 'G1 胜鞍'],
                    ['blue', '属性星级'],
                    ['aptitude', '适应性星级'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sort === value}
                    onClick={() => setSort(value)}
                    className={`rounded-md border px-2.5 py-1 text-caption font-medium transition-colors ${
                      sort === value
                        ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    ['desc', '倒序'],
                    ['asc', '正序'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sortDirection === value}
                    onClick={() => setSortDirection(value)}
                    className={`successionCapturedPickerCompactControl rounded-md px-2.5 py-1 text-caption font-medium transition-colors ${
                      sortDirection === value
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </SuccessionPickerFilterSheet>
        {filteredHorses.length ? (
          <div className="successionCapturedPickerGrid">
            {visibleHorses.map((horse) => {
              const g1Count = g1CountBySelectionId.get(horse.selection_id) || 0;
              return (
                <ParentChoiceCard
                  key={horse.selection_id}
                  parent={horse}
                  selected={false}
                  disabled={false}
                  favorite={isFavoriteParent(horse)}
                  onToggleFavorite={() => toggleFavoriteParent(horse, horse)}
                  extra={
                    <span className="successionCapturedCompatibility">
                      <span>
                        <strong>G1 胜鞍 {g1Count}</strong>
                      </span>
                    </span>
                  }
                  onSelect={() => {
                    onSelectReferenceHorse(horse);
                  }}
                />
              );
            })}
            {filteredHorses.length > visibleLimit ? (
              <div
                ref={loadMoreRef}
                className="col-span-full h-4"
                aria-hidden="true"
              />
            ) : null}
          </div>
        ) : (
          <div className="successionPickerEmpty">
            {normalizedSearch || hasFilters
              ? '没有符合当前搜索或筛选条件的已有马娘。'
              : '没有可选择的已有马娘。'}
          </div>
        )}
      </SuccessionPickerDialog>
    );
  }

  return (
    <SuccessionPickerDialog
      ariaLabel="一键设置赛程"
      title="选择赛程参考"
      onClose={onClose}
      overlayClassName="successionPickerCompactOverlay"
      dialogClassName="max-w-lg"
      footer={
        <div className="flex w-full justify-end">
          <PlannerButton size="small" variant="secondary" onClick={onClose}>
            取消
          </PlannerButton>
        </div>
      }
    >
      <div className="space-y-3 p-4 sm:p-5">
        {onSelectAncestors && (
          <p className="text-label text-slate-600">
            选择参考后将替换额外比赛，保留当前双亲和生涯目标。
          </p>
        )}
        <button
          type="button"
          disabled={activeParents.length === 0 || !activeParentsHaveG1}
          onClick={() => onSelectParents(activeParents)}
          className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-ui hover:border-indigo-300 hover:bg-indigo-50/40 disabled:cursor-not-allowed disabled:opacity-55"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
              <Users size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <strong className="block text-data font-semibold text-slate-900">
                依据父辈
              </strong>
              <span className="mt-0.5 block text-caption text-slate-500">
                参考已选继承马娘的 G1 胜鞍，双方共有胜鞍优先
              </span>
            </div>
            <ChevronRight size={18} className="flex-none text-slate-400" />
          </div>
          {activeParents.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
              {activeParents.map((parent) => {
                const count =
                  g1CountBySelectionId.get(parent.selection_id) || 0;
                return (
                  <span
                    key={parent.selection_id}
                    title={`${parentOwnerLabel(parent)}的${parentCharaName(parent)}`}
                    className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-caption text-slate-700"
                  >
                    <PlannerPortrait
                      path={umaSkinIconPath(
                        parent.card_id,
                        parent.rarity,
                        parent.race_cloth_id,
                      )}
                      alt={parentCharaName(parent)}
                      size="small"
                    />
                    <span className="shrink-0 tabular-nums font-medium text-slate-600">
                      G1 {count} 场
                    </span>
                  </span>
                );
              })}
              {!activeParentsHaveG1 && (
                <span className="w-full text-caption text-amber-700">
                  已选继承马娘暂无可匹配的 G1 胜鞍记录
                </span>
              )}
            </div>
          ) : (
            <p className="mt-2.5 border-t border-slate-100 pt-2 text-caption text-slate-500">
              请先在继承设置中选择至少一位继承马娘
            </p>
          )}
        </button>

        {onSelectAncestors && (
          <div className="grid grid-cols-2 gap-3">
            <PlannerButton
              variant="secondary"
              disabled={!ancestors.length}
              onClick={() => onSelectAncestors(ancestors)}
            >
              依据祖辈
            </PlannerButton>
            <PlannerButton
              variant="secondary"
              disabled={!ancestors.length || !activeParentsHaveG1}
              onClick={() => onSelectAncestors([...activeParents, ...ancestors])}
            >
              父辈＋祖辈
            </PlannerButton>
            <p className="col-span-2 text-caption text-slate-500">
              {ancestors.length
                ? `有 ${ancestors.length} 位祖辈可供参考。优先安排多位马娘共有的 G1 胜鞍。`
                : '已选继承马娘的祖辈暂无可匹配的 G1 胜鞍记录。'}
            </p>
          </div>
        )}

        <button
          type="button"
          disabled={availableHorses.length === 0}
          onClick={() => setStep('pick-horse')}
          className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-ui hover:border-indigo-300 hover:bg-indigo-50/40 disabled:cursor-not-allowed disabled:opacity-55"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-sky-50 text-sky-700">
              <UserSearch size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <strong className="block text-data font-semibold text-slate-900">
                指定马娘
              </strong>
              <span className="mt-0.5 block text-caption text-slate-500">
                从已有马娘中选择一位作为 G1 胜鞍参考
              </span>
            </div>
            <ChevronRight size={18} className="flex-none text-slate-400" />
          </div>
          {availableHorses.length === 0 ? (
            <p className="mt-2.5 border-t border-slate-100 pt-2 text-caption text-slate-500">
              暂无可选择的已有马娘
            </p>
          ) : null}
        </button>
      </div>
    </SuccessionPickerDialog>
  );
}
