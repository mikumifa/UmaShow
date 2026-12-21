import {
  Dispatch,
  memo,
  SetStateAction,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Layers3 } from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import {
  PlannerButton,
  PlannerSkillCard,
} from 'renderer/components/succession/PlannerComponents';
import {
  SuccessionPickerDialog,
  SuccessionPickerFilterSheet,
} from 'renderer/components/succession/SuccessionPicker';
import useScrollLoadMore from './useScrollLoadMore';
import {
  characterIconPath,
  supportIconPath,
  umaSkinIconPath,
} from './SelectionCards';
import type { SkillSource, SkillSourcesByGroup } from './obtainableSkills';

export type AutoResearchSkill = {
  id: number;
  name: string;
  description?: string;
  rarity: number;
  group_id: number;
  grade_value: number;
  disp_order?: number;
  need_skill_point: number;
  disable_singlemode: number;
  tags: number[];
  icon_id: number;
  skill_category: number;
  uniqueOwner?: { cardId: number; name: string };
};

type EffectFilter = {
  id: string;
  label: string;
  iconId: number;
  matches: (skill: AutoResearchSkill) => boolean;
};

export function matchesSkillIconFamily(
  skill: AutoResearchSkill,
  representativeIconId: number,
) {
  return (
    skill.icon_id === representativeIconId ||
    skill.icon_id === representativeIconId + 1
  );
}

export function isInheritedUniqueSkill(skill: AutoResearchSkill) {
  return skill.skill_category === 5 && skill.rarity === 1;
}

const EFFECT_FILTERS: EffectFilter[] = [
  {
    id: 'passive_speed',
    label: '被动·速度',
    iconId: 10011,
    matches: (skill) => matchesSkillIconFamily(skill, 10011),
  },
  {
    id: 'passive_stamina',
    label: '被动·耐力',
    iconId: 10021,
    matches: (skill) => matchesSkillIconFamily(skill, 10021),
  },
  {
    id: 'passive_power',
    label: '被动·力量',
    iconId: 10031,
    matches: (skill) => matchesSkillIconFamily(skill, 10031),
  },
  {
    id: 'passive_guts',
    label: '被动·毅力',
    iconId: 10041,
    matches: (skill) => matchesSkillIconFamily(skill, 10041),
  },
  {
    id: 'passive_wit',
    label: '被动·智力',
    iconId: 10051,
    matches: (skill) => matchesSkillIconFamily(skill, 10051),
  },
  {
    id: 'passive_all',
    label: '被动·综合',
    iconId: 10061,
    matches: (skill) => matchesSkillIconFamily(skill, 10061),
  },
  {
    id: 'speed',
    label: '速度',
    iconId: 20011,
    matches: (skill) => matchesSkillIconFamily(skill, 20011),
  },
  {
    id: 'recovery',
    label: '回复',
    iconId: 20021,
    matches: (skill) => matchesSkillIconFamily(skill, 20021),
  },
  {
    id: 'acceleration',
    label: '加速度',
    iconId: 20041,
    matches: (skill) => matchesSkillIconFamily(skill, 20041),
  },
  {
    id: 'position',
    label: '位置',
    iconId: 20051,
    matches: (skill) => matchesSkillIconFamily(skill, 20051),
  },
  {
    id: 'start',
    label: '起跑',
    iconId: 20061,
    matches: (skill) => matchesSkillIconFamily(skill, 20061),
  },
  {
    id: 'vision',
    label: '视野',
    iconId: 20091,
    matches: (skill) => matchesSkillIconFamily(skill, 20091),
  },
  {
    id: 'hindrance_speed',
    label: '妨碍·速度',
    iconId: 30011,
    matches: (skill) => matchesSkillIconFamily(skill, 30011),
  },
  {
    id: 'hindrance_stamina',
    label: '妨碍·耐力',
    iconId: 30051,
    matches: (skill) => matchesSkillIconFamily(skill, 30051),
  },
  {
    id: 'hindrance_acceleration',
    label: '妨碍·加速度',
    iconId: 30021,
    matches: (skill) => matchesSkillIconFamily(skill, 30021),
  },
  {
    id: 'hindrance_temptation',
    label: '妨碍·失控',
    iconId: 30041,
    matches: (skill) => matchesSkillIconFamily(skill, 30041),
  },
  {
    id: 'hindrance_vision',
    label: '妨碍·视野',
    iconId: 30071,
    matches: (skill) => matchesSkillIconFamily(skill, 30071),
  },
  {
    id: 'special',
    label: '特殊',
    iconId: 20101,
    matches: (skill) =>
      skill.icon_id >= 20000 &&
      skill.icon_id < 30000 &&
      ![20011, 20021, 20041, 20051, 20061, 20091].some((iconId) =>
        matchesSkillIconFamily(skill, iconId),
      ),
  },
];

type SkillTagFilter = {
  id: number;
  label: string;
  groupLabel?: string;
};

const GENERAL_TAG_FILTER_ID = 0;

const RUNNING_STYLE_FILTERS: SkillTagFilter[] = [
  { id: GENERAL_TAG_FILTER_ID, label: '通用', groupLabel: '跑法通用' },
  { id: 101, label: '领跑' },
  { id: 102, label: '前列' },
  { id: 103, label: '居中' },
  { id: 104, label: '后追' },
];

const DISTANCE_FILTERS: SkillTagFilter[] = [
  { id: GENERAL_TAG_FILTER_ID, label: '通用', groupLabel: '距离通用' },
  { id: 201, label: '短距离' },
  { id: 202, label: '英里' },
  { id: 203, label: '中距离' },
  { id: 204, label: '长距离' },
];

const RUNNING_STYLE_TAG_IDS = RUNNING_STYLE_FILTERS.filter(
  (filter) => filter.id !== GENERAL_TAG_FILTER_ID,
).map((filter) => filter.id);
const DISTANCE_TAG_IDS = DISTANCE_FILTERS.filter(
  (filter) => filter.id !== GENERAL_TAG_FILTER_ID,
).map((filter) => filter.id);

export function matchesSkillTagFilters(
  skill: AutoResearchSkill,
  selectedFilters: number[],
  categoryTagIds: number[],
) {
  if (!selectedFilters.length) return true;
  const isGeneral = !categoryTagIds.some((tag) => skill.tags.includes(tag));
  return selectedFilters.some((tag) =>
    tag === GENERAL_TAG_FILTER_ID ? isGeneral : skill.tags.includes(tag),
  );
}

export function skillRarityLabel(skill?: AutoResearchSkill) {
  if (!skill) return '未知';
  return skill.rarity === 2 ? '金' : '白';
}

export function skillIconPath(skill?: AutoResearchSkill) {
  if (!skill?.icon_id) return undefined;
  return `skill_icons/${skill.icon_id}.png`;
}

export type SkillTiers = { white?: string; gold?: string };

export function PrioritySkillName({ skill, tiers }: { skill: AutoResearchSkill; tiers?: SkillTiers }) {
  const gold = skill.rarity === 2;
  const related = gold ? tiers?.white : tiers?.gold;
  return (
    <>
      <span className={gold ? 'plannerSkillGoldText' : undefined}>{skill.name}</span>
      {related && (
        <span className="ml-1.5 text-caption font-normal text-slate-600">
          （<span className={gold ? undefined : 'plannerSkillGoldText'}>{related}</span>）
        </span>
      )}
    </>
  );
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase('zh-CN');
}

export function skillEffectFilterId(skill: AutoResearchSkill) {
  return EFFECT_FILTERS.find((filter) => filter.matches(skill))?.id || 'other';
}

function skillEffectLabel(skill: AutoResearchSkill) {
  return (
    EFFECT_FILTERS.find((filter) => filter.matches(skill))?.label || '其他'
  );
}

function selectedTagLabels(
  skill: AutoResearchSkill,
  filters: Array<{ id: number; label: string }>,
) {
  return filters
    .filter((filter) => skill.tags.includes(filter.id))
    .map((filter) => filter.label);
}

export function UniqueSkillOwner({
  owner,
}: {
  owner: NonNullable<AutoResearchSkill['uniqueOwner']>;
}) {
  const portrait = umaSkinIconPath(owner.cardId);
  const fallback = characterIconPath(owner.cardId);
  const iconClass = 'plannerUniqueOwnerPortrait';
  return (
    <span className="plannerUniqueOwner" title={owner.name}>
      {portrait && (
        <AssetIcon
          path={portrait}
          alt=""
          className={iconClass}
          fallback={
            fallback ? (
              <AssetIcon
                path={fallback}
                alt=""
                className={iconClass}
                fallback={false}
              />
            ) : false
          }
        />
      )}
      <span>{owner.name}</span>
    </span>
  );
}

export function SkillMetadata({ skill, showSkillPoints = false }: {
  skill: AutoResearchSkill;
  showSkillPoints?: boolean;
}) {
  const tags = [
    ...selectedTagLabels(skill, RUNNING_STYLE_FILTERS),
    ...selectedTagLabels(skill, DISTANCE_FILTERS),
  ];
  if (skill.uniqueOwner) {
    const details = [skillEffectLabel(skill), ...tags].join(' · ');
    return (
      <span className="plannerUniqueSkillMeta" title={details}>
        <UniqueSkillOwner owner={skill.uniqueOwner} />
        <span>{details}</span>
      </span>
    );
  }
  return (
    <>
      <span className={skill.rarity === 2 ? 'plannerSkillGoldText font-semibold' : ''}>
        {skillRarityLabel(skill)}
      </span>
      {isInheritedUniqueSkill(skill) && (
        <span className="font-semibold text-violet-700">继承固有</span>
      )}
      {showSkillPoints && <span>{skill.need_skill_point}pt</span>}
      <span>{skillEffectLabel(skill)}</span>
      {tags.map((label) => <span key={label}>{label}</span>)}
    </>
  );
}

type IndexedSkillEntry = {
  skill: AutoResearchSkill;
  inheritedUnique: boolean;
  effectId: string;
  normalizedName: string;
  idString: string;
};

const INITIAL_SKILL_BATCH = 96;
const SKILL_BATCH_STEP = 120;
const SKILL_SCOPES = ['全部技能', '可获得技能'] as const;

function SkillSourceBadges({ sources }: { sources: readonly SkillSource[] }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {sources.map(({ label, supportId, supportName }) => (
        <span
          key={supportId ?? label}
          title={supportId ? `${supportName} · ${label}` : undefined}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-label text-slate-700"
        >
          {supportId && (
            <AssetIcon
              path={supportIconPath(supportId)}
              alt={supportName || `支援卡 ${supportId}`}
              className="h-6 w-6 rounded object-contain"
              fallback={<span>{supportName || `支援卡 ${supportId}`}</span>}
            />
          )}
          {label}
        </span>
      ))}
    </span>
  );
}

const SkillGridItem = memo(function SkillGridItem({
  entry,
  selected,
  selectionLabel,
  blocked,
  showSkillPoints,
  showDescription,
  tiers,
  sources,
  onSelect,
}: {
  entry: IndexedSkillEntry;
  selected: boolean;
  selectionLabel?: string;
  blocked: boolean;
  showSkillPoints: boolean;
  showDescription: boolean;
  tiers?: SkillTiers;
  sources?: readonly SkillSource[];
  onSelect: (skill: AutoResearchSkill) => void;
}) {
  const { skill } = entry;
  const handleClick = useCallback(() => {
    onSelect(skill);
  }, [onSelect, skill]);

  return (
    <PlannerSkillCard
      disabled={blocked}
      selected={selected}
      selectionLabel={selectionLabel}
      iconPath={skillIconPath(skill)}
      name={tiers ? <PrioritySkillName skill={skill} tiers={tiers} /> : skill.name}
      description={showDescription ? skill.description || '暂无技能说明' : undefined}
      rarity={skill.rarity}
      meta={<SkillMetadata skill={skill} showSkillPoints={showSkillPoints} />}
      sources={sources && <SkillSourceBadges sources={sources} />}
      onClick={handleClick}
    />
  );
});

export default function SkillSelector({
  open,
  title,
  description,
  skills,
  obtainableGroups,
  tiersByGroup,
  selectedNames,
  blockedNames = [],
  occupiedSkillGroups,
  showKindFilter = true,
  showRarityFilter = true,
  showSkillPoints = true,
  elevated = false,
  onToggle,
  onAddGroup,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  skills: AutoResearchSkill[];
  obtainableGroups?: SkillSourcesByGroup;
  tiersByGroup?: ReadonlyMap<number, SkillTiers>;
  selectedNames: string[];
  blockedNames?: string[];
  occupiedSkillGroups?: ReadonlyMap<number, number>;
  showKindFilter?: boolean;
  showRarityFilter?: boolean;
  showSkillPoints?: boolean;
  elevated?: boolean;
  onToggle: (skill: AutoResearchSkill) => void;
  onAddGroup?: (skills: AutoResearchSkill[], label: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<(typeof SKILL_SCOPES)[number]>('全部技能');
  const scopeId = useId();
  const deferredSearch = useDeferredValue(search);
  const [skillKind, setSkillKind] = useState<'all' | 'unique' | 'normal'>(
    'all',
  );
  const [rarity, setRarity] = useState<'all' | 'white' | 'gold'>('all');
  const [effectFilters, setEffectFilters] = useState<string[]>([]);
  const [runningStyleFilters, setRunningStyleFilters] = useState<number[]>([]);
  const [distanceFilters, setDistanceFilters] = useState<number[]>([]);
  const [visibleCount, setVisibleCount] = useState(INITIAL_SKILL_BATCH);
  const onToggleRef = useRef(onToggle);
  onToggleRef.current = onToggle;
  const handleSelectSkill = useCallback((skill: AutoResearchSkill) => {
    onToggleRef.current(skill);
  }, []);

  const indexedSkills = useMemo<IndexedSkillEntry[]>(() => {
    if (!open) return [];
    return skills.map((skill) => ({
      skill,
      inheritedUnique: isInheritedUniqueSkill(skill),
      effectId: skillEffectFilterId(skill),
      normalizedName: normalizeSearch(
        skill.uniqueOwner ? `${skill.name} ${skill.uniqueOwner.name}` : skill.name,
      ),
      idString: String(skill.id),
    }));
  }, [open, skills]);

  const selectedSet = useMemo(() => new Set(selectedNames), [selectedNames]);
  const blockedSet = useMemo(() => new Set(blockedNames), [blockedNames]);
  const effectFilterSet = useMemo(
    () => new Set(effectFilters),
    [effectFilters],
  );

  const filteredEntries = useMemo(() => {
    if (!open) return [];
    const keyword = normalizeSearch(deferredSearch);
    return indexedSkills.filter((entry) => {
      const { skill } = entry;
      if (
        obtainableGroups &&
        scope === '可获得技能' &&
        !obtainableGroups.get(skill.group_id)?.[skill.rarity === 2 ? 'gold' : 'white'].length
      ) {
        return false;
      }
      if (skillKind === 'unique' && !entry.inheritedUnique) return false;
      if (skillKind === 'normal' && entry.inheritedUnique) return false;
      if (rarity === 'white' && skill.rarity !== 1) return false;
      if (rarity === 'gold' && skill.rarity !== 2) return false;
      if (effectFilterSet.size && !effectFilterSet.has(entry.effectId)) {
        return false;
      }
      if (
        !matchesSkillTagFilters(
          skill,
          runningStyleFilters,
          RUNNING_STYLE_TAG_IDS,
        )
      ) {
        return false;
      }
      if (!matchesSkillTagFilters(skill, distanceFilters, DISTANCE_TAG_IDS)) {
        return false;
      }
      if (!keyword) return true;
      return (
        entry.normalizedName.includes(keyword) ||
        entry.idString.includes(keyword)
      );
    });
  }, [
    deferredSearch,
    distanceFilters,
    effectFilterSet,
    indexedSkills,
    obtainableGroups,
    scope,
    open,
    rarity,
    runningStyleFilters,
    skillKind,
  ]);

  useEffect(() => {
    if (open) setVisibleCount(INITIAL_SKILL_BATCH);
  }, [
    deferredSearch,
    distanceFilters,
    effectFilters,
    open,
    scope,
    obtainableGroups,
    rarity,
    runningStyleFilters,
    skillKind,
  ]);

  const hasMore = visibleCount < filteredEntries.length;

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount],
  );
  const loadMoreRef = useScrollLoadMore({
    enabled: Boolean(open && hasMore),
    onLoadMore: () =>
      setVisibleCount((count) =>
        Math.min(filteredEntries.length, count + SKILL_BATCH_STEP),
      ),
    itemCount: visibleEntries.length,
    resetKey: `${open}:${scope}:${filteredEntries.length}:${skillKind}:${rarity}:${deferredSearch}`,
  });

  const unselectedFilteredSkills = useMemo(
    () =>
      open
        ? filteredEntries
            .map((entry) => entry.skill)
            .filter((skill) => !selectedSet.has(skill.name))
        : [],
    [filteredEntries, open, selectedSet],
  );

  const groupLabel = useMemo(() => {
    const labels: string[] = [];
    if (skillKind === 'unique') labels.push('固有');
    if (skillKind === 'normal') labels.push('普通');
    if (rarity === 'white') labels.push('白');
    if (rarity === 'gold') labels.push('金');
    labels.push(
      ...EFFECT_FILTERS.filter((filter) =>
        effectFilters.includes(filter.id),
      ).map((filter) => filter.label),
    );
    labels.push(
      ...RUNNING_STYLE_FILTERS.filter((filter) =>
        runningStyleFilters.includes(filter.id),
      ).map((filter) => filter.groupLabel || filter.label),
    );
    labels.push(
      ...DISTANCE_FILTERS.filter((filter) =>
        distanceFilters.includes(filter.id),
      ).map((filter) => filter.groupLabel || filter.label),
    );
    if (search.trim()) labels.push(`“${search.trim()}”`);
    if (labels.length) return labels.join(' · ');
    return obtainableGroups ? scope : '全部技能';
  }, [
    distanceFilters,
    effectFilters,
    rarity,
    runningStyleFilters,
    search,
    scope,
    obtainableGroups,
    skillKind,
  ]);

  const toggleFilter = <T extends string | number>(
    value: T,
    setter: Dispatch<SetStateAction<T[]>>,
  ) => {
    setter((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  };

  if (!open) return null;

  const hasActiveFilters = effectFilters.length > 0 || runningStyleFilters.length > 0 ||
    distanceFilters.length > 0 || skillKind !== 'all' || rarity !== 'all';
  const clearFilters = () => {
    setSkillKind('all');
    setRarity('all');
    setEffectFilters([]);
    setRunningStyleFilters([]);
    setDistanceFilters([]);
  };

  const searchLabel = skills.some((skill) => skill.uniqueOwner)
    ? '搜索技能或马娘名称'
    : '搜索技能名称';
  return (
    <SuccessionPickerDialog
      ariaLabel={title}
      title={title}
      description={description}
      onClose={onClose}
      hideHeader
      overlayClassName={elevated ? 'plannerElevatedOverlay' : undefined}
      dialogClassName="plannerSkillDialog"
      searchValue={search}
      searchPlaceholder={searchLabel}
      searchAriaLabel={searchLabel}
      onSearchChange={setSearch}
      footer={
        <>
          <span className="tabular-nums">
            已选 {selectedNames.length} · 共 {filteredEntries.length} 项
          </span>
          <div className="plannerSkillFooterActions">
            {onAddGroup ? (
              <PlannerButton
                variant="secondary"
                disabled={!unselectedFilteredSkills.length}
                onClick={() => {
                  onAddGroup(unselectedFilteredSkills, groupLabel);
                  onClose();
                }}
              >
                <Layers3 size={15} />
                作为技能组加入（{unselectedFilteredSkills.length}）
              </PlannerButton>
            ) : null}
            <PlannerButton variant="primary" onClick={onClose}>
              完成
            </PlannerButton>
          </div>
        </>
      }
    >
      {obtainableGroups && (
        <div role="tablist" aria-label="技能范围" className="flex gap-2 px-4 py-2">
          {SKILL_SCOPES.map((label, index) => (
            <PlannerButton
              key={label}
              role="tab"
              id={`${scopeId}-${label}`}
              aria-controls={scopeId}
              aria-selected={scope === label}
              tabIndex={scope === label ? 0 : -1}
              variant="filter"
              active={scope === label}
              onClick={() => setScope(label)}
              onKeyDown={(event) => {
                const destinations: Record<string, number> = {
                  ArrowLeft: 1 - index,
                  ArrowRight: 1 - index,
                  Home: 0,
                  End: 1,
                };
                const next = SKILL_SCOPES[destinations[event.key]];
                if (!next) return;
                event.preventDefault();
                setScope(next);
                document.getElementById(`${scopeId}-${next}`)?.focus();
              }}
            >
              {label}
            </PlannerButton>
          ))}
        </div>
      )}
      <SuccessionPickerFilterSheet
        title="筛选技能"
        summary={groupLabel}
        clearLabel="清除筛选"
        onClear={hasActiveFilters ? clearFilters : undefined}
      >
        <div className="plannerSkillFilters">
          <div className="space-y-2.5">
          {showKindFilter && (
            <div className="plannerSkillFilterRow flex flex-wrap items-center gap-2">
              <span className="w-10 flex-none text-xs font-medium text-slate-500">
                类型
              </span>
              {[
                ['all', '全部'],
                ['unique', '固有'],
                ['normal', '普通'],
              ].map(([value, label]) => (
                <PlannerButton
                  key={value}
                  variant="filter"
                  size="small"
                  active={skillKind === value}
                  onClick={() => setSkillKind(value as typeof skillKind)}
                >
                  {label}
                </PlannerButton>
              ))}
            </div>
          )}
          {showRarityFilter ? (
            <div className="plannerSkillFilterRow flex flex-wrap items-center gap-2">
              <span className="w-10 flex-none text-xs font-medium text-slate-500">
                稀有度
              </span>
              {[
                ['all', '全部'],
                ['white', '白'],
                ['gold', '金'],
              ].map(([value, label]) => (
                <PlannerButton
                  key={value}
                  variant="filter"
                  size="small"
                  active={rarity === value}
                  onClick={() => setRarity(value as typeof rarity)}
                >
                  {label}
                </PlannerButton>
              ))}
            </div>
          ) : null}
          <div className="plannerSkillFilterRow flex flex-wrap items-center gap-2">
            <span className="w-10 flex-none text-xs font-medium text-slate-500">
              效果
            </span>
            {EFFECT_FILTERS.map((filter) => {
              const active = effectFilters.includes(filter.id);
              return (
                <PlannerButton
                  key={filter.id}
                  variant="filter"
                  size="small"
                  active={active}
                  aria-pressed={active}
                  onClick={() => toggleFilter(filter.id, setEffectFilters)}
                >
                  <span className="h-5 w-5 overflow-hidden rounded-full bg-slate-100">
                    <AssetIcon
                      path={`skill_icons/${filter.iconId}.png`}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </span>
                  {filter.label}
                </PlannerButton>
              );
            })}
          </div>
          <div className="plannerSkillFilterRow flex flex-wrap items-center gap-2">
            <span className="w-10 flex-none text-xs font-medium text-slate-500">
              跑法
            </span>
            {RUNNING_STYLE_FILTERS.map((filter) => {
              const active = runningStyleFilters.includes(filter.id);
              return (
                <PlannerButton
                  key={filter.id}
                  variant="filter"
                  size="small"
                  active={active}
                  aria-pressed={active}
                  onClick={() =>
                    toggleFilter(filter.id, setRunningStyleFilters)
                  }
                >
                  {filter.label}
                </PlannerButton>
              );
            })}
          </div>
          <div className="plannerSkillFilterRow flex flex-wrap items-center gap-2">
            <span className="w-10 flex-none text-xs font-medium text-slate-500">
              距离
            </span>
            {DISTANCE_FILTERS.map((filter) => {
              const active = distanceFilters.includes(filter.id);
              return (
                <PlannerButton
                  key={filter.id}
                  variant="filter"
                  size="small"
                  active={active}
                  aria-pressed={active}
                  onClick={() => toggleFilter(filter.id, setDistanceFilters)}
                >
                  {filter.label}
                </PlannerButton>
              );
            })}
          </div>
          </div>
        </div>
      </SuccessionPickerFilterSheet>

      <div
        key={scope}
        className="plannerSkillGridBody"
        role={obtainableGroups ? 'tabpanel' : undefined}
        id={obtainableGroups ? scopeId : undefined}
        aria-labelledby={obtainableGroups ? `${scopeId}-${scope}` : undefined}
      >
        <div className={`plannerSkillGrid${obtainableGroups ? ' careerSkillGrid' : ''}`}>
          {visibleEntries.map((entry) => {
            const selected = selectedSet.has(entry.skill.name);
            const occupiedRank = occupiedSkillGroups?.get(entry.skill.group_id);
            const blocked = Boolean(occupiedRank) || (blockedSet.has(entry.skill.name) && !selected);
            const tiers = tiersByGroup?.get(entry.skill.group_id);
            const isGold = entry.skill.rarity === 2;
            const counterpart = isGold ? tiers?.white : tiers?.gold;
            const relatedSelectionLabel = !selected && counterpart && selectedSet.has(counterpart)
              ? `已选择（${isGold ? '下位' : '上位'}）`
              : undefined;
            return (
              <SkillGridItem
                key={entry.skill.id}
                entry={entry}
                selected={selected}
                selectionLabel={occupiedRank ? `已被第 ${occupiedRank} 组选中` : relatedSelectionLabel}
                blocked={blocked}
                showSkillPoints={showSkillPoints}
                showDescription={Boolean(obtainableGroups)}
                tiers={tiers}
                sources={scope === '可获得技能'
                  ? obtainableGroups?.get(entry.skill.group_id)?.[entry.skill.rarity === 2 ? 'gold' : 'white']
                  : undefined}
                onSelect={handleSelectSkill}
              />
            );
          })}
        </div>
        {hasMore ? (
          <div ref={loadMoreRef} className="h-4" aria-hidden="true" />
        ) : null}
        {!filteredEntries.length ? (
          <div className="py-16 text-center text-sm text-slate-400">
            没有找到符合条件的技能
          </div>
        ) : null}
      </div>
    </SuccessionPickerDialog>
  );
}
