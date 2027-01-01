import { memo, ReactNode, useState } from 'react';
import { Check, Star } from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import {
  type PlannerFactor,
  PlannerLineageCard,
  PlannerPortrait,
} from 'renderer/components/succession/PlannerComponents';
import {
  SuccessionFactorDetailModal,
  type SuccessionFactorDetailFactor,
} from 'renderer/components/succession/SuccessionPicker';
import { UMDB } from 'renderer/utils/umdb';
import {
  parentCompatibilityTitle,
  type ParentCompatibilityPreview,
} from './successionCompatibility';
import { Dashboard, FactorInfo, FactorSummary } from './types';
import type { BorrowableSupport } from './uafCareer';

type RentalParentLike = Pick<
  Dashboard['parents'][number],
  'source' | 'viewer_id'
>;

export function isRentalParent(parent?: RentalParentLike | null) {
  return Boolean(
    parent && (parent.source === 'rental' || Number(parent.viewer_id) > 0),
  );
}

export function parentCharaName(
  parent: Pick<Dashboard['parents'][number], 'chara_id' | 'card_id' | 'name'>,
) {
  const charaId =
    Number(parent.chara_id) || Math.floor(Number(parent.card_id || 0) / 100);
  return (charaId && UMDB.charas?.[charaId]?.name) || parent.name;
}

export function parentOwnerLabel(
  parent: Pick<
    Dashboard['parents'][number],
    'source' | 'viewer_id' | 'owner_name'
  >,
) {
  if (!isRentalParent(parent)) return '自己';
  const name = String(parent.owner_name || '').trim();
  if (name) return name;
  return Number(parent.viewer_id) > 0 ? `ID ${parent.viewer_id}` : '未知玩家';
}

export function RentalParentBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex flex-none items-center rounded-full bg-violet-100 px-1.5 py-0.5 text-caption font-bold leading-none text-violet-700 ring-1 ring-inset ring-violet-200 ${className}`.trim()}
      title="借用继承马娘"
    >
      借用
    </span>
  );
}

export function umaSkinIconPath(cardId: number, rarity = 0, raceClothId = 0) {
  if (!cardId) return undefined;
  const charaId = Number(String(cardId).slice(0, 4));
  const rarityMap = UMDB.cardRarityData[cardId] || {};
  const mappedDressId = rarityMap[rarity];
  const availableDressId =
    Number(rarityMap[5] || rarityMap[4] || rarityMap[3]) ||
    Object.values(rarityMap).map(Number).find(Boolean);
  const dressId =
    Number(raceClothId) || mappedDressId || availableDressId || cardId;
  if (!charaId || !dressId) return undefined;
  return `trained_chr_icon/${charaId}_${String(dressId).padStart(6, '0')}.png`;
}

export function horseIconPath(cardId: number, rarity: number, raceClothId = 0) {
  return umaSkinIconPath(cardId, rarity, raceClothId);
}

export function characterIconPath(cardId: number) {
  const charaId = Number(String(cardId).slice(0, 4));
  return charaId ? `chr_icon/${charaId}.png` : undefined;
}

export function supportIconPath(supportCardId: number) {
  return `support_card_s/${supportCardId}.png`;
}

export const UmaChoiceCard = memo(function UmaChoiceCard({
  uma,
  selected,
  onSelect,
}: {
  uma: Dashboard['umas'][number];
  selected: boolean;
  onSelect: () => void;
}) {
  const iconPath = umaSkinIconPath(uma.id, uma.rarity, uma.race_cloth_id);
  return (
    <button
      type="button"
      onClick={onSelect}
      title={uma.name}
      aria-label={`选择${uma.name}`}
      aria-pressed={selected}
      className={`relative h-16 w-16 flex-none transition-transform ${selected ? 'scale-105' : 'fine-hover:scale-105'}`}
    >
      {iconPath ? (
        <AssetIcon
          path={iconPath}
          alt={uma.name}
          className="h-full w-full object-contain"
        />
      ) : null}
      {selected ? (
        <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
          <Check size={13} strokeWidth={3} />
        </span>
      ) : null}
    </button>
  );
});

const APTITUDE_FACTOR_GROUP_IDS = new Set([
  11, 12, 21, 22, 23, 24, 31, 32, 33, 34,
]);

function isAptitudeFactor(factor: FactorInfo) {
  return (
    factor.factor_type === 2 ||
    factor.category === 'distance' ||
    factor.category === 'aptitude' ||
    APTITUDE_FACTOR_GROUP_IDS.has(factor.factor_group_id)
  );
}

function factorSummary(
  factors: FactorInfo[],
  summary?: FactorSummary,
): FactorSummary {
  return {
    stat:
      summary?.stat ||
      factors.find((factor) => factor.category === 'stat') ||
      null,
    distance:
      summary?.distance ||
      factors.find((factor) => isAptitudeFactor(factor)) ||
      null,
    unique:
      summary?.unique ||
      [...factors].reverse().find((factor) => factor.category === 'unique') ||
      null,
    white_count: factors.length
      ? factors.filter(
          (factor) => factor.category === 'white' && !isAptitudeFactor(factor),
        ).length
      : summary?.white_count || 0,
  };
}

function factorSummaryItems(
  factors: FactorInfo[],
  summary?: FactorSummary,
): PlannerFactor[] {
  const current = factorSummary(factors, summary);
  const statFactors = factors.filter((factor) => factor.category === 'stat');
  const aptitudeFactors = factors.filter((factor) => isAptitudeFactor(factor));
  const stats = statFactors.length
    ? statFactors
    : current.stat
      ? [current.stat]
      : [];
  const aptitudes = aptitudeFactors.length
    ? aptitudeFactors
    : current.distance
      ? [current.distance]
      : [];
  const featured: Array<{ factor: FactorInfo; tone: PlannerFactor['tone'] }> = [
    ...stats.map((factor) => ({ factor, tone: 'stat' as const })),
    ...aptitudes.map((factor) => ({ factor, tone: 'aptitude' as const })),
    ...(current.unique
      ? [{ factor: current.unique, tone: 'unique' as const }]
      : []),
  ];
  return [
    ...featured.map(({ factor, tone }) => ({
      id: factor.id,
      name: factor.name,
      stars: Math.max(1, factor.stars),
      tone,
    })),
    {
      id: 'white-count',
      name: '白因子',
      count: current.white_count,
      tone: 'white' as const,
    },
  ];
}

function factorDetailTone(
  factor: FactorInfo,
): SuccessionFactorDetailFactor['tone'] {
  if (factor.category === 'stat') return 'stat';
  if (
    factor.category === 'distance' ||
    APTITUDE_FACTOR_GROUP_IDS.has(factor.factor_group_id)
  ) {
    return 'aptitude';
  }
  if (factor.category === 'unique' || factor.factor_type === 3) return 'unique';
  if (factor.factor_type === 5) return 'race';
  return 'white';
}

function factorDetails(factors: FactorInfo[]): SuccessionFactorDetailFactor[] {
  const toneOrder: Record<SuccessionFactorDetailFactor['tone'], number> = {
    stat: 0,
    aptitude: 1,
    unique: 2,
    race: 3,
    skill: 4,
    white: 5,
  };
  return factors
    .map((factor) => ({
      id: factor.id,
      name: factor.name,
      stars: factor.stars,
      tone: factorDetailTone(factor),
    }))
    .sort((left, right) => toneOrder[left.tone] - toneOrder[right.tone]);
}

export type ParentSourceTabValue = 'all' | 'favorite' | 'own' | 'rental';

export function ParentSourceTabs({
  value,
  onChange,
  counts,
  className = '',
}: {
  value: ParentSourceTabValue;
  onChange: (next: ParentSourceTabValue) => void;
  counts?: Partial<Record<ParentSourceTabValue, number>>;
  className?: string;
}) {
  const tabs: Array<{ id: ParentSourceTabValue; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'favorite', label: '收藏' },
    { id: 'own', label: '自己的' },
    { id: 'rental', label: '玩家借用' },
  ];
  return (
    <div
      role="tablist"
      aria-label="筛选种马来源"
      className={`flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-2 ${className}`.trim()}
    >
      {tabs.map((tab) => {
        const active = value === tab.id;
        const count = counts?.[tab.id];
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
              active
                ? tab.id === 'favorite'
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-slate-900'
            }`}
          >
            {tab.id === 'favorite' ? (
              <Star
                size={12}
                className={
                  active ? 'fill-amber-400 text-amber-500' : 'text-amber-500'
                }
              />
            ) : null}
            <span>{tab.label}</span>
            {count !== undefined ? (
              <span
                className={`tabular-nums text-[11px] ${
                  active
                    ? tab.id === 'favorite'
                      ? 'text-amber-700'
                      : 'text-white/85'
                    : 'text-slate-400'
                }`}
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export const ParentChoiceCard = memo(function ParentChoiceCard({
  parent,
  selected,
  disabled,
  compatibility,
  extra,
  onSelect,
  viewOnly = false,
  heading,
  headingActions,
  favorite = false,
  showHeadingFavorite = true,
  onToggleFavorite,
}: {
  parent: Dashboard['parents'][number];
  selected: boolean;
  disabled: boolean;
  compatibility?: ParentCompatibilityPreview;
  extra?: ReactNode;
  onSelect: () => void;
  viewOnly?: boolean;
  heading?: ReactNode;
  headingActions?: ReactNode;
  favorite?: boolean;
  showHeadingFavorite?: boolean;
  onToggleFavorite?: () => void;
}) {
  const [detailOpen, setDetailOpen] = useState(false);
  const iconPath = umaSkinIconPath(
    parent.card_id,
    parent.rarity,
    parent.race_cloth_id,
  );
  const rental = isRentalParent(parent);
  const charaName = parentCharaName(parent);
  const ownerLabel = parentOwnerLabel(parent);
  const resolvedHeading =
    heading !== undefined ? (
      heading
    ) : rental ? (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <RentalParentBadge />
        <span className="truncate">{ownerLabel}</span>
      </span>
    ) : (
      '自己'
    );
  const favoriteAction =
    onToggleFavorite && showHeadingFavorite ? (
      <button
        type="button"
        aria-label={favorite ? '取消收藏' : '收藏种马'}
        title={favorite ? '取消收藏' : '收藏种马'}
        onClick={(event) => {
          event.stopPropagation();
          onToggleFavorite();
        }}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
          favorite
            ? 'border-amber-300 bg-amber-50 text-amber-700'
            : 'border-slate-200 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-600'
        }`}
      >
        <Star
          size={12}
          className={favorite ? 'fill-amber-400 text-amber-500' : ''}
        />
        {favorite ? '已收藏' : '收藏'}
      </button>
    ) : null;
  const resolvedHeadingActions =
    headingActions || favoriteAction ? (
      <span className="inline-flex items-center gap-1.5">
        {favoriteAction}
        {headingActions}
      </span>
    ) : undefined;
  return (
    <>
      <PlannerLineageCard
        factorFocused
        heading={resolvedHeading}
        headingActions={resolvedHeadingActions}
        member={{
          key: `self:${parent.instance_id}`,
          name: charaName,
          subtitle: rental ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <RentalParentBadge />
              <span className="truncate">{ownerLabel}</span>
            </span>
          ) : (
            '自己'
          ),
          portrait: (
            <PlannerPortrait path={iconPath} alt={charaName} size="large" />
          ),
          factors: factorSummaryItems(
            parent.factors || [],
            parent.factor_summary,
          ),
        }}
        parents={parent.ancestors.map((ancestor, index) => {
          const ancestorCharaName = parentCharaName(ancestor);
          return {
            key: `ancestor:${ancestor.position_id}:${ancestor.card_id}`,
            label: `父辈 ${index + 1}`,
            name: ancestorCharaName,
            portrait: (
              <PlannerPortrait
                path={umaSkinIconPath(
                  ancestor.card_id,
                  ancestor.rarity,
                  ancestor.race_cloth_id,
                )}
                alt={ancestorCharaName}
                size="medium"
              />
            ),
            factors: factorSummaryItems(
              ancestor.factors || [],
              ancestor.factor_summary,
            ),
          };
        })}
        selected={selected}
        viewOnly={viewOnly}
        disabled={disabled}
        onSelect={onSelect}
        onDetails={() => setDetailOpen(true)}
        extra={
          extra ??
          (compatibility ? (
            <span className="successionCapturedCompatibility">
              <span
                title={parentCompatibilityTitle(compatibility)}
                aria-label={`契合度 ${compatibility.total}，悬停查看详细计算`}
              >
                <strong>契合度 {compatibility.total}</strong>
              </span>
            </span>
          ) : null)
        }
      />
      {detailOpen ? (
        <SuccessionFactorDetailModal
          ariaLabel={`${ownerLabel}的${charaName}全部因子`}
          title={`${ownerLabel}的${charaName}`}
          description={`${rental ? `借用 · ${ownerLabel}` : '自己的马娘'} · 完整因子与父辈`}
          members={[
            {
              key: `self:${parent.instance_id}`,
              label: '本体',
              name: charaName,
              subtitle: rental ? <RentalParentBadge /> : undefined,
              portrait: (
                <PlannerPortrait path={iconPath} alt={charaName} size="large" />
              ),
              factors: factorDetails(parent.factors || []),
            },
            ...parent.ancestors.map((ancestor, index) => {
              const ancestorCharaName = parentCharaName(ancestor);
              const ancestorIcon = umaSkinIconPath(
                ancestor.card_id,
                ancestor.rarity,
                ancestor.race_cloth_id,
              );
              return {
                key: `ancestor:${ancestor.position_id}:${ancestor.card_id}`,
                label: `父辈 ${index + 1}`,
                name: ancestorCharaName,
                portrait: (
                  <PlannerPortrait
                    path={ancestorIcon}
                    alt={ancestorCharaName}
                    size="large"
                  />
                ),
                factors: factorDetails(ancestor.factors || []),
              };
            }),
          ]}
          favorite={favorite}
          onToggleFavorite={onToggleFavorite}
          onClose={() => setDetailOpen(false)}
        />
      ) : null}
    </>
  );
});

export const SupportChoiceCard = memo(function SupportChoiceCard({
  support,
  selected,
  disabled,
  onSelect,
}: {
  support: BorrowableSupport;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const level = support.borrowedLevel;
  const title = level === undefined
    ? support.name
    : `${support.name} · Lv.${level || '?'} · 突破 ${support.limit_break_count}/4 · 经验 ${support.exp}`;
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      title={title}
      aria-label={`选择好友支援卡${title}`}
      aria-pressed={selected}
      className={`relative aspect-square w-full min-w-0 overflow-hidden rounded-md border bg-gray-100 transition-ui disabled:cursor-not-allowed disabled:opacity-25 ${
        selected
          ? 'border-indigo-500 ring-2 ring-indigo-200'
          : 'border-gray-200 hover:border-gray-400 hover:shadow-sm'
      }`}
    >
      <AssetIcon
        path={supportIconPath(support.id)}
        alt={support.name}
        className="h-full w-full object-cover"
      />
      {level !== undefined ? (
        <span className="absolute inset-x-0 bottom-0 flex justify-evenly bg-black/75 text-[11px] font-semibold leading-4 tabular-nums text-white">
          <span>Lv.{level || '?'}</span>
          <span>{support.limit_break_count}破</span>
        </span>
      ) : null}
      {selected ? (
        <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
          <Check size={13} strokeWidth={3} />
        </span>
      ) : null}
    </button>
  );
});

export const DeckChoiceCard = memo(function DeckChoiceCard({
  deck,
  selected,
  disabled,
  onSelect,
}: {
  deck: Dashboard['decks'][number];
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={`min-w-0 rounded-lg border p-3 text-left transition-ui disabled:cursor-not-allowed disabled:opacity-30 ${
        selected
          ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
          : 'border-gray-200 bg-white hover:border-gray-400'
      }`}
    >
      <span className="mb-2 flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium text-gray-700">
          {deck.name}
        </span>
        {selected ? <Check size={16} className="text-indigo-600" /> : null}
      </span>
      <span className="grid w-full grid-cols-5 gap-1">
        {deck.cards.map((support) => (
          <span
            key={support.id}
            className="aspect-square min-w-0 overflow-hidden rounded bg-gray-100"
            title={support.name}
          >
            <AssetIcon
              path={supportIconPath(support.id)}
              alt={support.name}
              className="h-full w-full object-cover"
            />
          </span>
        ))}
      </span>
    </button>
  );
});
