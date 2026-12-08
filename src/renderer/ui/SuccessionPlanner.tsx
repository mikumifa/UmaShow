/* eslint-disable */
import {
  type DragEvent as ReactDragEvent,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Globe,
  GripVertical,
  Lock,
  LogIn,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';

import successionData from 'renderer/data/succession_data.json';
import { detailedCommonG1Count } from 'renderer/utils/saddleCompatibility';
import successionSkillMetaData from 'renderer/data/succession_skill_meta.json';
import BilibiliLoginModal from 'renderer/components/autoResearch/BilibiliLoginModal';
import ParentFactorFilters from 'renderer/components/autoResearch/ParentFactorFilters';
import ScanQueueDialog from 'renderer/components/autoResearch/ScanQueueDialog';
import useScrollLoadMore from 'renderer/components/autoResearch/useScrollLoadMore';
import type { Dashboard } from 'renderer/components/autoResearch/types';
import SkillSelector, {
  type AutoResearchSkill,
} from 'renderer/components/autoResearch/SkillSelector';
import {
  type AdaptedBilibiliParent,
  adaptBilibiliRecordToDashboardParent,
  APTITUDE_KEY_TO_GROUP_ID,
  type AptitudeFactorKey,
  BILIBILI_MAX_FACTOR_FILTERS_PER_COLOR,
  type BilibiliUmaAuthInfo,
  BLUE_GROUP_ID_TO_KEY,
  buildBilibiliSearchForPosition,
  ensureBilibiliHeroCardIcons,
  type ExtraBlueFactorFilter,
  type ExtraRedFactorFilter,
  getBilibiliUmaBridge,
  GROUP_ID_TO_APTITUDE_KEY,
} from 'renderer/utils/bilibiliUmaLibrary';
import {
  type FactorColorBaseRequirement,
  matchesParentFactorFilters,
  type ParentFactorFilter,
  type ParentFactorFilterConstraints,
} from 'renderer/utils/parentFactorFilters';
import {
  ANDROID_BACK_PRIORITY,
  useAndroidBack,
} from 'renderer/utils/androidBack';
import { useFavoriteParents } from 'renderer/utils/favoriteParents';
import { useSuccessionScanQueue } from 'renderer/utils/successionScanQueue';
import {
  shouldAutoFocusSearchInput,
  SuccessionFactorDetailModal,
  type SuccessionFactorDetailFactor,
  SuccessionPickerDialog,
  SuccessionPickerTrigger,
} from 'renderer/components/succession/SuccessionPicker';
import {
  PlannerButton,
  type PlannerFactor,
  PlannerFactorBadge,
  PlannerFactorList,
  PlannerLineageCard,
  PlannerPortrait,
  PlannerSelectionCard,
} from 'renderer/components/succession/PlannerComponents';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import AppMenuPortal from 'renderer/components/AppMenuPortal';
import {
  characterIconPath,
  horseIconPath,
  umaSkinIconPath,
} from 'renderer/components/autoResearch/SelectionCards';
import { loadUMDB, UMDB } from 'renderer/utils/umdb';

import './SuccessionPlanner.css';

type AptitudeKey =
  | 'turf'
  | 'dirt'
  | 'short'
  | 'mile'
  | 'middle'
  | 'long'
  | 'nige'
  | 'senko'
  | 'sashi'
  | 'oikomi';
export type FactorKey = AptitudeKey;
export type InheritanceTargets = Partial<Record<FactorKey, number>>;
type AptitudeMinimums = Record<AptitudeKey, number>;
type RouteMinimums = Record<BranchKey, AptitudeMinimums>;
type SlotRouteSetting = {
  routeId: string;
  minimums: AptitudeMinimums;
};
type SlotRouteOverrides = Partial<Record<LineageSlot, SlotRouteSetting>>;
type BranchKey = 'paternal' | 'maternal';
type LineageSlot =
  | 'father'
  | 'mother'
  | 'paternalA'
  | 'paternalB'
  | 'maternalA'
  | 'maternalB';

export type SuccessionUma = {
  id: number;
  name: string;
  icon?: string | null;
  aptitudes: Record<AptitudeKey, number>;
  relationTypes: number[];
};

type SuccessionData = {
  relationPoints: Record<string, number>;
  umas: SuccessionUma[];
};

type Route = {
  id: string;
  name: string;
  shortName: string;
  g1Count: number;
  winSaddleIds: number[];
  aptitudes: FactorKey[];
};

type PositionCompatibilityScore = {
  base: number;
  g1Count: number;
  g1Source?: 'detailed' | 'route';
  total: number;
  ownTotal?: number;
  inheritedTotal?: number;
  coParentLabel?: string;
  coParentName?: string;
  coParentBase?: number;
  coParentG1Count?: number;
  coParentG1Source?: 'detailed' | 'route';
  coParentTotal?: number;
  relationNames?: string[];
  ancestorDetails?: Array<{
    label: string;
    umaName?: string;
    base: number;
    g1Count: number;
    g1Source?: 'detailed' | 'route';
    total: number;
  }>;
};

type PositionFactorRequirement = {
  type: FactorKey;
  base: number;
  target: number;
  stars: number | null;
};

type FactorAssignment = {
  type: FactorKey;
  stars: 1 | 2 | 3;
  free?: boolean;
  unconstrained?: boolean;
};
type TrainedLineageMember = {
  umaId: number;
  cardId?: number;
  rarity?: number;
  raceClothId?: number;
  factor: Pick<FactorAssignment, 'type' | 'stars'>;
  routeId: string;
  winSaddleIds?: number[];
};
type TrainedUmaSetting = {
  self: TrainedLineageMember;
  parents: [TrainedLineageMember, TrainedLineageMember];
  source?: 'own' | 'rental';
  selectionId?: string;
  viewerId?: number;
  ownerName?: string;
};
type TrainedUmaSettings = Partial<Record<LineageSlot, TrainedUmaSetting>>;
type FixedDressSlots = Partial<Record<LineageSlot, number>>;
type CapturedReuseMode = 'off' | 'parents';
type PendingCapturedParentSetting = {
  umaId: number;
  factor?: Pick<FactorAssignment, 'type' | 'stars'>;
};
type PendingCapturedParents = Partial<
  Record<BranchKey, PendingCapturedParentSetting>
>;
type BlueFactorKey = 'speed' | 'stamina' | 'power' | 'guts' | 'wisdom';
type CapturedBlueFactorMinimums = Record<BlueFactorKey, number>;
type CapturedFactor = {
  id: number;
  type: FactorKey;
  stars: 1 | 2 | 3;
};
type CapturedBlueFactor = {
  id: number;
  type: BlueFactorKey;
  name: string;
  stars: 1 | 2 | 3;
};
type CapturedInheritanceFactor = {
  id: number;
  groupId: number;
  stars: 1 | 2 | 3;
};
type SuccessionFactorMeta = {
  id: number;
  groupId: number;
  stars: 1 | 2 | 3;
  factorType: 3 | 4 | 5 | 6;
  name: string;
  skillGroupIds: number[];
  skillTargets?: Array<{
    groupId: number;
    name: string;
    iconId: number;
    level?: number;
  }>;
};
type CapturedFactorTargetKind = 'skill' | 'race' | 'unique';
type CapturedFactorTarget = {
  kind: CapturedFactorTargetKind;
  groupId: number;
};
type CapturedLineageMember = {
  trainedCharaId: number;
  cardId: number;
  rarity: number;
  raceClothId: number;
  umaId: number;
  name: string;
  factor: CapturedFactor;
  blueFactor: CapturedBlueFactor | null;
  uniqueFactorStars: number;
  whiteFactorCount: number;
  inheritanceFactors: CapturedInheritanceFactor[];
  winSaddleIds: number[];
};
type CapturedTrainedUma = CapturedLineageMember & {
  selectionId: string;
  source: 'own' | 'rental';
  viewerId: number;
  ownerName: string;
  rankScore: number;
  parents: [CapturedLineageMember, CapturedLineageMember];
  lineageFactors: CapturedFactor[];
};
type CapturedCompatibilityPreview = {
  label: string;
  base: number;
  g1Count: number;
  total: number;
  detailed: boolean;
  g1Details?: Array<{
    label: string;
    count: number;
    detailed: boolean;
  }>;
};

type CapturedMatchScore = {
  probability: number;
  compatibility: number;
  g1Count: number;
};

type RankedCapturedMatch = {
  candidate: CapturedTrainedUma;
  score: CapturedMatchScore;
};
type SuccessionIndexSnapshot = {
  receivedAt: string;
  viewerId?: number;
  data: Record<string, any>;
};

type StoredSuccessionPlayer = {
  viewerId: string;
  name: string;
  fetchedAt: string;
  userInfo: Record<string, any>;
  practicePartner: Record<string, any>;
};

type SuccessionScanAccount = {
  id: string;
  uid: string;
  label: string;
  source: string;
  accessKeyPreview: string;
  updatedAt: string;
};

type SuccessionScanProgress = {
  stage: 'login' | 'load' | 'scan';
  detail: string;
  viewerId?: string;
  current?: number;
  total?: number;
};

type TargetFactorPlan = {
  assignments: Record<LineageSlot, FactorAssignment>;
};

type TargetFactorPlanEnumerator = {
  total: number;
  getRange: (offset: number, limit: number) => TargetFactorPlan[];
};

export type PositionMinimumRequirement = {
  self?: {
    type: FactorKey;
    minStars: 1 | 2 | 3;
  };
  parents: FactorDemand;
  combined: FactorDemand;
};

type CompleteDesignPosition = {
  code: string;
  generation: 1 | 2 | 3 | 4;
  uma?: SuccessionUma;
  cardId?: number;
  rarity?: number;
  raceClothId?: number;
  factor: FactorAssignment;
  compatibility?: number;
  compatibilityTitle?: string;
  minimumDemand?: FactorDemand;
  cumulativeDemand?: FactorDemand;
  minimumRequirement?: PositionMinimumRequirement;
  requiredParentUmaIds?: number[];
  trainedFill?: {
    source?: 'own' | 'rental';
    selectionId?: string;
    ownerName?: string;
    selfFactor: { type: FactorKey; stars: 1 | 2 | 3 };
    parents?: [
      {
        code: string;
        name: string;
        factor: { type: FactorKey; stars: 1 | 2 | 3 };
      },
      {
        code: string;
        name: string;
        factor: { type: FactorKey; stars: 1 | 2 | 3 };
      },
    ];
  };
  fixed: boolean;
  requiresUma: boolean;
  winSaddleIds?: number[];
  capturedSelectionId?: string;
  capturedSource?: 'own' | 'rental';
  capturedOwnerName?: string;
  capturedViewerId?: number;
  pendingTraining?: boolean;
  capturedInheritanceFactors?: CapturedInheritanceFactor[];
  capturedFactorSummary?: {
    blueFactor: CapturedBlueFactor | null;
    aptitudeFactor: CapturedFactor;
    uniqueFactorStars: number;
    scenarioFactors: Array<{
      id: number;
      name: string;
      stars: 1 | 2 | 3;
    }>;
    selectedSkillFactors: Array<{
      groupId: number;
      name: string;
      count: number;
    }>;
    whiteFactorCount: number;
  };
  inRaceFactorJump?: {
    type: FactorKey;
    fromRank: number;
    toRank: number;
  };
  alternatives?: CompleteDesignPosition[];
  alternativeCount?: number;
};

type CompleteFactorDesign = {
  positions: CompleteDesignPosition[];
  cumulativeRequirements: Array<{
    code: string;
    demand: FactorDemand;
  }>;
  issues: string[];
};

type OptimalCompleteDesignResult = {
  results: Array<{
    probability: number;
    plan: TargetFactorPlan;
    design: CompleteFactorDesign;
  }>;
  truncated: boolean;
  bestMatchCount: number;
};

type CompletedCalculation = {
  inputKey: string;
  result: OptimalCompleteDesignResult | null;
};

type BranchFactorStrategy = {
  positions: CompleteDesignPosition[];
  cumulativeRequirements: CompleteFactorDesign['cumulativeRequirements'];
  parentDemand?: FactorDemand;
  greatFactorRequirements: {
    parent: FactorDemand;
    grandparents: [FactorDemand, FactorDemand];
  };
  capturedSelectionIds?: string[];
  capturedSources?: Array<'own' | 'rental'>;
  capturedBlueFactorTotals?: CapturedBlueFactorMinimums;
};

type CapturedReuseBranchIdentity = {
  parentId: number;
  parentSource: 'own' | 'rental' | 'planned';
  selectionIds: string[];
  sources: Array<'own' | 'rental'>;
  umaIds: number[];
};

export function capturedReuseCombinationValid(
  first: CapturedReuseBranchIdentity,
  second: CapturedReuseBranchIdentity,
) {
  if (!first.parentId || first.parentId === second.parentId) return false;
  if (first.parentSource !== 'planned' && second.parentSource !== 'planned') {
    const selectionIds = [...first.selectionIds, ...second.selectionIds];
    if (new Set(selectionIds).size !== selectionIds.length) return false;
  }
  if (new Set(first.umaIds).size !== first.umaIds.length) return false;
  if (new Set(second.umaIds).size !== second.umaIds.length) return false;
  return !(first.parentSource === 'rental' && second.parentSource === 'rental');
}

export function capturedReusePairPolicy(
  paternalSource: 'own' | 'rental',
  branchesInterchangeable: boolean,
) {
  return {
    includePaternal: !branchesInterchangeable || paternalSource === 'own',
    includeMaternalRentals: paternalSource === 'own',
    canonicalizeOwnPair: branchesInterchangeable,
  };
}

export function pendingCapturedParentPairValid(
  first: Pick<CapturedTrainedUma, 'selectionId' | 'umaId' | 'source'>,
  second: Pick<CapturedTrainedUma, 'selectionId' | 'umaId' | 'source'>,
  plannedUmaId: number,
) {
  if (!plannedUmaId) return false;
  if (first.selectionId === second.selectionId) return false;
  if (first.umaId === second.umaId) return false;
  if (first.umaId === plannedUmaId || second.umaId === plannedUmaId) {
    return false;
  }
  return !(first.source === 'rental' && second.source === 'rental');
}

export function pendingCapturedParentPairOrientations<
  T extends { selectionId: string },
>(first: T, second: T, slotsEquivalent: boolean): Array<[T, T]> {
  if (!slotsEquivalent)
    return [
      [first, second],
      [second, first],
    ];
  return first.selectionId.localeCompare(second.selectionId) <= 0
    ? [[first, second]]
    : [[second, first]];
}

type PendingBranchGreedyPriority = {
  combinedProbability: number;
  skillProbabilities: number[];
  blueMinimumProgress: number;
  compatibility: number;
  orderKey: string;
};

type PendingBranchCandidate = {
  factor: Pick<FactorAssignment, 'type' | 'stars'>;
  left: CapturedTrainedUma;
  right: CapturedTrainedUma;
  blueFactorTotals: CapturedBlueFactorMinimums;
};

type ScoredPendingBranchCandidate = {
  value: PendingBranchCandidate;
  priority: PendingBranchGreedyPriority;
};

export function comparePendingBranchGreedyPriority(
  left: PendingBranchGreedyPriority,
  right: PendingBranchGreedyPriority,
) {
  const probabilityComparison = compareCombinedProbabilityPriority(
    left.combinedProbability,
    left.skillProbabilities,
    right.combinedProbability,
    right.skillProbabilities,
  );
  if (probabilityComparison) return probabilityComparison;
  if (left.blueMinimumProgress !== right.blueMinimumProgress) {
    return left.blueMinimumProgress > right.blueMinimumProgress ? 1 : -1;
  }
  if (left.compatibility !== right.compatibility) {
    return left.compatibility > right.compatibility ? 1 : -1;
  }
  return right.orderKey.localeCompare(left.orderKey);
}

export function selectGreedyPendingBranchCandidate<T>(
  candidates: Iterable<{ value: T; priority: PendingBranchGreedyPriority }>,
) {
  let best: { value: T; priority: PendingBranchGreedyPriority } | undefined;
  for (const candidate of candidates) {
    if (
      !best ||
      comparePendingBranchGreedyPriority(candidate.priority, best.priority) > 0
    ) {
      best = candidate;
    }
  }
  return best?.value;
}

export function capturedTraversalCandidates<
  T extends { source: 'own' | 'rental' },
>(candidates: T[], disableRental: boolean) {
  return disableRental
    ? candidates.filter((candidate) => candidate.source === 'own')
    : candidates;
}

export function capturedMemberMatchesSlotConstraint(
  member: Pick<CapturedLineageMember, 'umaId' | 'cardId'>,
  constraint: {
    targetId: number;
    fixedUmaId?: number;
    trainedUmaId?: number;
    fixedDressCardId?: number;
    excluded?: boolean;
    allowTarget?: boolean;
  },
) {
  if (!constraint.allowTarget && member.umaId === constraint.targetId) {
    return false;
  }
  const fixed = Boolean(constraint.fixedUmaId || constraint.trainedUmaId);
  if (constraint.excluded && !fixed) return false;
  if (constraint.fixedUmaId && constraint.fixedUmaId !== member.umaId) {
    return false;
  }
  if (constraint.trainedUmaId && constraint.trainedUmaId !== member.umaId) {
    return false;
  }
  if (
    constraint.fixedDressCardId &&
    constraint.fixedDressCardId !== member.cardId
  ) {
    return false;
  }
  return true;
}

export function capturedBlueFactorTotals(
  members: Array<Pick<CapturedLineageMember, 'blueFactor'>>,
): CapturedBlueFactorMinimums {
  const totals = { ...INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS };
  members.forEach((member) => {
    if (!member.blueFactor) return;
    totals[member.blueFactor.type] += member.blueFactor.stars;
  });
  return totals;
}

export function capturedBlueFactorMinimumsSatisfied(
  minimums: CapturedBlueFactorMinimums,
  branches: CapturedBlueFactorMinimums[],
) {
  return BLUE_FACTOR_KEYS.every(
    (type) =>
      branches.reduce((total, branch) => total + branch[type], 0) >=
      minimums[type],
  );
}

export function capturedBlueFactorMinimumSlotCount(
  minimums: CapturedBlueFactorMinimums,
) {
  return BLUE_FACTOR_KEYS.reduce(
    (total, type) => total + factorSlotsForStars(minimums[type]),
    0,
  );
}

const data = successionData as SuccessionData;
const RELATION_TYPE_SETS = new Map<number, Set<number>>(
  data.umas.map((uma) => [uma.id, new Set(uma.relationTypes)]),
);
const RELATION_TYPE_ARRAYS = new Map<number, number[]>(
  data.umas.map((uma) => [uma.id, uma.relationTypes]),
);
const RELATION_POINTS_MAP = new Map<number, number>(
  Object.entries(data.relationPoints).map(([key, value]) => [
    Number(key),
    value,
  ]),
);
const RELATION_SCORE_CACHE = new Map<string, number>();
const ROUTE_COMMON_G1_CACHE = new WeakMap<Route, WeakMap<Route, number>>();

function cachedRelationScore(...ids: number[]): number {
  const len = ids.length;
  if (!len) return 0;
  if (len === 2) {
    let a = ids[0];
    let b = ids[1];
    if (!a || !b || a === b) return 0;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    const key = `${a}:${b}`;
    const cached = RELATION_SCORE_CACHE.get(key);
    if (cached !== undefined) return cached;
    const arrA = RELATION_TYPE_ARRAYS.get(a);
    const setB = RELATION_TYPE_SETS.get(b);
    let total = 0;
    if (arrA && setB && arrA.length && setB.size) {
      for (let i = 0; i < arrA.length; i += 1) {
        const type = arrA[i];
        if (setB.has(type)) total += RELATION_POINTS_MAP.get(type) || 0;
      }
    }
    if (RELATION_SCORE_CACHE.size > 100000) RELATION_SCORE_CACHE.clear();
    RELATION_SCORE_CACHE.set(key, total);
    return total;
  }
  if (len === 3) {
    let a = ids[0];
    let b = ids[1];
    let c = ids[2];
    if (!a || !b || !c || a === b || a === c || b === c) return 0;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (b > c) {
      const tmp = b;
      b = c;
      c = tmp;
    }
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    const key = `${a}:${b}:${c}`;
    const cached = RELATION_SCORE_CACHE.get(key);
    if (cached !== undefined) return cached;
    const arrA = RELATION_TYPE_ARRAYS.get(a);
    const setB = RELATION_TYPE_SETS.get(b);
    const setC = RELATION_TYPE_SETS.get(c);
    let total = 0;
    if (arrA && setB && setC && arrA.length && setB.size && setC.size) {
      for (let i = 0; i < arrA.length; i += 1) {
        const type = arrA[i];
        if (setB.has(type) && setC.has(type)) {
          total += RELATION_POINTS_MAP.get(type) || 0;
        }
      }
    }
    if (RELATION_SCORE_CACHE.size > 100000) RELATION_SCORE_CACHE.clear();
    RELATION_SCORE_CACHE.set(key, total);
    return total;
  }
  if (ids.some((value) => !value) || new Set(ids).size !== len) return 0;
  const sorted = [...ids].sort((left, right) => left - right);
  const key = sorted.join(':');
  const cached = RELATION_SCORE_CACHE.get(key);
  if (cached !== undefined) return cached;
  const firstArr = RELATION_TYPE_ARRAYS.get(sorted[0]);
  if (!firstArr?.length) return 0;
  const restSets = sorted.slice(1).map((id) => RELATION_TYPE_SETS.get(id));
  if (restSets.some((set) => !set?.size)) return 0;
  let total = 0;
  for (let i = 0; i < firstArr.length; i += 1) {
    const type = firstArr[i];
    if (restSets.every((set) => set!.has(type))) {
      total += RELATION_POINTS_MAP.get(type) || 0;
    }
  }
  if (RELATION_SCORE_CACHE.size > 100000) RELATION_SCORE_CACHE.clear();
  RELATION_SCORE_CACHE.set(key, total);
  return total;
}
const successionSkillMeta = successionSkillMetaData as Record<
  number,
  { groupId: number; name: string; iconId: number; level?: number }
>;
const EMPTY_TARGET_FACTOR_PLAN_ENUMERATOR: TargetFactorPlanEnumerator = {
  total: 0,
  getRange: () => [],
};
const MIN_DISPLAYED_PROBABILITY = 0.00005;
const APTITUDE_LABELS: Record<AptitudeKey, string> = {
  turf: '草地',
  dirt: '泥地',
  short: '短距离',
  mile: '英里',
  middle: '中距离',
  long: '长距离',
  nige: '领跑',
  senko: '前列',
  sashi: '居中',
  oikomi: '后追',
};
const APTITUDE_SHORT_LABELS: Record<AptitudeKey, string> = {
  turf: '草',
  dirt: '泥',
  short: '短',
  mile: '英',
  middle: '中',
  long: '长',
  nige: '领',
  senko: '前',
  sashi: '居',
  oikomi: '后',
};
const FACTOR_ICON_PATHS: Record<AptitudeKey, string> = {
  turf: 'succession/aptitude/turf.png',
  dirt: 'succession/aptitude/dirt.png',
  short: 'succession/aptitude/short.png',
  mile: 'succession/aptitude/mile.png',
  middle: 'succession/aptitude/middle.png',
  long: 'succession/aptitude/long.png',
  nige: 'succession/aptitude/front.png',
  senko: 'succession/aptitude/pace.png',
  sashi: 'succession/aptitude/late.png',
  oikomi: 'succession/aptitude/end.png',
};
const RANK_ICON_PATHS: Record<string, string> = {
  S: 'succession/rank/s.png',
  A: 'succession/rank/a.png',
  B: 'succession/rank/b.png',
  C: 'succession/rank/c.png',
  D: 'succession/rank/d.png',
  E: 'succession/rank/e.png',
  F: 'succession/rank/f.png',
  G: 'succession/rank/g.png',
};
const APTITUDE_GROUPS: Array<{
  label: string;
  types: AptitudeKey[];
}> = [
  { label: '场地', types: ['turf', 'dirt'] },
  { label: '距离', types: ['short', 'mile', 'middle', 'long'] },
  { label: '跑法', types: ['nige', 'senko', 'sashi', 'oikomi'] },
];
const ALL_APTITUDES: AptitudeKey[] = [
  'turf',
  'dirt',
  'short',
  'mile',
  'middle',
  'long',
  'nige',
  'senko',
  'sashi',
  'oikomi',
];
const FACTOR_STEPS = [0, 1, 4, 7, 10];
const RANKS = ['-', 'G', 'F', 'E', 'D', 'C', 'B', 'A', 'S'];
const BRANCH_SLOTS: Record<BranchKey, LineageSlot[]> = {
  paternal: ['father', 'paternalA', 'paternalB'],
  maternal: ['mother', 'maternalA', 'maternalB'],
};
const LINEAGE_CONFLICT_SLOTS: Record<LineageSlot, LineageSlot[]> = {
  father: ['mother', 'paternalA', 'paternalB'],
  mother: ['father', 'maternalA', 'maternalB'],
  paternalA: ['father', 'paternalB'],
  paternalB: ['father', 'paternalA'],
  maternalA: ['mother', 'maternalB'],
  maternalB: ['mother', 'maternalA'],
};

export function lineageSlotExcludedUmaIds(
  targetId: number,
  lineage: Record<LineageSlot, number>,
  slot: LineageSlot,
) {
  const ids = [
    ...(slot === 'father' || slot === 'mother' ? [targetId] : []),
    ...LINEAGE_CONFLICT_SLOTS[slot].map(
      (conflictSlot) => lineage[conflictSlot],
    ),
  ];
  return [...new Set(ids.filter((id) => id && id !== lineage[slot]))];
}
const SLOT_LABELS: Record<LineageSlot, string> = {
  father: '父亲 A',
  mother: '母亲 B',
  paternalA: '祖代 AA',
  paternalB: '祖代 AB',
  maternalA: '祖代 BA',
  maternalB: '祖代 BB',
};
const BLUE_FACTOR_LABELS: Record<BlueFactorKey, string> = {
  speed: '速度',
  stamina: '耐力',
  power: '力量',
  guts: '毅力',
  wisdom: '智力',
};
const BLUE_FACTOR_GROUPS: Record<number, BlueFactorKey> = {
  1: 'speed',
  2: 'stamina',
  3: 'power',
  4: 'guts',
  5: 'wisdom',
};
const BLUE_FACTOR_KEYS = Object.values(BLUE_FACTOR_GROUPS);
const INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS: CapturedBlueFactorMinimums = {
  speed: 0,
  stamina: 0,
  power: 0,
  guts: 0,
  wisdom: 0,
};
const SLOT_SOURCE_LABELS: Record<LineageSlot, string> = {
  father: '祖代 AA / AB',
  mother: '祖代 BA / BB',
  paternalA: '曾祖代 AAA / AAB',
  paternalB: '曾祖代 ABA / ABB',
  maternalA: '曾祖代 BAA / BAB',
  maternalB: '曾祖代 BBA / BBB',
};
const SLOT_UPSTREAM_SLOTS: Partial<Record<LineageSlot, LineageSlot[]>> = {
  father: ['paternalA', 'paternalB'],
  mother: ['maternalA', 'maternalB'],
};
const ROUTES: Route[] = [
  {
    id: 'mile-middle-dirt',
    name: '英中长泥',
    shortName: '英中长泥',
    g1Count: 23,
    winSaddleIds: [
      34, 33, 18, 27, 12, 14, 38, 16, 26, 23, 10, 165, 30, 17, 13, 25, 21, 36,
      168, 15, 11, 29, 32,
    ],
    aptitudes: ['turf', 'mile', 'middle', 'long', 'dirt'],
  },
  {
    id: 'short-mile-middle-dirt',
    name: '短英中泥',
    shortName: '短英中泥',
    g1Count: 22,
    winSaddleIds: [
      35, 34, 24, 27, 19, 14, 38, 28, 26, 23, 32, 165, 30, 20, 25, 21, 36, 22,
      168, 15, 11, 29,
    ],
    aptitudes: ['turf', 'short', 'mile', 'middle', 'dirt'],
  },
  {
    id: 'none',
    name: '暂不规划历战',
    shortName: '无赛程',
    g1Count: 0,
    winSaddleIds: [],
    aptitudes: [],
  },
];
const G1_COMPATIBILITY_POINTS = 3;
const RED_FACTOR_BASE_PROBABILITY: Record<1 | 2 | 3, number> = {
  1: 0.01,
  2: 0.03,
  3: 0.05,
};
const FACTOR_GROUP_TO_APTITUDE: Record<number, FactorKey> = {
  11: 'turf',
  12: 'dirt',
  21: 'nige',
  22: 'senko',
  23: 'sashi',
  24: 'oikomi',
  31: 'short',
  32: 'mile',
  33: 'middle',
  34: 'long',
};

const INITIAL_LINEAGE: Record<LineageSlot, number> = {
  father: 0,
  mother: 0,
  paternalA: 0,
  paternalB: 0,
  maternalA: 0,
  maternalB: 0,
};
const INITIAL_ROUTES: Record<BranchKey, string> = {
  paternal: 'short-mile-middle-dirt',
  maternal: 'mile-middle-dirt',
};
const DEFAULT_APTITUDE_MINIMUMS: AptitudeMinimums = {
  turf: 5,
  dirt: 5,
  short: 5,
  mile: 5,
  middle: 5,
  long: 5,
  nige: 5,
  senko: 5,
  sashi: 5,
  oikomi: 5,
};
const INITIAL_ROUTE_MINIMUMS: RouteMinimums = {
  paternal: { ...DEFAULT_APTITUDE_MINIMUMS },
  maternal: { ...DEFAULT_APTITUDE_MINIMUMS },
};
const INITIAL_INHERITANCE_APTITUDES: FactorKey[] = [];
const INITIAL_INHERITANCE_TARGETS: InheritanceTargets = {};
const MAX_INHERITANCE_SLOTS = 6;
const TARGET_FACTOR_SLOTS: LineageSlot[] = [
  'father',
  'mother',
  'paternalA',
  'paternalB',
  'maternalA',
  'maternalB',
];
const SLOT_CODES: Record<LineageSlot, string> = {
  father: 'A',
  mother: 'B',
  paternalA: 'AA',
  paternalB: 'AB',
  maternalA: 'BA',
  maternalB: 'BB',
};
const CODE_TO_SLOT: Record<string, LineageSlot> = {
  A: 'father',
  B: 'mother',
  AA: 'paternalA',
  AB: 'paternalB',
  BA: 'maternalA',
  BB: 'maternalB',
};
const COMPLETE_GENERATION_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: '亲代',
  2: '祖代',
  3: '曾祖代',
  4: '曾曾祖代（高祖代）',
};
const MAX_EQUAL_CANDIDATES = 10;
const MAX_CAPTURED_RESULT_CANDIDATES = 100;
const MAX_EQUAL_MATCH_GROUPS = 100;
const CAPTURED_PICKER_LAZY_BATCH = 20;
const MATCHING_CAPTURED_LAZY_BATCH = 20;
const CALCULATION_RESULT_LAZY_BATCH = 8;
const CALCULATION_PHASES = [
  '读取并校验计算条件',
  '构建红因子分配方案',
  '枚举种马路线、计算概率',
  '整理最高概率结果',
] as const;
const SUCCESSION_STORAGE_KEY = 'uma-tools:succession-planner:v1';
const LEGACY_DEFAULT_INHERITANCE_APTITUDES = new Set(['dirt', 'mile']);

export function isLegacyDefaultInheritanceAptitude(
  type: string,
  defaultsMigrated: boolean,
) {
  return !defaultsMigrated && LEGACY_DEFAULT_INHERITANCE_APTITUDES.has(type);
}

export function capturedFactorBaseProbability(
  factorType: 3 | 4 | 5 | 6,
  stars: 1 | 2 | 3,
) {
  if (factorType === 3) return 0.05 * stars;
  if (factorType === 4) return 0.03 * stars;
  if (factorType === 5) return 0.01 * stars;
  return 0;
}

export function capturedFactorInheritanceProbability(
  factorType: 3 | 4 | 5 | 6,
  stars: 1 | 2 | 3,
  compatibility: number,
) {
  return Math.min(
    1,
    capturedFactorBaseProbability(factorType, stars) *
      (1 + compatibility / 100),
  );
}

export function probabilityAtLeastOnce(
  singleAttemptProbability: number,
  attempts = 2,
) {
  return 1 - (1 - singleAttemptProbability) ** Math.max(0, attempts);
}

export function compareCombinedProbabilityPriority(
  leftCombinedProbability: number,
  leftSkillProbabilities: number[],
  rightCombinedProbability: number,
  rightSkillProbabilities: number[],
  epsilon = 1e-12,
) {
  if (leftCombinedProbability > rightCombinedProbability + epsilon) return 1;
  if (leftCombinedProbability < rightCombinedProbability - epsilon) return -1;
  const count = Math.max(
    leftSkillProbabilities.length,
    rightSkillProbabilities.length,
  );
  for (let index = 0; index < count; index += 1) {
    const left = leftSkillProbabilities[index] || 0;
    const right = rightSkillProbabilities[index] || 0;
    if (left > right + epsilon) return 1;
    if (left < right - epsilon) return -1;
  }
  return 0;
}

export function combinedSkillTargetProbability(
  baseProbability: number,
  skillProbabilities: number[],
) {
  return (
    baseProbability *
    skillProbabilities.reduce(
      (jointProbability, value) => jointProbability * value,
      1,
    )
  );
}

export function capturedFactorMatchesTarget(
  factor: CapturedInheritanceFactor,
  target: CapturedFactorTarget,
  factorMeta: Record<number, SuccessionFactorMeta>,
) {
  const meta = factorMeta[factor.id];
  if (!meta) return false;
  if (target.kind === 'skill') {
    return meta.skillGroupIds.includes(target.groupId);
  }
  if (target.kind === 'race') {
    return meta.factorType === 5 && meta.groupId === target.groupId;
  }
  return meta.factorType === 3 && meta.groupId === target.groupId;
}

export function capturedFactorTargetProbability(
  sources: Array<{
    factor: CapturedInheritanceFactor;
    generation: 1 | 2;
    compatibility: number;
  }>,
  target: CapturedFactorTarget,
  factorMeta: Record<number, SuccessionFactorMeta>,
) {
  const matchingProbabilities = sources.flatMap(
    ({ factor, generation, compatibility }) => {
      const meta = factorMeta[factor.id];
      if (!meta || !capturedFactorMatchesTarget(factor, target, factorMeta)) {
        return [];
      }
      if (
        generation === 1 &&
        (target.kind === 'unique' ||
          (target.kind === 'skill' && meta.factorType === 3))
      ) {
        return [1];
      }
      return [
        probabilityAtLeastOnce(
          capturedFactorInheritanceProbability(
            meta.factorType,
            factor.stars,
            compatibility,
          ),
        ),
      ];
    },
  );
  return (
    1 -
    matchingProbabilities.reduce(
      (missProbability, probability) => missProbability * (1 - probability),
      1,
    )
  );
}

function charaIdFromCardId(value: unknown) {
  const digits = String(Number(value) || '');
  return Number(digits.slice(0, 4)) || 0;
}

function baseCharaId(value: unknown) {
  const id = Number(value) || 0;
  if (!id) return 0;
  return data.umas.some((uma) => uma.id === id) ? id : charaIdFromCardId(id);
}

function plannedDressIconPath(cardId: number) {
  const rarityMap = UMDB.cardRarityData[cardId] || {};
  const raceDressId =
    Number(rarityMap[5] || rarityMap[4] || rarityMap[3]) ||
    Object.values(rarityMap).map(Number).find(Boolean) ||
    cardId;
  return horseIconPath(cardId, 0, raceDressId);
}

function defaultDressCardIdForUma(umaId: number) {
  return Object.keys(UMDB.cardRarityData)
    .map(Number)
    .filter((cardId) => Math.floor(cardId / 100) === umaId)
    .sort((left, right) => left - right)[0];
}

function normalizedSaddleIds(value: unknown) {
  return [
    ...new Set(
      (Array.isArray(value) ? value : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
}

function capturedExtendedFactorRows(
  rows: any,
  factorExtendRows: any,
  positionId: number,
) {
  const replacements = new Map<number, number>();
  for (const extension of Array.isArray(factorExtendRows)
    ? factorExtendRows
    : []) {
    if (Number(extension?.position_id || 0) !== positionId) continue;
    const baseFactorId = Number(extension?.base_factor_id || 0);
    const factorId = Number(extension?.factor_id || 0);
    if (baseFactorId && factorId) replacements.set(baseFactorId, factorId);
  }
  if (!replacements.size) return rows;
  return (Array.isArray(rows) ? rows : []).map((row: any) => {
    const baseFactorId = Number(row?.factor_id ?? row?.id ?? 0);
    const factorId = replacements.get(baseFactorId);
    if (!factorId) return row;
    const stars = factorId % 10;
    return {
      ...row,
      factor_id: factorId,
      ...(row?.id == null ? {} : { id: factorId }),
      ...(row?.rarity == null ? {} : { rarity: stars }),
      ...(row?.stars == null ? {} : { stars }),
    };
  });
}

function capturedFactorSummary(rows: any) {
  let blueFactor: CapturedBlueFactor | null = null;
  let uniqueFactorStars = 0;
  let whiteFactorCount = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = Number(row?.factor_id ?? row?.id ?? 0);
    if (!id) continue;
    const groupId = Number(row?.factor_group_id || Math.floor(id / 100));
    const blueFactorType = BLUE_FACTOR_GROUPS[groupId];
    const isStat = Boolean(blueFactorType);
    const isRed = Boolean(FACTOR_GROUP_TO_APTITUDE[groupId]);
    const isUnique = id >= 10_000_000;
    const stars = Number(row?.rarity ?? row?.stars ?? id % 10);
    if (isStat && (stars === 1 || stars === 2 || stars === 3)) {
      blueFactor = {
        id,
        type: blueFactorType,
        name: BLUE_FACTOR_LABELS[blueFactorType],
        stars,
      };
    } else if (isUnique) {
      uniqueFactorStars = Math.max(uniqueFactorStars, stars || 1);
    } else if (!isStat && !isRed) {
      whiteFactorCount += 1;
    }
  }
  return { blueFactor, uniqueFactorStars, whiteFactorCount };
}

function capturedInheritanceFactors(rows: any): CapturedInheritanceFactor[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row: any) => {
    const id = Number(row?.factor_id ?? row?.id ?? 0);
    const groupId = Number(row?.factor_group_id || Math.floor(id / 100));
    const stars = Number(row?.rarity ?? row?.stars ?? id % 10);
    if (!id || !groupId || (stars !== 1 && stars !== 2 && stars !== 3)) {
      return [];
    }
    return [{ id, groupId, stars: stars as 1 | 2 | 3 }];
  });
}

export { detailedCommonG1Count };

export function winSaddleCompatibilityBonus(g1Counts: number[]) {
  return (
    g1Counts.reduce((total, count) => total + count, 0) *
    G1_COMPATIBILITY_POINTS
  );
}

export function parentPairCompatibilityTotal(base: number, g1Count: number) {
  return base + g1Count * G1_COMPATIBILITY_POINTS;
}

function capturedRedFactor(rows: any): CapturedFactor | null {
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = Number(row?.factor_id ?? row?.id ?? 0);
    const groupId = Number(row?.factor_group_id || Math.floor(id / 100));
    const type = FACTOR_GROUP_TO_APTITUDE[groupId];
    if (!type) continue;
    const stars = Number(row?.rarity ?? row?.stars ?? id % 10);
    if (stars !== 1 && stars !== 2 && stars !== 3) continue;
    return { id, type, stars };
  }
  return null;
}

function capturedMember(
  row: any,
  factorExtendRows: any = [],
  positionId = 1,
): CapturedLineageMember | null {
  const trainedCharaId = Number(
    row?.trained_chara_id ?? row?.owner_trained_chara_id ?? 0,
  );
  const cardId = Number(row?.card_id || 0);
  const umaId = baseCharaId(row?.chara_id) || baseCharaId(cardId);
  const factorRows = capturedExtendedFactorRows(
    row?.factor_info_array ?? row?.factors,
    factorExtendRows,
    positionId,
  );
  const factor = capturedRedFactor(factorRows);
  if (!umaId || !factor || !data.umas.some((uma) => uma.id === umaId)) {
    return null;
  }
  const uma = data.umas.find((candidate) => candidate.id === umaId)!;
  return {
    trainedCharaId,
    cardId,
    rarity: Number(row?.rarity || 0),
    raceClothId: Number(row?.race_cloth_id || 0),
    umaId,
    name: uma.name || `马娘 ${umaId}`,
    factor,
    ...capturedFactorSummary(factorRows),
    inheritanceFactors: capturedInheritanceFactors(factorRows),
    winSaddleIds: normalizedSaddleIds(row?.win_saddle_id_array),
  };
}

const FOLLOWED_FRIEND_STATES = new Set([1, 3]);
const MANUAL_SUCCESSION_PLAYER_FLAG = '__uma_show_manual_succession_player';

export function dashboardParentsToCapturedUmas(
  parents: Dashboard['parents'] = [],
): CapturedTrainedUma[] {
  const result: CapturedTrainedUma[] = [];
  const seen = new Set<string>();
  for (const parent of parents) {
    if (
      parent.source === 'rental' &&
      parent.friend_state !== undefined &&
      !FOLLOWED_FRIEND_STATES.has(Number(parent.friend_state))
    ) {
      continue;
    }
    const self = capturedMember({
      trained_chara_id: parent.instance_id,
      card_id: parent.card_id,
      chara_id: parent.chara_id,
      rarity: parent.rarity,
      race_cloth_id: parent.race_cloth_id,
      factors: parent.factors,
      win_saddle_id_array: parent.win_saddle_ids,
    });
    if (!self) continue;
    const ancestorMembers = (parent.ancestors || [])
      .slice(0, 2)
      .map((ancestor) =>
        capturedMember({
          trained_chara_id: 0,
          card_id: ancestor.card_id,
          chara_id: ancestor.chara_id,
          rarity: ancestor.rarity,
          race_cloth_id: ancestor.race_cloth_id,
          factors: ancestor.factors,
          win_saddle_id_array: ancestor.win_saddle_ids,
        }),
      );
    if (!ancestorMembers[0] || !ancestorMembers[1]) continue;
    const selectionId =
      parent.selection_id ||
      `${parent.source}:${parent.viewer_id || 0}:${parent.instance_id}`;
    if (seen.has(selectionId)) continue;
    seen.add(selectionId);
    result.push({
      ...self,
      selectionId,
      source: parent.source,
      viewerId: Number(parent.viewer_id || 0),
      ownerName:
        parent.source === 'own'
          ? '自己'
          : parent.owner_name || '其他玩家',
      rankScore: Number(parent.rank_score || 0),
      parents: [ancestorMembers[0], ancestorMembers[1]],
      lineageFactors: [ancestorMembers[0].factor, ancestorMembers[1].factor],
    });
  }
  return result;
}

export function normalizeSuccessionIndex(
  snapshot: SuccessionIndexSnapshot | null,
) {
  if (!snapshot?.data) return [];
  const index = snapshot.data;
  const ownRows = Array.isArray(index.trained_chara)
    ? index.trained_chara
    : Array.isArray(index.trained_chara_array)
      ? index.trained_chara_array
      : [];
  const rentalData = index.succession_trained_chara_data || {};
  const rentalSummaries = Array.isArray(rentalData.summary_user_info_array)
    ? rentalData.summary_user_info_array
    : [];
  const eligibleRentalSummaries = rentalSummaries.filter(
    (row: any) =>
      FOLLOWED_FRIEND_STATES.has(Number(row?.friend_state)) ||
      row?.[MANUAL_SUCCESSION_PLAYER_FLAG] === true,
  );
  const eligibleRentalViewerIds = new Set<number>(
    eligibleRentalSummaries.map((row: any) => Number(row?.viewer_id || 0)),
  );
  const rawRentalRows = Array.isArray(rentalData.succession_trained_chara_array)
    ? rentalData.succession_trained_chara_array
    : [];
  const rentalRows = rawRentalRows.filter((row: any) => {
    const viewerId = Number(row?.viewer_id || row?.owner_viewer_id || 0);
    return (
      eligibleRentalViewerIds.has(viewerId) ||
      row?.[MANUAL_SUCCESSION_PLAYER_FLAG] === true
    );
  });
  const ownerNames = new Map<number, string>(
    eligibleRentalSummaries.map((row: any) => [
      Number(row?.viewer_id || 0),
      String(row?.name || ''),
    ]),
  );
  const rowsById = new Map<number, any>();
  [...ownRows, ...rentalRows].forEach((row) => {
    const id = Number(row?.trained_chara_id || 0);
    if (id && !rowsById.has(id)) rowsById.set(id, row);
  });

  const normalizeRoot = (
    row: any,
    expectedSource: 'own' | 'rental',
  ): CapturedTrainedUma | null => {
    const currentViewerId = Number(snapshot.viewerId || 0);
    const rowViewerId = Number(row?.viewer_id || row?.owner_viewer_id || 0);
    const source =
      expectedSource === 'own' &&
      currentViewerId &&
      rowViewerId &&
      rowViewerId !== currentViewerId
        ? 'rental'
        : expectedSource;
    if (
      source === 'rental' &&
      !eligibleRentalViewerIds.has(rowViewerId) &&
      row?.[MANUAL_SUCCESSION_PLAYER_FLAG] !== true
    ) {
      return null;
    }
    const factorExtendRows = row?.factor_extend_array;
    const self = capturedMember(row, factorExtendRows, 1);
    if (!self) return null;
    const allEmbeddedParents: any[] = (
      Array.isArray(row?.succession_chara_array)
        ? row.succession_chara_array
        : []
    ).sort(
      (left: any, right: any) =>
        Number(left?.position_id || 0) - Number(right?.position_id || 0),
    );
    const preferredEmbeddedParents = allEmbeddedParents.filter(
      (parent: any) => {
        const position = Number(parent?.position_id || 0);
        return position === 10 || position === 20;
      },
    );
    const embeddedParents =
      preferredEmbeddedParents.length >= 2
        ? preferredEmbeddedParents
        : allEmbeddedParents;
    const referencedParentRows = [
      rowsById.get(Number(row?.succession_trained_chara_id_1 || 0)),
      rowsById.get(Number(row?.succession_trained_chara_id_2 || 0)),
    ];
    const parentRows =
      embeddedParents.length >= 2
        ? embeddedParents.slice(0, 2).map((embedded: any, index: number) => ({
            ...(referencedParentRows[index] || {}),
            ...embedded,
          }))
        : referencedParentRows;
    const parents = parentRows.map((parent: any, index: number) =>
      capturedMember(
        parent,
        factorExtendRows,
        Number(parent?.position_id || 0) || (index === 0 ? 10 : 20),
      ),
    );
    if (!parents[0] || !parents[1]) return null;
    const embeddedLineageFactors = allEmbeddedParents
      .map((member: any): CapturedFactor | null => {
        const positionId = Number(member?.position_id || 0);
        return capturedRedFactor(
          capturedExtendedFactorRows(
            member?.factor_info_array ?? member?.factors,
            factorExtendRows,
            positionId,
          ),
        );
      })
      .filter((factor): factor is CapturedFactor => Boolean(factor));
    const viewerId = Number(row?.viewer_id || 0);
    return {
      ...self,
      selectionId: `${source}:${viewerId}:${self.trainedCharaId}`,
      source,
      viewerId,
      ownerName:
        source === 'own' ? '自己' : ownerNames.get(viewerId) || '其他玩家',
      rankScore: Number(row?.rank_score || 0),
      parents: [parents[0], parents[1]],
      lineageFactors: embeddedLineageFactors.length
        ? embeddedLineageFactors
        : [parents[0].factor, parents[1].factor],
    };
  };

  const normalizedRows = [
    ...ownRows.map((row: any) => normalizeRoot(row, 'own')),
    ...rentalRows.map((row: any) => normalizeRoot(row, 'rental')),
  ].filter((row): row is CapturedTrainedUma => Boolean(row));
  const uniqueRows = new Map<string, CapturedTrainedUma>();
  normalizedRows.forEach((row) => {
    if (!uniqueRows.has(row.selectionId)) uniqueRows.set(row.selectionId, row);
  });
  return [...uniqueRows.values()].sort(
    (left, right) =>
      (left.source === right.source ? 0 : left.source === 'own' ? -1 : 1) ||
      right.rankScore - left.rankScore,
  );
}

export function mergeScannedSuccessionPlayers(
  snapshot: SuccessionIndexSnapshot | null,
  players: StoredSuccessionPlayer[],
): SuccessionIndexSnapshot | null {
  if (!snapshot && !players.length) return null;
  const data = snapshot?.data || {};
  const rentalData = data.succession_trained_chara_data || {};
  const rowMap = new Map<string, any>();
  const rowKey = (row: any) =>
    `${Number(row?.viewer_id || 0)}:${Number(row?.trained_chara_id || 0)}`;
  (Array.isArray(rentalData.succession_trained_chara_array)
    ? rentalData.succession_trained_chara_array
    : []
  ).forEach((row: any) => rowMap.set(rowKey(row), row));
  players.forEach((player) => {
    const row = {
      ...player.practicePartner,
      viewer_id: Number(player.viewerId),
      [MANUAL_SUCCESSION_PLAYER_FLAG]: true,
    };
    rowMap.set(rowKey(row), row);
  });

  const summaryMap = new Map<number, any>();
  (Array.isArray(rentalData.summary_user_info_array)
    ? rentalData.summary_user_info_array
    : []
  ).forEach((row: any) => summaryMap.set(Number(row?.viewer_id || 0), row));
  players.forEach((player) => {
    summaryMap.set(Number(player.viewerId), {
      ...player.userInfo,
      viewer_id: Number(player.viewerId),
      name: player.name,
      [MANUAL_SUCCESSION_PLAYER_FLAG]: true,
    });
  });

  const latestScannedAt = players.reduce(
    (latest, player) => (player.fetchedAt > latest ? player.fetchedAt : latest),
    '',
  );
  return {
    receivedAt:
      latestScannedAt > (snapshot?.receivedAt || '')
        ? latestScannedAt
        : snapshot?.receivedAt || new Date().toISOString(),
    viewerId: snapshot?.viewerId,
    data: {
      ...data,
      succession_trained_chara_data: {
        ...rentalData,
        succession_trained_chara_array: [...rowMap.values()],
        summary_user_info_array: [...summaryMap.values()],
      },
    },
  };
}

type ProbabilityFactor = {
  type: FactorKey;
  stars: 1 | 2 | 3;
  compatibility: number;
};

function redFactorInheritanceProbability(
  stars: 1 | 2 | 3,
  compatibility: number,
) {
  return Math.min(
    1,
    RED_FACTOR_BASE_PROBABILITY[stars] * (1 + compatibility / 100),
  );
}

function probabilityOfReachingTargets(
  factors: ProbabilityFactor[],
  targetTypes: FactorKey[],
  requiredRaises: Partial<Record<FactorKey, number>>,
) {
  const activeTypes = targetTypes.filter(
    (type) => (requiredRaises[type] || 0) > 0,
  );
  if (!activeTypes.length) return 1;
  return activeTypes.reduce((jointProbability, type) => {
    const limit = requiredRaises[type] || 0;
    let states: number[] = Array.from({ length: limit + 1 }, (_, index) =>
      index === 0 ? 1 : 0,
    );
    factors
      .filter((factor) => factor.type === type)
      .forEach((factor) => {
        const probability = redFactorInheritanceProbability(
          factor.stars,
          factor.compatibility,
        );
        for (let inheritance = 0; inheritance < 2; inheritance += 1) {
          const nextStates = Array.from({ length: limit + 1 }, () => 0);
          states.forEach((stateProbability, count) => {
            nextStates[count] += stateProbability * (1 - probability);
            nextStates[Math.min(limit, count + 1)] +=
              stateProbability * probability;
          });
          states = nextStates;
        }
      });
    return jointProbability * states[limit];
  }, 1);
}

type StoredSuccessionSettings = {
  targetId: number;
  lineage: Record<LineageSlot, number>;
  routes: Record<BranchKey, string>;
  routeMinimums: RouteMinimums;
  inheritanceAptitudes: FactorKey[];
  inheritanceTargets: InheritanceTargets;
  allowInRaceFactorJump: boolean;
  inRaceFactorJumpMinimumRank: number;
  excludedUmaIds: number[];
  excludedCapturedSelectionIds: string[];
  slotRouteOverrides: SlotRouteOverrides;
  trainedUmaSettings: TrainedUmaSettings;
  capturedReuseMode: CapturedReuseMode;
  pendingCapturedParents: PendingCapturedParents;
  disableCapturedRental: boolean;
  capturedBlueFactorMinimums: CapturedBlueFactorMinimums;
  capturedFactorTargets: CapturedFactorTarget[];
  fixedDressSlots: FixedDressSlots;
};

function loadStoredSuccessionSettings(): StoredSuccessionSettings {
  const fallback = {
    targetId: 0,
    lineage: { ...INITIAL_LINEAGE },
    routes: { ...INITIAL_ROUTES },
    routeMinimums: {
      paternal: { ...INITIAL_ROUTE_MINIMUMS.paternal },
      maternal: { ...INITIAL_ROUTE_MINIMUMS.maternal },
    },
    inheritanceAptitudes: [...INITIAL_INHERITANCE_APTITUDES],
    inheritanceTargets: { ...INITIAL_INHERITANCE_TARGETS },
    allowInRaceFactorJump: false,
    inRaceFactorJumpMinimumRank: 6,
    excludedUmaIds: [],
    excludedCapturedSelectionIds: [],
    slotRouteOverrides: {},
    trainedUmaSettings: {},
    capturedReuseMode: 'off' as CapturedReuseMode,
    pendingCapturedParents: {} as PendingCapturedParents,
    disableCapturedRental: false,
    capturedBlueFactorMinimums: { ...INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS },
    capturedFactorTargets: [] as CapturedFactorTarget[],
    fixedDressSlots: {} as FixedDressSlots,
  };
  if (typeof localStorage === 'undefined') return fallback;

  try {
    const stored = JSON.parse(
      localStorage.getItem(SUCCESSION_STORAGE_KEY) || 'null',
    );
    if (!stored || typeof stored !== 'object') return fallback;

    const umaIds = new Set(data.umas.map((uma) => uma.id));
    const validAptitudes = new Set<FactorKey>(ALL_APTITUDES);
    const inheritanceAptitudeDefaultsMigrated =
      stored.inheritanceAptitudeDefaultsMigrated === true;
    const excludedUmaIds: number[] = [
      ...new Set<number>(
        (Array.isArray(stored.excludedUmaIds) ? stored.excludedUmaIds : [])
          .map(Number)
          .filter((id: number) => umaIds.has(id)),
      ),
    ];
    const excludedCapturedSelectionIds = [
      ...new Set<string>(
        (Array.isArray(stored.excludedCapturedSelectionIds)
          ? stored.excludedCapturedSelectionIds
          : []
        )
          .map(String)
          .filter(Boolean),
      ),
    ];
    const storedTargetId = Number(stored.targetId);
    const targetId = umaIds.has(storedTargetId) ? storedTargetId : 0;
    const lineage = { ...INITIAL_LINEAGE };
    (Object.keys(lineage) as LineageSlot[]).forEach((slot) => {
      const value = Number(stored.lineage?.[slot]);
      lineage[slot] = umaIds.has(value) ? value : 0;
    });

    const routes = { ...INITIAL_ROUTES };
    (Object.keys(routes) as BranchKey[]).forEach((branch) => {
      const value = stored.routes?.[branch];
      if (ROUTES.some((route) => route.id === value)) routes[branch] = value;
    });

    const routeMinimums: RouteMinimums = {
      paternal: { ...INITIAL_ROUTE_MINIMUMS.paternal },
      maternal: { ...INITIAL_ROUTE_MINIMUMS.maternal },
    };
    const routeMinimumDefaultsMigrated =
      stored.routeMinimumDefaultsMigrated === true;
    (Object.keys(routeMinimums) as BranchKey[]).forEach((branch) => {
      const storedMinimums = stored.routeMinimums?.[branch];
      if (typeof storedMinimums === 'number') {
        if (
          [4, 5, 6, 7].includes(storedMinimums) &&
          (routeMinimumDefaultsMigrated || storedMinimums !== 6)
        ) {
          ALL_APTITUDES.forEach((type) => {
            routeMinimums[branch][type] = storedMinimums;
          });
        }
        return;
      }
      const isLegacyAllB =
        !routeMinimumDefaultsMigrated &&
        storedMinimums &&
        ALL_APTITUDES.every((type) => Number(storedMinimums?.[type]) === 6);
      if (isLegacyAllB) return;
      ALL_APTITUDES.forEach((type) => {
        const value = Number(storedMinimums?.[type]);
        if ([4, 5, 6, 7].includes(value)) {
          routeMinimums[branch][type] = value;
        }
      });
    });

    const slotRouteOverrides: SlotRouteOverrides = {};
    (Object.keys(INITIAL_LINEAGE) as LineageSlot[]).forEach((slot) => {
      const storedOverride = stored.slotRouteOverrides?.[slot];
      if (
        !storedOverride ||
        !ROUTES.some((route) => route.id === storedOverride.routeId)
      ) {
        return;
      }
      const minimums = { ...DEFAULT_APTITUDE_MINIMUMS };
      ALL_APTITUDES.forEach((type) => {
        const value = Number(storedOverride.minimums?.[type]);
        if ([4, 5, 6, 7].includes(value)) minimums[type] = value;
      });
      slotRouteOverrides[slot] = {
        routeId: storedOverride.routeId,
        minimums,
      };
    });

    const trainedUmaSettings: TrainedUmaSettings = {};
    const parseTrainedMember = (value: any): TrainedLineageMember | null => {
      const umaId = Number(value?.umaId);
      const type = value?.factor?.type;
      const stars = Number(value?.factor?.stars);
      const routeId = value?.routeId;
      if (
        !umaIds.has(umaId) ||
        !validAptitudes.has(type) ||
        (stars !== 1 && stars !== 2 && stars !== 3) ||
        !ROUTES.some((route) => route.id === routeId)
      ) {
        return null;
      }
      return {
        umaId,
        cardId: Number(value?.cardId || 0) || undefined,
        rarity: Number(value?.rarity || 0) || undefined,
        raceClothId: Number(value?.raceClothId || 0) || undefined,
        factor: { type, stars: stars as 1 | 2 | 3 },
        routeId,
        winSaddleIds: normalizedSaddleIds(value?.winSaddleIds),
      };
    };
    (Object.keys(INITIAL_LINEAGE) as LineageSlot[]).forEach((slot) => {
      const storedSetting = stored.trainedUmaSettings?.[slot];
      const self = parseTrainedMember(storedSetting?.self);
      const firstParent = parseTrainedMember(storedSetting?.parents?.[0]);
      const secondParent = parseTrainedMember(storedSetting?.parents?.[1]);
      if (!self || !firstParent || !secondParent) return;
      if (
        new Set([self.umaId, firstParent.umaId, secondParent.umaId]).size < 3
      ) {
        return;
      }
      trainedUmaSettings[slot] = {
        self,
        parents: [firstParent, secondParent],
        source: storedSetting?.source === 'rental' ? 'rental' : 'own',
        selectionId: String(storedSetting?.selectionId || ''),
        viewerId: Number(storedSetting?.viewerId || 0),
        ownerName: String(storedSetting?.ownerName || '') || undefined,
      };
    });

    const targetUma = data.umas.find((uma) => uma.id === targetId);
    const inheritanceTargets: InheritanceTargets = {};
    ALL_APTITUDES.forEach((type) => {
      if (
        isLegacyDefaultInheritanceAptitude(
          type,
          inheritanceAptitudeDefaultsMigrated,
        )
      ) {
        return;
      }
      const base = targetUma?.aptitudes[type];
      const value = Number(stored.inheritanceTargets?.[type]);
      if (
        base &&
        Number.isInteger(value) &&
        value > base &&
        value <= Math.min(7, base + FACTOR_STEPS.length - 1)
      ) {
        inheritanceTargets[type] = value;
      }
    });

    const storedInheritanceValues = Array.isArray(stored.inheritanceAptitudes)
      ? stored.inheritanceAptitudes
      : [
          ...(stored.inheritanceAptitudes?.paternal || []),
          ...(stored.inheritanceAptitudes?.maternal || []),
        ];
    const validValues = [
      ...new Set(
        storedInheritanceValues.filter(
          (value: unknown): value is FactorKey =>
            validAptitudes.has(value as FactorKey) &&
            !isLegacyDefaultInheritanceAptitude(
              String(value),
              inheritanceAptitudeDefaultsMigrated,
            ),
        ),
      ),
    ];
    const inheritanceAptitudes = ALL_APTITUDES.filter(
      (type) =>
        validValues.includes(type) ||
        Object.prototype.hasOwnProperty.call(
          stored.inheritanceTargets || {},
          type,
        ),
    );
    const storedRunningStyleStars = Number(
      typeof stored.runningStyleStars === 'object'
        ? (stored.runningStyleStars?.paternal ??
            stored.runningStyleStars?.maternal)
        : stored.runningStyleStars,
    );
    const runningStyleStars = [1, 4, 7, 10].includes(storedRunningStyleStars)
      ? storedRunningStyleStars
      : 1;
    const allowInRaceFactorJump = stored.allowInRaceFactorJump === true;
    const capturedReuseMode: CapturedReuseMode =
      stored.capturedReuseMode === 'all' ||
      stored.capturedReuseMode === 'parents'
        ? 'parents'
        : 'off';
    const pendingCapturedParents: PendingCapturedParents = {};
    (['paternal', 'maternal'] as BranchKey[]).forEach((branch) => {
      const value = stored.pendingCapturedParents?.[branch];
      const umaId = Number(value?.umaId || 0);
      const type = value?.factor?.type;
      const stars = Number(value?.factor?.stars);
      if (umaIds.has(umaId)) {
        pendingCapturedParents[branch] = {
          umaId,
          ...(validAptitudes.has(type) &&
          (stars === 1 || stars === 2 || stars === 3)
            ? { factor: { type, stars: stars as 1 | 2 | 3 } }
            : {}),
        };
      }
    });
    const disableCapturedRental = stored.disableCapturedRental === true;
    const capturedBlueFactorMinimums = {
      ...INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS,
    };
    BLUE_FACTOR_KEYS.forEach((type) => {
      const stars = Number(stored.capturedBlueFactorMinimums?.[type]);
      if (Number.isInteger(stars) && stars >= 0 && stars <= 18) {
        const next = { ...capturedBlueFactorMinimums, [type]: stars };
        if (capturedBlueFactorMinimumSlotCount(next) <= 6) {
          capturedBlueFactorMinimums[type] = stars;
        }
      }
    });
    const capturedFactorTargets = (
      Array.isArray(stored.capturedFactorTargets)
        ? stored.capturedFactorTargets
        : []
    ).flatMap((target: any) => {
      const kind = target?.kind as CapturedFactorTargetKind;
      const groupId = Number(target?.groupId || 0);
      if (!groupId || kind !== 'skill') {
        return [];
      }
      return [{ kind, groupId }];
    });
    const fixedDressSlots: FixedDressSlots = {};
    (Object.keys(INITIAL_LINEAGE) as LineageSlot[]).forEach((slot) => {
      const storedValue = stored.fixedDressSlots?.[slot];
      const cardId = Number(
        storedValue === true
          ? trainedUmaSettings[slot]?.self.cardId || 0
          : storedValue || 0,
      );
      if (cardId) fixedDressSlots[slot] = cardId;
    });
    const storedJumpMinimumRank = Number(stored.inRaceFactorJumpMinimumRank);
    const inRaceFactorJumpMinimumRank = [3, 4, 5, 6].includes(
      storedJumpMinimumRank,
    )
      ? storedJumpMinimumRank
      : 6;
    if (targetUma) {
      inheritanceAptitudes.forEach((type) => {
        const base = targetUma.aptitudes[type];
        if (base >= 7 || inheritanceTargets[type]) return;
        const stars =
          type === 'nige' ||
          type === 'senko' ||
          type === 'sashi' ||
          type === 'oikomi'
            ? runningStyleStars
            : 1;
        inheritanceTargets[type] = Math.min(
          7,
          base + Math.max(0, FACTOR_STEPS.indexOf(stars)),
        );
      });
    }

    return {
      targetId,
      lineage,
      routes,
      routeMinimums,
      inheritanceAptitudes,
      inheritanceTargets,
      allowInRaceFactorJump,
      inRaceFactorJumpMinimumRank,
      excludedUmaIds,
      excludedCapturedSelectionIds,
      slotRouteOverrides,
      trainedUmaSettings,
      capturedReuseMode,
      pendingCapturedParents,
      disableCapturedRental,
      capturedBlueFactorMinimums,
      capturedFactorTargets,
      fixedDressSlots,
    };
  } catch {
    return fallback;
  }
}

function assetUrl(path?: string | null) {
  if (!path) return '';
  return path.replace(/^\/+/, '');
}

function capturedFactorTargetKey(target: CapturedFactorTarget) {
  return `${target.kind}:${target.groupId}`;
}

export function capturedSelectedSkillFactorCount(
  factors: CapturedInheritanceFactor[],
  targets: CapturedFactorTarget[],
  factorMeta: Record<number, SuccessionFactorMeta>,
) {
  if (!targets.length) return 0;
  return factors.filter((factor) => {
    const meta = factorMeta[factor.id];
    return (
      meta &&
      targets.some((target) => meta.skillGroupIds.includes(target.groupId))
    );
  }).length;
}

type CapturedFactorTargetOption = CapturedFactorTarget & {
  name: string;
  iconId: number;
  availableCount: number;
};

function CapturedSkillPriorityEditor({
  options,
  selected,
  onAdd,
  onRemove,
  onReorder,
  disabled,
}: {
  options: CapturedFactorTargetOption[];
  selected: CapturedFactorTarget[];
  onAdd: () => void;
  onRemove: (target: CapturedFactorTarget) => void;
  onReorder: (sourceKey: string, targetKey: string) => void;
  disabled: boolean;
}) {
  const [draggedKey, setDraggedKey] = useState('');
  const optionByKey = new Map(
    options.map((option) => [capturedFactorTargetKey(option), option]),
  );
  return (
    <div
      className={`successionCapturedSkillPriority${disabled ? ' disabled' : ''}`}
      aria-disabled={disabled}
    >
      <header>
        <div>
          <strong>目标技能优先级</strong>
          <small>
            基础综合概率相同时，依次优先选择前面技能获得概率更高的路线。可拖动调整顺序。
          </small>
        </div>
        <button type="button" disabled={disabled} onClick={onAdd}>
          <Plus size={15} aria-hidden="true" />
          添加技能
        </button>
      </header>
      <div className="successionCapturedSkillPriorityList">
        {selected.map((target, index) => {
          const key = capturedFactorTargetKey(target);
          const option = optionByKey.get(key);
          return (
            <div
              className={draggedKey === key ? 'dragging' : ''}
              draggable={!disabled}
              onDragStart={(event) => {
                setDraggedKey(key);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', key);
              }}
              onDragOver={(event) => {
                if (!disabled) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                onReorder(
                  event.dataTransfer.getData('text/plain') || draggedKey,
                  key,
                );
                setDraggedKey('');
              }}
              onDragEnd={() => setDraggedKey('')}
              key={key}
            >
              <b>{index + 1}</b>
              <span className="successionCapturedSkillIcon">
                {option?.iconId ? (
                  <AssetIcon
                    path={`skill_icons/${option.iconId}.png`}
                    alt=""
                    className="successionCapturedSkillIconImage"
                  />
                ) : (
                  <i>技</i>
                )}
              </span>
              <span className="successionCapturedSkillCopy">
                <strong>{option?.name || `技能组 ${target.groupId}`}</strong>
              </span>
              <GripVertical size={18} aria-label="拖动调整优先级" />
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(target)}
                title="移除技能"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          );
        })}
        {!selected.length && (
          <button type="button" disabled={disabled} onClick={onAdd}>
            <Plus size={16} aria-hidden="true" />
            添加希望优先获得的技能
          </button>
        )}
      </div>
    </div>
  );
}

function CapturedBlueFactorMinimumEditor({
  minimums,
  onChange,
  disabled,
}: {
  minimums: CapturedBlueFactorMinimums;
  onChange: (type: BlueFactorKey, stars: number) => void;
  disabled: boolean;
}) {
  const usedSlots = capturedBlueFactorMinimumSlotCount(minimums);
  return (
    <div className="successionCapturedBlueRequirements">
      <header>
        <div>
          <strong>属性因子总星数最低要求</strong>
        </div>
        <b>{usedSlots} / 6 槽</b>
      </header>
      <div className="successionCapturedBlueRequirementGrid">
        {BLUE_FACTOR_KEYS.map((type) => {
          const stars = minimums[type];
          const increased = { ...minimums, [type]: stars + 1 };
          const canIncrease =
            stars < 18 && capturedBlueFactorMinimumSlotCount(increased) <= 6;
          return (
            <div className="successionCapturedBlueRequirement" key={type}>
              <span>{BLUE_FACTOR_LABELS[type]}</span>
              <div>
                <button
                  type="button"
                  aria-label={`降低${BLUE_FACTOR_LABELS[type]}因子总星数`}
                  disabled={disabled || stars <= 0}
                  onClick={() => onChange(type, Math.max(0, stars - 1))}
                >
                  −
                </button>
                <b>{stars}★</b>
                <button
                  type="button"
                  aria-label={`提高${BLUE_FACTOR_LABELS[type]}因子总星数`}
                  disabled={disabled || !canIncrease}
                  onClick={() => onChange(type, stars + 1)}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function rankLabel(value: number) {
  return RANKS[Math.max(0, Math.min(8, value))] || '-';
}

function minimumStarsForRank(base: number, target: number) {
  const raises = Math.max(0, target - base);
  if (!raises) return 0;
  return FACTOR_STEPS[raises] ?? null;
}

function maximumInheritedRank(base: number) {
  return Math.min(7, base + FACTOR_STEPS.length - 1);
}

function minimumRouteRank(base: number) {
  return Math.min(7, Math.max(4, base));
}

function routeMinimumSlotCount(
  uma: SuccessionUma,
  route: Route,
  minimums: AptitudeMinimums,
) {
  return route.aptitudes.reduce((total, type) => {
    const stars = minimumStarsForRank(uma.aptitudes[type], minimums[type]);
    return (
      total +
      (stars === null ? MAX_INHERITANCE_SLOTS + 1 : factorSlotsForStars(stars))
    );
  }, 0);
}

function fitMinimumsForUma(
  minimums: AptitudeMinimums,
  uma: SuccessionUma,
  route: Route,
): AptitudeMinimums {
  const fitted = Object.fromEntries(
    ALL_APTITUDES.map((type) => [
      type,
      Math.max(
        minimumRouteRank(uma.aptitudes[type]),
        Math.min(minimums[type], maximumInheritedRank(uma.aptitudes[type])),
      ),
    ]),
  ) as AptitudeMinimums;

  while (routeMinimumSlotCount(uma, route, fitted) > MAX_INHERITANCE_SLOTS) {
    const reduction = route.aptitudes
      .map((type, index) => {
        if (fitted[type] <= 4) return null;
        const currentStars = minimumStarsForRank(
          uma.aptitudes[type],
          fitted[type],
        );
        const reducedStars = minimumStarsForRank(
          uma.aptitudes[type],
          fitted[type] - 1,
        );
        if (currentStars === null || reducedStars === null) return null;
        const savedSlots =
          factorSlotsForStars(currentStars) - factorSlotsForStars(reducedStars);
        return savedSlots > 0
          ? { type, savedSlots, base: uma.aptitudes[type], index }
          : null;
      })
      .filter(
        (
          item,
        ): item is {
          type: AptitudeKey;
          savedSlots: number;
          base: number;
          index: number;
        } => Boolean(item),
      )
      .sort(
        (a, b) =>
          b.savedSlots - a.savedSlots || b.base - a.base || b.index - a.index,
      )[0];
    if (!reduction) break;
    fitted[reduction.type] -= 1;
  }

  return fitted;
}

function factorSlotsForStars(stars: number) {
  return stars > 0 ? Math.ceil(stars / 3) : 0;
}

function factorAssignmentKey(assignment: FactorAssignment) {
  return [
    assignment.type,
    assignment.stars,
    assignment.free ? 'free' : 'required',
    assignment.unconstrained ? 'unconstrained' : 'typed',
  ].join(':');
}

function effectiveFactorRoleKey(assignment: FactorAssignment) {
  return assignment.unconstrained
    ? `free:${assignment.stars}`
    : `${assignment.type}:${assignment.stars}`;
}

export function inheritanceAllocation(
  target: SuccessionUma,
  selected: FactorKey[],
  targets: InheritanceTargets,
) {
  return selected.map((type) => {
    const base = target.aptitudes[type];
    const targetRank =
      base >= 7 ? base : Math.max(base + 1, targets[type] || base + 1);
    const stars = base >= 7 ? 1 : minimumStarsForRank(base, targetRank) || 1;
    return {
      type,
      base,
      target: targetRank,
      stars,
      slots: factorSlotsForStars(stars),
    };
  });
}

function createTargetFactorPlanEnumerator(
  selected: FactorKey[],
  minimumStars: Partial<Record<FactorKey, number>>,
): TargetFactorPlanEnumerator {
  if (!selected.length) {
    const plan: TargetFactorPlan = {
      assignments: Object.fromEntries(
        TARGET_FACTOR_SLOTS.map((slot) => [
          slot,
          {
            type: 'turf' as const,
            stars: 3 as const,
            free: true,
            unconstrained: true,
          },
        ]),
      ) as Record<LineageSlot, FactorAssignment>,
    };
    return {
      total: 1,
      getRange: (offset, limit) => (offset === 0 && limit > 0 ? [plan] : []),
    };
  }

  const requiredTokenGroups: FactorAssignment[][] = [
    selected.flatMap((type) =>
      Array.from(
        { length: factorSlotsForStars(minimumStars[type] || 1) },
        () => ({ type, stars: 3 as const, free: false }),
      ),
    ),
  ];

  const requiredSlots = requiredTokenGroups[0]?.length || 0;
  const freeSlots = Math.max(0, MAX_INHERITANCE_SLOTS - requiredSlots);
  const freeTokens: FactorAssignment[] = Array.from(
    { length: freeSlots },
    () => ({ type: selected[0], stars: 3, free: true }),
  );

  const plans: TargetFactorPlan[] = [];
  const seenPlans = new Set<string>();
  const assignmentOrderKey = (assignment: FactorAssignment) =>
    assignment.free
      ? `1:free:${assignment.stars}`
      : `0:${String(ALL_APTITUDES.indexOf(assignment.type)).padStart(
          2,
          '0',
        )}:${assignment.stars}`;
  const appendUniquePermutations = (tokens: FactorAssignment[]) => {
    const tokenCounts = new Map<
      string,
      { token: FactorAssignment; count: number }
    >();
    tokens.forEach((token) => {
      const key = token.free
        ? `free:${token.stars}`
        : `${token.type}:${token.stars}:required`;
      const current = tokenCounts.get(key);
      if (current) current.count += 1;
      else tokenCounts.set(key, { token, count: 1 });
    });
    const entries = [...tokenCounts.values()];
    const permutation: FactorAssignment[] = [];
    const visit = () => {
      if (permutation.length === TARGET_FACTOR_SLOTS.length) {
        const key = permutation
          .map((assignment) =>
            assignment.free
              ? `free:${assignment.stars}`
              : `${assignment.type}:${assignment.stars}:required`,
          )
          .join('|');
        if (seenPlans.has(key)) return;
        seenPlans.add(key);
        plans.push({
          assignments: Object.fromEntries(
            TARGET_FACTOR_SLOTS.map((slot, index) => [
              slot,
              permutation[index],
            ]),
          ) as Record<LineageSlot, FactorAssignment>,
        });
        return;
      }
      entries.forEach((entry) => {
        if (!entry.count) return;
        const position = permutation.length;
        const isSecondInUnorderedPair = position === 3 || position === 5;
        if (
          isSecondInUnorderedPair &&
          assignmentOrderKey(permutation[position - 1]) >
            assignmentOrderKey(entry.token)
        ) {
          return;
        }
        entry.count -= 1;
        permutation.push(entry.token);
        visit();
        permutation.pop();
        entry.count += 1;
      });
    };
    visit();
  };

  requiredTokenGroups.forEach((requiredTokens) => {
    appendUniquePermutations([...requiredTokens, ...freeTokens]);
  });

  return {
    total: plans.length,
    getRange: (offset, limit) => plans.slice(offset, offset + limit),
  };
}

type FactorDemand = Partial<Record<FactorKey, number>>;

function factorDemandForUma(
  uma: SuccessionUma,
  route: Route,
  minimums: AptitudeMinimums,
  producedType?: FactorKey,
  factorProductionMinimumRank = 7,
) {
  const demand: FactorDemand = {};
  const impossible: FactorKey[] = [];
  const types = [
    ...new Set([...route.aptitudes, ...(producedType ? [producedType] : [])]),
  ];
  types.forEach((type) => {
    const targetRank = Math.max(
      route.aptitudes.includes(type) ? minimums[type] : 0,
      type === producedType ? factorProductionMinimumRank : 0,
    );
    const stars = minimumStarsForRank(uma.aptitudes[type], targetRank);
    if (
      type === producedType &&
      targetRank < 7 &&
      uma.aptitudes[type] < 7 &&
      stars === 0
    ) {
      // 没有对应红因子时不存在局内继续提升到 A 的触发来源。
      impossible.push(type);
      return;
    }
    if (stars === null) impossible.push(type);
    else if (stars > 0) demand[type] = stars;
  });
  return { demand, impossible };
}

function remainingFactorDemand(
  demand: FactorDemand,
  assignments: Array<{
    type: FactorKey;
    stars: number;
    unconstrained?: boolean;
  }>,
): FactorDemand {
  const remaining: FactorDemand = {};
  ALL_APTITUDES.forEach((type) => {
    const contribution = assignments.reduce(
      (total, assignment) =>
        total +
        (!assignment.unconstrained && assignment.type === type
          ? assignment.stars
          : 0),
      0,
    );
    const value = Math.max(0, (demand[type] || 0) - contribution);
    if (value > 0) remaining[type] = value;
  });
  return remaining;
}

function demandSlotCount(demand: FactorDemand) {
  return ALL_APTITUDES.reduce(
    (total, type) => total + factorSlotsForStars(demand[type] || 0),
    0,
  );
}

function demandSatisfied(
  demand: FactorDemand,
  assignments: Array<{
    type: FactorKey;
    stars: number;
    unconstrained?: boolean;
  }>,
) {
  return ALL_APTITUDES.every((type) => {
    const supplied = assignments.reduce(
      (total, assignment) =>
        total +
        (!assignment.unconstrained && assignment.type === type
          ? assignment.stars
          : 0),
      0,
    );
    return supplied >= (demand[type] || 0);
  });
}

export function pendingParentAptitudeDemandSatisfied(
  demand: Partial<Record<AptitudeKey, number>>,
  parentFactors: Array<{ type: AptitudeKey; stars: number }>,
) {
  return demandSatisfied(demand, parentFactors);
}

type MinimumRequirementBranchInput = {
  parent: Pick<
    CompleteDesignPosition,
    'code' | 'factor' | 'capturedSelectionId'
  >;
  grandparents: [
    Pick<CompleteDesignPosition, 'code' | 'factor' | 'capturedSelectionId'>,
    Pick<CompleteDesignPosition, 'code' | 'factor' | 'capturedSelectionId'>,
  ];
  greatPositions: Array<Pick<CompleteDesignPosition, 'factor'>>;
  parentCareerDemand: FactorDemand;
  trainedGrandparentParents?: [
    [Pick<CapturedFactor, 'type' | 'stars'>, Pick<CapturedFactor, 'type' | 'stars'>] | undefined,
    [Pick<CapturedFactor, 'type' | 'stars'>, Pick<CapturedFactor, 'type' | 'stars'>] | undefined,
  ];
};

function clampMinStars(value: number): 1 | 2 | 3 {
  if (value >= 3) return 3;
  if (value === 2) return 2;
  return 1;
}

/**
 * Compute exact downstream minimum red-factor requirements for every direct
 * position (A/B and AA/AB/BA/BB).
 *
 * - Never forces 3★ when 1★/2★ already keeps downstream generations' aptitudes
 *   satisfiable.
 * - Parent (A/B) only depends on Target's minimum aptitude demand.
 * - Grandparent (AA/AB/BA/BB) depends on Target's minimum aptitude demand (self)
 *   plus its direct child Parent's career aptitude demand (self + 2 direct
 *   parents), ignoring the already-trained grandparent's own past career needs.
 */
export function computeDesignMinimumRequirements(params: {
  targetDemand: FactorDemand;
  probabilityRaiseTypes?: FactorKey[];
  paternal: MinimumRequirementBranchInput;
  maternal: MinimumRequirementBranchInput;
}): Record<string, PositionMinimumRequirement> {
  const { targetDemand, probabilityRaiseTypes, paternal, maternal } = params;
  const raiseTypeSet = new Set(probabilityRaiseTypes || []);
  const result: Record<string, PositionMinimumRequirement> = {};

  const targetContributionMax = (
    pos: Pick<CompleteDesignPosition, 'factor' | 'capturedSelectionId'>,
    type: FactorKey,
  ) => {
    if (pos.factor.free || pos.factor.unconstrained) return 0;
    return pos.factor.type === type ? pos.factor.stars : 0;
  };

  const computeBranch = (
    branch: MinimumRequirementBranchInput,
    otherBranch: MinimumRequirementBranchInput,
  ) => {
    const {
      parent,
      grandparents,
      greatPositions,
      parentCareerDemand,
      trainedGrandparentParents,
    } = branch;
    const otherDirect = [
      otherBranch.parent,
      otherBranch.grandparents[0],
      otherBranch.grandparents[1],
    ];

    // 1. Parent position (A or B): downstream is Target only.
    const parentParentsDemand: FactorDemand = {};
    const parentCombinedDemand: FactorDemand = {};
    let parentSelf: PositionMinimumRequirement['self'];

    ALL_APTITUDES.forEach((type) => {
      const targetNeed = targetDemand[type] || 0;
      if (targetNeed <= 0) return;
      const otherBranchMax = otherDirect.reduce(
        (sum, pos) => sum + targetContributionMax(pos, type),
        0,
      );
      const branchNeed = Math.max(0, targetNeed - otherBranchMax);
      if (branchNeed <= 0) return;

      parentCombinedDemand[type] = Math.min(9, branchNeed);
      const selfMax = targetContributionMax(parent, type);
      const gpsMax =
        targetContributionMax(grandparents[0], type) +
        targetContributionMax(grandparents[1], type);
      const parentOnlyNeed = Math.max(0, branchNeed - selfMax);
      if (parentOnlyNeed > 0) {
        parentParentsDemand[type] = Math.min(6, parentOnlyNeed);
      }
      if (selfMax > 0) {
        const selfNeed = Math.max(0, branchNeed - gpsMax);
        if (selfNeed > 0) {
          parentSelf = { type, minStars: clampMinStars(selfNeed) };
        }
      }
    });

    if (
      !parentSelf &&
      !parent.factor.unconstrained &&
      raiseTypeSet.has(parent.factor.type)
    ) {
      parentSelf = { type: parent.factor.type, minStars: 1 };
    }

    result[parent.code] = {
      ...(parentSelf ? { self: parentSelf } : {}),
      parents: parentParentsDemand,
      combined: parentCombinedDemand,
    };

    // 2. Grandparent positions (AA/AB or BA/BB): downstream is Target (self)
    //    and direct child Parent (self + 2 direct parents).
    grandparents.forEach((gp, gpIndex) => {
      const sibIndex = gpIndex === 0 ? 1 : 0;
      const sib = grandparents[sibIndex];
      const otherFive = [parent, sib, ...otherDirect];

      // 2A. Target minimum requirement on gp self
      const gpTargetType =
        !gp.factor.free && !gp.factor.unconstrained
          ? gp.factor.type
          : undefined;
      let selfNeedForTarget = 0;
      if (gpTargetType && (targetDemand[gpTargetType] || 0) > 0) {
        const otherFiveMax = otherFive.reduce(
          (sum, pos) => sum + targetContributionMax(pos, gpTargetType),
          0,
        );
        selfNeedForTarget = Math.max(
          0,
          (targetDemand[gpTargetType] || 0) - otherFiveMax,
        );
      }
      if (
        selfNeedForTarget === 0 &&
        gpTargetType &&
        raiseTypeSet.has(gpTargetType)
      ) {
        selfNeedForTarget = 1;
      }

      // 2B. Parent career demand on (gp + gp's 2 direct parents)
      const sibTrainedParents = trainedGrandparentParents?.[sibIndex];
      const sibGreat = greatPositions.slice(sibIndex * 2, sibIndex * 2 + 2);
      const ourSideParentNeed: FactorDemand = {};
      ALL_APTITUDES.forEach((type) => {
        const need = parentCareerDemand[type] || 0;
        if (need <= 0) return;
        const sibSelfMax =
          !sib.factor.unconstrained && sib.factor.type === type
            ? sib.factor.stars
            : 0;
        const sibParentsMax = sibTrainedParents
          ? sibTrainedParents.reduce(
              (sum, factor) => sum + (factor.type === type ? factor.stars : 0),
              0,
            )
          : sibGreat.reduce(
              (sum, pos) =>
                sum +
                (!pos.factor.unconstrained && pos.factor.type === type
                  ? pos.factor.stars
                  : 0),
              0,
            );
        const remaining = Math.max(0, need - sibSelfMax - sibParentsMax);
        if (remaining > 0) {
          ourSideParentNeed[type] = Math.min(9, remaining);
        }
      });

      const gpParentsDemand: FactorDemand = {};
      const gpCombinedDemand: FactorDemand = {};
      let gpSelf: PositionMinimumRequirement['self'];

      const selfFixedType =
        selfNeedForTarget > 0 && gpTargetType ? gpTargetType : undefined;
      const candidateSelfType =
        selfFixedType ||
        (!gp.factor.unconstrained ? gp.factor.type : undefined);

      // Compute minimum stars gp self must contribute to parentCareerDemand if
      // gp's 2 direct parent slots alone cannot cover ourSideParentNeed.
      let selfNeedForParent = 0;
      let selfParentType: FactorKey | undefined;
      if (selfFixedType) {
        const needForSame = ourSideParentNeed[selfFixedType] || 0;
        if (needForSame > 0) {
          const otherSlots = ALL_APTITUDES.reduce(
            (sum, type) =>
              type === selfFixedType
                ? sum
                : sum + factorSlotsForStars(ourSideParentNeed[type] || 0),
            0,
          );
          const availParentMax = Math.max(0, 2 - otherSlots) * 3;
          selfNeedForParent = Math.max(0, needForSame - availParentMax);
          selfParentType = selfFixedType;
        }
      } else {
        // Self is free for Target; check whether any single type in
        // ourSideParentNeed forces self to carry it (exceeds available 2 parent slots).
        const preferredTypes = candidateSelfType
          ? [
              candidateSelfType,
              ...ALL_APTITUDES.filter((t) => t !== candidateSelfType),
            ]
          : ALL_APTITUDES;
        preferredTypes.forEach((type) => {
          if (selfNeedForParent > 0) return;
          const need = ourSideParentNeed[type] || 0;
          if (need <= 0) return;
          const otherSlots = ALL_APTITUDES.reduce(
            (sum, other) =>
              other === type
                ? sum
                : sum + factorSlotsForStars(ourSideParentNeed[other] || 0),
            0,
          );
          const availParentMax = Math.max(0, 2 - otherSlots) * 3;
          if (need > availParentMax) {
            selfNeedForParent = need - availParentMax;
            selfParentType = type;
          }
        });
      }

      if (selfFixedType) {
        const minStars = clampMinStars(
          Math.max(selfNeedForTarget, selfNeedForParent),
        );
        gpSelf = { type: selfFixedType, minStars };
        gpCombinedDemand[selfFixedType] = Math.max(
          minStars,
          ourSideParentNeed[selfFixedType] || 0,
        );
      } else if (selfParentType && selfNeedForParent > 0) {
        const minStars = clampMinStars(selfNeedForParent);
        gpSelf = { type: selfParentType, minStars };
        gpCombinedDemand[selfParentType] = Math.max(
          minStars,
          ourSideParentNeed[selfParentType] || 0,
        );
      }

      ALL_APTITUDES.forEach((type) => {
        const need = ourSideParentNeed[type] || 0;
        if (need <= 0) return;
        gpCombinedDemand[type] = Math.max(gpCombinedDemand[type] || 0, need);
        if (gpSelf && gpSelf.type !== type) {
          // Self is locked to a different red factor type, so parents must supply all of `type`.
          gpParentsDemand[type] = Math.min(6, need);
        } else {
          // Self either matches `type` or is free to be `type` (up to 3★).
          const parentOnly = Math.max(0, need - 3);
          if (parentOnly > 0) {
            gpParentsDemand[type] = Math.min(6, parentOnly);
          }
        }
      });

      result[gp.code] = {
        ...(gpSelf ? { self: gpSelf } : {}),
        parents: gpParentsDemand,
        combined: gpCombinedDemand,
      };
    });
  };

  computeBranch(paternal, maternal);
  computeBranch(maternal, paternal);
  return result;
}

export function effectivePositionMinimumRequirement(
  position: Pick<
    CompleteDesignPosition,
    'factor' | 'minimumDemand' | 'minimumRequirement'
  >,
): PositionMinimumRequirement {
  if (position.minimumRequirement) return position.minimumRequirement;
  const self =
    !position.factor.free && !position.factor.unconstrained
      ? { type: position.factor.type, minStars: 1 as const }
      : undefined;
  const parents: FactorDemand = { ...(position.minimumDemand || {}) };
  const combined: FactorDemand = { ...parents };
  if (self) {
    combined[self.type] =
      (combined[self.type] || 0) + self.minStars;
  }
  return {
    ...(self ? { self } : {}),
    parents,
    combined,
  };
}

export function positionMinimumRequirementParts(
  req: PositionMinimumRequirement,
): Array<{ label: string; text: string }> {
  const parts: Array<{ label: string; text: string }> = [];
  if (req.self) {
    parts.push({
      label: '本体',
      text: `${APTITUDE_LABELS[req.self.type]} ≥${req.self.minStars}★`,
    });
  }
  ALL_APTITUDES.forEach((type) => {
    const parentStars = req.parents[type] || 0;
    if (parentStars > 0) {
      parts.push({
        label: '父辈',
        text: `${APTITUDE_LABELS[type]} ≥${parentStars}★`,
      });
    }
  });
  ALL_APTITUDES.forEach((type) => {
    const combinedStars = req.combined[type] || 0;
    if (combinedStars <= 0) return;
    const selfStars = req.self?.type === type ? req.self.minStars : 0;
    const parentStars = req.parents[type] || 0;
    // Skip redundant combined badges when already completely expressed by self-only
    // or parents-only (e.g., self ≥1★ with no parent demand on same type, or
    // parents ≥4★ when self is locked to another type).
    if (parentStars === 0 && selfStars >= combinedStars) return;
    if (selfStars === 0 && req.self && req.self.type !== type && parentStars >= combinedStars) {
      return;
    }
    parts.push({
      label: '本体+父辈',
      text: `${APTITUDE_LABELS[type]} ≥${combinedStars}★`,
    });
  });
  return parts;
}

export function parentFactorFiltersToExtraSearchFilters(
  filters: ParentFactorFilter[],
): {
  extraRedFilters: ExtraRedFactorFilter[];
  extraBlueFilters: ExtraBlueFactorFilter[];
} {
  const extraRedFilters: ExtraRedFactorFilter[] = [];
  const extraBlueFilters: ExtraBlueFactorFilter[] = [];
  filters.forEach((filter) => {
    const stars = Math.max(1, filter.minimumStars);
    const redType = GROUP_ID_TO_APTITUDE_KEY[filter.groupId];
    if (redType) {
      extraRedFilters.push(
        filter.scope === 'self'
          ? { type: redType, minSelfStars: Math.min(3, stars) }
          : { type: redType, minTotalStars: Math.min(9, stars) },
      );
      return;
    }
    const blueInfo = BLUE_GROUP_ID_TO_KEY[filter.groupId];
    if (blueInfo) {
      extraBlueFilters.push(
        filter.scope === 'self'
          ? { type: blueInfo.key, minSelfStars: Math.min(3, stars) }
          : { type: blueInfo.key, minTotalStars: Math.min(9, stars) },
      );
    }
  });
  return { extraRedFilters, extraBlueFilters };
}

export function candidateMatchesExtraFactorFilters(
  candidate: CapturedTrainedUma,
  extraRedFilters: ExtraRedFactorFilter[],
  extraBlueFilters: ExtraBlueFactorFilter[],
): boolean {
  const redFactors = [
    candidate.factor,
    candidate.parents[0].factor,
    candidate.parents[1].factor,
  ];
  for (const filter of extraRedFilters) {
    if (filter.minSelfStars && filter.minSelfStars > 0) {
      if (
        candidate.factor.type !== filter.type ||
        candidate.factor.stars < filter.minSelfStars
      ) {
        return false;
      }
    }
    if (filter.minTotalStars && filter.minTotalStars > 0) {
      const total = redFactors.reduce(
        (sum, factor) => sum + (factor.type === filter.type ? factor.stars : 0),
        0,
      );
      if (total < filter.minTotalStars) return false;
    }
  }

  const blueFactors = [
    candidate.blueFactor,
    candidate.parents[0].blueFactor,
    candidate.parents[1].blueFactor,
  ];
  for (const filter of extraBlueFilters) {
    if (filter.minSelfStars && filter.minSelfStars > 0) {
      if (
        candidate.blueFactor?.type !== filter.type ||
        candidate.blueFactor.stars < filter.minSelfStars
      ) {
        return false;
      }
    }
    if (filter.minTotalStars && filter.minTotalStars > 0) {
      const total = blueFactors.reduce(
        (sum, factor) =>
          sum + (factor && factor.type === filter.type ? factor.stars : 0),
        0,
      );
      if (total < filter.minTotalStars) return false;
    }
  }
  return true;
}

export function parentUmaIdsMatchRequired(
  parentUmaIds: number[],
  requiredParentUmaIds?: number[],
): boolean {
  if (!requiredParentUmaIds?.length) return true;
  const remaining = [...parentUmaIds];
  for (const requiredId of requiredParentUmaIds) {
    const matchIndex = remaining.indexOf(requiredId);
    if (matchIndex < 0) return false;
    remaining.splice(matchIndex, 1);
  }
  return true;
}

export function capturedUmaMatchesGeneratedCandidate(
  candidate: CapturedTrainedUma,
  position: Pick<
    CompleteDesignPosition,
    | 'uma'
    | 'cardId'
    | 'factor'
    | 'minimumDemand'
    | 'minimumRequirement'
    | 'requiredParentUmaIds'
  >,
) {
  if (!position.uma || candidate.umaId !== position.uma.id) return false;
  if (position.cardId && candidate.cardId !== position.cardId) return false;
  if (
    !parentUmaIdsMatchRequired(
      candidate.parents.map((parent) => parent.umaId),
      position.requiredParentUmaIds,
    )
  ) {
    return false;
  }
  const req = effectivePositionMinimumRequirement(position);
  if (req.self) {
    if (
      candidate.factor.type !== req.self.type ||
      candidate.factor.stars < req.self.minStars
    ) {
      return false;
    }
  }

  const directParentFactors = candidate.parents.map((parent) => parent.factor);
  if (!demandSatisfied(req.parents, directParentFactors)) {
    return false;
  }

  const allThreeFactors = [candidate.factor, ...directParentFactors];
  if (!demandSatisfied(req.combined, allThreeFactors)) {
    return false;
  }
  return true;
}

function FactorIcon({
  type,
  compact = false,
}: {
  type: AptitudeKey;
  compact?: boolean;
}) {
  return (
    <img
      className={`successionFactorIcon ${compact ? 'compact' : ''}`}
      src={assetUrl(FACTOR_ICON_PATHS[type])}
      alt={`${APTITUDE_LABELS[type]}因子`}
    />
  );
}

function RankIcon({
  value,
  compact = false,
}: {
  value: number;
  compact?: boolean;
}) {
  const rank = rankLabel(value);
  const path = RANK_ICON_PATHS[rank];
  return path ? (
    <img
      className={`successionRankIcon ${compact ? 'compact' : ''}`}
      src={assetUrl(path)}
      alt={rank}
    />
  ) : (
    <strong className="successionRankFallback">{rank}</strong>
  );
}

function UmaPortrait({
  uma,
  large = false,
}: {
  uma?: SuccessionUma;
  large?: boolean;
}) {
  if (!uma) {
    return (
      <PlannerPortrait
        alt="未知马娘"
        size={large ? 'large' : 'medium'}
        className={`successionPortrait empty ${large ? 'large' : ''}`}
        fallback="?"
      />
    );
  }
  return uma.icon ? (
    <PlannerPortrait
      path={characterIconPath(uma.id)}
      alt={uma.name}
      size={large ? 'large' : 'medium'}
      className={`successionPortrait ${large ? 'large' : ''}`}
    />
  ) : (
    <PlannerPortrait
      alt={uma.name}
      size={large ? 'large' : 'medium'}
      className={`successionPortrait fallback ${large ? 'large' : ''}`}
      fallback={uma.name.slice(0, 1)}
    />
  );
}

export function UmaAptitudeRows({
  uma,
  picker = false,
  baseAptitudes,
}: {
  uma: Pick<SuccessionUma, 'aptitudes'>;
  picker?: boolean;
  baseAptitudes?: SuccessionUma['aptitudes'];
}) {
  return (
    <div
      role="group"
      aria-label="适应性"
      className={`successionAptitudeRows ${picker ? 'picker' : 'compact'}`}
    >
      {APTITUDE_GROUPS.map((group) => (
        <div
          className="successionAptitudeRow"
          aria-label={group.label}
          key={group.label}
        >
          <div>
            {group.types.map((type) => {
              const base = baseAptitudes?.[type];
              const changed = base !== undefined && base !== uma.aptitudes[type];
              return (
                <span
                  key={type}
                  className={changed ? 'successionAptitudeChanged' : undefined}
                  title={changed
                    ? `${APTITUDE_LABELS[type]}：${rankLabel(base)} → ${rankLabel(uma.aptitudes[type])}`
                    : APTITUDE_LABELS[type]}
                >
                  <small>{APTITUDE_SHORT_LABELS[type]}</small>
                  <RankIcon value={uma.aptitudes[type]} compact />
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function compatibilityTitle(compatibility: PositionCompatibilityScore) {
  if (compatibility.inheritedTotal === undefined) {
    const relationLabel = (compatibility.relationNames || []).join('、');
    const racePartnerName = compatibility.relationNames?.at(-1);
    const g1Label =
      compatibility.g1Source === 'detailed' && racePartnerName
        ? `和${racePartnerName}的胜鞍共同 G1`
        : '路线估算共同 G1';
    return `${relationLabel}相性 ${compatibility.base} + ${g1Label} ${compatibility.g1Count} 场 × ${G1_COMPATIBILITY_POINTS} = ${compatibility.total}`;
  }

  const ancestorDetails = (compatibility.ancestorDetails || []).filter(
    (detail) => detail.umaName,
  );
  const targetName = compatibility.relationNames?.[0] || '目标马娘';
  const totalParts = [compatibility.ownTotal || 0];
  if (compatibility.coParentName) {
    totalParts.push(compatibility.coParentTotal || 0);
  }
  if (ancestorDetails.length) {
    totalParts.push(compatibility.inheritedTotal || 0);
  }
  return [
    `自身：与${targetName}相性 ${compatibility.base}`,
    ...(compatibility.coParentName
      ? [
          `亲代：与${compatibility.coParentLabel || '另一亲代'} ${compatibility.coParentName}基础相性 ${compatibility.coParentBase || 0}\n${compatibility.coParentG1Source === 'detailed' ? '双亲胜鞍' : '双亲路线估算胜鞍'}：共同 G1 ${compatibility.coParentG1Count || 0} 场 × ${G1_COMPATIBILITY_POINTS}；小计 ${compatibility.coParentTotal || 0}`,
        ]
      : []),
    ...ancestorDetails.map(
      (detail) =>
        `${detail.label}：${detail.umaName || ''}基础相性 ${detail.base}\n${detail.g1Source === 'detailed' && detail.umaName ? `和${detail.umaName}的胜鞍` : '路线估算胜鞍'}：共同 G1 ${detail.g1Count} 场 × ${G1_COMPATIBILITY_POINTS} = ${detail.total}`,
    ),
    `总计：${totalParts.join(' + ')} = ${compatibility.total}`,
  ].join('\n');
}

function UmaSelect({
  label,
  value,
  onChange,
  required = false,
  exclude = [],
  compatibility,
  footer,
  modeSelector,
  openRequest,
  displayOnly = false,
  onClear,
  titleActions,
  portrait,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  required?: boolean;
  exclude?: number[];
  compatibility?: PositionCompatibilityScore;
  footer?: ReactNode;
  modeSelector?: ReactNode;
  openRequest?: number;
  displayOnly?: boolean;
  onClear?: () => void;
  titleActions?: ReactNode;
  portrait?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = data.umas.find((uma) => uma.id === value);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const options = data.umas.filter((uma) => {
    if (uma.id === value) return true;
    return (
      !normalizedQuery ||
      uma.name.toLocaleLowerCase().includes(normalizedQuery) ||
      String(uma.id).includes(normalizedQuery)
    );
  });

  const chooseUma = (umaId: number) => {
    onChange(umaId);
    setOpen(false);
  };
  const clearSearch = () => setQuery('');

  useEffect(() => {
    if (openRequest === undefined || openRequest <= 0) return;
    setOpen(true);
  }, [openRequest]);

  return (
    <>
      <SuccessionPickerTrigger
        label={label}
        selected={Boolean(selected)}
        required={required}
        disabled={displayOnly}
        portrait={selected ? portrait || <UmaPortrait uma={selected} /> : null}
        trailing={
          compatibility ? (
            <span
              className="successionUmaCompatibility"
              title={compatibilityTitle(compatibility)}
            >
              <small>相性</small>
              <strong>{compatibility.total}</strong>
            </span>
          ) : null
        }
        titleActions={titleActions}
        modeSelector={modeSelector}
        footer={footer}
        onOpen={() => setOpen(true)}
        onClear={
          !displayOnly || onClear
            ? () => (onClear ? onClear() : onChange(0))
            : undefined
        }
      >
        {selected ? (
          <>
            <strong>{selected.name}</strong>
            <UmaAptitudeRows uma={selected} />
          </>
        ) : null}
      </SuccessionPickerTrigger>

      {open ? (
        <SuccessionPickerDialog
          ariaLabel={`选择${label}`}
          title={`正在选择${label}`}
          onClose={() => setOpen(false)}
          searchValue={query}
          searchPlaceholder="搜索马娘名称"
          searchAriaLabel={`搜索${label}`}
          onSearchChange={setQuery}
          meta={
            <>
              <span>找到 {options.length} 位马娘</span>
              {query ? (
                <button type="button" onClick={clearSearch}>
                  清空搜索
                </button>
              ) : null}
              {!required && value !== 0 ? (
                <button type="button" onClick={() => chooseUma(0)}>
                  设为不固定
                </button>
              ) : null}
            </>
          }
          bodyClassName="successionPickerGrid"
        >
          {options.length ? (
            options.map((uma) => {
              const selected = uma.id === value;
              const occupied = !selected && exclude.includes(uma.id);
              return (
                <PlannerSelectionCard
                  key={uma.id}
                  portrait={<UmaPortrait uma={uma} large />}
                  title={uma.name}
                  details={<UmaAptitudeRows uma={uma} picker />}
                  selected={selected}
                  occupied={occupied}
                  onClick={() => chooseUma(uma.id)}
                />
              );
            })
          ) : (
            <div className="successionPickerEmpty">
              <strong>没有符合条件的马娘</strong>
              <p>尝试修改搜索词，或清空搜索。</p>
              <button type="button" onClick={clearSearch}>
                清空搜索
              </button>
            </div>
          )}
        </SuccessionPickerDialog>
      ) : null}
    </>
  );
}

function BranchRouteCard({
  branch,
  route,
  minimums,
  uma,
  onRouteChange,
  onMinimumChange,
  settingLabel,
  compact = false,
  trained = false,
  followsDefault = false,
  onReset,
}: {
  branch: BranchKey;
  route: Route;
  minimums: AptitudeMinimums;
  uma?: SuccessionUma;
  onRouteChange: (value: string) => void;
  onMinimumChange: (type: AptitudeKey, value: number) => void;
  settingLabel?: string;
  compact?: boolean;
  trained?: boolean;
  followsDefault?: boolean;
  onReset?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const branchLabel = branch === 'paternal' ? '父系' : '母系';
  const displayLabel = settingLabel || branchLabel;
  const routeFactorRequirements = uma
    ? route.aptitudes
        .map((type) => ({
          type,
          stars: minimumStarsForRank(uma.aptitudes[type], minimums[type]),
        }))
        .filter(
          (item): item is { type: AptitudeKey; stars: number } =>
            item.stars !== null && item.stars > 0,
        )
    : [];
  useAndroidBack(open, () => setOpen(false), ANDROID_BACK_PRIORITY.MODAL);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <>
      <div
        className={`successionRouteCard ${branch}${compact ? ' compact' : ''}`}
      >
        <button
          type="button"
          className="successionRouteSummaryButton"
          aria-label={`设置${displayLabel}赛程`}
          onClick={() => setOpen(true)}
        >
          <header>
            <span className={compact ? '' : 'successionDefaultRouteLabel'}>
              {trained
                ? '育成赛程'
                : compact
                  ? '单独赛程'
                  : `${branchLabel}默认赛程`}
            </span>
            <strong>
              {route.id === 'none' ? '暂不规划' : route.shortName}
            </strong>
          </header>
          <div className="successionRouteSummaryNeeds">
            {trained ? (
              <span>{route.g1Count} 场 G1</span>
            ) : route.aptitudes.length ? (
              route.aptitudes.map((type) => (
                <span key={type}>
                  <b>{APTITUDE_LABELS[type]}</b>
                  <i>≥</i>
                  <RankIcon value={minimums[type]} compact />
                </span>
              ))
            ) : (
              <span>不设置赛程适性要求</span>
            )}
          </div>
        </button>
      </div>

      {open && (
        <div
          className="successionInheritanceModalOverlay"
          role="presentation"
          onClick={(event) => {
            if (event.currentTarget === event.target) setOpen(false);
          }}
        >
          <section
            className="successionInheritanceModal successionRouteModal"
            role="dialog"
            aria-modal="true"
            aria-label={`设置${displayLabel}赛程`}
          >
            <header>
              <div>
                <span>RACE SCHEDULE</span>
                <h3>{displayLabel}赛程设置</h3>
              </div>
              <button
                type="button"
                aria-label={`关闭${displayLabel}赛程设置`}
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="successionRouteModalBody">
              <section className="successionRouteModalPresets">
                <header>
                  <strong>选择赛程</strong>
                  <span>
                    {trained
                      ? '用来算共同 G1 相性'
                      : '按赛程决定需要的适性'}
                  </span>
                </header>
                <div role="radiogroup" aria-label={`${displayLabel}赛程`}>
                  {ROUTES.map((item) => (
                    <button
                      type="button"
                      role="radio"
                      className={item.id === route.id ? 'selected' : ''}
                      aria-checked={item.id === route.id}
                      onClick={() => onRouteChange(item.id)}
                      key={item.id}
                    >
                      <strong>
                        {item.id === 'none' ? '不规划' : item.shortName}
                      </strong>
                      <small>{item.g1Count} 场 G1</small>
                    </button>
                  ))}
                </div>
              </section>
              {trained ? (
                <div className="successionRouteModalEmpty">
                  已育成马娘只用这里的赛程算共同 G1，不会再反推适性因子。
                </div>
              ) : route.aptitudes.length ? (
                <section className="successionRouteAptitudeMinimums">
                  <header>
                    <strong>设置比赛的最低适应性</strong>
                    <span>
                      {uma
                        ? `因子槽位 ${routeMinimumSlotCount(uma, route, minimums)} / ${MAX_INHERITANCE_SLOTS}`
                        : '不够的适性会用父辈和祖辈的红因子补齐'}
                    </span>
                  </header>
                  <div>
                    {APTITUDE_GROUPS.map((group) => {
                      const types = group.types.filter((type) =>
                        route.aptitudes.includes(type),
                      );
                      if (!types.length) return null;
                      return (
                        <section key={group.label}>
                          <span>{group.label}</span>
                          <div>
                            {types.map((type) => (
                              <div key={type}>
                                <strong>{APTITUDE_LABELS[type]}</strong>
                                <div
                                  role="radiogroup"
                                  aria-label={`${displayLabel}${APTITUDE_LABELS[type]}最低适性`}
                                >
                                  {[7, 6, 5, 4].map((value) => {
                                    const maximum = uma
                                      ? maximumInheritedRank(
                                          uma.aptitudes[type],
                                        )
                                      : 7;
                                    const minimum = uma
                                      ? minimumRouteRank(uma.aptitudes[type])
                                      : 4;
                                    const belowBase = value < minimum;
                                    const exceedsRank = value > maximum;
                                    const proposedMinimums = {
                                      ...minimums,
                                      [type]: value,
                                    };
                                    const currentSlots = uma
                                      ? routeMinimumSlotCount(
                                          uma,
                                          route,
                                          minimums,
                                        )
                                      : 0;
                                    const proposedSlots = uma
                                      ? routeMinimumSlotCount(
                                          uma,
                                          route,
                                          proposedMinimums,
                                        )
                                      : 0;
                                    const exceedsSlots = Boolean(
                                      uma &&
                                        proposedSlots > MAX_INHERITANCE_SLOTS &&
                                        proposedSlots > currentSlots,
                                    );
                                    const unavailable =
                                      belowBase || exceedsRank || exceedsSlots;
                                    const unavailableReason = belowBase
                                      ? `不能低于先天${rankLabel(uma!.aptitudes[type])}适性`
                                      : exceedsRank
                                        ? `最高只能提升至${rankLabel(maximum)}`
                                        : exceedsSlots
                                          ? `所有适性合计超过${MAX_INHERITANCE_SLOTS}个因子槽位`
                                          : '';
                                    return (
                                      <button
                                        type="button"
                                        role="radio"
                                        className={
                                          minimums[type] === value
                                            ? 'selected'
                                            : ''
                                        }
                                        disabled={unavailable}
                                        aria-checked={minimums[type] === value}
                                        aria-label={`${APTITUDE_LABELS[type]}最低${rankLabel(value)}${unavailableReason ? `，${unavailableReason}` : ''}`}
                                        title={
                                          unavailableReason
                                            ? uma && exceedsRank
                                              ? `先天${rankLabel(uma.aptitudes[type])}，${unavailableReason}`
                                              : unavailableReason
                                            : undefined
                                        }
                                        onClick={() =>
                                          onMinimumChange(type, value)
                                        }
                                        key={value}
                                      >
                                        <RankIcon value={value} compact />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </section>
              ) : (
                <div className="successionRouteModalEmpty">
                  当前不规划赛程，不限制场地和距离适性。
                </div>
              )}
            </div>
            <footer className="successionRouteModalFooter">
              <div className="successionRouteFactorSummary">
                <strong>{trained ? '记录用途' : '需要的因子'}</strong>
                {trained ? (
                  <em>按实际赛程计算共同 G1 与继承相性</em>
                ) : uma ? (
                  routeFactorRequirements.length ? (
                    routeFactorRequirements.map((item) => (
                      <span key={item.type}>
                        <FactorIcon type={item.type} compact />
                        <b>{item.stars}★</b>
                      </span>
                    ))
                  ) : (
                    <em>无需额外适性因子</em>
                  )
                ) : (
                  <em>选择具体马娘后显示</em>
                )}
              </div>
              <div className="successionRouteModalActions">
                {onReset && !followsDefault && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      onReset();
                      setOpen(false);
                    }}
                  >
                    恢复默认
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)}>
                  完成
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

function TrainedRedFactorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: Pick<FactorAssignment, 'type' | 'stars'>;
  onChange: (value: Pick<FactorAssignment, 'type' | 'stars'>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftType, setDraftType] = useState<FactorKey>(value?.type || 'turf');
  const [draftStars, setDraftStars] = useState<1 | 2 | 3>(value?.stars || 3);
  const openEditor = () => {
    setDraftType(value?.type || 'turf');
    setDraftStars(value?.stars || 3);
    setOpen(true);
  };

  useAndroidBack(open, () => setOpen(false), ANDROID_BACK_PRIORITY.MODAL);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`successionTrainedFactorButton${value ? ' configured' : ''}`}
        aria-label={`设置${label}的红因子`}
        onClick={openEditor}
      >
        <span>红因子</span>
        {value ? (
          <strong>
            <FactorIcon type={value.type} compact />
            <b>{value.stars}★</b>
          </strong>
        ) : (
          <em>未设置</em>
        )}
      </button>
      {open && (
        <div
          className="successionInheritanceModalOverlay"
          role="presentation"
          onClick={(event) => {
            if (event.currentTarget === event.target) setOpen(false);
          }}
        >
          <section
            className="successionInheritanceModal successionTrainedFactorModal"
            role="dialog"
            aria-modal="true"
            aria-label={`设置${label}的红因子`}
          >
            <header>
              <div>
                <span>TRAINED RED FACTOR</span>
                <h3>{label}的红因子</h3>
              </div>
              <button
                type="button"
                aria-label="关闭红因子设置"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="successionTrainedFactorModalBody">
              <section>
                <strong>因子属性</strong>
                <div className="successionTrainedFactorTypes">
                  {APTITUDE_GROUPS.map((group) => (
                    <div key={group.label}>
                      <span>{group.label}</span>
                      <div>
                        {group.types.map((type) => (
                          <button
                            type="button"
                            className={draftType === type ? 'selected' : ''}
                            aria-pressed={draftType === type}
                            onClick={() => setDraftType(type)}
                            key={type}
                          >
                            <FactorIcon type={type} compact />
                            <b>{APTITUDE_LABELS[type]}</b>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <strong>因子星级</strong>
                <div
                  className="successionTrainedFactorStars"
                  role="radiogroup"
                  aria-label="红因子星级"
                >
                  {([1, 2, 3] as const).map((stars) => (
                    <button
                      type="button"
                      role="radio"
                      className={draftStars === stars ? 'selected' : ''}
                      aria-checked={draftStars === stars}
                      onClick={() => setDraftStars(stars)}
                      key={stars}
                    >
                      {stars}★
                    </button>
                  ))}
                </div>
              </section>
              <footer>
                <span>
                  当前：
                  <FactorIcon type={draftType} compact />
                  {APTITUDE_LABELS[draftType]} {draftStars}★
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ type: draftType, stars: draftStars });
                    setOpen(false);
                  }}
                >
                  保存
                </button>
              </footer>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function TrainedLineageMemberEditor({
  label,
  branch,
  member,
  exclude,
  onChange,
}: {
  label: string;
  branch: BranchKey;
  member: TrainedLineageMember;
  exclude: number[];
  onChange: (member: TrainedLineageMember) => void;
}) {
  const uma = data.umas.find((candidate) => candidate.id === member.umaId);
  const route = ROUTES.find((item) => item.id === member.routeId) || ROUTES[0];
  return (
    <div className="successionTrainedMemberEditor">
      <UmaSelect
        label={label}
        value={member.umaId}
        required
        exclude={exclude}
        onChange={(umaId) => onChange({ ...member, umaId })}
        footer={
          uma ? (
            <div className="successionLineageUmaDetails trained">
              <TrainedRedFactorInput
                label={`${label}（${uma.name}）`}
                value={member.factor}
                onChange={(factor) => onChange({ ...member, factor })}
              />
              <BranchRouteCard
                branch={branch}
                route={route}
                minimums={DEFAULT_APTITUDE_MINIMUMS}
                uma={uma}
                settingLabel={`${label}（${uma.name}）`}
                compact
                trained
                onRouteChange={(routeId) => onChange({ ...member, routeId })}
                onMinimumChange={() => undefined}
              />
            </div>
          ) : null
        }
      />
    </div>
  );
}

function TrainedUmaSettingModal({
  slot,
  branch,
  currentUmaId,
  defaultRouteId,
  existing,
  exclude,
  onSave,
  onClose,
}: {
  slot: LineageSlot;
  branch: BranchKey;
  currentUmaId: number;
  defaultRouteId: string;
  existing?: TrainedUmaSetting;
  exclude: number[];
  onSave: (setting: TrainedUmaSetting) => void;
  onClose: () => void;
}) {
  const createMember = (umaId = 0): TrainedLineageMember => ({
    umaId,
    factor: { type: 'turf', stars: 3 },
    routeId: defaultRouteId,
  });
  const [setting, setSetting] = useState<TrainedUmaSetting>(
    existing || {
      self: createMember(currentUmaId),
      parents: [createMember(), createMember()],
    },
  );
  const members = [setting.self, ...setting.parents];
  const memberIds = members.map((member) => member.umaId).filter(Boolean);
  const complete = memberIds.length === 3 && new Set(memberIds).size === 3;
  const updateMember = (index: number, member: TrainedLineageMember) => {
    if (index === 0) {
      setSetting((current) => ({ ...current, self: member }));
      return;
    }
    setSetting((current) => ({
      ...current,
      parents: current.parents.map((item, parentIndex) =>
        parentIndex === index - 1 ? member : item,
      ) as [TrainedLineageMember, TrainedLineageMember],
    }));
  };
  const parentCodes = [`${SLOT_CODES[slot]}A`, `${SLOT_CODES[slot]}B`];
  const renderMemberEditor = (member: TrainedLineageMember, index: number) => {
    const allowedCurrentIds = new Set(memberIds);
    const memberExclude = [
      ...(index === 0
        ? exclude.filter((id) => !allowedCurrentIds.has(id))
        : []),
      ...members
        .filter((_, memberIndex) => memberIndex !== index)
        .map((item) => item.umaId)
        .filter(Boolean),
    ];
    return (
      <TrainedLineageMemberEditor
        label={
          index === 0
            ? `${SLOT_LABELS[slot]}本人`
            : `父辈 ${parentCodes[index - 1]}`
        }
        branch={branch}
        member={member}
        exclude={[...new Set(memberExclude)]}
        onChange={(value) => updateMember(index, value)}
      />
    );
  };

  useAndroidBack(true, onClose, ANDROID_BACK_PRIORITY.MODAL);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div
      className="successionInheritanceModalOverlay"
      role="presentation"
      onClick={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        className="successionInheritanceModal successionTrainedUmaModal"
        role="dialog"
        aria-modal="true"
        aria-label={`设置${SLOT_LABELS[slot]}已育成马娘`}
      >
        <header>
          <div>
            <span>TRAINED UMAMUSUME</span>
            <h3>设置{SLOT_LABELS[slot]}已育成马娘</h3>
          </div>
          <button
            type="button"
            aria-label="关闭已育成马娘设置"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="successionTrainedUmaModalBody">
          <div className="successionTrainedUmaTree">
            <div className="successionTrainedUmaTreeRoot">
              {renderMemberEditor(members[0], 0)}
            </div>
            <div className="successionTrainedUmaTreeChildren">
              {members.slice(1).map((member, index) => (
                <div className="successionTrainedUmaTreeChild" key={index}>
                  {renderMemberEditor(member, index + 1)}
                </div>
              ))}
            </div>
          </div>
        </div>
        <footer className="successionTrainedUmaModalFooter">
          <span>
            {complete
              ? '本体和两位父辈都选好了，保存后这一支就按你的配置算。'
              : '请先选好本体和两位不同的父辈马娘。'}
          </span>
          <div>
            <button type="button" className="secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              disabled={!complete}
              onClick={() => complete && onSave(setting)}
            >
              保存已育成马娘
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function capturedSetting(
  candidate: CapturedTrainedUma,
  routeId: string,
): TrainedUmaSetting {
  const member = (value: CapturedLineageMember): TrainedLineageMember => ({
    umaId: value.umaId,
    cardId: value.cardId,
    rarity: value.rarity,
    raceClothId: value.raceClothId,
    factor: { type: value.factor.type, stars: value.factor.stars },
    routeId,
    winSaddleIds: value.winSaddleIds,
  });
  return {
    self: member(candidate),
    parents: [member(candidate.parents[0]), member(candidate.parents[1])],
    source: candidate.source,
    selectionId: candidate.selectionId,
    viewerId: candidate.viewerId,
    ownerName: candidate.ownerName,
  };
}

function FixedDressPickerModal({
  umaId,
  selectedCardId,
  onSelect,
  onClose,
}: {
  umaId: number;
  selectedCardId?: number;
  onSelect: (cardId?: number) => void;
  onClose: () => void;
}) {
  useAndroidBack(true, onClose, ANDROID_BACK_PRIORITY.MODAL);
  const uma = data.umas.find((candidate) => candidate.id === umaId);
  const dresses = Object.values(UMDB.cards)
    .flatMap((card: any) => {
      const cardId = Number(card?.id || 0);
      return cardId && baseCharaId(cardId) === umaId
        ? [{ cardId, name: String(card?.name || '默认衣装') }]
        : [];
    })
    .sort((left, right) => left.cardId - right.cardId);

  return (
    <div className="successionPickerOverlay" onMouseDown={onClose}>
      <section
        className="successionPickerDialog successionFixedDressDialog"
        role="dialog"
        aria-modal="true"
        aria-label={`选择${uma?.name || '马娘'}固定衣装`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="successionPickerHeader">
          <div>
            <h3>固定衣装</h3>
            <p>选择后，计算只会使用这名角色的指定换皮。</p>
          </div>
          <button
            type="button"
            className="successionPickerClose"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="successionFixedDressGrid">
          {dresses.map((dress) => {
            const selected = selectedCardId === dress.cardId;
            const iconPath = plannedDressIconPath(dress.cardId);
            return (
              <button
                type="button"
                className={`successionFixedDressOption${selected ? ' selected' : ''}`}
                aria-pressed={selected}
                onClick={() => {
                  onSelect(dress.cardId);
                  onClose();
                }}
                key={dress.cardId}
              >
                <span className="successionFixedDressPortrait">
                  {iconPath ? (
                    <AssetIcon
                      path={iconPath}
                      alt={dress.name}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <UmaPortrait uma={uma} />
                  )}
                </span>
                <strong>{dress.name}</strong>
                {selected ? <Check size={15} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
        <footer className="successionFixedDressFooter">
          <button
            type="button"
            disabled={!selectedCardId}
            onClick={() => {
              onSelect(undefined);
              onClose();
            }}
          >
            取消固定衣装
          </button>
        </footer>
      </section>
    </div>
  );
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand('copy');
  input.remove();
  if (!copied) throw new Error('copy failed');
}

function CapturedMemberPortrait({ member }: { member: CapturedLineageMember }) {
  const path = umaSkinIconPath(
    member.cardId,
    member.rarity,
    member.raceClothId,
  );
  const uma = data.umas.find((candidate) => candidate.id === member.umaId);
  return (
    <PlannerPortrait
      path={path}
      alt={member.name}
      size="large"
      fallback={<UmaPortrait uma={uma} large />}
    />
  );
}

function CompleteDesignPositionPortrait({
  position,
}: {
  position: CompleteDesignPosition;
}) {
  if (!position.cardId) {
    return <UmaPortrait uma={position.uma} />;
  }
  const path = umaSkinIconPath(
    position.cardId,
    position.rarity,
    position.raceClothId,
  );
  return path ? (
    <PlannerPortrait
      path={path}
      alt={position.uma?.name || '未知马娘'}
      className="successionPortrait"
      fallback={<UmaPortrait uma={position.uma} />}
    />
  ) : (
    <UmaPortrait uma={position.uma} />
  );
}

function capturedMemberSummaryFactors(
  member: CapturedLineageMember,
): PlannerFactor[] {
  const scenarioFactors = capturedScenarioFactors(member.inheritanceFactors);
  const otherWhiteFactorCount = Math.max(
    0,
    member.whiteFactorCount - scenarioFactors.length,
  );
  return [
    ...(member.blueFactor
      ? [
          {
            id: member.blueFactor.id,
            name: member.blueFactor.name,
            stars: member.blueFactor.stars,
            tone: 'stat' as const,
          },
        ]
      : []),
    {
      id: member.factor.id,
      name: APTITUDE_LABELS[member.factor.type],
      stars: member.factor.stars,
      tone: 'aptitude' as const,
    },
    ...(member.uniqueFactorStars
      ? [
          {
            id: `unique:${member.trainedCharaId}`,
            name: '固有',
            stars: member.uniqueFactorStars,
            tone: 'unique' as const,
          },
        ]
      : []),
    ...scenarioFactors.map((factor) => ({
      id: factor.id,
      name: factor.name,
      stars: factor.stars,
      tone: 'white' as const,
      title: '剧本因子',
    })),
    ...(otherWhiteFactorCount > 0
      ? [
          {
            id: `white:${member.trainedCharaId}`,
            name: '白因子',
            count: otherWhiteFactorCount,
            tone: 'white' as const,
          },
        ]
      : []),
  ];
}

export function capturedScenarioFactors(
  factors: CapturedInheritanceFactor[],
  factorMeta: Record<number, SuccessionFactorMeta> = UMDB.successionFactorMeta,
) {
  return factors.flatMap((factor) => {
    const meta = factorMeta[factor.id];
    return meta?.factorType === 6
      ? [{ id: factor.id, name: meta.name, stars: factor.stars }]
      : [];
  });
}

function CapturedMemberDetails({ member }: { member: CapturedLineageMember }) {
  return (
    <div className="successionCapturedMemberDetails">
      <PlannerFactorList
        factors={capturedMemberSummaryFactors(member)}
        compact
      />
    </div>
  );
}

export function capturedDetailFactorOrder(
  factors: CapturedInheritanceFactor[],
  blueFactorId: number | undefined,
  aptitudeFactorId: number,
  factorMeta: Record<number, SuccessionFactorMeta> = {},
) {
  const remainingFactors = factors.filter(
    (factor) => factor.id !== blueFactorId && factor.id !== aptitudeFactorId,
  );
  const isUnique = (factor: CapturedInheritanceFactor) =>
    factor.id >= 10_000_000 || factorMeta[factor.id]?.factorType === 3;
  return [
    ...remainingFactors.filter(isUnique),
    ...remainingFactors.filter((factor) => !isUnique(factor)),
  ];
}

function capturedMemberDetailFactors(
  member: CapturedLineageMember,
): SuccessionFactorDetailFactor[] {
  const factorMeta = UMDB.successionFactorMeta as Record<
    number,
    SuccessionFactorMeta
  >;
  const remainingFactors = capturedDetailFactorOrder(
    member.inheritanceFactors,
    member.blueFactor?.id,
    member.factor.id,
    factorMeta,
  );
  return [
    ...(member.blueFactor
      ? [
          {
            id: member.blueFactor.id,
            name: member.blueFactor.name,
            stars: member.blueFactor.stars,
            tone: 'stat' as const,
          },
        ]
      : []),
    {
      id: member.factor.id,
      name: APTITUDE_LABELS[member.factor.type],
      stars: member.factor.stars,
      tone: 'aptitude' as const,
    },
    ...remainingFactors.map((factor): SuccessionFactorDetailFactor => {
      const meta = factorMeta[factor.id];
      return {
        id: factor.id,
        name: meta?.name || `因子 ${factor.id}`,
        stars: factor.stars,
        tone:
          meta?.factorType === 3
            ? 'unique'
            : meta?.factorType === 5
              ? 'race'
              : ('white' as const),
      };
    }),
  ];
}

function CapturedUmaDetailModal({
  candidate,
  onSelect,
  onClose,
}: {
  candidate: CapturedTrainedUma;
  onSelect?: () => void;
  onClose: () => void;
}) {
  const { isFavorite, toggleFavorite } = useFavoriteParents();
  const members = [
    { label: '本体', member: candidate },
    { label: '父辈 1', member: candidate.parents[0] },
    { label: '父辈 2', member: candidate.parents[1] },
  ];
  const ownerLabel =
    candidate.source === 'own' ? '自己' : candidate.ownerName || '未知玩家';
  return (
    <SuccessionFactorDetailModal
      ariaLabel={`${ownerLabel}的${candidate.name}全部因子`}
      title={`${ownerLabel}的${candidate.name}`}
      description={`${
        candidate.source === 'own'
          ? '自己的马娘'
          : `借用 · ${candidate.ownerName}`
      } · 完整因子与父辈`}
      members={members.map(({ label, member }) => ({
        key: `${label}:${member.trainedCharaId}:${member.cardId}`,
        label,
        name: member.name,
        portrait: <CapturedMemberPortrait member={member} />,
        factors: capturedMemberDetailFactors(member),
      }))}
      favorite={isFavorite(candidate)}
      onToggleFavorite={() => toggleFavorite(candidate)}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}

function CapturedUmaPickerModal({
  slot,
  candidates,
  plannedUmaId,
  exclude,
  routeId,
  compatibilityPreviews,
  onSave,
  onClose,
}: {
  slot: LineageSlot;
  candidates: CapturedTrainedUma[];
  plannedUmaId: number;
  exclude: number[];
  routeId: string;
  compatibilityPreviews: (
    candidate: CapturedTrainedUma,
  ) => CapturedCompatibilityPreview[];
  onSave: (setting: TrainedUmaSetting) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [sourceTab, setSourceTab] = useState<
    'all' | 'favorite' | 'own' | 'rental'
  >('all');
  const [visibleCount, setVisibleCount] = useState(CAPTURED_PICKER_LAZY_BATCH);
  const [detailCandidate, setDetailCandidate] = useState<CapturedTrainedUma>();
  const { isFavorite, toggleFavorite } = useFavoriteParents();
  const keyword = search.trim().toLowerCase();
  const excluded = new Set(exclude);
  const eligible = candidates.filter((candidate) => {
    if (candidate.umaId !== plannedUmaId) return false;
    const memberIds = [
      candidate.umaId,
      candidate.parents[0].umaId,
      candidate.parents[1].umaId,
    ];
    return !memberIds.some((id) => excluded.has(id));
  });
  const tabCounts = {
    all: eligible.length,
    favorite: eligible.filter((candidate) => isFavorite(candidate)).length,
    own: eligible.filter((candidate) => candidate.source === 'own').length,
    rental: eligible.filter((candidate) => candidate.source === 'rental')
      .length,
  };
  const visible = eligible.filter((candidate) => {
    if (sourceTab === 'favorite' && !isFavorite(candidate)) return false;
    if (sourceTab === 'own' && candidate.source !== 'own') return false;
    if (sourceTab === 'rental' && candidate.source !== 'rental') return false;
    if (!keyword) return true;
    return [
      candidate.name,
      UMDB.cards[candidate.cardId]?.name,
      candidate.cardId,
      candidate.ownerName,
      candidate.viewerId,
      candidate.trainedCharaId,
      APTITUDE_LABELS[candidate.factor.type],
      candidate.blueFactor?.name,
      ...candidate.parents.flatMap((parent) => [
        parent.name,
        APTITUDE_LABELS[parent.factor.type],
        parent.blueFactor?.name,
      ]),
    ]
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  });
  const displayedVisible = visible.slice(0, visibleCount);
  const hasMoreVisible = visibleCount < visible.length;

  useEffect(() => {
    setVisibleCount(CAPTURED_PICKER_LAZY_BATCH);
  }, [keyword, plannedUmaId, candidates, sourceTab]);

  const loadMoreRef = useScrollLoadMore({
    enabled: hasMoreVisible,
    itemCount: displayedVisible.length,
    resetKey: `${plannedUmaId}:${sourceTab}:${keyword}`,
    onLoadMore: () => {
      setVisibleCount((current) =>
        Math.min(visible.length, current + CAPTURED_PICKER_LAZY_BATCH),
      );
    },
  });

  return (
    <SuccessionPickerDialog
      ariaLabel={`选择${SLOT_LABELS[slot]}已有马娘`}
      title="选择已有马娘"
      description="点击候选卡片直接选择；“查看详细”可查看本体、父辈与全部因子。"
      onClose={onClose}
      onEscape={() => {
        if (detailCandidate) setDetailCandidate(undefined);
        else onClose();
      }}
      dialogClassName="successionCapturedPickerDialog"
      searchValue={search}
      searchPlaceholder="搜索马娘、红因子、玩家或玩家 ID"
      searchAriaLabel="搜索已有马娘"
      onSearchChange={setSearch}
      meta={<span>找到 {visible.length} 个已有实例</span>}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['all', `全部 (${tabCounts.all})`],
            ['favorite', `★ 收藏 (${tabCounts.favorite})`],
            ['own', `自己的 (${tabCounts.own})`],
            ['rental', `玩家借用 (${tabCounts.rental})`],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setSourceTab(tabKey)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              sourceTab === tabKey
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {displayedVisible.length ? (
        <div className="successionCapturedPickerGrid">
          {displayedVisible.map((candidate) => {
              const previews = compatibilityPreviews(candidate);
              const fav = isFavorite(candidate);
              return (
                <PlannerLineageCard
                  key={candidate.selectionId}
                  headingActions={
                    <button
                      type="button"
                      aria-label={fav ? '取消收藏' : '收藏种马'}
                      title={fav ? '取消收藏' : '收藏种马'}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleFavorite(candidate);
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                        fav
                          ? 'border-amber-300 bg-amber-50 text-amber-700'
                          : 'border-slate-200 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-600'
                      }`}
                    >
                      <Star
                        size={12}
                        className={fav ? 'fill-amber-400 text-amber-500' : ''}
                      />
                      {fav ? '已收藏' : '收藏'}
                    </button>
                  }
                  member={{
                    key: candidate.selectionId,
                    name: candidate.name,
                    subtitle: `${
                      candidate.source === 'own'
                        ? '自己的马娘'
                        : `借用 · ${candidate.ownerName}`
                    }${candidate.rankScore ? ` · 评分 ${candidate.rankScore}` : ''}`,
                    portrait: <CapturedMemberPortrait member={candidate} />,
                    factors: capturedMemberSummaryFactors(candidate),
                  }}
                  parents={candidate.parents.map((parent, index) => ({
                    key: `${candidate.selectionId}:${parent.trainedCharaId}:${parent.umaId}`,
                    label: `父辈 ${index + 1}`,
                    name: parent.name,
                    portrait: <CapturedMemberPortrait member={parent} />,
                    factors: capturedMemberSummaryFactors(parent),
                  }))}
                  onSelect={() => onSave(capturedSetting(candidate, routeId))}
                  onDetails={() => setDetailCandidate(candidate)}
                  extra={
                    previews.length ? (
                      <div className="successionCapturedCompatibility">
                        {previews.map((preview) => (
                          <span
                            key={preview.label}
                            title={
                              preview.g1Details?.length
                                ? `基础相性 ${preview.base} + ${preview.g1Details
                                    .map(
                                      (detail) =>
                                        `${detail.detailed ? detail.label : `${detail.label}（路线估算）`}：共同 G1 ${detail.count} × ${G1_COMPATIBILITY_POINTS}`,
                                    )
                                    .join('\n')}\n总计 ${preview.total}`
                                : `基础相性 ${preview.base}\n${preview.detailed ? preview.label : '路线估算胜鞍'}：共同 G1 ${preview.g1Count} × ${G1_COMPATIBILITY_POINTS}`
                            }
                          >
                            <small>{preview.label}</small>
                            <strong>契合度 {preview.total}</strong>
                            <em>
                              {preview.g1Details?.length
                                ? preview.g1Details.map((detail) => (
                                    <span key={detail.label}>
                                      {detail.detailed
                                        ? detail.label
                                        : `${detail.label}（路线估算）`}
                                      {' · '}共同 G1 {detail.count}
                                    </span>
                                  ))
                                : `${preview.detailed ? preview.label : '路线估算胜鞍'} · 共同 G1 ${preview.g1Count}`}
                            </em>
                          </span>
                        ))}
                      </div>
                    ) : null
                  }
                />
              );
            })}
          {hasMoreVisible ? (
            <div
              ref={loadMoreRef}
              className="col-span-full py-3 text-center text-caption text-slate-400"
            >
              继续下拉加载更多…
            </div>
          ) : null}
        </div>
      ) : (
        <div className="successionCapturedPickerEmpty">
          {sourceTab === 'favorite'
            ? '当前角色下还没有收藏的已有马娘。'
            : candidates.length
              ? '没有符合当前角色及血统排除条件的已有马娘。'
              : '尚未捕获 load/index 或 pre_single_mode。请保持 UmaShow 监听开启，然后在游戏中进入育成准备或重新登录。'}
        </div>
      )}
      {detailCandidate ? (
        <CapturedUmaDetailModal
          candidate={detailCandidate}
          onSelect={() => onSave(capturedSetting(detailCandidate, routeId))}
          onClose={() => setDetailCandidate(undefined)}
        />
      ) : null}
    </SuccessionPickerDialog>
  );
}

function bilibiliAdaptedFactorTone(
  type: AdaptedBilibiliParent['biliFactors'][number]['type'],
): PlannerFactor['tone'] {
  if (type === 1) return 'stat';
  if (type === 2) return 'aptitude';
  if (type === 3) return 'unique';
  if (type === 6) return 'race';
  if (type === 5) return 'skill';
  return 'white';
}

function bilibiliSummaryFactors(item: AdaptedBilibiliParent): PlannerFactor[] {
  const result: PlannerFactor[] = [];
  const sortBySelfAndTotal = (
    left: AdaptedBilibiliParent['biliFactors'][number],
    right: AdaptedBilibiliParent['biliFactors'][number],
  ) =>
    (right.rarity > 0 ? 1 : 0) - (left.rarity > 0 ? 1 : 0) ||
    right.total_rarity - left.total_rarity ||
    right.rarity - left.rarity;

  const pushColorGroup = (
    biliType: 1 | 2,
    tone: 'stat' | 'aptitude',
    prefix: string,
  ) => {
    item.biliFactors
      .filter((factor) => factor.type === biliType)
      .sort(sortBySelfAndTotal)
      .forEach((factor, index) => {
        const hasSelf = factor.rarity > 0;
        const total = Math.max(factor.rarity, factor.total_rarity);
        result.push({
          id: `${prefix}:${factor.factor_id}:${factor.num}:${index}`,
          name: hasSelf
            ? total > factor.rarity
              ? `${factor.name}(总${total}★)`
              : factor.name
            : `${factor.name}(总${total}★)`,
          stars: hasSelf ? factor.rarity : undefined,
          tone,
          title: `${factor.name} · 本体 ${factor.rarity}★ / 合计 ${total}★`,
        });
      });
  };

  pushColorGroup(1, 'stat', 'bili-blue');
  pushColorGroup(2, 'aptitude', 'bili-red');

  const uniqueSelf =
    item.biliFactors.find((factor) => factor.type === 3 && factor.rarity > 0) ||
    item.biliFactors.find((factor) => factor.type === 3);
  if (uniqueSelf) {
    result.push({
      id: `bili-unique:${uniqueSelf.factor_id}:${uniqueSelf.num}`,
      name: uniqueSelf.name,
      stars:
        uniqueSelf.rarity > 0 ? uniqueSelf.rarity : uniqueSelf.total_rarity,
      tone: 'unique',
      title: `${uniqueSelf.name} · 本体 ${uniqueSelf.rarity}★ / 合计 ${uniqueSelf.total_rarity}★`,
    });
  }
  const whiteCount = item.biliFactors.filter(
    (factor) => factor.type >= 4,
  ).length;
  if (whiteCount > 0) {
    result.push({
      id: 'bili-white-count',
      name: '白因子',
      count: whiteCount,
      tone: 'white',
    });
  }
  return result;
}

function bilibiliDetailFactors(
  item: AdaptedBilibiliParent,
): SuccessionFactorDetailFactor[] {
  const toneOrder: Record<SuccessionFactorDetailFactor['tone'], number> = {
    stat: 0,
    aptitude: 1,
    unique: 2,
    race: 3,
    skill: 4,
    white: 5,
  };
  return item.biliFactors
    .map((factor) => ({
      id: `${factor.factor_id}:${factor.num}`,
      name:
        factor.total_rarity > factor.rarity
          ? `${factor.name}(总${factor.total_rarity}★)`
          : factor.name,
      stars: factor.rarity > 0 ? factor.rarity : factor.total_rarity,
      tone: bilibiliAdaptedFactorTone(factor.type),
    }))
    .sort((left, right) => toneOrder[left.tone] - toneOrder[right.tone]);
}

function MatchingCapturedUmaModal({
  matches,
  position,
  defaultAccountId,
  onClose,
}: {
  matches: RankedCapturedMatch[];
  position: CompleteDesignPosition;
  defaultAccountId?: string;
  onClose: () => void;
}) {
  const [sourceTab, setSourceTab] = useState<'local' | 'bili'>(() =>
    matches.length > 0 ? 'local' : 'bili',
  );
  const [search, setSearch] = useState('');
  const [onlyFavorite, setOnlyFavorite] = useState(false);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [factorFilters, setFactorFilters] = useState<ParentFactorFilter[]>([]);
  const [copiedId, setCopiedId] = useState('');
  const [localVisibleCount, setLocalVisibleCount] = useState(
    MATCHING_CAPTURED_LAZY_BATCH,
  );
  const [detailCandidate, setDetailCandidate] = useState<CapturedTrainedUma>();
  const [detailBiliItem, setDetailBiliItem] =
    useState<AdaptedBilibiliParent>();
  const { isFavorite, toggleFavorite } = useFavoriteParents();
  const scanQueue = useSuccessionScanQueue();

  // Bilibili online search state (infinite scroll)
  const biliBridge = getBilibiliUmaBridge();
  const [biliAuth, setBiliAuth] = useState<BilibiliUmaAuthInfo | null>(null);
  const [biliLoginOpen, setBiliLoginOpen] = useState(false);
  const [biliLoading, setBiliLoading] = useState(false);
  const [biliLoadingMore, setBiliLoadingMore] = useState(false);
  const [biliError, setBiliError] = useState('');
  const [biliLoadedPage, setBiliLoadedPage] = useState(1);
  const [biliHasMore, setBiliHasMore] = useState(false);
  const [biliTotal, setBiliTotal] = useState(0);
  const [biliFilterFull, setBiliFilterFull] = useState(true);
  const [biliItems, setBiliItems] = useState<AdaptedBilibiliParent[]>([]);
  const [biliRefreshNonce, setBiliRefreshNonce] = useState(0);
  const [biliBatchEnqueuing, setBiliBatchEnqueuing] = useState(false);
  const [biliBatchNotice, setBiliBatchNotice] = useState('');
  const [selectedBiliRoleIds, setSelectedBiliRoleIds] = useState<string[]>([]);
  const [scanAccountPickerOpen, setScanAccountPickerOpen] = useState(false);
  const [scanAccounts, setScanAccounts] = useState<SuccessionScanAccount[]>([]);
  const [scanAccountsLoading, setScanAccountsLoading] = useState(false);
  const [scanUpdateExisting, setScanUpdateExisting] = useState(
    () =>
      localStorage.getItem('succession.playerScan.updateExisting') !== 'false',
  );
  const biliBatchCancelledRef = useRef(false);
  const biliPageRef = useRef(1);
  const biliQueryTokenRef = useRef(0);
  const biliLoadingMoreRef = useRef(false);

  const selectedBiliRoleIdSet = useMemo(
    () => new Set(selectedBiliRoleIds),
    [selectedBiliRoleIds],
  );
  const scannedRoleIdSet = useMemo(
    () => new Set(scanQueue.players.map((player) => String(player.viewerId))),
    [scanQueue.players],
  );

  useEffect(() => {
    biliBatchCancelledRef.current = false;
    return () => {
      biliBatchCancelledRef.current = true;
    };
  }, []);

  const baseMinRequirement = useMemo(
    () => effectivePositionMinimumRequirement(position),
    [position],
  );
  const factorFilterConstraints = useMemo<ParentFactorFilterConstraints>(() => {
    const redBase: FactorColorBaseRequirement = {};
    if (baseMinRequirement.self) {
      redBase.self = {
        groupId: APTITUDE_KEY_TO_GROUP_ID[baseMinRequirement.self.type],
        minStars: baseMinRequirement.self.minStars,
      };
    }
    const parents: Record<number, number> = {};
    Object.entries(baseMinRequirement.parents || {}).forEach(([key, stars]) => {
      if (stars && stars > 0) {
        parents[APTITUDE_KEY_TO_GROUP_ID[key as AptitudeFactorKey]] = stars;
      }
    });
    if (Object.keys(parents).length > 0) redBase.parents = parents;
    const combined: Record<number, number> = {};
    Object.entries(baseMinRequirement.combined || {}).forEach(
      ([key, stars]) => {
        if (stars && stars > 0) {
          combined[APTITUDE_KEY_TO_GROUP_ID[key as AptitudeFactorKey]] = stars;
        }
      },
    );
    if (Object.keys(combined).length > 0) redBase.combined = combined;
    return {
      redBase,
      ...(sourceTab === 'bili'
        ? { maxApiEntriesPerColor: BILIBILI_MAX_FACTOR_FILTERS_PER_COLOR }
        : {}),
    };
  }, [baseMinRequirement, sourceTab]);
  const {
    extraRedFilters: effectiveExtraRedFilters,
    extraBlueFilters,
  } = useMemo(
    () => parentFactorFiltersToExtraSearchFilters(factorFilters),
    [factorFilters],
  );
  const extraFilterKey = useMemo(
    () => JSON.stringify(factorFilters),
    [factorFilters],
  );
  const activeExtraFilterCount = factorFilters.length;

  useEffect(() => {
    setSelectedBiliRoleIds([]);
  }, [biliFilterFull, position, biliRefreshNonce, extraFilterKey]);

  const resetExtraFilters = () => {
    setFactorFilters([]);
  };

  const openScanAccountPicker = async () => {
    setBiliError('');
    setScanAccountPickerOpen(true);
    setScanAccountsLoading(true);
    try {
      const list =
        (await window.electron?.autoResearch?.accounts?.()) as
          | SuccessionScanAccount[]
          | undefined;
      setScanAccounts(Array.isArray(list) ? list : []);
    } catch {
      setScanAccounts([]);
    } finally {
      setScanAccountsLoading(false);
    }
  };

  const keyword = search.trim().toLowerCase();
  const visible = matches.filter(({ candidate }) => {
    if (onlyFavorite && !isFavorite(candidate)) return false;
    if (
      (effectiveExtraRedFilters.length > 0 || extraBlueFilters.length > 0) &&
      !candidateMatchesExtraFactorFilters(
        candidate,
        effectiveExtraRedFilters,
        extraBlueFilters,
      )
    ) {
      return false;
    }
    if (!keyword) return true;
    return [
      candidate.name,
      UMDB.cards[candidate.cardId]?.name,
      candidate.cardId,
      candidate.ownerName,
      candidate.viewerId,
      candidate.trainedCharaId,
      APTITUDE_LABELS[candidate.factor.type],
      candidate.blueFactor?.name,
      ...candidate.parents.flatMap((parent) => [
        parent.name,
        UMDB.cards[parent.cardId]?.name,
        APTITUDE_LABELS[parent.factor.type],
        parent.blueFactor?.name,
      ]),
    ]
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  });
  const displayedLocal = visible.slice(0, localVisibleCount);
  const hasMoreLocal = localVisibleCount < visible.length;

  const requiredParentUmaIds = position.requiredParentUmaIds || [];
  const visibleBiliItems = useMemo(() => {
    const parentMatched = requiredParentUmaIds.length
      ? biliItems.filter((item) =>
          parentUmaIdsMatchRequired(
            item.ancestors.map((ancestor) => ancestor.chara_id),
            requiredParentUmaIds,
          ),
        )
      : biliItems;
    const factorMatched = factorFilters.length
      ? parentMatched.filter((item) =>
          matchesParentFactorFilters(item, factorFilters),
        )
      : parentMatched;
    if (!keyword) return factorMatched;
    return factorMatched.filter((item) =>
      [
        item.roleId,
        item.name,
        UMDB.cards[item.card_id]?.name,
        ...item.ancestors.map((ancestor) => ancestor.name),
        ...item.biliFactors.map((factor) => factor.name),
      ]
        .join(' ')
        .toLowerCase()
        .includes(keyword),
    );
  }, [biliItems, factorFilters, keyword, requiredParentUmaIds]);

  useEffect(() => {
    setLocalVisibleCount(MATCHING_CAPTURED_LAZY_BATCH);
  }, [keyword, matches, onlyFavorite, extraFilterKey]);

  const localLoadMoreRef = useScrollLoadMore({
    enabled: sourceTab === 'local' && hasMoreLocal,
    itemCount: displayedLocal.length,
    resetKey: `${onlyFavorite ? 1 : 0}:${keyword}:${matches.length}:${extraFilterKey}`,
    onLoadMore: () => {
      setLocalVisibleCount((current) =>
        Math.min(visible.length, current + MATCHING_CAPTURED_LAZY_BATCH),
      );
    },
  });

  useEffect(() => {
    if (sourceTab !== 'bili' || !biliBridge) return;
    let active = true;
    biliBridge
      .getAuth()
      .then((info) => {
        if (active) setBiliAuth(info);
      })
      .catch(() => {
        if (active)
          setBiliAuth({ loggedIn: false, dedeUserId: '', updatedAt: '' });
      });
    return () => {
      active = false;
    };
  }, [sourceTab, biliBridge]);

  useEffect(() => {
    if (sourceTab !== 'bili' || !biliBridge || !biliAuth?.loggedIn) return;
    if (!position.uma) return;
    let active = true;
    biliQueryTokenRef.current += 1;
    biliPageRef.current = 1;
    biliLoadingMoreRef.current = false;
    setBiliLoadedPage(1);
    setBiliLoading(true);
    setBiliLoadingMore(false);
    setBiliError('');
    setBiliHasMore(false);
    const params = buildBilibiliSearchForPosition({
      umaId: position.uma.id,
      fixedCardId: position.cardId,
      minimumRequirement: baseMinRequirement,
      extraRedFilters: effectiveExtraRedFilters,
      extraBlueFilters,
      filterFollowReachLimit: biliFilterFull ? 1 : 0,
      pageNum: 1,
      pageSize: 20,
    });
    Promise.all([
      ensureBilibiliHeroCardIcons(biliBridge),
      biliBridge.search(params),
    ])
      .then(([, res]) => {
        if (!active) return;
        const adapted = (res.records || []).map(
          adaptBilibiliRecordToDashboardParent,
        );
        setBiliItems(adapted);
        setBiliHasMore(Boolean(res.hasNextPage));
        setBiliTotal(Number(res.total || adapted.length));
      })
      .catch((error) => {
        if (!active) return;
        setBiliError((error as Error).message || '查询 B 站种马库失败');
        setBiliItems([]);
      })
      .finally(() => {
        if (active) setBiliLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    sourceTab,
    biliBridge,
    biliAuth?.loggedIn,
    position,
    baseMinRequirement,
    effectiveExtraRedFilters,
    extraBlueFilters,
    biliFilterFull,
    biliRefreshNonce,
  ]);

  const loadMoreBili = useCallback(async () => {
    if (
      !biliBridge ||
      !biliAuth?.loggedIn ||
      !position.uma ||
      !biliHasMore ||
      biliLoading ||
      biliLoadingMoreRef.current
    ) {
      return;
    }
    const token = biliQueryTokenRef.current;
    const nextPage = biliPageRef.current + 1;
    biliLoadingMoreRef.current = true;
    setBiliLoadingMore(true);
    try {
      const params = buildBilibiliSearchForPosition({
        umaId: position.uma.id,
        fixedCardId: position.cardId,
        minimumRequirement: baseMinRequirement,
        extraRedFilters: effectiveExtraRedFilters,
        extraBlueFilters,
        filterFollowReachLimit: biliFilterFull ? 1 : 0,
        pageNum: nextPage,
        pageSize: 20,
      });
      const res = await biliBridge.search(params);
      if (token !== biliQueryTokenRef.current) return;
      const adapted: AdaptedBilibiliParent[] = (res.records || []).map(
        adaptBilibiliRecordToDashboardParent,
      );
      biliPageRef.current = nextPage;
      setBiliLoadedPage(nextPage);
      setBiliItems((current) => {
        const seen = new Set(current.map((item) => item.selection_id));
        const fresh = adapted.filter(
          (item: AdaptedBilibiliParent) => !seen.has(item.selection_id),
        );
        return fresh.length ? [...current, ...fresh] : current;
      });
      setBiliHasMore(Boolean(res.hasNextPage));
      setBiliTotal((current) => Number(res.total || current));
    } catch (error) {
      if (token === biliQueryTokenRef.current) {
        setBiliError((error as Error).message || '加载更多 B 站种马失败');
      }
    } finally {
      if (token === biliQueryTokenRef.current) {
        biliLoadingMoreRef.current = false;
        setBiliLoadingMore(false);
      }
    }
  }, [
    baseMinRequirement,
    biliAuth?.loggedIn,
    biliBridge,
    biliFilterFull,
    biliHasMore,
    biliLoading,
    effectiveExtraRedFilters,
    extraBlueFilters,
    position,
  ]);

  const biliLoadMoreRef = useScrollLoadMore({
    enabled:
      sourceTab === 'bili' &&
      Boolean(biliAuth?.loggedIn) &&
      biliHasMore &&
      !biliLoading &&
      !biliLoadingMore,
    loading: biliLoading || biliLoadingMore,
    itemCount: biliItems.length,
    resetKey: `${biliQueryTokenRef.current}:${biliLoadedPage}`,
    onLoadMore: loadMoreBili,
  });

  const handleCopyId = async (id: string) => {
    try {
      await copyText(id);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? '' : current));
      }, 1400);
    } catch {
      setCopiedId('');
    }
  };

  const allVisibleBiliSelected =
    visibleBiliItems.length > 0 &&
    visibleBiliItems.every((item) => selectedBiliRoleIdSet.has(item.roleId));

  const toggleBiliSelection = (roleId: string) => {
    setSelectedBiliRoleIds((current) =>
      current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId],
    );
  };

  const toggleSelectAllVisibleBili = () => {
    const pageIds = visibleBiliItems.map((item) => item.roleId).filter(Boolean);
    if (!pageIds.length) return;
    if (allVisibleBiliSelected) {
      const pageSet = new Set(pageIds);
      setSelectedBiliRoleIds((current) =>
        current.filter((id) => !pageSet.has(id)),
      );
    } else {
      setSelectedBiliRoleIds((current) => [
        ...new Set([...current, ...pageIds]),
      ]);
    }
  };

  const handleAddBiliToLibrary = async (accountId: string) => {
    if (biliBatchEnqueuing || !biliBridge || !position.uma || !accountId)
      return;
    localStorage.setItem('succession.playerScan.account', accountId);
    setBiliBatchEnqueuing(true);
    setBiliError('');
    setBiliBatchNotice('');

    let totalAdded = 0;
    const seenRoleIds = new Set<string>();
    const enqueueIds = (ids: string[]) => {
      const fresh = ids.filter((id) => id && !seenRoleIds.has(id));
      fresh.forEach((id) => seenRoleIds.add(id));
      if (!fresh.length) return;
      const { addedCount } = scanQueue.enqueue(
        accountId,
        fresh.join('\n'),
        scanUpdateExisting,
      );
      totalAdded += addedCount;
    };

    try {
      // If user explicitly checked specific horses (or clicked 全选), scrape
      // those selected IDs immediately; otherwise scrape all matching pages.
      if (selectedBiliRoleIds.length > 0) {
        enqueueIds(selectedBiliRoleIds);
        setSelectedBiliRoleIds([]);
      } else {
        enqueueIds(visibleBiliItems.map((item) => item.roleId));
        const maxPages = 25;
        if (!keyword && biliHasMore) {
          const startPage = biliPageRef.current + 1;
          const estimatedPages = Math.min(
            maxPages,
            Math.max(startPage, Math.ceil(biliTotal / 20) || maxPages),
          );
          for (let page = startPage; page <= maxPages; page += 1) {
            if (biliBatchCancelledRef.current) break;
            setBiliBatchNotice(
              `正在拉取第 ${page}/${estimatedPages} 页（已入队 ${totalAdded} 位）…`,
            );
            const res = await biliBridge.search(
              buildBilibiliSearchForPosition({
                umaId: position.uma.id,
                fixedCardId: position.cardId,
                minimumRequirement: baseMinRequirement,
                extraRedFilters: effectiveExtraRedFilters,
                extraBlueFilters,
                filterFollowReachLimit: biliFilterFull ? 1 : 0,
                pageNum: page,
                pageSize: 20,
              }),
            );
            if (biliBatchCancelledRef.current) break;
            const pageIds = (res.records || [])
              .filter((rec: any) => {
                if (!requiredParentUmaIds.length && !factorFilters.length) {
                  return true;
                }
                const adapted = adaptBilibiliRecordToDashboardParent(rec);
                if (
                  requiredParentUmaIds.length &&
                  !parentUmaIdsMatchRequired(
                    adapted.ancestors.map((ancestor) => ancestor.chara_id),
                    requiredParentUmaIds,
                  )
                ) {
                  return false;
                }
                if (
                  factorFilters.length &&
                  !matchesParentFactorFilters(adapted, factorFilters)
                ) {
                  return false;
                }
                return true;
              })
              .map((rec: { role_id?: string | number }) =>
                String(rec.role_id || '').trim(),
              )
              .filter(Boolean);
            enqueueIds(pageIds);
            if (!res.hasNextPage) break;
            await new Promise((resolve) => window.setTimeout(resolve, 250));
          }
        }
      }

      if (!biliBatchCancelledRef.current) {
        setBiliBatchNotice(
          totalAdded > 0
            ? `已加入种马库搜刮队列 ${totalAdded} 位`
            : '所选马娘已在搜刮队列中',
        );
      }
    } catch (error) {
      if (!biliBatchCancelledRef.current) {
        setBiliError((error as Error).message || '加入种马库失败');
      }
    } finally {
      if (!biliBatchCancelledRef.current) {
        setBiliBatchEnqueuing(false);
      }
    }
  };

  const positionFactorSummary = useMemo(() => {
    const parts: string[] = [];
    if (position.uma) parts.push(position.uma.name);
    if (position.cardId && UMDB.cards[position.cardId]?.name) {
      parts.push(`限定衣装 ${UMDB.cards[position.cardId].name}`);
    }
    if (requiredParentUmaIds.length > 0) {
      const parentNames = requiredParentUmaIds
        .map((id) => data.umas.find((uma) => uma.id === id)?.name)
        .filter((name): name is string => Boolean(name));
      if (parentNames.length > 0) {
        parts.push(`父辈 ${parentNames.join(' + ')}`);
      }
    }
    const minParts = positionMinimumRequirementParts(baseMinRequirement);
    if (minParts.length > 0) {
      parts.push(
        minParts.map((part) => `${part.label} ${part.text}`).join(' · '),
      );
    } else {
      parts.push('红因子自由');
    }
    return parts.join(' · ');
  }, [baseMinRequirement, position, requiredParentUmaIds]);

  return (
    <>
      <SuccessionPickerDialog
        ariaLabel="满足条件的已育成马娘"
        title="满足条件的已育成马娘"
        description={positionFactorSummary || undefined}
        onClose={onClose}
        onEscape={() => {
          if (scanAccountPickerOpen) setScanAccountPickerOpen(false);
          else if (biliLoginOpen) setBiliLoginOpen(false);
          else if (detailBiliItem) setDetailBiliItem(undefined);
          else if (detailCandidate) setDetailCandidate(undefined);
          else onClose();
        }}
        dialogClassName="successionCapturedPickerDialog successionMatchingCapturedDialog"
        searchValue={search}
        searchPlaceholder={
          sourceTab === 'local'
            ? '搜索马娘、因子、玩家或玩家 ID'
            : '筛选已加载结果：玩家 ID、衣装或因子'
        }
        searchAriaLabel="搜索已育成马娘"
        onSearchChange={setSearch}
        meta={
          sourceTab === 'local' ? (
            <span>找到 {visible.length} 匹</span>
          ) : biliAuth?.loggedIn ? (
            <span className="tabular-nums">
              已加载 {visibleBiliItems.length} 匹
              {biliTotal > visibleBiliItems.length ? ` / 共 ${biliTotal} 匹` : ''}
            </span>
          ) : (
            <span>未登录</span>
          )
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'local'}
              onClick={() => setSourceTab('local')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
                sourceTab === 'local'
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
              }`}
            >
              <span>本地种马库</span>
              <span
                className={`tabular-nums text-[11px] ${
                  sourceTab === 'local' ? 'text-white/85' : 'text-slate-400'
                }`}
              >
                {matches.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'bili'}
              onClick={() => setSourceTab('bili')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
                sourceTab === 'bili'
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
              }`}
            >
              <Globe size={12} />
              <span>B站种马库</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterPanelOpen((open) => !open)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
                filterPanelOpen || activeExtraFilterCount > 0
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'
              }`}
            >
              <SlidersHorizontal size={12} />
              <span>因子筛选</span>
              {activeExtraFilterCount > 0 ? (
                <span className="rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white tabular-nums">
                  {activeExtraFilterCount}
                </span>
              ) : null}
            </button>
            {sourceTab === 'local' ? (
              <button
                type="button"
                onClick={() => setOnlyFavorite((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-caption font-semibold transition-colors ${
                  onlyFavorite
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300'
                }`}
              >
                <Star
                  size={12}
                  className={onlyFavorite ? 'fill-amber-400 text-amber-500' : ''}
                />
                <span>仅看收藏</span>
              </button>
            ) : biliAuth?.loggedIn ? (
              <div className="flex flex-wrap items-center gap-1.5 text-caption">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
                  <input
                    type="checkbox"
                    checked={biliFilterFull}
                    onChange={(event) => {
                      setBiliFilterFull(event.currentTarget.checked);
                    }}
                  />
                  <span>过滤满关注</span>
                </label>
                {window.electron?.successionPlayerScan ? (
                  <>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={allVisibleBiliSelected}
                        disabled={biliLoading || !visibleBiliItems.length}
                        onChange={toggleSelectAllVisibleBili}
                      />
                      <span>全选</span>
                    </label>
                    <PlannerButton
                      size="small"
                      variant="primary"
                      disabled={
                        biliLoading ||
                        biliBatchEnqueuing ||
                        !visibleBiliItems.length
                      }
                      onClick={() => openScanAccountPicker()}
                    >
                      <Plus size={12} />
                      {biliBatchEnqueuing
                        ? '处理中…'
                        : selectedBiliRoleIds.length > 0
                          ? `加入种马库 (${selectedBiliRoleIds.length})`
                          : '全部加入种马库'}
                    </PlannerButton>
                  </>
                ) : null}
                <PlannerButton
                  size="small"
                  variant="secondary"
                  disabled={biliLoading || biliBatchEnqueuing}
                  onClick={() => setBiliRefreshNonce((n) => n + 1)}
                >
                  <RefreshCw
                    size={12}
                    className={biliLoading ? 'animate-spin' : ''}
                  />
                  刷新
                </PlannerButton>
                <PlannerButton
                  size="small"
                  variant="secondary"
                  onClick={() => setBiliLoginOpen(true)}
                >
                  {biliAuth.dedeUserId
                    ? `UID ${biliAuth.dedeUserId}`
                    : '切换账号'}
                </PlannerButton>
              </div>
            ) : null}
          </div>
        </div>

        {(filterPanelOpen || activeExtraFilterCount > 0) && (
          <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50/80 px-3 py-2 text-caption">
            {filterPanelOpen && (
              <ParentFactorFilters
                filters={factorFilters}
                setFilters={setFactorFilters}
                constraints={factorFilterConstraints}
              />
            )}

            {activeExtraFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {factorFilters.map((filter) => {
                  const redType = GROUP_ID_TO_APTITUDE_KEY[filter.groupId];
                  const blueInfo = BLUE_GROUP_ID_TO_KEY[filter.groupId];
                  const label = redType
                    ? APTITUDE_LABELS[redType]
                    : blueInfo?.name || String(filter.groupId);
                  const starText =
                    filter.scope === 'self'
                      ? `本体 ≥${Math.max(1, filter.minimumStars)}★`
                      : filter.minimumStars > 0
                        ? `≥${filter.minimumStars}★`
                        : '不限星级';
                  const toneClass = redType
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-sky-200 bg-sky-50 text-sky-700';
                  const closeClass = redType
                    ? 'text-rose-400 hover:text-rose-700'
                    : 'text-sky-400 hover:text-sky-700';
                  return (
                    <span
                      key={filter.groupId}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${toneClass}`}
                    >
                      {label} {starText}
                      <button
                        type="button"
                        aria-label={`移除${label}因子筛选`}
                        onClick={() =>
                          setFactorFilters((current) =>
                            current.filter(
                              (item) => item.groupId !== filter.groupId,
                            ),
                          )
                        }
                        className={closeClass}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
                <button
                  type="button"
                  onClick={resetExtraFilters}
                  className="ml-auto text-caption font-medium text-slate-500 hover:text-indigo-600"
                >
                  清空筛选
                </button>
              </div>
            )}
          </div>
        )}

        {sourceTab === 'local' ? (
          displayedLocal.length ? (
            <div className="successionCapturedPickerGrid">
              {displayedLocal.map(({ candidate, score }) => {
                  const fav = isFavorite(candidate);
                  const viewerKey = String(candidate.viewerId || '');
                  return (
                    <PlannerLineageCard
                      key={candidate.selectionId}
                      viewOnly
                      heading={
                        <span
                          className="tabular-nums text-caption text-slate-600"
                          title={`共同 G1 ${score.g1Count} 场，当前位置相性 ${score.compatibility}，按 ${candidate.factor.stars}★ 红因子计算两次继承判定`}
                        >
                          继承{' '}
                          <b className="text-indigo-700">
                            {(score.probability * 100).toFixed(2)}%
                          </b>{' '}
                          · 共同 G1 {score.g1Count}
                        </span>
                      }
                      headingActions={
                        <div className="flex items-center gap-1.5">
                          {candidate.source === 'rental' &&
                          candidate.viewerId ? (
                            <PlannerButton
                              size="small"
                              variant="secondary"
                              title={`${candidate.ownerName} · 玩家 ID ${candidate.viewerId}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                handleCopyId(viewerKey);
                              }}
                            >
                              {copiedId === viewerKey ? (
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
                            aria-label={fav ? '取消收藏' : '收藏种马'}
                            title={fav ? '取消收藏' : '收藏种马'}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleFavorite(candidate);
                            }}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                              fav
                                ? 'border-amber-300 bg-amber-50 text-amber-500'
                                : 'border-slate-200 bg-white text-slate-400 hover:border-amber-300 hover:text-amber-500'
                            }`}
                          >
                            <Star
                              size={13}
                              className={fav ? 'fill-current' : ''}
                            />
                          </button>
                        </div>
                      }
                      member={{
                        key: candidate.selectionId,
                        name: candidate.name,
                        subtitle: `${
                          candidate.source === 'own'
                            ? '自己的马娘'
                            : `借用 · ${candidate.ownerName}`
                        }${candidate.rankScore ? ` · 评分 ${candidate.rankScore}` : ''}`,
                        portrait: <CapturedMemberPortrait member={candidate} />,
                        factors: capturedMemberSummaryFactors(candidate),
                      }}
                      parents={candidate.parents.map((parent, index) => ({
                        key: `${candidate.selectionId}:${parent.trainedCharaId}:${parent.umaId}:${index}`,
                        label: `父辈 ${index + 1}`,
                        name: parent.name,
                        portrait: <CapturedMemberPortrait member={parent} />,
                        factors: capturedMemberSummaryFactors(parent),
                      }))}
                      onDetails={() => setDetailCandidate(candidate)}
                    />
                  );
                })}
              {hasMoreLocal ? (
                <div
                  ref={localLoadMoreRef}
                  className="col-span-full py-3 text-center text-caption text-slate-400"
                >
                  继续下拉加载更多…
                </div>
              ) : null}
            </div>
          ) : (
            <div className="successionCapturedPickerEmpty">
              {onlyFavorite ? '暂无收藏匹配' : '暂无本地匹配'}
            </div>
          )
        ) : !biliBridge ? (
          <div className="successionCapturedPickerEmpty">
            当前环境不支持查询 B 站种马库
          </div>
        ) : !biliAuth?.loggedIn ? (
          <div className="m-3 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center">
            <Globe size={28} className="text-indigo-600" />
            <p className="text-sm font-semibold text-slate-800">
              未登录 B 站账号
            </p>
            <button
              type="button"
              onClick={() => setBiliLoginOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <LogIn size={14} />
              登录 B 站
            </button>
          </div>
        ) : (
          <>
            {biliError || scanQueue.lastError ? (
              <div className="mx-3 mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {biliError || scanQueue.lastError}
              </div>
            ) : null}
            {biliBatchNotice || scanQueue.pendingCount > 0 ? (
              <div className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <span className="tabular-nums">
                  {biliBatchNotice || '正在后台搜刮入库…'}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {scanQueue.pendingCount > 0 ? (
                    <>
                      <span className="font-semibold tabular-nums">
                        剩余 {scanQueue.pendingCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => scanQueue.clearPending()}
                        className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        停止
                      </button>
                    </>
                  ) : !biliBatchEnqueuing ? (
                    <button
                      type="button"
                      onClick={() => setSourceTab('local')}
                      className="rounded border border-emerald-400 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      查看本地种马库 ({matches.length})
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            {biliLoading && !visibleBiliItems.length ? (
              <div className="successionCapturedPickerEmpty">正在查询…</div>
            ) : visibleBiliItems.length ? (
              <div className="successionCapturedPickerGrid">
                {visibleBiliItems.map((item) => {
                  const fav = isFavorite(item);
                  const isSelected = selectedBiliRoleIdSet.has(item.roleId);
                  const alreadyInLibrary = scannedRoleIdSet.has(item.roleId);
                  const charaName =
                    (item.chara_id && UMDB.charas[item.chara_id]?.name) ||
                    item.name;
                  const localIconPath = item.card_id
                    ? umaSkinIconPath(item.card_id, 3, 0) ||
                      horseIconPath(item.card_id, 3, 0)
                    : '';
                  return (
                    <PlannerLineageCard
                      key={item.selection_id}
                      selected={isSelected}
                      onSelect={
                        window.electron?.successionPlayerScan
                          ? () => toggleBiliSelection(item.roleId)
                          : undefined
                      }
                      viewOnly={!window.electron?.successionPlayerScan}
                      heading={
                        <span className="inline-flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-caption text-slate-600">
                          <span>ID {item.roleId}</span>
                          {alreadyInLibrary ? (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-emerald-700">
                              已入库
                            </span>
                          ) : null}
                        </span>
                      }
                      headingActions={
                        <div className="flex items-center gap-1.5">
                          <PlannerButton
                            size="small"
                            variant="secondary"
                            title={`复制玩家 ID ${item.roleId}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleCopyId(item.roleId);
                            }}
                          >
                            {copiedId === item.roleId ? (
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
                          <button
                            type="button"
                            aria-label={fav ? '取消收藏' : '收藏种马'}
                            title={fav ? '取消收藏' : '收藏种马'}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleFavorite(item, item);
                            }}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                              fav
                                ? 'border-amber-300 bg-amber-50 text-amber-500'
                                : 'border-slate-200 bg-white text-slate-400 hover:border-amber-300 hover:text-amber-500'
                            }`}
                          >
                            <Star
                              size={13}
                              className={fav ? 'fill-current' : ''}
                            />
                          </button>
                        </div>
                      }
                      member={{
                        key: item.selection_id,
                        name: charaName,
                        subtitle:
                          item.winRaceCount > 0
                            ? `胜场 ${item.winRaceCount}`
                            : undefined,
                        portrait: localIconPath ? (
                          <PlannerPortrait
                            path={localIconPath}
                            alt={charaName}
                            size="large"
                          />
                        ) : (
                          <PlannerPortrait
                            src={item.iconUrl}
                            alt={charaName}
                            size="large"
                          />
                        ),
                        factors: bilibiliSummaryFactors(item),
                      }}
                      parents={item.ancestors.map((ancestor, idx) => {
                        const parentLocalPath = ancestor.card_id
                          ? umaSkinIconPath(ancestor.card_id, 3, 0) ||
                            horseIconPath(ancestor.card_id, 3, 0)
                          : ancestor.chara_id
                            ? characterIconPath(ancestor.chara_id)
                            : undefined;
                        const parentFallbackUrl = item.parentIconUrls?.[idx];
                        const parentName =
                          (ancestor.chara_id &&
                            UMDB.charas[ancestor.chara_id]?.name) ||
                          ancestor.name ||
                          `父辈 ${idx + 1}`;
                        return {
                          key: `${item.selection_id}:parent:${idx}`,
                          label: `父辈 ${idx + 1}`,
                          name: parentName,
                          portrait: parentLocalPath ? (
                            <PlannerPortrait
                              path={parentLocalPath}
                              alt={parentName}
                              size="medium"
                            />
                          ) : (
                            <PlannerPortrait
                              src={parentFallbackUrl}
                              alt={parentName}
                              size="medium"
                            />
                          ),
                          factors: [],
                        };
                      })}
                      onDetails={() => setDetailBiliItem(item)}
                    />
                  );
                })}
                {biliHasMore ? (
                  <div
                    ref={biliLoadMoreRef}
                    className="col-span-full py-3 text-center text-caption text-slate-400"
                  >
                    {biliLoadingMore ? '正在加载更多…' : '继续下拉加载更多'}
                  </div>
                ) : (
                  <div className="col-span-full py-2 text-center text-caption text-slate-400 tabular-nums">
                    已加载全部 {visibleBiliItems.length} 匹
                  </div>
                )}
              </div>
            ) : (
              <div className="successionCapturedPickerEmpty">暂无结果</div>
            )}
          </>
        )}
      </SuccessionPickerDialog>
      {detailCandidate ? (
        <CapturedUmaDetailModal
          candidate={detailCandidate}
          onClose={() => setDetailCandidate(undefined)}
        />
      ) : null}
      {detailBiliItem ? (() => {
        const biliCharaName =
          (detailBiliItem.chara_id &&
            UMDB.charas[detailBiliItem.chara_id]?.name) ||
          detailBiliItem.name;
        return (
          <SuccessionFactorDetailModal
            ariaLabel={`ID ${detailBiliItem.roleId}的${biliCharaName}全部因子`}
            title={`ID ${detailBiliItem.roleId}的${biliCharaName}`}
            description={`B站种马库 · ID ${detailBiliItem.roleId}${detailBiliItem.winRaceCount ? ` · 胜场 ${detailBiliItem.winRaceCount}` : ''}`}
            members={[
              {
                key: detailBiliItem.selection_id,
                label: '全部因子',
                name: biliCharaName,
                portrait: (
                  <PlannerPortrait
                    path={
                      detailBiliItem.card_id
                        ? umaSkinIconPath(detailBiliItem.card_id, 3, 0) ||
                          horseIconPath(detailBiliItem.card_id, 3, 0)
                        : undefined
                    }
                    src={detailBiliItem.iconUrl}
                    alt={biliCharaName}
                    size="large"
                  />
                ),
                factors: bilibiliDetailFactors(detailBiliItem),
              },
            ]}
            favorite={isFavorite(detailBiliItem)}
            onToggleFavorite={() =>
              toggleFavorite(detailBiliItem, detailBiliItem)
            }
            onClose={() => setDetailBiliItem(undefined)}
          />
        );
      })() : null}
      {scanAccountPickerOpen ? (
        <SuccessionPickerDialog
          ariaLabel="选择搜刮账号"
          title="选择搜刮账号"
          description={
            selectedBiliRoleIds.length > 0
              ? `已选 ${selectedBiliRoleIds.length} 位`
              : biliTotal > 0
                ? `共约 ${biliTotal} 位`
                : undefined
          }
          onClose={() => setScanAccountPickerOpen(false)}
          overlayClassName="successionPickerCompactOverlay plannerElevatedOverlay"
          dialogClassName="max-w-md"
          footer={
            <div className="flex w-full items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-caption text-slate-600">
                <input
                  type="checkbox"
                  checked={scanUpdateExisting}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setScanUpdateExisting(checked);
                    localStorage.setItem(
                      'succession.playerScan.updateExisting',
                      String(checked),
                    );
                  }}
                />
                <span>更新已有玩家</span>
              </label>
              <PlannerButton
                size="small"
                variant="secondary"
                onClick={() => setScanAccountPickerOpen(false)}
              >
                取消
              </PlannerButton>
            </div>
          }
        >
          <div className="space-y-2 p-4">
            {scanAccountsLoading ? (
              <div className="py-6 text-center text-caption text-slate-500">
                正在读取账号…
              </div>
            ) : scanAccounts.length ? (
              scanAccounts.map((account) => {
                const currentPreferred =
                  localStorage.getItem('succession.playerScan.account') ||
                  defaultAccountId ||
                  '';
                const active = currentPreferred === account.id;
                return (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => {
                      setScanAccountPickerOpen(false);
                      localStorage.setItem(
                        'succession.playerScan.account',
                        account.id,
                      );
                      handleAddBiliToLibrary(account.id);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-indigo-400 bg-indigo-50/70 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <strong className="block truncate text-data font-semibold">
                        {account.label || `UID ${account.uid}`}
                      </strong>
                      <span className="font-mono text-caption text-slate-500 tabular-nums">
                        UID {account.uid}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 text-caption font-semibold text-white">
                      开始搜刮
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="py-6 text-center text-caption text-slate-500">
                暂无可用账号，请先添加账号
              </div>
            )}
          </div>
        </SuccessionPickerDialog>
      ) : null}
      <BilibiliLoginModal
        open={biliLoginOpen}
        onClose={() => setBiliLoginOpen(false)}
        onLoggedIn={(info) => {
          setBiliAuth(info);
          setBiliRefreshNonce((n) => n + 1);
        }}
      />
    </>
  );
}

function LineageUmaSetting({
  slot,
  branch,
  value,
  exclude,
  compatibility,
  route,
  minimums,
  followsDefault,
  onRouteChange,
  onMinimumChange,
  onResetRoute,
  trainedSetting,
  inheritedMember,
  inheritedSourceLabel,
  trainedModalExclude,
  capturedUmas,
  compatibilityPreviews,
  onPlanUmaChange,
  onTrainedSettingChange,
  onTrainedSettingClear,
  pendingTraining = false,
  allowPendingTraining = false,
  onPendingTrainingChange,
  fixedDressCardId,
  onFixedDressChange,
  onClear,
  draggedSlot,
  dropSlot,
}: {
  slot: LineageSlot;
  branch: BranchKey;
  value: number;
  exclude: number[];
  compatibility: PositionCompatibilityScore;
  route: Route;
  minimums: AptitudeMinimums;
  followsDefault: boolean;
  onRouteChange: (value: string) => void;
  onMinimumChange: (type: AptitudeKey, value: number) => void;
  onResetRoute: () => void;
  trainedSetting?: TrainedUmaSetting;
  inheritedMember?: TrainedLineageMember;
  inheritedSourceLabel?: string;
  trainedModalExclude: number[];
  capturedUmas: CapturedTrainedUma[];
  compatibilityPreviews: (
    candidate: CapturedTrainedUma,
  ) => CapturedCompatibilityPreview[];
  onPlanUmaChange: (value: number) => void;
  onTrainedSettingChange: (setting: TrainedUmaSetting) => void;
  onTrainedSettingClear: () => void;
  pendingTraining?: boolean;
  allowPendingTraining?: boolean;
  onPendingTrainingChange?: () => void;
  fixedDressCardId?: number;
  onFixedDressChange: (cardId?: number) => void;
  onClear: () => void;
  draggedSlot: LineageSlot | null;
  dropSlot: LineageSlot | null;
}) {
  const [planPickerRequest, setPlanPickerRequest] = useState(0);
  const [showTrainedModal, setShowTrainedModal] = useState(false);
  const [showFixedDressModal, setShowFixedDressModal] = useState(false);
  const [viewerIdCopied, setViewerIdCopied] = useState(false);
  const trainedMember = inheritedMember || trainedSetting?.self;
  const effectiveValue = inheritedMember?.umaId || value;
  const uma = data.umas.find((candidate) => candidate.id === effectiveValue);
  const trainedRoute = trainedMember
    ? ROUTES.find((item) => item.id === trainedMember.routeId) || route
    : route;
  const locked = Boolean(inheritedMember);
  const selectedCapturedUma = trainedSetting?.selectionId
    ? capturedUmas.find(
        (candidate) => candidate.selectionId === trainedSetting.selectionId,
      )
    : undefined;
  const viewerId =
    selectedCapturedUma?.viewerId || trainedSetting?.viewerId || 0;
  const capturedSource = selectedCapturedUma?.source || trainedSetting?.source;
  const capturedOwnerName =
    selectedCapturedUma?.ownerName || trainedSetting?.ownerName || '';
  const capturedCardId =
    selectedCapturedUma?.cardId ||
    inheritedMember?.cardId ||
    trainedSetting?.self.cardId;
  const displayedDressCardId = capturedCardId || fixedDressCardId;
  const displayedDressIconPath = displayedDressCardId
    ? umaSkinIconPath(
        displayedDressCardId,
        selectedCapturedUma?.rarity || trainedMember?.rarity,
        selectedCapturedUma?.raceClothId || trainedMember?.raceClothId,
      )
    : undefined;
  const hiddenParentFactors =
    trainedSetting && slot !== 'father' && slot !== 'mother'
      ? trainedSetting.parents
      : [];
  const hiddenParentCodes = [`${SLOT_CODES[slot]}A`, `${SLOT_CODES[slot]}B`];
  const factorBadge = (
    factor: Pick<FactorAssignment, 'type' | 'stars'>,
    roleTitle: string,
  ) => (
    <span className="successionTrainedFactorItem">
      <span
        className="successionCandidateFactor"
        title={`${roleTitle} ${APTITUDE_LABELS[factor.type]} ${factor.stars}★`}
      >
        {APTITUDE_LABELS[factor.type]}
        <b>{factor.stars}★</b>
      </span>
    </span>
  );
  return (
    <div
      className={`successionLineageUmaSetting${draggedSlot === slot ? ' dragging' : ''}${dropSlot === slot && draggedSlot !== slot ? ' dropTarget' : ''}`}
      data-lineage-slot={slot}
      draggable={Boolean(uma) && !locked}
      aria-grabbed={draggedSlot === slot}
    >
      <UmaSelect
        label={SLOT_LABELS[slot]}
        value={effectiveValue}
        exclude={exclude}
        compatibility={compatibility}
        onChange={onPlanUmaChange}
        onClear={!locked && uma ? onClear : undefined}
        portrait={
          displayedDressIconPath ? (
            <AssetIcon
              path={displayedDressIconPath}
              alt={uma?.name || ''}
              className="successionPortrait object-contain"
            />
          ) : undefined
        }
        titleActions={
          uma && !locked ? (
            <Fragment>
              {capturedSource === 'rental' && viewerId ? (
                <button
                  type="button"
                  className="successionCopySelectedViewerId"
                  title={`玩家 ID ${viewerId}`}
                  onClick={async () => {
                    try {
                      await copyText(String(viewerId));
                      setViewerIdCopied(true);
                      window.setTimeout(() => setViewerIdCopied(false), 1400);
                    } catch {
                      setViewerIdCopied(false);
                    }
                  }}
                >
                  {viewerIdCopied ? '已复制' : '复制 ID'}
                </button>
              ) : null}
              {!trainedSetting ? (
                <button
                  type="button"
                  className="successionUseCapturedUma"
                  onClick={() => setShowTrainedModal(true)}
                  title="使用已有马娘填充"
                  aria-label={`为${SLOT_LABELS[slot]}使用已有马娘填充`}
                >
                  填充已有
                </button>
              ) : null}
              {allowPendingTraining && onPendingTrainingChange ? (
                <button
                  type="button"
                  className="successionPendingTrainingSwitch"
                  onClick={onPendingTrainingChange}
                >
                  {pendingTraining ? '取消待育成' : '待育成'}
                </button>
              ) : null}
              {!capturedCardId ? (
                <button
                  type="button"
                  className="successionFixedDressSwitch"
                  title={
                    fixedDressCardId
                      ? `当前衣装：${UMDB.cards[fixedDressCardId]?.name || '已指定'}（点击更换）`
                      : '在计划马娘的基础上进一步选择具体衣装'
                  }
                  onClick={() => setShowFixedDressModal(true)}
                >
                  <span>{fixedDressCardId ? '换装' : '衣装'}</span>
                </button>
              ) : null}
            </Fragment>
          ) : null
        }
        openRequest={planPickerRequest}
        displayOnly
        modeSelector={
          !uma && !locked ? (
            <div
              className="successionBranchModeSwitch"
              role="group"
              aria-label={`${SLOT_LABELS[slot]}设置方式`}
            >
              <button
                type="button"
                onClick={() => setPlanPickerRequest((current) => current + 1)}
              >
                设置计划马娘
              </button>
            </div>
          ) : null
        }
        footer={
          uma ? (
            trainedMember ? (
              <div className="successionTrainedUmaSummary">
                <div className="successionTrainedFactorSummary">
                  {factorBadge(trainedMember.factor, '自身')}
                  {hiddenParentFactors.map((member, index) => (
                    <Fragment key={hiddenParentCodes[index]}>
                      {factorBadge(member.factor, '父辈')}
                    </Fragment>
                  ))}
                </div>
                <em>
                  {inheritedSourceLabel
                    ? `由${inheritedSourceLabel}固定`
                    : capturedSource === 'rental'
                      ? `已有马娘 · ${capturedOwnerName || '其他玩家'}`
                      : '已有马娘 · 自己'}
                </em>
              </div>
            ) : (
              <div className="successionLineageUmaDetails planned">
                <BranchRouteCard
                  branch={branch}
                  route={route}
                  minimums={minimums}
                  uma={uma}
                  settingLabel={`${SLOT_LABELS[slot]}（${uma.name}）`}
                  compact
                  followsDefault={followsDefault}
                  onRouteChange={onRouteChange}
                  onMinimumChange={onMinimumChange}
                  onReset={onResetRoute}
                />
              </div>
            )
          ) : null
        }
      />
      {showTrainedModal && (
        <CapturedUmaPickerModal
          slot={slot}
          candidates={capturedUmas}
          plannedUmaId={effectiveValue}
          routeId={route.id}
          compatibilityPreviews={compatibilityPreviews}
          exclude={trainedModalExclude}
          onSave={(setting) => {
            onTrainedSettingChange(setting);
            setShowTrainedModal(false);
          }}
          onClose={() => setShowTrainedModal(false)}
        />
      )}
      {showFixedDressModal && uma && !capturedCardId ? (
        <FixedDressPickerModal
          umaId={uma.id}
          selectedCardId={fixedDressCardId}
          onSelect={onFixedDressChange}
          onClose={() => setShowFixedDressModal(false)}
        />
      ) : null}
    </div>
  );
}

function InRaceFactorJumpOption({
  enabled,
  minimumRank,
  onEnabledChange,
  onMinimumRankChange,
  footer,
}: {
  enabled: boolean;
  minimumRank: number;
  onEnabledChange: (enabled: boolean) => void;
  onMinimumRankChange: (rank: number) => void;
  footer?: ReactNode;
}) {
  const [showInfo, setShowInfo] = useState(false);
  useAndroidBack(
    showInfo,
    () => setShowInfo(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  const selectRank = (rank: number) => {
    onMinimumRankChange(rank);
    onEnabledChange(true);
  };
  return (
    <>
      <section className="successionInheritanceAptitudes successionFactorJumpOption">
        <header>
          <strong>产生红因子最低适应性要求</strong>
          <button
            type="button"
            className="successionFactorJumpInfoButton"
            aria-label="查看局内跳因子说明"
            onClick={() => setShowInfo(true)}
          >
            i
          </button>
        </header>
        <div
          className="successionFactorJumpChoices"
          role="group"
          aria-label="局内跳因子最低初始适性"
        >
          <button
            type="button"
            className={!enabled ? 'selected' : ''}
            aria-pressed={!enabled}
            onClick={() => onEnabledChange(false)}
          >
            关闭
          </button>
          {[6, 5, 4, 3].map((rank) => (
            <button
              type="button"
              className={`successionFactorJumpRankChoice${enabled && minimumRank === rank ? ' selected' : ''}`}
              aria-pressed={enabled && minimumRank === rank}
              aria-label={`允许初始适性 ${rankLabel(rank)} 以上通过局内提升到 A`}
              title={`允许初始适性 ${rankLabel(rank)} 以上通过局内提升到 A`}
              onClick={() => selectRank(rank)}
              key={rank}
            >
              <RankIcon value={rank} compact />
            </button>
          ))}
        </div>
        {footer && (
          <div className="successionFactorProductionTargets">{footer}</div>
        )}
      </section>
      {showInfo && (
        <div
          className="successionInheritanceModalOverlay"
          role="presentation"
          onClick={(event) => {
            if (event.currentTarget === event.target) setShowInfo(false);
          }}
        >
          <section
            className="successionInheritanceModal successionFactorJumpModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="succession-factor-jump-modal-title"
          >
            <header>
              <div>
                <span className="successionModalChineseLabel">规则说明</span>
                <h3 id="succession-factor-jump-modal-title">
                  产生红因子最低适应性要求
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭局内跳因子说明"
                onClick={() => setShowInfo(false)}
              >
                ×
              </button>
            </header>
            <div className="successionFactorJumpModalBody">
              <p>
                想产出某个红因子，该适性至少要在育成结束前达到 A。默认只选开局就能补到
                A 的马娘。
              </p>
              <div>
                <strong>选 B / C / D / E 时</strong>
                <span>
                  允许靠育成中的随机继承跳到 A。只要开局适性达到所选等级（比如
                  B），就会纳入候选。
                </span>
              </div>
              <div>
                <strong>结果怎么看</strong>
                <span>
                  这类马娘会标出“需要局内 XX B → A”，一眼区分稳出还是赌局内。
                </span>
              </div>
              <footer>
                注意：仅放宽候选范围，局内跳 A 的概率不会算进最终达成率。
              </footer>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

export function InheritanceAptitudes({
  target,
  selected,
  targets,
  onToggle,
  onConfigure,
}: {
  target: SuccessionUma;
  selected: FactorKey[];
  targets: InheritanceTargets;
  onToggle: (type: FactorKey) => void;
  onConfigure: (type: FactorKey, rank: number) => void;
}) {
  const [editingType, setEditingType] = useState<FactorKey | null>(null);
  const allocations = inheritanceAllocation(target, selected, targets);
  const usedSlots = allocations.reduce((total, item) => total + item.slots, 0);
  const editingBase = editingType ? target.aptitudes[editingType] : 0;
  useAndroidBack(
    Boolean(editingType && editingBase < 7),
    () => setEditingType(null),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  const editingAllocation = editingType
    ? allocations.find((item) => item.type === editingType)
    : undefined;
  const editingOtherSlots = usedSlots - (editingAllocation?.slots || 0);
  const editingMaximum = Math.min(7, editingBase + FACTOR_STEPS.length - 1);

  return (
    <>
      <section className="successionInheritanceAptitudes">
        <header>
          <strong>{target.name}需要继承的适应性</strong>
          <span
            className="successionInheritanceBudget"
            title="1 / 4 / 7 / 10★门槛分别按 1 / 2 / 3 / 4 个满级 3★槽位规划"
          >
            因子槽位{' '}
            <b>
              {usedSlots}/{MAX_INHERITANCE_SLOTS}
            </b>
          </span>
        </header>
        <div className="successionInheritanceGroups">
          {APTITUDE_GROUPS.map((group) => (
            <div className="successionInheritanceGroup" key={group.label}>
              <span>{group.label}</span>
              <div>
                {group.types.map((type) => {
                  const active = selected.includes(type);
                  const base = target.aptitudes[type];
                  const allocation = allocations.find(
                    (item) => item.type === type,
                  );
                  const cannotSelect =
                    !active && usedSlots + 1 > MAX_INHERITANCE_SLOTS;
                  return (
                    <div
                      className={`successionInheritanceChoice${active ? ' selected' : ''}`}
                      key={type}
                    >
                      <button
                        type="button"
                        className={`successionInheritanceToggle${active ? ' selected' : ''}`}
                        aria-pressed={active}
                        aria-label={`养成马娘${active ? '取消' : '选择'}继承${APTITUDE_LABELS[type]}适性`}
                        disabled={cannotSelect}
                        title={cannotSelect ? '红因子槽位不足' : undefined}
                        onClick={() => {
                          if (!active && base < 7) setEditingType(type);
                          else onToggle(type);
                        }}
                      >
                        <b>{APTITUDE_LABELS[type]}</b>
                        <i aria-hidden="true">✓</i>
                      </button>
                      {active && base < 7 && allocation && (
                        <button
                          className="successionInheritanceTargetSummary"
                          type="button"
                          aria-label={`修改${APTITUDE_LABELS[type]}提升等级`}
                          onClick={() => setEditingType(type)}
                        >
                          <RankIcon value={base} compact />
                          <i aria-hidden="true">›</i>
                          <RankIcon value={allocation.target} compact />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
      {editingType && editingBase < 7 && (
        <div
          className="successionInheritanceModalOverlay"
          role="presentation"
          onClick={(event) => {
            if (event.currentTarget === event.target) setEditingType(null);
          }}
        >
          <section
            className="successionInheritanceModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="succession-inheritance-modal-title"
          >
            <header>
              <div>
                <span className="successionModalChineseLabel">
                  设置初始的适应性等级
                </span>
                <h3 id="succession-inheritance-modal-title">
                  {APTITUDE_LABELS[editingType]}
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭适性提升设置"
                onClick={() => setEditingType(null)}
              >
                ×
              </button>
            </header>
            <div className="successionInheritanceModalSummary">
              <span>
                当前 <RankIcon value={editingBase} compact />
              </span>
              <i aria-hidden="true">›</i>
              <span>
                最高 <RankIcon value={editingMaximum} compact />
              </span>
              <b>可用因子槽位 {MAX_INHERITANCE_SLOTS - editingOtherSlots}</b>
            </div>
            <div className="successionInheritanceRankChoices">
              {Array.from(
                { length: editingMaximum - editingBase },
                (_, index) => editingBase + index + 1,
              ).map((rank) => {
                const stars = minimumStarsForRank(editingBase, rank) || 0;
                const slots = factorSlotsForStars(stars);
                const lacksSlots =
                  editingOtherSlots + slots > MAX_INHERITANCE_SLOTS;
                const unavailable = lacksSlots;
                const active = editingAllocation?.target === rank;
                const unavailableReason = lacksSlots ? '槽位不足' : '';
                return (
                  <button
                    type="button"
                    className={active ? 'selected' : ''}
                    disabled={unavailable}
                    onClick={() => {
                      onConfigure(editingType, rank);
                      setEditingType(null);
                    }}
                    key={rank}
                  >
                    <span>
                      <RankIcon value={editingBase} compact />
                      <i aria-hidden="true">›</i>
                      <RankIcon value={rank} compact />
                    </span>
                    <strong>
                      提升 {rank - editingBase} 级至 {rankLabel(rank)}
                    </strong>
                    <small>需要 {slots} 个因子槽</small>
                    {unavailableReason && <em>{unavailableReason}</em>}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function ProbabilityTargetInput({
  targetName,
  probabilityOptions,
  onConfigureProbabilityTarget,
  embedded = false,
}: {
  targetName: string;
  probabilityOptions: Array<{
    type: FactorKey;
    guaranteed: number;
    target: number;
  }>;
  onConfigureProbabilityTarget: (type: FactorKey, rank: number) => void;
  embedded?: boolean;
}) {
  const [editingProbabilityType, setEditingProbabilityType] =
    useState<FactorKey | null>(null);
  const editingProbabilityOption = probabilityOptions.find(
    (option) => option.type === editingProbabilityType,
  );
  useAndroidBack(
    Boolean(editingProbabilityOption),
    () => setEditingProbabilityType(null),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  return (
    <>
      <div
        className={`successionProbabilityTargets successionCalculationProbabilityTargets${embedded ? ' embedded' : ''}`}
      >
        <span>要求{targetName}育成后</span>
        <div>
          {!probabilityOptions.length && (
            <strong>未指定，按最高相性推荐</strong>
          )}
          {probabilityOptions.map((option) => (
            <button
              type="button"
              className="successionProbabilityTargetOption"
              aria-label={`修改${APTITUDE_LABELS[option.type]}概率目标等级`}
              onClick={() => setEditingProbabilityType(option.type)}
              key={option.type}
            >
              <b>{APTITUDE_LABELS[option.type]}</b>
              <span className="successionProbabilityTargetRank">
                <RankIcon value={option.guaranteed} compact />
                <em>›</em>
                <RankIcon value={option.target} compact />
              </span>
            </button>
          ))}
        </div>
      </div>
      {editingProbabilityOption && (
        <div
          className="successionInheritanceModalOverlay"
          role="presentation"
          onClick={(event) => {
            if (event.currentTarget === event.target) {
              setEditingProbabilityType(null);
            }
          }}
        >
          <section
            className="successionInheritanceModal successionProbabilityModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="succession-probability-modal-title"
          >
            <header>
              <div>
                <span>随机继承概率目标</span>
                <h3 id="succession-probability-modal-title">
                  {APTITUDE_LABELS[editingProbabilityOption.type]}
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭概率目标设置"
                onClick={() => setEditingProbabilityType(null)}
              >
                ×
              </button>
            </header>
            <div className="successionInheritanceModalSummary">
              <span>
                开局必定{' '}
                <RankIcon value={editingProbabilityOption.guaranteed} compact />
              </span>
              <i aria-hidden="true">›</i>
              <span>
                最高 <RankIcon value={8} compact />
              </span>
              <b>按育成中两次继承事件计算</b>
            </div>
            <div className="successionInheritanceRankChoices">
              {Array.from(
                { length: 9 - editingProbabilityOption.guaranteed },
                (_, index) => editingProbabilityOption.guaranteed + index,
              ).map((rank) => (
                <button
                  type="button"
                  className={
                    editingProbabilityOption.target === rank ? 'selected' : ''
                  }
                  onClick={() => {
                    onConfigureProbabilityTarget(
                      editingProbabilityOption.type,
                      rank,
                    );
                    setEditingProbabilityType(null);
                  }}
                  key={rank}
                >
                  <span>
                    <RankIcon
                      value={editingProbabilityOption.guaranteed}
                      compact
                    />
                    <i aria-hidden="true">›</i>
                    <RankIcon value={rank} compact />
                  </span>
                  <strong>概率目标 {rankLabel(rank)}</strong>
                  <small>
                    {rank === editingProbabilityOption.guaranteed
                      ? '无需额外随机继承'
                      : `还需随机继承 ${rank - editingProbabilityOption.guaranteed} 次`}
                  </small>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function UmaExclusionList({
  excludedIds,
  excludedCapturedSelectionIds,
  capturedUmas,
  fixedIds,
  onToggle,
  onToggleCaptured,
}: {
  excludedIds: number[];
  excludedCapturedSelectionIds: string[];
  capturedUmas: CapturedTrainedUma[];
  fixedIds: number[];
  onToggle: (umaId: number) => void;
  onToggleCaptured: (selectionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const excludedSet = new Set(excludedIds);
  const fixedSet = new Set(fixedIds.filter(Boolean));
  const excludedUmas = data.umas.filter((uma) => excludedSet.has(uma.id));
  const excludedCapturedSet = new Set(excludedCapturedSelectionIds);
  const excludedCapturedUmas = capturedUmas.filter((candidate) =>
    excludedCapturedSet.has(candidate.selectionId),
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const options = data.umas.filter(
    (uma) =>
      !normalizedQuery ||
      uma.name.toLocaleLowerCase().includes(normalizedQuery) ||
      String(uma.id).includes(normalizedQuery),
  );

  useAndroidBack(open, () => setOpen(false), ANDROID_BACK_PRIORITY.MODAL);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <>
      <section className="successionUmaExclusionList">
        <header>
          <span>黑名单马娘</span>
          <button
            type="button"
            aria-label="管理黑名单马娘"
            onClick={() => setOpen(true)}
          >
            管理{' '}
            {excludedIds.length + excludedCapturedSelectionIds.length
              ? `(${excludedIds.length + excludedCapturedSelectionIds.length})`
              : ''}
          </button>
        </header>
        <div className="successionUmaExclusionSummary">
          {excludedUmas.length || excludedCapturedUmas.length ? (
            <>
              {excludedUmas.slice(0, 4).map((uma) => (
                <span key={uma.id} title={uma.name}>
                  <UmaPortrait uma={uma} />
                  <b>{uma.name}</b>
                  <button
                    type="button"
                    aria-label={`从黑名单移除${uma.name}`}
                    onClick={() => onToggle(uma.id)}
                  >
                    ×
                  </button>
                </span>
              ))}
              {excludedUmas.length > 4 && (
                <em>另有 {excludedUmas.length - 4} 位</em>
              )}
              {excludedCapturedUmas.slice(0, 4).map((candidate) => (
                <span
                  key={candidate.selectionId}
                  title={`${candidate.name} · 已育成记录`}
                >
                  <CapturedMemberPortrait member={candidate} />
                  <b>{candidate.name}</b>
                  <button
                    type="button"
                    aria-label={`从黑名单移除已育成的${candidate.name}`}
                    onClick={() => onToggleCaptured(candidate.selectionId)}
                  >
                    ×
                  </button>
                </span>
              ))}
              {excludedCapturedUmas.length > 4 && (
                <em>另有 {excludedCapturedUmas.length - 4} 匹已育成记录</em>
              )}
            </>
          ) : (
            <strong>暂无黑名单马娘</strong>
          )}
        </div>
      </section>

      {open && (
        <div
          className="successionPickerOverlay"
          onMouseDown={() => setOpen(false)}
        >
          <section
            className="successionPickerDialog successionExclusionDialog"
            role="dialog"
            aria-modal="true"
            aria-label="管理黑名单马娘"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="successionPickerHeader">
              <div>
                <span>UMAMUSUME FILTER</span>
                <h3>黑名单马娘</h3>
                <p>可按角色整体排除，也可只排除某一匹已育成记录。</p>
              </div>
              <button
                type="button"
                className="successionPickerClose"
                aria-label="关闭黑名单马娘"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="successionExclusionToolbar">
              <label className="successionPickerSearch">
                <input
                  type="text"
                  value={query}
                  autoFocus={shouldAutoFocusSearchInput()}
                  placeholder="搜索马娘名称"
                  aria-label="搜索马娘过滤列表"
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </label>
              <span>
                已过滤 <b>{excludedIds.length}</b> 位 · 当前显示{' '}
                {options.length}位
              </span>
            </div>
            {excludedCapturedUmas.length ? (
              <div className="successionCapturedBlacklistRecords">
                <strong>已屏蔽的已育成记录</strong>
                <div>
                  {excludedCapturedUmas.map((candidate) => (
                    <CapturedRecordHoverPreview
                      candidate={candidate}
                      key={candidate.selectionId}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleCaptured(candidate.selectionId)}
                      >
                        <CapturedMemberPortrait member={candidate} />
                        <span>
                          <b>{candidate.name}</b>
                          <small>
                            {candidate.source === 'own'
                              ? '自己的马娘'
                              : `借用 · ${candidate.ownerName}`}
                          </small>
                        </span>
                        <i>移除</i>
                      </button>
                    </CapturedRecordHoverPreview>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="successionExclusionGrid">
              {options.map((uma) => {
                const excluded = excludedSet.has(uma.id);
                const fixed = fixedSet.has(uma.id);
                return (
                  <button
                    type="button"
                    className={excluded ? 'selected' : ''}
                    aria-pressed={excluded}
                    aria-label={
                      excluded
                        ? `从黑名单移除${uma.name}`
                        : fixed
                          ? `将${uma.name}加入黑名单，当前固定位置仍会保留`
                          : `将${uma.name}加入黑名单`
                    }
                    title={
                      fixed
                        ? '当前种马路线中的固定选择优先，加入过滤不会清除该位置'
                        : undefined
                    }
                    onClick={() => onToggle(uma.id)}
                    key={uma.id}
                  >
                    <UmaPortrait uma={uma} />
                    <strong>{uma.name}</strong>
                    <em>{excluded ? '已过滤' : '加入'}</em>
                  </button>
                );
              })}
            </div>
            <footer className="successionPickerFooter">
              <span>过滤设置会自动保存</span>
              <button type="button" onClick={() => setOpen(false)}>
                完成
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

function CompleteDesignFactorBadge({
  position,
}: {
  position: CompleteDesignPosition;
}) {
  if (position.trainedFill) {
    const { selfFactor } = position.trainedFill;
    return (
      <span
        className="plannerUiTheme plannerFactorBadge aptitude"
        title={`已填充已有马娘本体红因子：${APTITUDE_LABELS[selfFactor.type]} ${selfFactor.stars}★`}
      >
        <span>{APTITUDE_LABELS[selfFactor.type]}</span>
        <b>{selfFactor.stars}★</b>
      </span>
    );
  }
  const req = effectivePositionMinimumRequirement(position);
  if (!req.self) {
    return (
      <span
        className="successionCandidateFactor free"
        title={
          position.factor.unconstrained
            ? '该位置不指定本体红因子'
            : `本体不限红因子（概率按 ${APTITUDE_LABELS[position.factor.type]} ${position.factor.stars}★ 估算）`
        }
      >
        自由
      </span>
    );
  }
  const starText =
    req.self.minStars >= 3 ? '3★' : `≥${req.self.minStars}★`;
  return (
    <span
      className="plannerUiTheme plannerFactorBadge aptitude"
      title={`最低要求：本体 ${APTITUDE_LABELS[req.self.type]} ≥${req.self.minStars}★（概率按 ${position.factor.stars}★ 估算）`}
    >
      <span>{APTITUDE_LABELS[req.self.type]}</span>
      <b>{starText}</b>
    </span>
  );
}

function CompleteDesignUpstreamRequirements({
  position,
}: {
  position: CompleteDesignPosition;
}) {
  if (position.trainedFill) {
    const { selfFactor, parents } = position.trainedFill;
    return (
      <div className="successionUpstreamRequirements">
        <div>
          <span>
            <b title={`自身 ${APTITUDE_LABELS[selfFactor.type]} ${selfFactor.stars}★`}>
              {APTITUDE_LABELS[selfFactor.type]} {selfFactor.stars}★
            </b>
            {parents?.map((parent) => (
              <b
                key={parent.code}
                title={`父辈 ${APTITUDE_LABELS[parent.factor.type]} ${parent.factor.stars}★`}
              >
                {APTITUDE_LABELS[parent.factor.type]} {parent.factor.stars}★
              </b>
            ))}
          </span>
        </div>
      </div>
    );
  }
  const minimumDemandTypes = ALL_APTITUDES.filter(
    (type) => (position.minimumDemand?.[type] || 0) > 0,
  );
  const cumulativeDemandTypes = ALL_APTITUDES.filter(
    (type) => (position.cumulativeDemand?.[type] || 0) > 0,
  );
  const overlappingDemandTypes = cumulativeDemandTypes.filter(
    (type) => (position.minimumDemand?.[type] || 0) > 0,
  );
  const ancestorOnlyDemandTypes = cumulativeDemandTypes.filter(
    (type) => !(position.minimumDemand?.[type] || 0),
  );
  if (position.generation !== 2) return null;

  if (minimumDemandTypes.length === 0 && cumulativeDemandTypes.length === 0) {
    return (
      <div className="successionUpstreamRequirements">
        <em>无额外要求</em>
      </div>
    );
  }

  return (
    <div className="successionUpstreamRequirements">
      {minimumDemandTypes.length > 0 && (
        <div>
          <small>父辈需</small>
          <span>
            {minimumDemandTypes.map((type) => (
              <b key={type}>
                {APTITUDE_LABELS[type]} ≥{position.minimumDemand?.[type]}★
              </b>
            ))}
          </span>
        </div>
      )}
      {minimumDemandTypes.length === 0 && cumulativeDemandTypes.length > 0 && (
        <div className="successionCombinedRequirement">
          <small>父辈+祖辈共需</small>
          <span>
            {cumulativeDemandTypes.map((type) => (
              <b key={type}>
                {APTITUDE_LABELS[type]} ≥{position.cumulativeDemand?.[type]}★
              </b>
            ))}
          </span>
        </div>
      )}
      {minimumDemandTypes.length > 0 && ancestorOnlyDemandTypes.length > 0 && (
        <div>
          <small>祖辈需</small>
          <span>
            {ancestorOnlyDemandTypes.map((type) => (
              <b key={type}>
                {APTITUDE_LABELS[type]} ≥{position.cumulativeDemand?.[type]}★
              </b>
            ))}
          </span>
        </div>
      )}
      {overlappingDemandTypes.length > 0 && (
        <div className="successionCombinedRequirement">
          <small>父辈+祖辈共需</small>
          <span>
            {overlappingDemandTypes.map((type) => (
              <b key={type}>
                {APTITUDE_LABELS[type]} ≥
                {(position.minimumDemand?.[type] || 0) +
                  (position.cumulativeDemand?.[type] || 0)}
                ★
              </b>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

function CompleteDesignCapturedFactorSummary({
  summary,
}: {
  summary: NonNullable<CompleteDesignPosition['capturedFactorSummary']>;
}) {
  const otherWhiteFactorCount = Math.max(
    0,
    summary.whiteFactorCount - summary.scenarioFactors.length,
  );
  const factors: PlannerFactor[] = [
    ...(summary.blueFactor
      ? [
          {
            id: summary.blueFactor.id,
            name: summary.blueFactor.name,
            stars: summary.blueFactor.stars,
            tone: 'stat' as const,
          },
        ]
      : []),
    {
      id: summary.aptitudeFactor.id,
      name: APTITUDE_LABELS[summary.aptitudeFactor.type],
      stars: summary.aptitudeFactor.stars,
      tone: 'aptitude',
    },
    {
      id: 'captured-unique',
      name: '固有',
      stars: summary.uniqueFactorStars,
      tone: 'unique',
    },
    ...summary.scenarioFactors.map((factor) => ({
      id: factor.id,
      name: factor.name,
      stars: factor.stars,
      tone: 'white' as const,
      title: '剧本因子',
    })),
    ...summary.selectedSkillFactors
      .filter((skill) => skill.count > 0)
      .map((skill) => ({
        id: `skill:${skill.groupId}`,
        name: skill.name,
        count: skill.count,
        tone: 'skill' as const,
      })),
    ...(otherWhiteFactorCount > 0
      ? [
          {
            id: 'captured-white',
            name: '白因子',
            count: otherWhiteFactorCount,
            tone: 'white' as const,
          },
        ]
      : []),
  ];
  return (
    <PlannerFactorList
      factors={factors}
      className="successionCapturedResultFactors"
    />
  );
}

function CapturedBlacklistHoverDetails({
  candidate,
}: {
  candidate: CapturedTrainedUma;
}) {
  const members = [
    { label: '本体', member: candidate },
    { label: '父辈 1', member: candidate.parents[0] },
    { label: '父辈 2', member: candidate.parents[1] },
  ];
  return (
    <div className="successionCapturedBlacklistTooltip" role="tooltip">
      <header>
        <strong>将要屏蔽的已育成记录</strong>
        <span>
          {candidate.source === 'own'
            ? '自己的马娘'
            : `借用 · ${candidate.ownerName}`}
        </span>
      </header>
      <div>
        {members.map(({ label, member }) => (
          <section key={`${label}:${member.trainedCharaId}:${member.cardId}`}>
            <div>
              <CapturedMemberPortrait member={member} />
              <span>
                <small>{label}</small>
                <strong>{member.name}</strong>
              </span>
            </div>
            <CapturedMemberDetails member={member} />
          </section>
        ))}
      </div>
    </div>
  );
}

function CapturedRecordHoverPreview({
  candidate,
  children,
}: {
  candidate: CapturedTrainedUma;
  children: ReactNode;
}) {
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
  }>();
  const show = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(620, Math.max(280, window.innerWidth - 24));
    const left = Math.min(
      Math.max(12, rect.right - width),
      Math.max(12, window.innerWidth - width - 12),
    );
    const estimatedHeight = 245;
    const belowTop = rect.bottom + 8;
    const top =
      belowTop + estimatedHeight <= window.innerHeight - 12
        ? belowTop
        : Math.max(12, rect.top - estimatedHeight - 8);
    setPosition({ top, left, width });
  };
  return (
    <span
      className="successionCapturedHoverAnchor"
      onMouseEnter={(event) => show(event.currentTarget)}
      onMouseLeave={() => setPosition(undefined)}
      onFocusCapture={(event) => show(event.currentTarget)}
      onBlurCapture={() => setPosition(undefined)}
    >
      {children}
      {position
        ? createPortal(
            <div
              className="successionCapturedBlacklistFloating"
              style={position}
            >
              <CapturedBlacklistHoverDetails candidate={candidate} />
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

export type AlternativeAptitudeRequirement = {
  type: AptitudeKey;
  baseRank: number;
  targetRank: number;
  requiredStars: number;
};

export function summarizeAlternativeFactorDemand(
  uma: SuccessionUma,
  route: Route,
  minimums: AptitudeMinimums,
  producedType?: FactorKey,
  factorProductionMinimumRank = 7,
): {
  demand: FactorDemand;
  impossible: FactorKey[];
  slots: number;
  aptitudeRequirements: AlternativeAptitudeRequirement[];
} {
  const { demand, impossible } = factorDemandForUma(
    uma,
    route,
    minimums,
    producedType,
    factorProductionMinimumRank,
  );
  const types = [
    ...new Set([...route.aptitudes, ...(producedType ? [producedType] : [])]),
  ];
  const aptitudeRequirements: AlternativeAptitudeRequirement[] = types.map(
    (type) => {
      const baseRank = uma.aptitudes[type];
      const targetRank = Math.max(
        route.aptitudes.includes(type) ? minimums[type] : 0,
        type === producedType ? factorProductionMinimumRank : 0,
      );
      const stars = minimumStarsForRank(baseRank, targetRank);
      return {
        type,
        baseRank,
        targetRank,
        requiredStars: stars ?? 0,
      };
    },
  );
  return {
    demand,
    impossible,
    slots: demandSlotCount(demand),
    aptitudeRequirements,
  };
}

type RankedUmaPositionAlternative = {
  kind: 'uma';
  slot: LineageSlot;
  uma: SuccessionUma;
  compatibility: number;
  g1Count: number;
  probability?: number;
  overallProbability: number;
  inRaceFactorJump?: CompleteDesignPosition['inRaceFactorJump'];
  matchingCapturedCount: number;
  routeShortName: string;
  trainingDemand: FactorDemand;
  trainingSlots: number;
  freeSlots: number;
  aptitudeRequirements: AlternativeAptitudeRequirement[];
  isCurrent: boolean;
  position: CompleteDesignPosition;
};

type RankedCapturedPositionAlternative = {
  kind: 'captured';
  slot: LineageSlot;
  candidate: CapturedTrainedUma;
  score: CapturedMatchScore;
  isCurrent: boolean;
};

type RankedPositionAlternative =
  | RankedUmaPositionAlternative
  | RankedCapturedPositionAlternative;

const POSITION_ALTERNATIVES_LAZY_BATCH = 20;

function PositionAlternativesModal({
  position,
  design,
  alternatives,
  capturedUmas,
  showCapturedMatches,
  capturedMatchScore,
  defaultAccountId,
  onSelectSlotUma,
  onClose,
}: {
  position: CompleteDesignPosition;
  design: CompleteFactorDesign;
  alternatives: RankedPositionAlternative[];
  capturedUmas: CapturedTrainedUma[];
  showCapturedMatches: boolean;
  capturedMatchScore: (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => CapturedMatchScore;
  defaultAccountId?: string;
  onSelectSlotUma?: (slot: LineageSlot, umaId: number) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(
    POSITION_ALTERNATIVES_LAZY_BATCH,
  );
  const [copiedId, setCopiedId] = useState('');
  const [detailCandidate, setDetailCandidate] = useState<CapturedTrainedUma>();
  const [matchingAltPosition, setMatchingAltPosition] =
    useState<CompleteDesignPosition>();
  const { isFavorite, toggleFavorite } = useFavoriteParents();

  const keyword = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!keyword) return alternatives;
    return alternatives.filter((alt) => {
      if (alt.kind === 'uma') {
        return [
          alt.uma.name,
          String(alt.uma.id),
          ...ALL_APTITUDES.filter(
            (type) =>
              (alt.position.minimumDemand?.[type] || 0) > 0 ||
              (alt.position.cumulativeDemand?.[type] || 0) > 0 ||
              (alt.trainingDemand[type] || 0) > 0,
          ).map((type) => APTITUDE_LABELS[type]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(keyword);
      }
      const { candidate } = alt;
      return [
        candidate.name,
        UMDB.cards[candidate.cardId]?.name,
        candidate.ownerName,
        candidate.viewerId,
        APTITUDE_LABELS[candidate.factor.type],
        candidate.blueFactor?.name,
        ...candidate.parents.flatMap((parent) => [
          parent.name,
          APTITUDE_LABELS[parent.factor.type],
          parent.blueFactor?.name,
        ]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(keyword);
    });
  }, [alternatives, keyword]);

  const displayed = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  useEffect(() => {
    setVisibleCount(POSITION_ALTERNATIVES_LAZY_BATCH);
  }, [keyword, alternatives]);

  const loadMoreRef = useScrollLoadMore({
    enabled: hasMore,
    itemCount: displayed.length,
    resetKey: `${position.code}:${keyword}:${alternatives.length}`,
    onLoadMore: () => {
      setVisibleCount((current) =>
        Math.min(filtered.length, current + POSITION_ALTERNATIVES_LAZY_BATCH),
      );
    },
  });

  const matchingAltCaptured = useMemo(() => {
    if (!matchingAltPosition) return [];
    return capturedUmas
      .filter((candidate) =>
        capturedUmaMatchesGeneratedCandidate(candidate, matchingAltPosition),
      )
      .map((candidate) => ({
        candidate,
        score: capturedMatchScore(candidate, matchingAltPosition, design),
      }))
      .sort(
        (left, right) =>
          right.score.probability - left.score.probability ||
          right.score.compatibility - left.score.compatibility ||
          right.candidate.factor.stars - left.candidate.factor.stars ||
          right.candidate.rankScore - left.candidate.rankScore ||
          left.candidate.selectionId.localeCompare(right.candidate.selectionId),
      );
  }, [capturedMatchScore, capturedUmas, design, matchingAltPosition]);

  const handleCopyId = async (id: string) => {
    try {
      await copyText(id);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? '' : current));
      }, 1400);
    } catch {
      setCopiedId('');
    }
  };

  const currentAlternative = alternatives.find(
    (alt): alt is RankedUmaPositionAlternative =>
      alt.isCurrent && alt.kind === 'uma',
  );
  const currentCompatibility =
    currentAlternative?.compatibility ?? position.compatibility;
  const currentOverallProbability = currentAlternative?.overallProbability;
  const minReqSelf = effectivePositionMinimumRequirement(position).self;
  const factorTag = minReqSelf
    ? `${APTITUDE_LABELS[minReqSelf.type]} ≥${minReqSelf.minStars}★`
    : '红因子自由';
  const hasMultipleCurrent = (position.alternatives?.length || 0) > 1;
  const currentLabel = position.uma?.name
    ? hasMultipleCurrent
      ? `当前 ${position.uma.name} 等 ${position.alternatives!.length} 位`
      : `当前 ${position.uma.name}`
    : '';

  return (
    <>
      <SuccessionPickerDialog
        ariaLabel={`${position.code} 位更多选择`}
        title={`${position.code} 位 · 更多选择`}
        description={
          [currentLabel, factorTag].filter(Boolean).join(' · ') || undefined
        }
        onClose={onClose}
        onEscape={() => {
          if (matchingAltPosition) setMatchingAltPosition(undefined);
          else if (detailCandidate) setDetailCandidate(undefined);
          else onClose();
        }}
        dialogClassName="successionCapturedPickerDialog successionMatchingCapturedDialog"
        searchValue={search}
        searchPlaceholder="搜索马娘、因子、玩家或玩家 ID"
        searchAriaLabel="搜索该位置的其他可能"
        onSearchChange={setSearch}
        meta={<span className="tabular-nums">共 {filtered.length} 种可能</span>}
      >
        {displayed.length ? (
          <div className="successionCapturedPickerGrid">
            {displayed.map((alt, index) => {
              if (alt.kind === 'uma') {
                const diff =
                  currentCompatibility !== undefined
                    ? alt.compatibility - currentCompatibility
                    : 0;
                const probDiff =
                  currentOverallProbability !== undefined
                    ? alt.overallProbability - currentOverallProbability
                    : 0;
                const showProbDiff =
                  !alt.isCurrent && Math.abs(probDiff) >= 0.00005;
                const parentDemandEntries =
                  alt.position.generation === 1
                    ? ALL_APTITUDES.filter(
                        (type) => (alt.trainingDemand[type] || 0) > 0,
                      )
                    : [];
                return (
                  <article
                    key={`alt-uma:${alt.uma.id}`}
                    className={`flex h-full flex-col gap-2 rounded-xl border p-3 transition-colors ${
                      alt.isCurrent
                        ? 'border-indigo-400 bg-indigo-50/40'
                        : 'border-slate-200 bg-white hover:border-indigo-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0 font-mono text-caption font-bold text-slate-400 tabular-nums">
                          #{index + 1}
                        </span>
                        <UmaPortrait uma={alt.uma} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <strong className="truncate text-data font-bold text-slate-900">
                              {alt.uma.name}
                            </strong>
                            {alt.isCurrent ? (
                              <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                当前方案
                              </span>
                            ) : null}
                            {alt.inRaceFactorJump ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                局内 {APTITUDE_LABELS[alt.inRaceFactorJump.type]}{' '}
                                {rankLabel(alt.inRaceFactorJump.fromRank)}→
                                {rankLabel(alt.inRaceFactorJump.toRank)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption text-slate-600 tabular-nums">
                            <span>
                              达成率{' '}
                              <b className="text-emerald-700">
                                {(alt.overallProbability * 100).toFixed(2)}%
                              </b>
                              {showProbDiff ? (
                                <em
                                  className={`ml-1 not-italic font-semibold ${
                                    probDiff > 0
                                      ? 'text-emerald-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  ({probDiff > 0 ? '+' : ''}
                                  {(probDiff * 100).toFixed(2)}%)
                                </em>
                              ) : null}
                            </span>
                            <span>
                              相性{' '}
                              <b className="text-indigo-700">
                                {alt.compatibility}
                              </b>
                              {!alt.isCurrent && diff !== 0 ? (
                                <em
                                  className={`ml-1 not-italic font-semibold ${
                                    diff > 0
                                      ? 'text-emerald-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  ({diff > 0 ? `+${diff}` : diff})
                                </em>
                              ) : null}
                            </span>
                            <span>共同 G1 {alt.g1Count}</span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0">
                        <CompleteDesignFactorBadge position={alt.position} />
                      </div>
                    </div>

                    <div className="flex-1 rounded-lg border border-slate-100 bg-slate-50/75 px-2.5 py-2">
                      {alt.position.generation === 2 ? (
                        <CompleteDesignUpstreamRequirements
                          position={alt.position}
                        />
                      ) : parentDemandEntries.length > 0 ? (
                        <div className="successionUpstreamRequirements">
                          <div className="successionCombinedRequirement">
                            <small>父辈+祖辈共需</small>
                            <span>
                              {parentDemandEntries.map((type) => (
                                <b key={type}>
                                  {APTITUDE_LABELS[type]} ≥
                                  {alt.trainingDemand[type]}★
                                </b>
                              ))}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="successionUpstreamRequirements">
                          <em>无额外要求</em>
                        </div>
                      )}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-end gap-1.5">
                      {showCapturedMatches ? (
                        <PlannerButton
                          size="small"
                          variant="secondary"
                          onClick={() => setMatchingAltPosition(alt.position)}
                        >
                          查看已有 {alt.matchingCapturedCount}
                        </PlannerButton>
                      ) : null}
                      {onSelectSlotUma &&
                      (!alt.isCurrent || hasMultipleCurrent) ? (
                        <PlannerButton
                          size="small"
                          variant="primary"
                          onClick={() => {
                            onSelectSlotUma(alt.slot, alt.uma.id);
                            onClose();
                          }}
                        >
                          选用此位
                        </PlannerButton>
                      ) : null}
                    </div>
                  </article>
                );
              }

              const { candidate, score } = alt;
              const fav = isFavorite(candidate);
              const viewerKey = String(candidate.viewerId || '');
              return (
                <PlannerLineageCard
                  key={`alt-captured:${candidate.selectionId}`}
                  viewOnly
                  selected={alt.isCurrent}
                  heading={
                    <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums text-caption text-slate-600">
                      <span className="font-mono font-bold text-slate-400">
                        #{index + 1}
                      </span>
                      <span>
                        继承{' '}
                        <b className="text-indigo-700">
                          {(score.probability * 100).toFixed(2)}%
                        </b>{' '}
                        · 相性 {score.compatibility} · 共同 G1 {score.g1Count}
                      </span>
                      {alt.isCurrent ? (
                        <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          当前方案
                        </span>
                      ) : null}
                    </span>
                  }
                  headingActions={
                    <div className="flex items-center gap-1.5">
                      {candidate.source === 'rental' && candidate.viewerId ? (
                        <PlannerButton
                          size="small"
                          variant="secondary"
                          title={`${candidate.ownerName} · 玩家 ID ${candidate.viewerId}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleCopyId(viewerKey);
                          }}
                        >
                          {copiedId === viewerKey ? (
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
                        aria-label={fav ? '取消收藏' : '收藏种马'}
                        title={fav ? '取消收藏' : '收藏种马'}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleFavorite(candidate);
                        }}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                          fav
                            ? 'border-amber-300 bg-amber-50 text-amber-500'
                            : 'border-slate-200 bg-white text-slate-400 hover:border-amber-300 hover:text-amber-500'
                        }`}
                      >
                        <Star
                          size={13}
                          className={fav ? 'fill-current' : ''}
                        />
                      </button>
                    </div>
                  }
                  member={{
                    key: candidate.selectionId,
                    name: candidate.name,
                    subtitle: `${
                      candidate.source === 'own'
                        ? '自己的马娘'
                        : `借用 · ${candidate.ownerName}`
                    }${candidate.rankScore ? ` · 评分 ${candidate.rankScore}` : ''}`,
                    portrait: <CapturedMemberPortrait member={candidate} />,
                    factors: capturedMemberSummaryFactors(candidate),
                  }}
                  parents={candidate.parents.map((parent, idx) => ({
                    key: `${candidate.selectionId}:${parent.trainedCharaId}:${parent.umaId}:${idx}`,
                    label: `父辈 ${idx + 1}`,
                    name: parent.name,
                    portrait: <CapturedMemberPortrait member={parent} />,
                    factors: capturedMemberSummaryFactors(parent),
                  }))}
                  onDetails={() => setDetailCandidate(candidate)}
                />
              );
            })}
            {hasMore ? (
              <div
                ref={loadMoreRef}
                className="col-span-full py-3 text-center text-caption text-slate-400"
              >
                继续下拉加载更多…
              </div>
            ) : null}
          </div>
        ) : (
          <div className="successionCapturedPickerEmpty">暂无其他可行方案</div>
        )}
      </SuccessionPickerDialog>
      {matchingAltPosition ? (
        <MatchingCapturedUmaModal
          matches={matchingAltCaptured}
          position={matchingAltPosition}
          defaultAccountId={defaultAccountId}
          onClose={() => setMatchingAltPosition(undefined)}
        />
      ) : null}
      {detailCandidate ? (
        <CapturedUmaDetailModal
          candidate={detailCandidate}
          onClose={() => setDetailCandidate(undefined)}
        />
      ) : null}
    </>
  );
}

function CompleteDesignCandidateIdentity({
  position,
  design,
  capturedUmas,
  showCapturedMatches,
  capturedMatchScore,
  defaultAccountId,
}: {
  position: CompleteDesignPosition;
  design: CompleteFactorDesign;
  capturedUmas: CapturedTrainedUma[];
  showCapturedMatches: boolean;
  capturedMatchScore: (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => CapturedMatchScore;
  defaultAccountId?: string;
}) {
  const [matchingModalOpen, setMatchingModalOpen] = useState(false);
  const [capturedDetailOpen, setCapturedDetailOpen] = useState(false);
  const matchingCapturedUmas: RankedCapturedMatch[] = showCapturedMatches
    ? capturedUmas
        .filter((candidate) =>
          capturedUmaMatchesGeneratedCandidate(candidate, position),
        )
        .map((candidate) => ({
          candidate,
          score: capturedMatchScore(candidate, position, design),
        }))
        .sort(
          (left, right) =>
            right.score.probability - left.score.probability ||
            right.score.compatibility - left.score.compatibility ||
            right.candidate.factor.stars - left.candidate.factor.stars ||
            right.candidate.rankScore - left.candidate.rankScore ||
            left.candidate.selectionId.localeCompare(
              right.candidate.selectionId,
            ),
        )
    : [];
  const lookupSelectionId =
    position.capturedSelectionId || position.trainedFill?.selectionId;
  const capturedCandidate = lookupSelectionId
    ? capturedUmas.find(
        (candidate) => candidate.selectionId === lookupSelectionId,
      )
    : undefined;
  const portraitCandidate = capturedCandidate;
  const isLockedTrained = Boolean(
    position.trainedFill || position.capturedSelectionId,
  );
  const canShowCapturedMatches = showCapturedMatches && !isLockedTrained;
  return (
    <>
      <div
        className={`successionCandidateOption${capturedCandidate ? ' clickable' : ''}`}
        role={capturedCandidate ? 'button' : undefined}
        tabIndex={capturedCandidate ? 0 : undefined}
        onClick={() => {
          if (capturedCandidate) setCapturedDetailOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || !capturedCandidate)
            return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setCapturedDetailOpen(true);
          }
        }}
      >
        <div className="successionCandidateOptionIdentity">
          {portraitCandidate ? (
            <CapturedMemberPortrait member={portraitCandidate} />
          ) : (
            <CompleteDesignPositionPortrait position={position} />
          )}
          <span className="successionCandidateIdentity">
            <strong>{position.uma?.name || '没有可用马娘'}</strong>
            {(position.capturedSelectionId || position.trainedFill) && (
              <small className="successionCandidateCapturedSource">
                已育成 ·{' '}
                {(position.capturedSource || position.trainedFill?.source) ===
                'own'
                  ? '自己'
                  : position.capturedOwnerName ||
                    position.trainedFill?.ownerName ||
                    capturedCandidate?.ownerName ||
                    '其他玩家'}
              </small>
            )}
            {position.uma && position.compatibility !== undefined && (
              <small
                className="successionCandidateCompatibility"
                title={position.compatibilityTitle}
              >
                相性 <b>{position.compatibility}</b>
              </small>
            )}
            {position.inRaceFactorJump && !isLockedTrained && (
              <small
                className="successionCandidateJumpRequirement"
                title="育成中触发继承把该适性跳到 A 后，才能产出这个红因子"
              >
                <strong>需要局内</strong>
                <span>{APTITUDE_LABELS[position.inRaceFactorJump.type]}</span>
                <b>{rankLabel(position.inRaceFactorJump.fromRank)}</b>
                <i aria-hidden="true">→</i>
                <b>{rankLabel(position.inRaceFactorJump.toRank)}</b>
              </small>
            )}
          </span>
          {position.uma && canShowCapturedMatches && (
            <span className="successionCandidateActions">
              <button
                type="button"
                className="successionCandidateViewCaptured"
                title={
                  matchingCapturedUmas.length
                    ? `查看满足${position.uma.name}及因子条件的已育成马娘（支持本地种马库与 B 站种马库）`
                    : '本地暂无匹配，点击可在 B 站种马库在线搜索'
                }
                onClick={(event) => {
                  event.stopPropagation();
                  setMatchingModalOpen(true);
                }}
              >
                查看已有 {matchingCapturedUmas.length}
              </button>
            </span>
          )}
        </div>
        {position.capturedFactorSummary ? (
          <CompleteDesignCapturedFactorSummary
            summary={position.capturedFactorSummary}
          />
        ) : (
          <CompleteDesignUpstreamRequirements position={position} />
        )}
      </div>
      {matchingModalOpen && (
        <MatchingCapturedUmaModal
          matches={matchingCapturedUmas}
          position={position}
          defaultAccountId={defaultAccountId}
          onClose={() => setMatchingModalOpen(false)}
        />
      )}
      {capturedDetailOpen && capturedCandidate ? (
        <CapturedUmaDetailModal
          candidate={capturedCandidate}
          onClose={() => setCapturedDetailOpen(false)}
        />
      ) : null}
    </>
  );
}

function CompleteDesignPositionCard({
  position,
  design,
  capturedUmas,
  showCapturedMatches,
  capturedMatchScore,
  rankPositionAlternatives,
  onSelectSlotUma,
  defaultAccountId,
}: {
  position: CompleteDesignPosition;
  design: CompleteFactorDesign;
  capturedUmas: CapturedTrainedUma[];
  showCapturedMatches: boolean;
  capturedMatchScore: (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => CapturedMatchScore;
  rankPositionAlternatives: (
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => RankedPositionAlternative[];
  onSelectSlotUma?: (slot: LineageSlot, umaId: number) => void;
  defaultAccountId?: string;
}) {
  const [copiedViewerId, setCopiedViewerId] = useState(0);
  const [alternativesModalOpen, setAlternativesModalOpen] = useState(false);
  const positionAlternatives = useMemo(
    () =>
      alternativesModalOpen ? rankPositionAlternatives(position, design) : [],
    [alternativesModalOpen, design, position, rankPositionAlternatives],
  );
  const alternatives = position.alternatives?.length
    ? position.alternatives
    : [position];
  const multiple = alternatives.length > 1;
  const isLockedCharacter = Boolean(
    position.fixed || position.trainedFill || position.capturedSelectionId,
  );
  const canShowMoreChoices =
    Boolean(position.uma) &&
    (position.generation === 1 || position.generation === 2) &&
    !isLockedCharacter;
  const rentalViewers = [
    ...new Map(
      alternatives
        .filter(
          (alternative) =>
            alternative.capturedSource === 'rental' &&
            Boolean(alternative.capturedViewerId),
        )
        .map((alternative) => [
          alternative.capturedViewerId!,
          {
            viewerId: alternative.capturedViewerId!,
            ownerName: alternative.capturedOwnerName || '其他玩家',
          },
        ]),
    ).values(),
  ];
  return (
    <article className={position.uma ? '' : 'missing'}>
      <header>
        <span className="inline-flex items-center gap-1.5">
          <b>{position.code}</b>
          {isLockedCharacter && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700"
              title="已在上方锁定该位置"
            >
              <Lock size={10} />
              已锁定
            </span>
          )}
        </span>
        <div className="successionCandidateHeaderMeta">
          {multiple && (
            <small>
              {position.alternativeCount || alternatives.length}{' '}
              位候选，任选其一
            </small>
          )}
          {!position.capturedFactorSummary && (
            <CompleteDesignFactorBadge position={position} />
          )}
          {canShowMoreChoices && (
            <button
              type="button"
              className="successionCandidateBlacklist"
              aria-label={`查看${position.code}位更多选择`}
              onClick={(event) => {
                event.stopPropagation();
                setAlternativesModalOpen(true);
              }}
            >
              更多选择
            </button>
          )}
          {rentalViewers.map((viewer) => (
            <button
              type="button"
              className="successionCandidateCopyViewerId"
              title={`${viewer.ownerName} · 玩家 ID ${viewer.viewerId}`}
              onClick={async () => {
                try {
                  await copyText(String(viewer.viewerId));
                  setCopiedViewerId(viewer.viewerId);
                  window.setTimeout(() => setCopiedViewerId(0), 1400);
                } catch {
                  setCopiedViewerId(0);
                }
              }}
              key={viewer.viewerId}
            >
              {copiedViewerId === viewer.viewerId ? '已复制' : '复制 ID'}
            </button>
          ))}
        </div>
      </header>
      {multiple ? (
        <div className="successionCandidateOptions">
          {alternatives.map((alternative, index) => (
            <div
              className="successionCandidateOptionChoice"
              key={`${alternative.uma?.id || 0}:${index}`}
            >
              {index > 0 && (
                <strong className="successionCandidateOr">或</strong>
              )}
              <CompleteDesignCandidateIdentity
                position={alternative}
                design={design}
                capturedUmas={capturedUmas}
                showCapturedMatches={showCapturedMatches}
                capturedMatchScore={capturedMatchScore}
                defaultAccountId={defaultAccountId}
              />
            </div>
          ))}
        </div>
      ) : (
        <CompleteDesignCandidateIdentity
          position={position}
          design={design}
          capturedUmas={capturedUmas}
          showCapturedMatches={showCapturedMatches}
          capturedMatchScore={capturedMatchScore}
          defaultAccountId={defaultAccountId}
        />
      )}
      {alternativesModalOpen && (
        <PositionAlternativesModal
          position={position}
          design={design}
          alternatives={positionAlternatives}
          capturedUmas={capturedUmas}
          showCapturedMatches={showCapturedMatches}
          capturedMatchScore={capturedMatchScore}
          defaultAccountId={defaultAccountId}
          onSelectSlotUma={onSelectSlotUma}
          onClose={() => setAlternativesModalOpen(false)}
        />
      )}
    </article>
  );
}

function CompleteDesignBranchTree({
  branch,
  design,
  capturedUmas,
  showCapturedMatches,
  capturedMatchScore,
  rankPositionAlternatives,
  onSelectSlotUma,
  defaultAccountId,
}: {
  branch: BranchKey;
  design: CompleteFactorDesign;
  capturedUmas: CapturedTrainedUma[];
  showCapturedMatches: boolean;
  capturedMatchScore: (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => CapturedMatchScore;
  rankPositionAlternatives: (
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => RankedPositionAlternative[];
  onSelectSlotUma?: (slot: LineageSlot, umaId: number) => void;
  defaultAccountId?: string;
}) {
  const codes = branch === 'paternal' ? ['A', 'AA', 'AB'] : ['B', 'BA', 'BB'];
  const positions = codes.map((code) =>
    design?.positions.find((position) => position.code === code),
  );
  const [parent, ...grandparents] = positions;
  const hasAlternatives = grandparents.some(
    (position) => (position?.alternatives?.length || 0) > 1,
  );
  const alternativeCounts = grandparents.map(
    (position) => position?.alternatives?.length || 1,
  );
  const hasMatchingAlternativeCounts =
    alternativeCounts[0] === alternativeCounts[1];
  return (
    <section
      className={`successionRequirementBranch successionOptimalBranch ${branch}${hasAlternatives ? ' hasAlternatives' : ''}${hasMatchingAlternativeCounts ? ' hasMatchingAlternativeCounts' : ''}`}
    >
      <header>
        <strong>{branch === 'paternal' ? '父系' : '母系'}</strong>
      </header>
      <div className="successionRequirementTree successionOptimalTree">
        <div className="successionRequirementTreeRoot successionCompleteGeneration generation1">
          <CompleteDesignPositionCard
            position={parent!}
            design={design}
            capturedUmas={capturedUmas}
            showCapturedMatches={showCapturedMatches}
            capturedMatchScore={capturedMatchScore}
            rankPositionAlternatives={rankPositionAlternatives}
            onSelectSlotUma={onSelectSlotUma}
            defaultAccountId={defaultAccountId}
          />
        </div>
        <div className="successionRequirementTreeChildren">
          {grandparents.map((position) => (
            <div
              className="successionRequirementTreeNode successionCompleteGeneration generation2"
              key={position!.code}
            >
              <CompleteDesignPositionCard
                position={position!}
                design={design}
                capturedUmas={capturedUmas}
                showCapturedMatches={showCapturedMatches}
                capturedMatchScore={capturedMatchScore}
                rankPositionAlternatives={rankPositionAlternatives}
                onSelectSlotUma={onSelectSlotUma}
                defaultAccountId={defaultAccountId}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const COMPLETE_DESIGN_BRANCH_CODES: Record<BranchKey, string[]> = {
  paternal: ['A', 'AA', 'AB'],
  maternal: ['B', 'BA', 'BB'],
};

export function visibleCompleteDesignBranches(
  _design: CompleteFactorDesign,
): BranchKey[] {
  return ['paternal', 'maternal'];
}

function CompleteDesignResult({
  rank,
  design,
  probability,
  probabilityTargets,
  hasCapturedFactorTargets,
  capturedUmas,
  showCapturedMatches,
  capturedMatchScore,
  rankPositionAlternatives,
  onSelectSlotUma,
  defaultAccountId,
}: {
  rank: number;
  design: CompleteFactorDesign;
  probability?: number;
  probabilityTargets: Array<{ type: FactorKey; rank: number }>;
  hasCapturedFactorTargets?: boolean;
  capturedUmas: CapturedTrainedUma[];
  showCapturedMatches: boolean;
  capturedMatchScore: (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => CapturedMatchScore;
  rankPositionAlternatives: (
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ) => RankedPositionAlternative[];
  onSelectSlotUma?: (slot: LineageSlot, umaId: number) => void;
  defaultAccountId?: string;
}) {
  const visibleBranches = visibleCompleteDesignBranches(design);
  const visibleCodes = new Set(
    visibleBranches.flatMap((branch) => COMPLETE_DESIGN_BRANCH_CODES[branch]),
  );
  const hasAlternatives = design.positions.some(
    (position) =>
      visibleCodes.has(position.code) &&
      (position.alternatives?.length || 0) > 1,
  );
  return (
    <section className="successionCompleteDesign successionOptimalResult">
      <header>
        <div>
          <strong>候选 {rank}</strong>
        </div>
        <div className="successionOptimalProbability">
          {probabilityTargets.map((target) => (
            <span key={target.type}>
              <i>{APTITUDE_SHORT_LABELS[target.type]}</i>
              <RankIcon value={target.rank} compact />
            </span>
          ))}
          {hasCapturedFactorTargets && (
            <em className="successionConfiguredSkillBadge">已设置技能</em>
          )}
          <small>
            {hasCapturedFactorTargets ? '综合达成概率' : '达成概率'}
          </small>

          <strong>
            {probability === undefined
              ? '—'
              : `${(probability * 100).toFixed(2)}%`}
          </strong>
        </div>
      </header>
      <div
        className={`successionOptimalBranches${hasAlternatives ? ' hasAlternatives' : ''}${visibleBranches.length === 1 ? ' singleBranch' : ''}`}
      >
        {visibleBranches.length ? (
          visibleBranches.map((branch) => (
            <CompleteDesignBranchTree
              branch={branch}
              design={design}
              capturedUmas={capturedUmas}
              showCapturedMatches={showCapturedMatches}
              capturedMatchScore={capturedMatchScore}
              rankPositionAlternatives={rankPositionAlternatives}
              onSelectSlotUma={onSelectSlotUma}
              defaultAccountId={defaultAccountId}
              key={branch}
            />
          ))
        ) : (
          <div className="successionAllBranchesFixed">父系与母系均已固定</div>
        )}
      </div>
    </section>
  );
}

function PositionRequirementCard({
  branch,
  slot,
  uma,
  inheritanceAptitudes,
  requirements,
  sourceSelections,
  candidates,
  preferredFactors,
  availableSlots,
}: {
  branch: BranchKey;
  slot: LineageSlot;
  uma?: SuccessionUma;
  inheritanceAptitudes: FactorKey[];
  requirements: PositionFactorRequirement[];
  sourceSelections: { slot: LineageSlot; uma?: SuccessionUma }[];
  candidates: { uma: SuccessionUma; score: number }[];
  preferredFactors: FactorKey[];
  availableSlots: number;
}) {
  const impossible = requirements.filter((item) => item.stars === null);
  const needed = requirements.filter(
    (item) => item.stars !== null && item.stars > 0,
  );
  const sourcesLocked =
    sourceSelections.length > 0 &&
    sourceSelections.every((source) => source.uma);
  const sourceLabel = uma
    ? `${SLOT_SOURCE_LABELS[slot]}（${uma.name}）`
    : SLOT_SOURCE_LABELS[slot];
  const receivingLabel = uma
    ? `${SLOT_LABELS[slot]}（${uma.name}）`
    : SLOT_LABELS[slot];
  const minimumUsedSlots = needed.reduce(
    (total, item) => total + factorSlotsForStars(item.stars || 0),
    0,
  );
  const probabilitySlots = Math.max(0, availableSlots - minimumUsedSlots);
  const freeSlotFill =
    preferredFactors.length && probabilitySlots > 0 ? (
      <div className="successionRequirementFreeFill">
        <strong>剩余 {probabilitySlots} 槽</strong>
        <span>
          继续枚举为
          {preferredFactors.map((type) => APTITUDE_LABELS[type]).join(' / ')}
          红因子（全部 3★）
        </span>
      </div>
    ) : null;
  return (
    <article className={`successionPositionRequirement ${branch}`}>
      <header>
        <span className="successionRequirementSourceTitle">{sourceLabel}</span>
        <div className="successionRequirementPositionMeta">
          <strong>{SLOT_LABELS[slot]}</strong>
          {uma && (
            <div className="successionRequirementUma" title={uma.name}>
              <UmaPortrait uma={uma} />
            </div>
          )}
        </div>
      </header>

      {!uma ? (
        <div className="successionRequirementState muted">
          先选择{SLOT_LABELS[slot]}，系统再反推{sourceLabel}
          的最低红因子。
        </div>
      ) : !inheritanceAptitudes.length ? (
        <div className="successionRequirementState muted">
          未选择想要继承的适性。
        </div>
      ) : impossible.length ? (
        <div className="successionRequirementState impossible">
          <strong>无法满足最低适性要求</strong>
          <div className="successionImpossibleRequirements">
            {impossible.map((item) => {
              const maximum = Math.min(
                RANKS.length - 1,
                item.base + FACTOR_STEPS.length - 1,
              );
              return (
                <span key={item.type} title={APTITUDE_LABELS[item.type]}>
                  <strong>{APTITUDE_LABELS[item.type]}</strong>
                  <b>最高</b>
                  <i>
                    <RankIcon value={item.base} compact />
                    <em>›</em>
                    <RankIcon value={maximum} compact />
                  </i>
                </span>
              );
            })}
          </div>
        </div>
      ) : !needed.length ? (
        <>
          <div className="successionRequirementState ready">
            当前马娘已满足赛程与红因子产出要求，{sourceLabel}无需补适性。
          </div>
          {freeSlotFill}
        </>
      ) : (
        <>
          <div className="successionRequirementNeeds">
            <small>{receivingLabel}总共需要被提供</small>
            <div>
              {needed.map((item) => (
                <span key={item.type}>
                  <strong className="successionRequirementStarCount">
                    {factorSlotsForStars(item.stars || 0)} 槽 × 3★
                  </strong>
                  <FactorIcon type={item.type} compact />
                </span>
              ))}
            </div>
          </div>
          {sourceSelections.length > 0 && (
            <div className="successionRequirementSources">
              {sourceSelections.map((source) => (
                <div
                  className={source.uma ? 'selected' : 'empty'}
                  key={source.slot}
                >
                  <span>{SLOT_LABELS[source.slot]}</span>
                  {source.uma ? (
                    <>
                      <UmaPortrait uma={source.uma} />
                      <strong>{source.uma.name}</strong>
                      <small>
                        {needed.map((item) => (
                          <b
                            className={
                              source.uma?.aptitudes[item.type] === 7
                                ? 'ready'
                                : 'missing'
                            }
                            key={item.type}
                          >
                            <FactorIcon type={item.type} compact />
                            <RankIcon
                              value={source.uma?.aptitudes[item.type] || 0}
                              compact
                            />
                          </b>
                        ))}
                      </small>
                    </>
                  ) : (
                    <em>未固定</em>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="successionRequirementCandidates">
            <small>
              {sourceSelections.length
                ? '未固定位置可选候选'
                : `${sourceLabel}候选`}{' '}
              · 所需红因子适性原始 A
            </small>
            {sourcesLocked ? (
              <p>
                {sourceLabel}
                已全部固定；上方红色适性表示该马娘不能产出所需红因子。
              </p>
            ) : candidates.length ? (
              <div>
                {candidates.map((candidate) => (
                  <article key={candidate.uma.id}>
                    <UmaPortrait uma={candidate.uma} />
                    <span>
                      <strong>{candidate.uma.name}</strong>
                      <small>相性适配 +{candidate.score}</small>
                    </span>
                    <div>
                      {needed.map((item) => (
                        <b
                          key={item.type}
                          title={`${APTITUDE_LABELS[item.type]} A`}
                        >
                          <FactorIcon type={item.type} compact />
                          <RankIcon value={7} compact />
                        </b>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p>没有能够产出全部所需红因子的候选。</p>
            )}
          </div>
          {freeSlotFill}
        </>
      )}
    </article>
  );
}

function SuccessionPlanner({
  capturedUmas: allCapturedUmas,
  successionG1SaddleIds,
  successionFactorMeta,
  defaultAccountId,
  embedded = false,
}: {
  capturedUmas: CapturedTrainedUma[];
  successionG1SaddleIds: number[];
  successionFactorMeta: Record<number, SuccessionFactorMeta>;
  defaultAccountId?: string;
  embedded?: boolean;
}) {
  const [initialSettings] = useState(loadStoredSuccessionSettings);
  const [targetId, setTargetId] = useState(initialSettings.targetId);
  const [lineage, setLineage] = useState(initialSettings.lineage);
  const [trainedUmaSettings, setTrainedUmaSettings] =
    useState<TrainedUmaSettings>(initialSettings.trainedUmaSettings);
  const [routes, setRoutes] = useState<Record<BranchKey, string>>(
    initialSettings.routes,
  );
  const [routeMinimums, setRouteMinimums] = useState<RouteMinimums>(
    initialSettings.routeMinimums,
  );
  const [inheritanceAptitudes, setInheritanceAptitudes] = useState<FactorKey[]>(
    initialSettings.inheritanceAptitudes,
  );
  const [inheritanceTargets, setInheritanceTargets] =
    useState<InheritanceTargets>(initialSettings.inheritanceTargets);
  const [allowInRaceFactorJump, setAllowInRaceFactorJump] = useState(
    initialSettings.allowInRaceFactorJump,
  );
  const [inRaceFactorJumpMinimumRank, setInRaceFactorJumpMinimumRank] =
    useState(initialSettings.inRaceFactorJumpMinimumRank);
  const [excludedUmaIds, setExcludedUmaIds] = useState<number[]>(
    initialSettings.excludedUmaIds,
  );
  const [excludedCapturedSelectionIds, setExcludedCapturedSelectionIds] =
    useState<string[]>(initialSettings.excludedCapturedSelectionIds);
  const [slotRouteOverrides, setSlotRouteOverrides] =
    useState<SlotRouteOverrides>(initialSettings.slotRouteOverrides);
  const [capturedReuseMode, setCapturedReuseMode] = useState<CapturedReuseMode>(
    initialSettings.capturedReuseMode,
  );
  const [pendingCapturedParents, setPendingCapturedParents] =
    useState<PendingCapturedParents>(initialSettings.pendingCapturedParents);
  const [disableCapturedRental, setDisableCapturedRental] = useState(
    initialSettings.disableCapturedRental,
  );
  const [capturedBlueFactorMinimums, setCapturedBlueFactorMinimums] =
    useState<CapturedBlueFactorMinimums>(
      initialSettings.capturedBlueFactorMinimums,
    );
  const [fixedDressSlots, setFixedDressSlots] = useState<FixedDressSlots>(
    initialSettings.fixedDressSlots,
  );
  const [capturedFactorTargets, setCapturedFactorTargets] = useState<
    CapturedFactorTarget[]
  >(initialSettings.capturedFactorTargets);
  const [calculationSettingsOpen, setCalculationSettingsOpen] = useState(false);
  useAndroidBack(
    calculationSettingsOpen,
    () => setCalculationSettingsOpen(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  const [capturedSkillPickerOpen, setCapturedSkillPickerOpen] = useState(false);
  const [probabilityTargetRanks, setProbabilityTargetRanks] =
    useState<InheritanceTargets>({});
  const [
    configuredProbabilityTargetTypes,
    setConfiguredProbabilityTargetTypes,
  ] = useState<FactorKey[]>([]);
  const [calculationRequestId, setCalculationRequestId] = useState(0);
  const [calculationInputKey, setCalculationInputKey] = useState('');
  const [isCalculating, setIsCalculating] = useState(false);
  const [calculationProgress, setCalculationProgress] = useState(0);
  const [calculationStage, setCalculationStage] = useState(0);
  const [calculationPairProgress, setCalculationPairProgress] = useState<{
    current: number;
    total: number;
    label?: string;
  }>({ current: 0, total: 0 });
  const [calculationResultVisibleCount, setCalculationResultVisibleCount] =
    useState(CALCULATION_RESULT_LAZY_BATCH);
  const [completedCalculation, setCompletedCalculation] =
    useState<CompletedCalculation>();
  const [draggedLineageSlot, setDraggedLineageSlot] =
    useState<LineageSlot | null>(null);
  const [lineageDropSlot, setLineageDropSlot] = useState<LineageSlot | null>(
    null,
  );
  const calculationRunToken = useRef(0);
  const pendingCapturedRecalculationRef = useRef(false);
  const capturedReusePairFilterRef = useRef<
    | {
        inputKey: string;
        allowedPairKeys: Set<string>;
        truncated: boolean;
      }
    | undefined
  >(undefined);
  const preparedPendingBranchStrategiesRef = useRef<
    | {
        inputKey: string;
        strategies: Partial<Record<BranchKey, BranchFactorStrategy[]>>;
      }
    | undefined
  >(undefined);
  const excludedCapturedSelectionIdSet = useMemo(
    () => new Set(excludedCapturedSelectionIds),
    [excludedCapturedSelectionIds.join('|')],
  );
  const capturedUmas = useMemo(
    () =>
      allCapturedUmas.filter(
        (candidate) =>
          !excludedCapturedSelectionIdSet.has(candidate.selectionId),
      ),
    [allCapturedUmas, excludedCapturedSelectionIds.join('|')],
  );
  const calculationCapturedUmas = useMemo(
    () => capturedTraversalCandidates(capturedUmas, disableCapturedRental),
    [capturedUmas, disableCapturedRental],
  );
  const hasOwnCapturedUma = allCapturedUmas.some(
    (candidate) => candidate.source === 'own',
  );

  useEffect(() => {
    if (!calculationSettingsOpen) setCapturedSkillPickerOpen(false);
  }, [calculationSettingsOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SUCCESSION_STORAGE_KEY,
        JSON.stringify({
          targetId,
          lineage,
          routes,
          routeMinimums,
          inheritanceAptitudes,
          inheritanceTargets,
          inheritanceAptitudeDefaultsMigrated: true,
          routeMinimumDefaultsMigrated: true,
          allowInRaceFactorJump,
          inRaceFactorJumpMinimumRank,
          excludedUmaIds,
          excludedCapturedSelectionIds,
          slotRouteOverrides,
          trainedUmaSettings,
          capturedReuseMode,
          pendingCapturedParents,
          disableCapturedRental,
          capturedBlueFactorMinimums,
          capturedFactorTargets,
          fixedDressSlots,
        }),
      );
    } catch {
      // The planner still works when browser storage is unavailable.
    }
  }, [
    targetId,
    lineage,
    routes,
    routeMinimums,
    inheritanceAptitudes,
    inheritanceTargets,
    allowInRaceFactorJump,
    inRaceFactorJumpMinimumRank,
    excludedUmaIds,
    excludedCapturedSelectionIds,
    slotRouteOverrides,
    trainedUmaSettings,
    capturedReuseMode,
    pendingCapturedParents,
    disableCapturedRental,
    capturedBlueFactorMinimums,
    capturedFactorTargets,
    fixedDressSlots,
  ]);

  useEffect(() => {
    if (!capturedUmas.length) return;
    const capturedBySelectionId = new Map(
      capturedUmas.map((candidate) => [candidate.selectionId, candidate]),
    );
    setTrainedUmaSettings((current) => {
      let changed = false;
      const next = { ...current };
      (Object.keys(current) as LineageSlot[]).forEach((slot) => {
        const setting = current[slot];
        const candidate = setting?.selectionId
          ? capturedBySelectionId.get(setting.selectionId)
          : undefined;
        if (!setting || !candidate || candidate.umaId !== setting.self.umaId)
          return;
        const candidateMembers = [candidate, ...candidate.parents];
        const settingMembers = [setting.self, ...setting.parents];
        if (
          candidateMembers.some(
            (member, index) => member.umaId !== settingMembers[index].umaId,
          )
        ) {
          return;
        }
        const hydratedMembers = settingMembers.map((member, index) => ({
          ...member,
          cardId: candidateMembers[index].cardId,
          winSaddleIds: candidateMembers[index].winSaddleIds,
        })) as [
          TrainedLineageMember,
          TrainedLineageMember,
          TrainedLineageMember,
        ];
        if (
          hydratedMembers.every(
            (member, index) =>
              member.cardId === settingMembers[index].cardId &&
              JSON.stringify(member.winSaddleIds) ===
                JSON.stringify(settingMembers[index].winSaddleIds),
          )
        ) {
          return;
        }
        changed = true;
        next[slot] = {
          ...setting,
          self: hydratedMembers[0],
          parents: [hydratedMembers[1], hydratedMembers[2]],
        };
      });
      return changed ? next : current;
    });
  }, [capturedUmas]);

  const umaById = useMemo(
    () => new Map(data.umas.map((uma) => [uma.id, uma])),
    [],
  );
  const target = umaById.get(targetId);
  const activePendingCapturedParents = useMemo(() => {
    const active: PendingCapturedParents = {};
    if (capturedReuseMode === 'off') return active;
    const parentSlots: Record<BranchKey, LineageSlot> = {
      paternal: 'father',
      maternal: 'mother',
    };
    (['paternal', 'maternal'] as BranchKey[]).forEach((branch) => {
      const setting = pendingCapturedParents[branch];
      if (setting && lineage[parentSlots[branch]] === setting.umaId) {
        active[branch] = setting;
      }
    });
    return active;
  }, [
    capturedReuseMode,
    JSON.stringify(pendingCapturedParents),
    lineage.father,
    lineage.mother,
  ]);
  const hasActivePendingCapturedParent = Boolean(
    activePendingCapturedParents.paternal ||
      activePendingCapturedParents.maternal,
  );
  const capturedParentSettings = [
    trainedUmaSettings.father,
    trainedUmaSettings.mother,
  ].filter((setting): setting is TrainedUmaSetting => Boolean(setting?.source));
  const capturedOwnershipInvalid =
    capturedReuseMode === 'off' &&
    capturedParentSettings.length === 2 &&
    capturedParentSettings.every((setting) => setting.source === 'rental');
  const capturedReuseUnavailable =
    capturedReuseMode !== 'off' && calculationCapturedUmas.length < 2;
  const capturedFactorSources = useMemo(
    () =>
      calculationCapturedUmas.flatMap((candidate) =>
        [candidate, ...candidate.parents].flatMap((member) =>
          member.inheritanceFactors.map((factor) => ({
            factor,
            generation: 2 as const,
          })),
        ),
      ),
    [calculationCapturedUmas],
  );
  const capturedFactorTargetOptions = useMemo(() => {
    const options = new Map<string, CapturedFactorTargetOption>();
    Object.values(successionFactorMeta).forEach((meta) => {
      const skillTargets = meta.skillTargets?.length
        ? meta.skillTargets
        : meta.skillGroupIds.map((groupId) => ({
            groupId,
            name:
              successionSkillMeta[groupId]?.name ||
              (meta.factorType === 5
                ? UMDB.skillTipName(groupId, 1)
                : meta.name),
            iconId: successionSkillMeta[groupId]?.iconId || 0,
          }));
      skillTargets.forEach((skillTarget) => {
        const target: CapturedFactorTarget = {
          kind: 'skill',
          groupId: skillTarget.groupId,
        };
        const key = capturedFactorTargetKey(target);
        if (options.has(key)) return;
        const availableCount = capturedFactorSources.filter(({ factor }) => {
          const sourceMeta = successionFactorMeta[factor.id];
          if (!sourceMeta) return false;
          return sourceMeta.skillGroupIds.includes(target.groupId);
        }).length;
        options.set(key, {
          ...target,
          name:
            successionSkillMeta[skillTarget.groupId]?.name || skillTarget.name,
          iconId:
            successionSkillMeta[skillTarget.groupId]?.iconId ||
            skillTarget.iconId,
          availableCount,
        });
      });
    });
    return [...options.values()].sort(
      (left, right) =>
        Number(right.availableCount > 0) - Number(left.availableCount > 0) ||
        left.name.localeCompare(right.name, 'zh-CN'),
    );
  }, [capturedFactorSources, successionFactorMeta]);
  const toggleCapturedFactorTarget = (target: CapturedFactorTarget) => {
    const key = capturedFactorTargetKey(target);
    setCapturedFactorTargets((current) =>
      current.some((item) => capturedFactorTargetKey(item) === key)
        ? current.filter((item) => capturedFactorTargetKey(item) !== key)
        : [...current, target],
    );
  };
  const reorderCapturedFactorTarget = (
    sourceKey: string,
    targetKey: string,
  ) => {
    if (!sourceKey || !targetKey || sourceKey === targetKey) return;
    setCapturedFactorTargets((current) => {
      const next = [...current];
      const sourceIndex = next.findIndex(
        (target) => capturedFactorTargetKey(target) === sourceKey,
      );
      const targetIndex = next.findIndex(
        (target) => capturedFactorTargetKey(target) === targetKey,
      );
      if (sourceIndex < 0 || targetIndex < 0) return current;
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };
  const capturedSkillPickerSkills = useMemo(() => {
    const skillsByName = new Map(
      Object.values(UMDB.skills).map((skill) => [skill.name || '', skill]),
    );
    return capturedFactorTargetOptions.map((option) => {
      const skill = skillsByName.get(option.name);
      return {
        id: Number(skill?.id || option.groupId),
        name: option.name,
        rarity: 1,
        group_id: option.groupId,
        grade_value: Number(skill?.gradeValue || 0),
        need_skill_point: 0,
        disable_singlemode: 0,
        tags: (skill?.tagId || []).map(Number).filter(Number.isFinite),
        icon_id: option.iconId,
        skill_category: 0,
      } satisfies AutoResearchSkill;
    });
  }, [capturedFactorTargetOptions]);
  const selectedCapturedFactorTargetLabels = capturedFactorTargets.map(
    (target) =>
      capturedFactorTargetOptions.find(
        (option) =>
          capturedFactorTargetKey(option) === capturedFactorTargetKey(target),
      )?.name || `${target.kind}:${target.groupId}`,
  );
  const effectiveCapturedFactorTargets =
    capturedReuseMode === 'off' ? [] : capturedFactorTargets;
  const capturedReuseInputKey =
    capturedReuseMode === 'off'
      ? ''
      : calculationCapturedUmas
          .map((candidate) =>
            [
              candidate.selectionId,
              candidate.umaId,
              candidate.factor.type,
              candidate.factor.stars,
              candidate.blueFactor?.type || '',
              candidate.blueFactor?.stars || 0,
              ...candidate.inheritanceFactors.map((factor) => factor.id),
              ...candidate.parents.flatMap((parent) => [
                parent.umaId,
                parent.factor.type,
                parent.factor.stars,
                parent.blueFactor?.type || '',
                parent.blueFactor?.stars || 0,
                ...parent.inheritanceFactors.map((factor) => factor.id),
              ]),
              candidate.winSaddleIds.join(','),
            ].join(':'),
          )
          .sort()
          .join('|');
  const excludedUmaIdSet = useMemo(
    () => new Set(excludedUmaIds),
    [excludedUmaIds.join('|')],
  );
  const currentCalculationInputKey = JSON.stringify({
    targetId,
    lineage,
    routes,
    routeMinimums,
    inheritanceAptitudes,
    inheritanceTargets,
    allowInRaceFactorJump,
    inRaceFactorJumpMinimumRank,
    probabilityTargetRanks,
    excludedUmaIds,
    excludedCapturedSelectionIds,
    slotRouteOverrides,
    trainedUmaSettings,
    capturedReuseMode,
    pendingCapturedParents: activePendingCapturedParents,
    disableCapturedRental,
    capturedBlueFactorMinimums,
    capturedFactorTargets: effectiveCapturedFactorTargets,
    fixedDressSlots,
    capturedReuseInputKey,
    successionG1SaddleIds,
  });
  const calculationReady =
    calculationRequestId > 0 &&
    calculationInputKey === currentCalculationInputKey;
  const selectedLineageIds = Object.values(lineage).filter(Boolean);
  const excludedIdsForSlot = (slot: LineageSlot) =>
    lineageSlotExcludedUmaIds(targetId, lineage, slot);
  const selectedRoutes = {
    paternal: ROUTES.find((route) => route.id === routes.paternal) || ROUTES[0],
    maternal: ROUTES.find((route) => route.id === routes.maternal) || ROUTES[1],
  };
  const branchForSlot = (slot: LineageSlot): BranchKey =>
    slot === 'father' || slot.startsWith('paternal') ? 'paternal' : 'maternal';
  const routeSettingForSlot = (slot: LineageSlot, umaId = lineage[slot]) => {
    const branch = branchForSlot(slot);
    const fixedSlot = umaId
      ? BRANCH_SLOTS[branch].find(
          (candidateSlot) => lineage[candidateSlot] === umaId,
        )
      : undefined;
    const overrideSlot =
      fixedSlot && slotRouteOverrides[fixedSlot] ? fixedSlot : undefined;
    const override = overrideSlot
      ? slotRouteOverrides[overrideSlot]
      : undefined;
    const minimums = override?.minimums || routeMinimums[branch];
    const fixedUma = fixedSlot ? umaById.get(umaId) : undefined;
    return {
      route:
        ROUTES.find((route) => route.id === override?.routeId) ||
        selectedRoutes[branch],
      minimums: fixedUma
        ? fitMinimumsForUma(
            minimums,
            fixedUma,
            ROUTES.find((route) => route.id === override?.routeId) ||
              selectedRoutes[branch],
          )
        : minimums,
    };
  };
  const commonG1Count = (first: Route, second: Route) => {
    if (first.id === 'none' || second.id === 'none') return 0;
    let inner = ROUTE_COMMON_G1_CACHE.get(first);
    const existing = inner?.get(second);
    if (existing !== undefined) return existing;
    const count =
      detailedCommonG1Count(
        first.winSaddleIds,
        second.winSaddleIds,
        first.winSaddleIds,
      ) ?? 0;
    if (!inner) {
      inner = new WeakMap();
      ROUTE_COMMON_G1_CACHE.set(first, inner);
    }
    inner.set(second, count);
    return count;
  };
  const trainedMemberForSlot = (
    slot: LineageSlot,
    expectedUmaId = lineage[slot],
  ): TrainedLineageMember | undefined => {
    const direct = trainedUmaSettings[slot]?.self;
    if (direct?.umaId === expectedUmaId) return direct;
    const inheritedMappings: Partial<
      Record<LineageSlot, { parent: LineageSlot; index: 0 | 1 }>
    > = {
      paternalA: { parent: 'father', index: 0 },
      paternalB: { parent: 'father', index: 1 },
      maternalA: { parent: 'mother', index: 0 },
      maternalB: { parent: 'mother', index: 1 },
    };
    const mapping = inheritedMappings[slot];
    const inherited = mapping
      ? trainedUmaSettings[mapping.parent]?.parents[mapping.index]
      : undefined;
    return inherited?.umaId === expectedUmaId ? inherited : undefined;
  };
  const resolvedCommonG1 = (
    firstMember: { winSaddleIds?: number[] } | undefined,
    firstRoute: Route,
    secondMember: { winSaddleIds?: number[] } | undefined,
    secondRoute: Route,
  ) => {
    const detailedCount = detailedCommonG1Count(
      firstMember?.winSaddleIds?.length
        ? firstMember.winSaddleIds
        : firstRoute.winSaddleIds,
      secondMember?.winSaddleIds?.length
        ? secondMember.winSaddleIds
        : secondRoute.winSaddleIds,
      successionG1SaddleIds,
    );
    return detailedCount === undefined
      ? {
          count: commonG1Count(firstRoute, secondRoute),
          source: 'route' as const,
        }
      : {
          count: detailedCount,
          source:
            firstMember?.winSaddleIds?.length ||
            secondMember?.winSaddleIds?.length
              ? ('detailed' as const)
              : ('route' as const),
        };
  };
  const targetInheritanceAllocations = target
    ? inheritanceAllocation(target, inheritanceAptitudes, inheritanceTargets)
    : [];
  const probabilityTargetTypes = inheritanceAptitudes;
  const guaranteedFactorDemand: FactorDemand = Object.fromEntries(
    targetInheritanceAllocations.map((item) => [item.type, item.stars]),
  );
  const probabilityRequiredRaises = useMemo(() => {
    const raises: Partial<Record<FactorKey, number>> = {};
    if (!target) return raises;
    const guaranteedRanks = new Map(
      inheritanceAllocation(
        target,
        inheritanceAptitudes,
        inheritanceTargets,
      ).map((item) => [item.type, item.target]),
    );
    probabilityTargetTypes.forEach((type) => {
      const guaranteedRank =
        guaranteedRanks.get(type) || target.aptitudes[type];
      const probabilityTarget = Math.max(
        guaranteedRank,
        probabilityTargetRanks[type] || guaranteedRank,
      );
      raises[type] = Math.max(0, probabilityTarget - guaranteedRank);
    });
    return raises;
  }, [
    targetId,
    inheritanceAptitudes.join('|'),
    probabilityTargetTypes.join('|'),
    JSON.stringify(inheritanceTargets),
    JSON.stringify(probabilityTargetRanks),
  ]);
  const rawTargetFactorPlanEnumerator = useMemo(
    () =>
      calculationReady
        ? createTargetFactorPlanEnumerator(
            inheritanceAptitudes,
            target
              ? Object.fromEntries(
                  inheritanceAllocation(
                    target,
                    inheritanceAptitudes,
                    inheritanceTargets,
                  ).map((item) => [item.type, item.stars]),
                )
              : {},
          )
        : EMPTY_TARGET_FACTOR_PLAN_ENUMERATOR,
    [
      calculationReady,
      targetId,
      inheritanceAptitudes.join('|'),
      JSON.stringify(inheritanceTargets),
    ],
  );
  useEffect(() => {
    if (!target) {
      setProbabilityTargetRanks({});
      setConfiguredProbabilityTargetTypes([]);
      return;
    }
    const guaranteedRanks = new Map(
      inheritanceAllocation(
        target,
        inheritanceAptitudes,
        inheritanceTargets,
      ).map((item) => [item.type, item.target]),
    );
    setProbabilityTargetRanks((current) =>
      Object.fromEntries(
        inheritanceAptitudes.map((type) => {
          const guaranteed =
            guaranteedRanks.get(type) || target.aptitudes[type];
          const defaultTarget = guaranteed >= 7 ? 8 : 7;
          const selectedTarget = configuredProbabilityTargetTypes.includes(type)
            ? current[type] || defaultTarget
            : defaultTarget;
          return [type, Math.min(8, Math.max(guaranteed, selectedTarget))];
        }),
      ),
    );
  }, [
    targetId,
    inheritanceAptitudes.join('|'),
    JSON.stringify(inheritanceTargets),
  ]);

  const relationScore = cachedRelationScore;

  const parentPairScore = (
    firstId: number,
    firstSlot: LineageSlot,
    secondId: number,
    secondSlot: LineageSlot,
    firstMember?: { winSaddleIds?: number[] },
    secondMember?: { winSaddleIds?: number[] },
  ) => {
    const base = relationScore(firstId, secondId);
    if (!firstId || !secondId || firstId === secondId) {
      return {
        base,
        g1Count: 0,
        g1Source: 'route' as const,
        total: base,
      };
    }
    const resolvedFirstMember = firstMember?.winSaddleIds?.length
      ? firstMember
      : trainedMemberForSlot(firstSlot, firstId);
    const resolvedSecondMember = secondMember?.winSaddleIds?.length
      ? secondMember
      : trainedMemberForSlot(secondSlot, secondId);
    const firstRoute = routeSettingForSlot(firstSlot, firstId).route;
    const secondRoute = routeSettingForSlot(secondSlot, secondId).route;
    const g1 = firstSlot === 'mother'
      ? resolvedCommonG1(resolvedSecondMember, secondRoute, resolvedFirstMember, firstRoute)
      : resolvedCommonG1(resolvedFirstMember, firstRoute, resolvedSecondMember, secondRoute);
    return {
      base,
      g1Count: g1.count,
      g1Source: g1.source,
      total: parentPairCompatibilityTotal(base, g1.count),
    };
  };

  const positionScore = (
    slot: LineageSlot,
    branch: BranchKey,
    parentId?: number,
  ): PositionCompatibilityScore => {
    const umaId = lineage[slot];
    const base =
      !target || !umaId
        ? 0
        : parentId
          ? relationScore(targetId, parentId, umaId)
          : relationScore(targetId, umaId);
    const isParentSlot = slot === 'father' || slot === 'mother';
    const slotRoute = routeSettingForSlot(slot).route;
    const parentSlot = branch === 'paternal' ? 'father' : 'mother';
    const parentRoute = routeSettingForSlot(parentSlot).route;
    const g1 = !umaId
      ? { count: 0, source: 'route' as const }
      : isParentSlot
        ? { count: 0, source: 'route' as const }
        : resolvedCommonG1(
            trainedMemberForSlot(parentSlot, lineage[parentSlot]),
            parentRoute,
            trainedMemberForSlot(slot, umaId),
            slotRoute,
          );
    const relationNames = [
      target?.name,
      parentId ? umaById.get(parentId)?.name : undefined,
      umaById.get(umaId)?.name,
    ].filter((name): name is string => Boolean(name));
    return {
      base,
      g1Count: g1.count,
      g1Source: g1.source,
      relationNames,
      total: umaId ? base + g1.count * G1_COMPATIBILITY_POINTS : 0,
    };
  };

  const parentPair = parentPairScore(
    lineage.father,
    'father',
    lineage.mother,
    'mother',
  );
  const parentPairBase = parentPair.base;
  const parentPairCompatibility = parentPair.total;

  const paternalACompatibility = positionScore(
    'paternalA',
    'paternal',
    lineage.father,
  );
  const paternalBCompatibility = positionScore(
    'paternalB',
    'paternal',
    lineage.father,
  );
  const fatherOwnCompatibility = positionScore('father', 'paternal');
  const fatherCompatibility: PositionCompatibilityScore = {
    ...fatherOwnCompatibility,
    ownTotal: fatherOwnCompatibility.base,
    inheritedTotal: paternalACompatibility.total + paternalBCompatibility.total,
    coParentLabel: SLOT_LABELS.mother,
    coParentName: umaById.get(lineage.mother)?.name,
    coParentBase: parentPairBase,
    coParentG1Count: parentPair.g1Count,
    coParentG1Source: parentPair.g1Source,
    coParentTotal: parentPairCompatibility,
    ancestorDetails: [
      {
        label: SLOT_LABELS.paternalA,
        umaName: umaById.get(lineage.paternalA)?.name,
        ...paternalACompatibility,
      },
      {
        label: SLOT_LABELS.paternalB,
        umaName: umaById.get(lineage.paternalB)?.name,
        ...paternalBCompatibility,
      },
    ],
    total:
      fatherOwnCompatibility.base +
      parentPairCompatibility +
      paternalACompatibility.total +
      paternalBCompatibility.total,
  };

  const maternalACompatibility = positionScore(
    'maternalA',
    'maternal',
    lineage.mother,
  );
  const maternalBCompatibility = positionScore(
    'maternalB',
    'maternal',
    lineage.mother,
  );
  const motherOwnCompatibility = positionScore('mother', 'maternal');
  const motherCompatibility: PositionCompatibilityScore = {
    ...motherOwnCompatibility,
    ownTotal: motherOwnCompatibility.base,
    inheritedTotal: maternalACompatibility.total + maternalBCompatibility.total,
    coParentLabel: SLOT_LABELS.father,
    coParentName: umaById.get(lineage.father)?.name,
    coParentBase: parentPairBase,
    coParentG1Count: parentPair.g1Count,
    coParentG1Source: parentPair.g1Source,
    coParentTotal: parentPairCompatibility,
    ancestorDetails: [
      {
        label: SLOT_LABELS.maternalA,
        umaName: umaById.get(lineage.maternalA)?.name,
        ...maternalACompatibility,
      },
      {
        label: SLOT_LABELS.maternalB,
        umaName: umaById.get(lineage.maternalB)?.name,
        ...maternalBCompatibility,
      },
    ],
    total:
      motherOwnCompatibility.base +
      parentPairCompatibility +
      maternalACompatibility.total +
      maternalBCompatibility.total,
  };

  const positionCompatibility: Record<LineageSlot, PositionCompatibilityScore> =
    {
      father: fatherCompatibility,
      paternalA: paternalACompatibility,
      paternalB: paternalBCompatibility,
      mother: motherCompatibility,
      maternalA: maternalACompatibility,
      maternalB: maternalBCompatibility,
    };
  const branchConfigs: Record<
    BranchKey,
    { parent: LineageSlot; grandparents: [LineageSlot, LineageSlot] }
  > = {
    paternal: {
      parent: 'father',
      grandparents: ['paternalA', 'paternalB'],
    },
    maternal: {
      parent: 'mother',
      grandparents: ['maternalA', 'maternalB'],
    },
  };
  const lineageFullyUnfixed = TARGET_FACTOR_SLOTS.every(
    (slot) => !lineage[slot],
  );
  const branchSettingsEquivalent =
    routes.paternal === routes.maternal &&
    ALL_APTITUDES.every(
      (type) => routeMinimums.paternal[type] === routeMinimums.maternal[type],
    );
  const branchesInterchangeable =
    lineageFullyUnfixed &&
    branchSettingsEquivalent &&
    !Object.keys(trainedUmaSettings).length;
  const factorProductionMinimumRank = allowInRaceFactorJump
    ? inRaceFactorJumpMinimumRank
    : 7;
  const factorPlanBranchKey = (plan: TargetFactorPlan, branch: BranchKey) => {
    const { parent, grandparents } = branchConfigs[branch];
    const grandparentKeys = grandparents
      .map((slot) => factorAssignmentKey(plan.assignments[slot]))
      .sort();
    return [
      factorAssignmentKey(plan.assignments[parent]),
      ...grandparentKeys,
    ].join('|');
  };

  const createPendingCapturedBranchSearch = (
    branch: BranchKey,
    setting: PendingCapturedParentSetting,
  ) => {
    const { parent, grandparents } = branchConfigs[branch];
    const plannedParent = umaById.get(setting.umaId);
    if (!plannedParent || plannedParent.id === targetId) return undefined;
    const factorRequirementForCandidate = (
      slot: LineageSlot,
      candidate: SuccessionUma,
      producedType?: FactorKey,
    ) => {
      const routeSetting = routeSettingForSlot(slot, candidate.id);
      return factorDemandForUma(
        candidate,
        routeSetting.route,
        routeSetting.minimums,
        producedType,
        factorProductionMinimumRank,
      );
    };
    const pendingFactorTypes = setting.factor
      ? [setting.factor.type]
      : inheritanceAptitudes.length
        ? inheritanceAptitudes
        : ALL_APTITUDES;
    const pendingFactorOptions = [...new Set(pendingFactorTypes)]
      .map((type) => ({
        factor: setting.factor || ({ type, stars: 3 } as const),
        requirement: factorRequirementForCandidate(parent, plannedParent, type),
      }))
      .filter(({ requirement }) => !requirement.impossible.length);
    if (!pendingFactorOptions.length) return undefined;

    const slotAcceptsCapturedMember = (
      slot: LineageSlot,
      member: CapturedLineageMember,
    ) => {
      const fixedUmaId = lineage[slot];
      const trainedMember = trainedUmaSettings[slot]?.self;
      const fixedDressCardId = trainedMember?.cardId || fixedDressSlots[slot];
      return capturedMemberMatchesSlotConstraint(member, {
        targetId,
        fixedUmaId,
        trainedUmaId: trainedMember?.umaId,
        fixedDressCardId,
        excluded: excludedUmaIdSet.has(member.umaId),
        allowTarget: true,
      });
    };
    const capturedPosition = (
      member: CapturedLineageMember,
      code: string,
      root?: CapturedTrainedUma,
      fixed = false,
    ): CompleteDesignPosition => ({
      code,
      generation: 2,
      uma: umaById.get(member.umaId),
      cardId: member.cardId,
      rarity: member.rarity,
      raceClothId: member.raceClothId,
      factor: { type: member.factor.type, stars: member.factor.stars },
      fixed,
      requiresUma: true,
      winSaddleIds: member.winSaddleIds,
      capturedInheritanceFactors: member.inheritanceFactors,
      capturedFactorSummary: {
        blueFactor: member.blueFactor,
        aptitudeFactor: member.factor,
        uniqueFactorStars: member.uniqueFactorStars,
        scenarioFactors: capturedScenarioFactors(member.inheritanceFactors),
        selectedSkillFactors: effectiveCapturedFactorTargets.map((target) => ({
          groupId: target.groupId,
          name:
            capturedFactorTargetOptions.find(
              (option) =>
                capturedFactorTargetKey(option) ===
                capturedFactorTargetKey(target),
            )?.name || `技能 ${target.groupId}`,
          count: capturedSelectedSkillFactorCount(
            member.inheritanceFactors,
            [target],
            successionFactorMeta,
          ),
        })),
        whiteFactorCount: member.whiteFactorCount,
      },
      ...(root
        ? {
            capturedSelectionId: root.selectionId,
            capturedSource: root.source,
            capturedOwnerName: root.ownerName,
            capturedViewerId: root.viewerId,
          }
        : {}),
    });
    const grandparentSettings = grandparents.map((slot) =>
      routeSettingForSlot(slot),
    );
    const grandparentSlotsEquivalent =
      lineage[grandparents[0]] === lineage[grandparents[1]] &&
      trainedUmaSettings[grandparents[0]]?.self.umaId ===
        trainedUmaSettings[grandparents[1]]?.self.umaId &&
      fixedDressSlots[grandparents[0]] === fixedDressSlots[grandparents[1]] &&
      grandparentSettings[0].route.id === grandparentSettings[1].route.id &&
      ALL_APTITUDES.every(
        (type) =>
          grandparentSettings[0].minimums[type] ===
          grandparentSettings[1].minimums[type],
      );
    const candidates = calculationCapturedUmas
      .filter((candidate) => candidate.umaId !== plannedParent.id)
      .filter((candidate) =>
        grandparents.some((slot) => slotAcceptsCapturedMember(slot, candidate)),
      )
      .sort((left, right) => left.selectionId.localeCompare(right.selectionId));
    const seenStrategies = new Set<string>();
    const parentRoute = routeSettingForSlot(parent, plannedParent.id).route;
    const parentMember = trainedMemberForSlot(parent, plannedParent.id);
    const parentBaseCompatibility = relationScore(targetId, plannedParent.id);
    const evaluatePair = (firstIndex: number, secondIndex: number) => {
      const scored: ScoredPendingBranchCandidate[] = [];
      const first = candidates[firstIndex];
      const second = candidates[secondIndex];
      if (
        !first ||
        !second ||
        !pendingCapturedParentPairValid(first, second, plannedParent.id)
      ) {
        return scored;
      }
      const orientations = pendingCapturedParentPairOrientations(
        first,
        second,
        grandparentSlotsEquivalent,
      );
      orientations.forEach(([left, right]) => {
        if (
          !slotAcceptsCapturedMember(grandparents[0], left) ||
          !slotAcceptsCapturedMember(grandparents[1], right)
        ) {
          return;
        }
        pendingFactorOptions.forEach(({ factor, requirement }) => {
          // 待育成马娘的初始适性来自这两个已育成祖辈的红因子。
          // 之前这里只检查了 plannedParent 自身是否“理论上可提升”，
          // 却没有核对 A/B 实际携带的因子，导致适性根本无法提升到
          // 赛程或待产出红因子所需的等级时仍然会被选为候选。
          if (
            !pendingParentAptitudeDemandSatisfied(requirement.demand, [
              left.factor,
              right.factor,
            ])
          ) {
            return;
          }
          const strategyKey = `${factor.type}:${factor.stars}|${left.selectionId}|${right.selectionId}`;
          if (seenStrategies.has(strategyKey)) return;
          seenStrategies.add(strategyKey);
          const pair = [left, right] as const;
          const grandparentCompatibilities = pair.map((candidate, index) => {
            const slot = grandparents[index];
            const route = routeSettingForSlot(slot, candidate.umaId).route;
            const base = relationScore(
              targetId,
              plannedParent.id,
              candidate.umaId,
            );
            const g1 = resolvedCommonG1(
              parentMember,
              parentRoute,
              candidate.winSaddleIds.length ? candidate : undefined,
              route,
            );
            return base + g1.count * G1_COMPATIBILITY_POINTS;
          });
          const parentLocalCompatibility =
            parentBaseCompatibility +
            grandparentCompatibilities.reduce(
              (total, value) => total + value,
              0,
            );
          const probabilityFactors = [
            {
              type: factor.type,
              stars: factor.stars,
              compatibility: parentLocalCompatibility,
            },
            ...pair.map((candidate, index) => ({
              type: candidate.factor.type,
              stars: candidate.factor.stars,
              compatibility: grandparentCompatibilities[index],
            })),
          ].filter((item) => probabilityTargetTypes.includes(item.type));
          const probability = probabilityOfReachingTargets(
            probabilityFactors,
            probabilityTargetTypes,
            probabilityRequiredRaises,
          );
          const skillProbabilities = effectiveCapturedFactorTargets.map(
            (factorTarget) =>
              capturedFactorTargetProbability(
                pair.flatMap((candidate, index) =>
                  candidate.inheritanceFactors.map((capturedFactor) => ({
                    factor: capturedFactor,
                    generation: 2 as const,
                    compatibility: grandparentCompatibilities[index],
                  })),
                ),
                factorTarget,
                successionFactorMeta,
              ),
          );
          const blueFactorTotals = capturedBlueFactorTotals([...pair]);
          scored.push({
            value: { factor, left, right, blueFactorTotals },
            priority: {
              combinedProbability: combinedSkillTargetProbability(
                probability,
                skillProbabilities,
              ),
              skillProbabilities,
              blueMinimumProgress: BLUE_FACTOR_KEYS.reduce(
                (total, type) =>
                  total +
                  Math.min(
                    capturedBlueFactorMinimums[type],
                    blueFactorTotals[type],
                  ),
                0,
              ),
              compatibility:
                parentLocalCompatibility +
                grandparentCompatibilities.reduce(
                  (total, value) => total + value,
                  0,
                ),
              orderKey: strategyKey,
            },
          });
        });
      });
      return scored;
    };
    const buildStrategies = (
      best?: ScoredPendingBranchCandidate,
    ): BranchFactorStrategy[] => {
      if (!best) return [];
      return [
        {
          positions: [
            {
              code: SLOT_CODES[parent],
              generation: 1,
              uma: plannedParent,
              cardId:
                trainedMemberForSlot(parent, plannedParent.id)?.cardId ||
                fixedDressSlots[parent],
              rarity: trainedMemberForSlot(parent, plannedParent.id)?.rarity,
              raceClothId: trainedMemberForSlot(parent, plannedParent.id)
                ?.raceClothId,
              factor: { ...best.value.factor },
              fixed: true,
              requiresUma: true,
              pendingTraining: true,
            },
            capturedPosition(
              best.value.left,
              SLOT_CODES[grandparents[0]],
              best.value.left,
              Boolean(lineage[grandparents[0]]),
            ),
            capturedPosition(
              best.value.right,
              SLOT_CODES[grandparents[1]],
              best.value.right,
              Boolean(lineage[grandparents[1]]),
            ),
          ],
          cumulativeRequirements: [],
          greatFactorRequirements: {
            parent: {},
            grandparents: [{}, {}],
          },
          capturedSelectionIds: [
            best.value.left.selectionId,
            best.value.right.selectionId,
          ],
          capturedSources: [best.value.left.source, best.value.right.source],
          capturedBlueFactorTotals: best.value.blueFactorTotals,
        },
      ];
    };
    return {
      candidateCount: candidates.length,
      totalPairs: (candidates.length * (candidates.length - 1)) / 2,
      evaluatePair,
      buildStrategies,
    };
  };

  const buildBranchStrategies = (
    factorPlan: TargetFactorPlan,
    branch: BranchKey,
  ): BranchFactorStrategy[] => {
    const { parent, grandparents } = branchConfigs[branch];
    const slots: [LineageSlot, LineageSlot, LineageSlot] = [
      parent,
      ...grandparents,
    ];
    const trainedParent = trainedUmaSettings[parent];
    if (trainedParent && capturedReuseMode === 'off') {
      const trainedMembers = [trainedParent.self, ...trainedParent.parents];
      const trainedUmas = trainedMembers.map((member) =>
        umaById.get(member.umaId),
      );
      if (trainedUmas.some((uma) => !uma)) return [];
      return [
        {
          positions: slots.map((slot, index) => ({
            code: SLOT_CODES[slot],
            generation: index === 0 ? 1 : 2,
            uma: trainedUmas[index]!,
            cardId: trainedMembers[index].cardId,
            rarity: trainedMembers[index].rarity,
            raceClothId: trainedMembers[index].raceClothId,
            factor: trainedMembers[index].factor,
            trainedFill:
              index === 0
                ? {
                    source: trainedParent.source,
                    selectionId: trainedParent.selectionId,
                    ownerName: trainedParent.ownerName,
                    selfFactor: trainedParent.self.factor,
                    parents: [
                      {
                        code: SLOT_CODES[grandparents[0]],
                        name: trainedUmas[1]!.name,
                        factor: trainedParent.parents[0].factor,
                      },
                      {
                        code: SLOT_CODES[grandparents[1]],
                        name: trainedUmas[2]!.name,
                        factor: trainedParent.parents[1].factor,
                      },
                    ],
                  }
                : {
                    source: trainedParent.source,
                    ownerName: trainedParent.ownerName,
                    selfFactor: trainedMembers[index].factor,
                  },
            fixed: true,
            requiresUma: true,
          })),
          cumulativeRequirements: [],
          greatFactorRequirements: {
            parent: {},
            grandparents: [{}, {}],
          },
          capturedSelectionIds: trainedParent.selectionId
            ? [trainedParent.selectionId]
            : [],
          capturedSources: trainedParent.source ? [trainedParent.source] : [],
        },
      ];
    }
    const effectiveAssignmentForSlot = (
      slot: LineageSlot,
    ): FactorAssignment => {
      const pendingFactor =
        slot === parent
          ? activePendingCapturedParents[branch]?.factor
          : undefined;
      const trainedFactor =
        capturedReuseMode === 'off'
          ? trainedUmaSettings[slot]?.self.factor
          : undefined;
      return pendingFactor
        ? { ...pendingFactor }
        : trainedFactor
          ? { ...trainedFactor }
          : factorPlan.assignments[slot];
    };
    const factorRequirementForCandidate = (
      slot: LineageSlot,
      candidate: SuccessionUma,
      producedType?: FactorKey,
    ) => {
      const trainedSelf = trainedUmaSettings[slot]?.self;
      if (capturedReuseMode === 'off' && trainedSelf?.umaId === candidate.id) {
        return { demand: {}, impossible: [] as FactorKey[] };
      }
      const setting = routeSettingForSlot(slot, candidate.id);
      return factorDemandForUma(
        candidate,
        setting.route,
        setting.minimums,
        producedType,
        factorProductionMinimumRank,
      );
    };
    const inRaceFactorJumpForCandidate = (
      slot: LineageSlot,
      candidate: SuccessionUma,
      assignment: FactorAssignment,
    ): CompleteDesignPosition['inRaceFactorJump'] => {
      if (
        (capturedReuseMode === 'off' && trainedUmaSettings[slot]) ||
        !allowInRaceFactorJump ||
        assignment.unconstrained ||
        candidate.aptitudes[assignment.type] >= 7
      ) {
        return undefined;
      }
      const setting = routeSettingForSlot(slot, candidate.id);
      const fromRank = Math.max(
        setting.route.aptitudes.includes(assignment.type)
          ? setting.minimums[assignment.type]
          : 0,
        factorProductionMinimumRank,
      );
      const requiredStars = minimumStarsForRank(
        candidate.aptitudes[assignment.type],
        fromRank,
      );
      if (fromRank >= 7 || !requiredStars) return undefined;
      return {
        type: assignment.type,
        fromRank,
        toRank: 7,
      };
    };

    const slotAcceptsCapturedMember = (
      slot: LineageSlot,
      member: CapturedLineageMember,
    ) => {
      const fixedUmaId = lineage[slot];
      const trainedMember = trainedUmaSettings[slot]?.self;
      const fixedDressCardId = trainedMember?.cardId || fixedDressSlots[slot];
      return capturedMemberMatchesSlotConstraint(member, {
        targetId,
        fixedUmaId,
        trainedUmaId: trainedMember?.umaId,
        fixedDressCardId,
        excluded: excludedUmaIdSet.has(member.umaId),
        allowTarget: slot !== parent,
      });
    };
    const capturedPosition = (
      member: CapturedLineageMember,
      code: string,
      generation: 1 | 2,
      root?: CapturedTrainedUma,
      fixed = false,
    ): CompleteDesignPosition => ({
      code,
      generation,
      uma: umaById.get(member.umaId),
      cardId: member.cardId,
      rarity: member.rarity,
      raceClothId: member.raceClothId,
      factor: { type: member.factor.type, stars: member.factor.stars },
      fixed,
      requiresUma: true,
      winSaddleIds: member.winSaddleIds,
      capturedInheritanceFactors: member.inheritanceFactors,
      capturedFactorSummary: {
        blueFactor: member.blueFactor,
        aptitudeFactor: member.factor,
        uniqueFactorStars: member.uniqueFactorStars,
        scenarioFactors: capturedScenarioFactors(member.inheritanceFactors),
        selectedSkillFactors: effectiveCapturedFactorTargets.map((target) => ({
          groupId: target.groupId,
          name:
            capturedFactorTargetOptions.find(
              (option) =>
                capturedFactorTargetKey(option) ===
                capturedFactorTargetKey(target),
            )?.name || `技能 ${target.groupId}`,
          count: capturedSelectedSkillFactorCount(
            member.inheritanceFactors,
            [target],
            successionFactorMeta,
          ),
        })),
        whiteFactorCount: member.whiteFactorCount,
      },
      ...(root
        ? {
            capturedSelectionId: root.selectionId,
            capturedSource: root.source,
            capturedOwnerName: root.ownerName,
            capturedViewerId: root.viewerId,
          }
        : {}),
    });
    const capturedDirectStrategies = () => {
      const preparedPairFilter = capturedReusePairFilterRef.current;
      const allowedSelectionIds =
        preparedPairFilter?.inputKey === currentCalculationInputKey
          ? new Set(
              [...preparedPairFilter.allowedPairKeys].map((pairKey) => {
                const [paternalSelectionId, maternalSelectionId] =
                  pairKey.split('|');
                return branch === 'paternal'
                  ? paternalSelectionId
                  : maternalSelectionId;
              }),
            )
          : undefined;
      return calculationCapturedUmas
        .filter(
          (candidate) =>
            !allowedSelectionIds ||
            allowedSelectionIds.has(candidate.selectionId),
        )
        .filter((candidate) => {
          const members = [candidate, ...candidate.parents];
          if (new Set(members.map((member) => member.umaId)).size !== 3) {
            return false;
          }
          return slots.every((slot, index) =>
            slotAcceptsCapturedMember(slot, members[index]),
          );
        })
        .map((candidate): BranchFactorStrategy => {
          const members = [candidate, ...candidate.parents];
          return {
            positions: [
              capturedPosition(
                candidate,
                SLOT_CODES[parent],
                1,
                candidate,
                Boolean(lineage[parent]),
              ),
              capturedPosition(
                candidate.parents[0],
                SLOT_CODES[grandparents[0]],
                2,
                undefined,
                Boolean(lineage[grandparents[0]]),
              ),
              capturedPosition(
                candidate.parents[1],
                SLOT_CODES[grandparents[1]],
                2,
                undefined,
                Boolean(lineage[grandparents[1]]),
              ),
            ],
            cumulativeRequirements: [],
            greatFactorRequirements: {
              parent: {},
              grandparents: [{}, {}],
            },
            capturedSelectionIds: [candidate.selectionId],
            capturedSources: [candidate.source],
            capturedBlueFactorTotals: capturedBlueFactorTotals(members),
          };
        });
    };

    const capturedPendingParentStrategiesLegacy = (
      setting: PendingCapturedParentSetting,
    ) => {
      const plannedUma = umaById.get(setting.umaId);
      if (!plannedUma || plannedUma.id === targetId) return [];
      const plannedParent = plannedUma;
      const pendingFactorTypes = setting.factor
        ? [setting.factor.type]
        : inheritanceAptitudes.length
          ? inheritanceAptitudes
          : ALL_APTITUDES;
      const pendingFactorOptions = [...new Set(pendingFactorTypes)]
        .map((type) => ({
          factor: setting.factor || ({ type, stars: 3 } as const),
          requirement: factorRequirementForCandidate(parent, plannedUma, type),
        }))
        .filter(({ requirement }) => !requirement.impossible.length);
      if (!pendingFactorOptions.length) return [];

      const grandparentSettings = grandparents.map((slot) =>
        routeSettingForSlot(slot),
      );
      const grandparentSlotsEquivalent =
        lineage[grandparents[0]] === lineage[grandparents[1]] &&
        trainedUmaSettings[grandparents[0]]?.self.umaId ===
          trainedUmaSettings[grandparents[1]]?.self.umaId &&
        fixedDressSlots[grandparents[0]] === fixedDressSlots[grandparents[1]] &&
        grandparentSettings[0].route.id === grandparentSettings[1].route.id &&
        ALL_APTITUDES.every(
          (type) =>
            grandparentSettings[0].minimums[type] ===
            grandparentSettings[1].minimums[type],
        );
      const candidates = calculationCapturedUmas
        .filter((candidate) => candidate.umaId !== plannedParent.id)
        .filter((candidate) =>
          grandparents.some((slot) =>
            slotAcceptsCapturedMember(slot, candidate),
          ),
        )
        .sort((left, right) =>
          left.selectionId.localeCompare(right.selectionId),
        );
      const seenStrategies = new Set<string>();
      const parentRoute = routeSettingForSlot(parent, plannedParent.id).route;
      const parentMember = trainedMemberForSlot(parent, plannedParent.id);
      const parentBaseCompatibility = relationScore(targetId, plannedParent.id);
      type PendingCandidate = {
        factor: Pick<FactorAssignment, 'type' | 'stars'>;
        left: CapturedTrainedUma;
        right: CapturedTrainedUma;
        blueFactorTotals: CapturedBlueFactorMinimums;
      };
      function* pendingCandidates(): Generator<{
        value: PendingCandidate;
        priority: PendingBranchGreedyPriority;
      }> {
        for (
          let firstIndex = 0;
          firstIndex < candidates.length;
          firstIndex += 1
        ) {
          for (
            let secondIndex = firstIndex + 1;
            secondIndex < candidates.length;
            secondIndex += 1
          ) {
            const first = candidates[firstIndex];
            const second = candidates[secondIndex];
            if (
              !pendingCapturedParentPairValid(first, second, plannedParent.id)
            ) {
              continue;
            }
            const orientations = pendingCapturedParentPairOrientations(
              first,
              second,
              grandparentSlotsEquivalent,
            );
            for (const [left, right] of orientations) {
              if (
                !slotAcceptsCapturedMember(grandparents[0], left) ||
                !slotAcceptsCapturedMember(grandparents[1], right)
              ) {
                continue;
              }
              for (const { factor, requirement } of pendingFactorOptions) {
                if (
                  !pendingParentAptitudeDemandSatisfied(requirement.demand, [
                    left.factor,
                    right.factor,
                  ])
                ) {
                  continue;
                }
                const strategyKey = `${factor.type}:${factor.stars}|${left.selectionId}|${right.selectionId}`;
                if (seenStrategies.has(strategyKey)) continue;
                seenStrategies.add(strategyKey);
                const pair = [left, right] as const;
                const grandparentCompatibilities = pair.map(
                  (candidate, index) => {
                    const slot = grandparents[index];
                    const route = routeSettingForSlot(
                      slot,
                      candidate.umaId,
                    ).route;
                    const base = relationScore(
                      targetId,
                      plannedParent.id,
                      candidate.umaId,
                    );
                    const g1 = resolvedCommonG1(
                      parentMember,
                      parentRoute,
                      candidate.winSaddleIds.length ? candidate : undefined,
                      route,
                    );
                    return base + g1.count * G1_COMPATIBILITY_POINTS;
                  },
                );
                const parentLocalCompatibility =
                  parentBaseCompatibility +
                  grandparentCompatibilities.reduce(
                    (total, value) => total + value,
                    0,
                  );
                const probabilityFactors = [
                  {
                    type: factor.type,
                    stars: factor.stars,
                    compatibility: parentLocalCompatibility,
                  },
                  ...pair.map((candidate, index) => ({
                    type: candidate.factor.type,
                    stars: candidate.factor.stars,
                    compatibility: grandparentCompatibilities[index],
                  })),
                ].filter((item) => probabilityTargetTypes.includes(item.type));
                const probability = probabilityOfReachingTargets(
                  probabilityFactors,
                  probabilityTargetTypes,
                  probabilityRequiredRaises,
                );
                const skillProbabilities = effectiveCapturedFactorTargets.map(
                  (factorTarget) =>
                    capturedFactorTargetProbability(
                      pair.flatMap((candidate, index) =>
                        candidate.inheritanceFactors.map((capturedFactor) => ({
                          factor: capturedFactor,
                          generation: 2 as const,
                          compatibility: grandparentCompatibilities[index],
                        })),
                      ),
                      factorTarget,
                      successionFactorMeta,
                    ),
                );
                const blueFactorTotals = capturedBlueFactorTotals([...pair]);
                yield {
                  value: { factor, left, right, blueFactorTotals },
                  priority: {
                    combinedProbability: combinedSkillTargetProbability(
                      probability,
                      skillProbabilities,
                    ),
                    skillProbabilities,
                    blueMinimumProgress: BLUE_FACTOR_KEYS.reduce(
                      (total, type) =>
                        total +
                        Math.min(
                          capturedBlueFactorMinimums[type],
                          blueFactorTotals[type],
                        ),
                      0,
                    ),
                    compatibility:
                      parentLocalCompatibility +
                      grandparentCompatibilities.reduce(
                        (total, value) => total + value,
                        0,
                      ),
                    orderKey: strategyKey,
                  },
                };
              }
            }
          }
        }
      }
      const best = selectGreedyPendingBranchCandidate(pendingCandidates());
      if (!best) return [];
      const strategy: BranchFactorStrategy = {
        positions: [
          {
            code: SLOT_CODES[parent],
            generation: 1 as const,
            uma: plannedParent,
            cardId:
              trainedMemberForSlot(parent, plannedParent.id)?.cardId ||
              fixedDressSlots[parent],
            rarity: trainedMemberForSlot(parent, plannedParent.id)?.rarity,
            raceClothId: trainedMemberForSlot(parent, plannedParent.id)
              ?.raceClothId,
            factor: { ...best.factor },
            fixed: true,
            requiresUma: true,
            pendingTraining: true,
          },
          capturedPosition(
            best.left,
            SLOT_CODES[grandparents[0]],
            2,
            best.left,
            Boolean(lineage[grandparents[0]]),
          ),
          capturedPosition(
            best.right,
            SLOT_CODES[grandparents[1]],
            2,
            best.right,
            Boolean(lineage[grandparents[1]]),
          ),
        ],
        cumulativeRequirements: [],
        greatFactorRequirements: {
          parent: {},
          grandparents: [{}, {}],
        },
        capturedSelectionIds: [best.left.selectionId, best.right.selectionId],
        capturedSources: [best.left.source, best.right.source],
        capturedBlueFactorTotals: best.blueFactorTotals,
      };
      return [strategy];
    };

    const capturedPendingParentStrategies = (
      setting: PendingCapturedParentSetting,
    ) => {
      const prepared = preparedPendingBranchStrategiesRef.current;
      if (prepared?.inputKey === currentCalculationInputKey) {
        const strategies = prepared.strategies[branch];
        if (strategies) return strategies;
      }
      return capturedPendingParentStrategiesLegacy(setting);
    };

    if (capturedReuseMode !== 'off') {
      const pendingSetting = activePendingCapturedParents[branch];
      return pendingSetting
        ? capturedPendingParentStrategies(pendingSetting)
        : capturedDirectStrategies();
    }

    const buildCandidateList = (
      slot: LineageSlot,
      allowedFixedUmas?: SuccessionUma[],
    ) => {
      const trainedSelf = trainedUmaSettings[slot]?.self;
      if (trainedSelf) {
        const trainedUma = umaById.get(trainedSelf.umaId);
        return trainedUma ? [trainedUma] : [];
      }
      const assignment = effectiveAssignmentForSlot(slot);
      return data.umas
        .filter((candidate) => {
          if (slot === parent && candidate.id === targetId) return false;
          const fixedCandidate =
            lineage[slot] === candidate.id ||
            Boolean(allowedFixedUmas?.some((uma) => uma.id === candidate.id));
          if (excludedUmaIdSet.has(candidate.id) && !fixedCandidate) {
            return false;
          }
          if (
            allowedFixedUmas?.length === 2 &&
            !allowedFixedUmas.some((uma) => uma.id === candidate.id)
          ) {
            return false;
          }
          const requirement = factorRequirementForCandidate(
            slot,
            candidate,
            assignment.unconstrained ? undefined : assignment.type,
          );
          return (
            !requirement.impossible.length &&
            demandSlotCount(requirement.demand) <= MAX_INHERITANCE_SLOTS
          );
        })
        .map((candidate) => {
          const setting = routeSettingForSlot(slot, candidate.id);
          return {
            candidate,
            factorQuality: assignment.unconstrained
              ? 0
              : candidate.aptitudes[assignment.type],
            routeQuality: setting.route.aptitudes.reduce(
              (total, type) => total + candidate.aptitudes[type],
              0,
            ),
            compatibility: relationScore(targetId, candidate.id),
          };
        })
        .sort(
          (a, b) =>
            b.factorQuality - a.factorQuality ||
            b.routeQuality - a.routeQuality ||
            b.compatibility - a.compatibility ||
            a.candidate.name.localeCompare(b.candidate.name, 'zh-CN'),
        )
        .map(({ candidate }) => candidate);
    };

    const fixedParent = umaById.get(lineage[parent]);
    const fixedGrandparents = grandparents
      .map((slot) => umaById.get(lineage[slot]))
      .filter(
        (uma, index, values): uma is SuccessionUma =>
          Boolean(uma) &&
          values.findIndex((candidate) => candidate?.id === uma?.id) === index,
      );
    const fixedGrandparentIds = new Set(fixedGrandparents.map((uma) => uma.id));
    const candidateLists: [SuccessionUma[], SuccessionUma[], SuccessionUma[]] =
      [
        fixedParent ? [fixedParent] : buildCandidateList(parent),
        buildCandidateList(grandparents[0], fixedGrandparents),
        buildCandidateList(grandparents[1], fixedGrandparents),
      ];
    const pruneDominatedParents = (candidates: SuccessionUma[]) => {
      if (fixedParent) return candidates;
      const assignment = effectiveAssignmentForSlot(parent);
      const parentSetting = routeSettingForSlot(parent);
      const relevantTypes = [
        ...new Set([
          ...parentSetting.route.aptitudes,
          ...(assignment.unconstrained ? [] : [assignment.type]),
        ]),
      ];
      const targetRelationTypes = new Set(target?.relationTypes || []);
      const fixedCoParentId =
        branch === 'paternal' ? lineage.mother : lineage.father;
      const coParentSlot: LineageSlot =
        branch === 'paternal' ? 'mother' : 'father';
      const metrics = new Map(
        candidates.map((candidate) => {
          const relationTypes = new Set(candidate.relationTypes);
          return [
            candidate.id,
            {
              compatibility: relationScore(targetId, candidate.id),
              coParentCompatibility: fixedCoParentId
                ? parentPairScore(
                    candidate.id,
                    parent,
                    fixedCoParentId,
                    coParentSlot,
                  ).total
                : 0,
              demand: factorRequirementForCandidate(
                parent,
                candidate,
                assignment.unconstrained ? undefined : assignment.type,
              ).demand,
              relationTypes,
              sharedTargetRelationTypes: new Set(
                candidate.relationTypes.filter((type) =>
                  targetRelationTypes.has(type),
                ),
              ),
            },
          ] as const;
        }),
      );
      return candidates.filter((candidate) => {
        if (fixedGrandparentIds.has(candidate.id)) return false;
        const candidateMetrics = metrics.get(candidate.id)!;
        return !candidates.some((other) => {
          if (other.id === candidate.id || fixedGrandparentIds.has(other.id)) {
            return false;
          }
          const otherMetrics = metrics.get(other.id)!;
          const aptitudeNoWorse = relevantTypes.every(
            (type) => other.aptitudes[type] >= candidate.aptitudes[type],
          );
          const demandNoWorse = ALL_APTITUDES.every(
            (type) =>
              (otherMetrics.demand[type] || 0) <=
              (candidateMetrics.demand[type] || 0),
          );
          const targetRelationsCover = [
            ...candidateMetrics.sharedTargetRelationTypes,
          ].every((type) => otherMetrics.sharedTargetRelationTypes.has(type));
          const coParentRelationsNoWorse = fixedCoParentId
            ? otherMetrics.coParentCompatibility >=
              candidateMetrics.coParentCompatibility
            : [...candidateMetrics.relationTypes].every((type) =>
                otherMetrics.relationTypes.has(type),
              );
          const compatibilityNoWorse =
            otherMetrics.compatibility >= candidateMetrics.compatibility;
          const strictlyBetter =
            relevantTypes.some(
              (type) => other.aptitudes[type] > candidate.aptitudes[type],
            ) ||
            ALL_APTITUDES.some(
              (type) =>
                (otherMetrics.demand[type] || 0) <
                (candidateMetrics.demand[type] || 0),
            ) ||
            otherMetrics.compatibility > candidateMetrics.compatibility ||
            (fixedCoParentId
              ? otherMetrics.coParentCompatibility >
                candidateMetrics.coParentCompatibility
              : otherMetrics.relationTypes.size >
                candidateMetrics.relationTypes.size);
          return (
            aptitudeNoWorse &&
            demandNoWorse &&
            targetRelationsCover &&
            coParentRelationsNoWorse &&
            compatibilityNoWorse &&
            strictlyBetter
          );
        });
      });
    };
    candidateLists[0] = pruneDominatedParents(candidateLists[0]);
    const pruneDominatedGrandparents = (
      candidates: SuccessionUma[],
      slot: LineageSlot,
      parentUma: SuccessionUma,
    ) => {
      if (fixedGrandparents.length === 2) return candidates;
      const assignment = effectiveAssignmentForSlot(slot);
      const slotSetting = routeSettingForSlot(slot);
      const parentSetting = routeSettingForSlot(parent, parentUma.id);
      const relevantTypes = [
        ...new Set([
          ...slotSetting.route.aptitudes,
          ...(assignment.unconstrained ? parentSetting.route.aptitudes : []),
          ...(assignment.unconstrained ? [] : [assignment.type]),
        ]),
      ];
      const metrics = new Map(
        candidates.map((candidate) => [
          candidate.id,
          {
            compatibility: relationScore(targetId, parentUma.id, candidate.id),
            demand: factorRequirementForCandidate(
              slot,
              candidate,
              assignment.unconstrained ? undefined : assignment.type,
            ).demand,
          },
        ]),
      );
      return candidates.filter((candidate) => {
        if (fixedGrandparentIds.has(candidate.id)) {
          return true;
        }
        const candidateMetrics = metrics.get(candidate.id)!;
        return !candidates.some((other) => {
          if (other.id === candidate.id || fixedGrandparentIds.has(other.id)) {
            return false;
          }
          const otherMetrics = metrics.get(other.id)!;
          const aptitudeNoWorse = relevantTypes.every(
            (type) => other.aptitudes[type] >= candidate.aptitudes[type],
          );
          const demandNoWorse = ALL_APTITUDES.every(
            (type) =>
              (otherMetrics.demand[type] || 0) <=
              (candidateMetrics.demand[type] || 0),
          );
          const compatibilityNoWorse =
            otherMetrics.compatibility >= candidateMetrics.compatibility;
          const strictlyBetter =
            relevantTypes.some(
              (type) => other.aptitudes[type] > candidate.aptitudes[type],
            ) ||
            ALL_APTITUDES.some(
              (type) =>
                (otherMetrics.demand[type] || 0) <
                (candidateMetrics.demand[type] || 0),
            ) ||
            otherMetrics.compatibility > candidateMetrics.compatibility;
          return (
            aptitudeNoWorse &&
            demandNoWorse &&
            compatibilityNoWorse &&
            strictlyBetter
          );
        });
      });
    };
    const grandparentAssignmentsEquivalent =
      effectiveFactorRoleKey(effectiveAssignmentForSlot(grandparents[0])) ===
      effectiveFactorRoleKey(effectiveAssignmentForSlot(grandparents[1]));
    function* grandparentPairs(
      parentUma: SuccessionUma,
    ): Generator<[SuccessionUma, SuccessionUma]> {
      let firstCandidates = pruneDominatedGrandparents(
        candidateLists[1],
        grandparents[0],
        parentUma,
      );
      let secondCandidates = pruneDominatedGrandparents(
        candidateLists[2],
        grandparents[1],
        parentUma,
      );
      if (!fixedGrandparents.length && !grandparentAssignmentsEquivalent) {
        const sharedCandidates = [
          ...new Map(
            [...firstCandidates, ...secondCandidates].map((uma) => [
              uma.id,
              uma,
            ]),
          ).values(),
        ].sort((a, b) => a.id - b.id);
        firstCandidates = sharedCandidates;
        secondCandidates = sharedCandidates;
      }
      const firstGrandparentById = new Map(
        firstCandidates.map((uma) => [uma.id, uma]),
      );
      const secondGrandparentById = new Map(
        secondCandidates.map((uma) => [uma.id, uma]),
      );
      const hasTrainedGrandparent =
        capturedReuseMode === 'off' &&
        (Boolean(trainedUmaSettings[grandparents[0]]) ||
          Boolean(trainedUmaSettings[grandparents[1]]));
      if (hasTrainedGrandparent) {
        const leftLockedId =
          trainedUmaSettings[grandparents[0]]?.self.umaId ||
          lineage[grandparents[0]];
        const rightLockedId =
          trainedUmaSettings[grandparents[1]]?.self.umaId ||
          lineage[grandparents[1]];
        const leftPool = leftLockedId
          ? firstCandidates.filter((uma) => uma.id === leftLockedId)
          : firstCandidates;
        const rightPool = rightLockedId
          ? secondCandidates.filter((uma) => uma.id === rightLockedId)
          : secondCandidates;
        for (const firstUma of leftPool) {
          for (const secondUma of rightPool) {
            if (firstUma.id !== secondUma.id) yield [firstUma, secondUma];
          }
        }
        return;
      }
      if (fixedGrandparents.length === 1) {
        const fixedUma = fixedGrandparents[0];
        const fixedAsFirst = firstGrandparentById.get(fixedUma.id);
        if (fixedAsFirst) {
          for (const secondUma of secondCandidates) {
            if (secondUma.id !== fixedUma.id) yield [fixedAsFirst, secondUma];
          }
        }
        if (!grandparentAssignmentsEquivalent) {
          const fixedAsSecond = secondGrandparentById.get(fixedUma.id);
          if (fixedAsSecond) {
            for (const firstUma of firstCandidates) {
              if (firstUma.id !== fixedUma.id) yield [firstUma, fixedAsSecond];
            }
          }
        }
        return;
      }

      if (fixedGrandparents.length === 2) {
        const [firstFixed, secondFixed] = fixedGrandparents;
        const directPair = [
          firstGrandparentById.get(firstFixed.id),
          secondGrandparentById.get(secondFixed.id),
        ] as const;
        if (directPair[0] && directPair[1]) {
          yield [directPair[0], directPair[1]];
        }
        if (!grandparentAssignmentsEquivalent) {
          const swappedPair = [
            firstGrandparentById.get(secondFixed.id),
            secondGrandparentById.get(firstFixed.id),
          ] as const;
          if (swappedPair[0] && swappedPair[1]) {
            yield [swappedPair[0], swappedPair[1]];
          }
        }
        return;
      }

      for (
        let firstIndex = 0;
        firstIndex < firstCandidates.length;
        firstIndex += 1
      ) {
        for (
          let secondIndex = 0;
          secondIndex < secondCandidates.length;
          secondIndex += 1
        ) {
          const firstUma = firstCandidates[firstIndex];
          const secondUma = secondCandidates[secondIndex];
          // 空祖辈槽没有左右语义：马娘组合只按 ID 升序生成一次。
          // 不同因子角色在下方交换 assignment，而不是反向遍历马娘。
          if (firstUma.id >= secondUma.id) continue;
          yield [firstUma, secondUma];
        }
      }
    }

    const strategies: BranchFactorStrategy[] = [];
    const seenStrategies = new Set<string>();
    const candidateReqCache = new Map<
      string,
      ReturnType<typeof factorDemandForUma>
    >();
    const cachedFactorRequirementForCandidate = (
      slot: LineageSlot,
      uma: SuccessionUma,
      factor?: FactorKey,
    ) => {
      const key = `${slot}:${uma.id}:${factor || ''}`;
      const existing = candidateReqCache.get(key);
      if (existing) return existing;
      const computed = factorRequirementForCandidate(slot, uma, factor);
      candidateReqCache.set(key, computed);
      return computed;
    };
    const parentAssignment = effectiveAssignmentForSlot(parent);
    const baseGrandparentAssignments = grandparents.map((slot) =>
      effectiveAssignmentForSlot(slot),
    );
    const grandparentAssignmentOrders =
      !fixedGrandparents.length && !grandparentAssignmentsEquivalent
        ? [
            baseGrandparentAssignments,
            [baseGrandparentAssignments[1], baseGrandparentAssignments[0]],
          ]
        : [baseGrandparentAssignments];
    const trainedGreatSlots: Array<FactorAssignment | undefined> =
      grandparents.flatMap((slot) => {
        const trained =
          capturedReuseMode === 'off' ? trainedUmaSettings[slot] : undefined;
        return trained
          ? [
              {
                type: trained.parents[0].factor.type,
                stars: trained.parents[0].factor.stars,
              },
              {
                type: trained.parents[1].factor.type,
                stars: trained.parents[1].factor.stars,
              },
            ]
          : [undefined, undefined];
      });
    const buildGreatPairChoices = (
      gpDemand: FactorDemand,
      locked0: FactorAssignment | undefined,
      locked1: FactorAssignment | undefined,
      types: FactorKey[],
    ): Array<[FactorAssignment, FactorAssignment]> => {
      const fallback: FactorAssignment = {
        type: 'turf',
        stars: 3,
        free: true,
        unconstrained: true,
      };
      const pool: FactorAssignment[] = types.length
        ? types.map((type) => ({ type, stars: 3 as const }))
        : [fallback];
      const pairs: Array<[FactorAssignment, FactorAssignment]> = [];
      if (locked0 && locked1) {
        pairs.push([locked0, locked1]);
      } else if (locked0) {
        for (let i = 0; i < pool.length; i += 1) {
          pairs.push([locked0, pool[i]]);
        }
      } else if (locked1) {
        for (let i = 0; i < pool.length; i += 1) {
          pairs.push([pool[i], locked1]);
        }
      } else {
        for (let i = 0; i < pool.length; i += 1) {
          for (let j = i; j < pool.length; j += 1) {
            pairs.push([pool[i], pool[j]]);
          }
        }
      }
      return pairs.filter(
        (pair) => demandSlotCount(remainingFactorDemand(gpDemand, pair)) <= 4,
      );
    };

    for (const parentUma of candidateLists[0]) {
      const parentRequirement = cachedFactorRequirementForCandidate(
        parent,
        parentUma,
        parentAssignment.unconstrained ? undefined : parentAssignment.type,
      );
      if (
        parentRequirement.impossible.length ||
        demandSlotCount(parentRequirement.demand) > MAX_INHERITANCE_SLOTS
      ) {
        continue;
      }

      const usefulFreeTypes = ALL_APTITUDES.filter(
        (type) => (parentRequirement.demand[type] || 0) > 0,
      );
      for (const [firstGrandparent, secondGrandparent] of grandparentPairs(
        parentUma,
      )) {
        const directUmas = [parentUma, firstGrandparent, secondGrandparent];
        if (
          parentUma.id === firstGrandparent.id ||
          parentUma.id === secondGrandparent.id ||
          firstGrandparent.id === secondGrandparent.id
        ) {
          continue;
        }
        for (const grandparentAssignments of grandparentAssignmentOrders) {
          const grandparentFactorChoices = grandparentAssignments.map(
            (assignment) => {
              if (!assignment.unconstrained) return [assignment];
              return [
                ...usefulFreeTypes.map(
                  (type): FactorAssignment => ({ type, stars: 3 }),
                ),
                assignment,
              ];
            },
          );
          const candidateGrandparentAssignments: Array<{
            assignments: FactorAssignment[];
            requirements: ReturnType<typeof factorDemandForUma>[];
            remaining: FactorDemand;
            score: number;
          }> = [];
          grandparentFactorChoices[0].forEach((firstFactor) => {
            grandparentFactorChoices[1].forEach((secondFactor) => {
              const assignments = [firstFactor, secondFactor];
              const requirements = grandparents.map((_, index) => {
                return cachedFactorRequirementForCandidate(
                  grandparents[index],
                  directUmas[index + 1],
                  assignments[index].unconstrained
                    ? undefined
                    : assignments[index].type,
                );
              });
              if (
                requirements.some(
                  (item) =>
                    item.impossible.length ||
                    demandSlotCount(item.demand) > MAX_INHERITANCE_SLOTS,
                )
              ) {
                return;
              }
              const remaining = remainingFactorDemand(
                parentRequirement.demand,
                assignments,
              );
              const remainingSlots = demandSlotCount(remaining);
              if (remainingSlots > 4) return;
              const score =
                remainingSlots * 100 +
                requirements.reduce(
                  (total, item) => total + demandSlotCount(item.demand),
                  0,
                );
              candidateGrandparentAssignments.push({
                assignments,
                requirements,
                remaining,
                score,
              });
            });
          });
          if (!candidateGrandparentAssignments.length) {
            continue;
          }
          candidateGrandparentAssignments.sort(
            (left, right) => left.score - right.score,
          );

          let resolvedGrandparentAssignments: FactorAssignment[] | undefined;
          let grandparentRequirements:
            | ReturnType<typeof factorDemandForUma>[]
            | undefined;
          let parentRemaining: FactorDemand | undefined;
          let greatAssignments: FactorAssignment[] | undefined;

          for (const candidateAssignment of candidateGrandparentAssignments) {
            const candidateRemaining = candidateAssignment.remaining;
            const candidateReqs = candidateAssignment.requirements;
            const gp0Types = ALL_APTITUDES.filter(
              (type) =>
                Boolean(candidateRemaining[type]) ||
                Boolean(candidateReqs[0]!.demand[type]),
            );
            const gp1Types = ALL_APTITUDES.filter(
              (type) =>
                Boolean(candidateRemaining[type]) ||
                Boolean(candidateReqs[1]!.demand[type]),
            );
            const gp0Pairs = buildGreatPairChoices(
              candidateReqs[0]!.demand,
              trainedGreatSlots[0],
              trainedGreatSlots[1],
              gp0Types,
            );
            let matchedGreat: FactorAssignment[] | undefined;
            if (gp0Pairs.length) {
              const gp1Pairs = buildGreatPairChoices(
                candidateReqs[1]!.demand,
                trainedGreatSlots[2],
                trainedGreatSlots[3],
                gp1Types,
              );
              if (gp1Pairs.length) {
                outerGreat: for (const p0 of gp0Pairs) {
                  const remAfter0 = remainingFactorDemand(
                    candidateRemaining,
                    p0,
                  );
                  if (demandSlotCount(remAfter0) > 2) continue;
                  for (const p1 of gp1Pairs) {
                    if (demandSatisfied(remAfter0, p1)) {
                      matchedGreat = [p0[0], p0[1], p1[0], p1[1]];
                      break outerGreat;
                    }
                  }
                }
              }
            }
            if (matchedGreat) {
              resolvedGrandparentAssignments = candidateAssignment.assignments;
              grandparentRequirements = candidateReqs;
              parentRemaining = candidateRemaining;
              greatAssignments = matchedGreat;
              break;
            }
          }
          if (
            !greatAssignments ||
            !resolvedGrandparentAssignments ||
            !grandparentRequirements ||
            !parentRemaining
          ) {
            continue;
          }

          const positions: CompleteDesignPosition[] = slots.map(
            (slot, index) => {
              const factor =
                index === 0
                  ? parentAssignment
                  : resolvedGrandparentAssignments![index - 1];
              const directUma = directUmas[index];
              const trainedMember = trainedMemberForSlot(slot, directUma.id);
              const cardId =
                trainedMember?.cardId ||
                (lineage[slot] === directUma.id
                  ? fixedDressSlots[slot]
                  : undefined);
              const trainedSlot =
                capturedReuseMode === 'off' && index > 0
                  ? trainedUmaSettings[slot]
                  : undefined;
              const matchedTrainedSlot =
                trainedSlot && trainedSlot.self.umaId === directUma.id
                  ? trainedSlot
                  : undefined;
              return {
                code: SLOT_CODES[slot],
                generation: index === 0 ? 1 : 2,
                uma: directUma,
                cardId,
                rarity: trainedMember?.rarity,
                raceClothId: trainedMember?.raceClothId,
                factor,
                ...(matchedTrainedSlot
                  ? {
                      trainedFill: {
                        source: matchedTrainedSlot.source,
                        selectionId: matchedTrainedSlot.selectionId,
                        ownerName: matchedTrainedSlot.ownerName,
                        selfFactor: matchedTrainedSlot.self.factor,
                        parents: [
                          {
                            code: `${SLOT_CODES[slot]}A`,
                            name:
                              umaById.get(matchedTrainedSlot.parents[0].umaId)
                                ?.name || '',
                            factor: matchedTrainedSlot.parents[0].factor,
                          },
                          {
                            code: `${SLOT_CODES[slot]}B`,
                            name:
                              umaById.get(matchedTrainedSlot.parents[1].umaId)
                                ?.name || '',
                            factor: matchedTrainedSlot.parents[1].factor,
                          },
                        ] as [
                          {
                            code: string;
                            name: string;
                            factor: { type: FactorKey; stars: 1 | 2 | 3 };
                          },
                          {
                            code: string;
                            name: string;
                            factor: { type: FactorKey; stars: 1 | 2 | 3 };
                          },
                        ],
                      },
                    }
                  : {}),
                fixed:
                  index === 0
                    ? Boolean(lineage[parent])
                    : fixedGrandparentIds.has(directUmas[index].id) ||
                      Boolean(trainedUmaSettings[slot]),
                requiresUma: true,
                inRaceFactorJump: matchedTrainedSlot
                  ? undefined
                  : inRaceFactorJumpForCandidate(
                      slot,
                      directUmas[index],
                      factor,
                    ),
              };
            },
          );
          const greatCodes = grandparents.flatMap((slot) => [
            `${SLOT_CODES[slot]}A`,
            `${SLOT_CODES[slot]}B`,
          ]);
          greatAssignments.forEach((factor, index) => {
            positions.push({
              code: greatCodes[index],
              generation: 3,
              factor,
              fixed: false,
              requiresUma: false,
            });
          });
          const demandOrderKey = (demand: FactorDemand) =>
            ALL_APTITUDES.map((type) => demand[type] || 0).join(':');
          const strategyKey = [
            directUmas.map((uma) => uma.id).join(':'),
            [parentAssignment, ...resolvedGrandparentAssignments]
              .map(effectiveFactorRoleKey)
              .join('|'),
            greatAssignments.map(effectiveFactorRoleKey).join('|'),
            demandOrderKey(parentRemaining!),
            grandparentRequirements!
              .map((requirement) => demandOrderKey(requirement.demand))
              .join('|'),
          ].join('||');
          if (seenStrategies.has(strategyKey)) continue;
          seenStrategies.add(strategyKey);
          strategies.push({
            positions,
            cumulativeRequirements: grandparents.map((slot, index) => ({
              code: SLOT_CODES[slot],
              demand: grandparentRequirements![index]!.demand,
            })),
            parentDemand: parentRequirement.demand,
            greatFactorRequirements: {
              parent: parentRemaining!,
              grandparents: [
                grandparentRequirements![0]!.demand,
                grandparentRequirements![1]!.demand,
              ],
            },
          });
        }
      }
    }
    return strategies;
  };

  const validCompleteDesigns = useMemo(() => {
    if (!calculationReady) return [];
    const branchCaches: Record<
      BranchKey,
      Map<string, BranchFactorStrategy[]>
    > = {
      paternal: new Map(),
      maternal: new Map(),
    };
    const expandBranchFactorPlans = (
      plan: TargetFactorPlan,
      branch: BranchKey,
    ) => {
      const { parent, grandparents } = branchConfigs[branch];
      const slots: LineageSlot[] = [parent, ...grandparents];
      const hasTrainedSettings = Object.keys(trainedUmaSettings).length > 0;
      const freeFactorTypes = inheritanceAptitudes.filter(
        (type) =>
          (probabilityRequiredRaises[type] || 0) > 0 || hasTrainedSettings,
      );
      const freeAssignmentOrder = (assignment: FactorAssignment) =>
        assignment.unconstrained
          ? ALL_APTITUDES.length
          : ALL_APTITUDES.indexOf(assignment.type);
      const variants: TargetFactorPlan[] = [];
      const visit = (
        index: number,
        assignments: Record<LineageSlot, FactorAssignment>,
      ) => {
        if (index >= slots.length) {
          variants.push({ assignments });
          return;
        }
        const slot = slots[index];
        const assignment = plan.assignments[slot];
        if (!assignment.free || assignment.unconstrained) {
          visit(index + 1, assignments);
          return;
        }
        freeFactorTypes.forEach((type) => {
          const firstGrandparentAssignment = assignments[grandparents[0]];
          if (
            slot === grandparents[1] &&
            plan.assignments[grandparents[0]].free &&
            ALL_APTITUDES.indexOf(type) <
              freeAssignmentOrder(firstGrandparentAssignment)
          ) {
            return;
          }
          visit(index + 1, {
            ...assignments,
            [slot]: { ...assignment, type },
          });
        });
        visit(index + 1, {
          ...assignments,
          [slot]: { ...assignment, unconstrained: true },
        });
      };
      visit(0, { ...plan.assignments });
      return variants;
    };
    const factorPlans =
      capturedReuseMode === 'off'
        ? rawTargetFactorPlanEnumerator.getRange(
            0,
            rawTargetFactorPlanEnumerator.total,
          )
        : [
            {
              assignments: Object.fromEntries(
                TARGET_FACTOR_SLOTS.map((slot) => [
                  slot,
                  {
                    type: 'turf' as const,
                    stars: 3 as const,
                    free: true,
                    unconstrained: true,
                  },
                ]),
              ) as Record<LineageSlot, FactorAssignment>,
            },
          ];
    return factorPlans
      .filter(
        (plan) =>
          !branchesInterchangeable ||
          factorPlanBranchKey(plan, 'paternal') <=
            factorPlanBranchKey(plan, 'maternal'),
      )
      .map((plan) => {
        const getStrategies = (branch: BranchKey) => {
          const { parent, grandparents } = branchConfigs[branch];
          return expandBranchFactorPlans(plan, branch).flatMap((variant) => {
            const key = [parent, ...grandparents]
              .map((slot) => factorAssignmentKey(variant.assignments[slot]))
              .join('|');
            let strategies = branchCaches[branch].get(key);
            if (!strategies) {
              strategies = buildBranchStrategies(variant, branch);
              branchCaches[branch].set(key, strategies);
            }
            return strategies;
          });
        };
        const paternal = getStrategies('paternal');
        const maternal = getStrategies('maternal');
        return {
          plan,
          paternal,
          maternal,
        };
      })
      .filter((item) => item.paternal.length > 0 && item.maternal.length > 0);
  }, [
    calculationReady,
    calculationRequestId,
    rawTargetFactorPlanEnumerator,
    targetId,
    JSON.stringify(lineage),
    routes.paternal,
    routes.maternal,
    JSON.stringify(routeMinimums),
    JSON.stringify(slotRouteOverrides),
    inheritanceAptitudes.join('|'),
    JSON.stringify(probabilityRequiredRaises),
    factorProductionMinimumRank,
    excludedUmaIds.join('|'),
    branchesInterchangeable,
    JSON.stringify(trainedUmaSettings),
    JSON.stringify(fixedDressSlots),
    capturedReuseMode,
    JSON.stringify(capturedBlueFactorMinimums),
    calculationCapturedUmas,
  ]);
  const optimalCompleteDesign = useMemo(() => {
    if (!calculationReady || !validCompleteDesigns.length) {
      return undefined;
    }

    const minimumGreatFactorStars = (strategy: BranchFactorStrategy) => {
      const greatPositions = strategy.positions.filter(
        (position) => position.generation === 3,
      );
      if (greatPositions.length !== 4) return [3, 3, 3, 3];
      const requirementsSatisfied = (stars: number[]) => {
        const contributions = greatPositions.map((position, index) => ({
          type: position.factor.type,
          stars: stars[index],
        }));
        if (
          !demandSatisfied(
            strategy.greatFactorRequirements.parent,
            contributions,
          )
        ) {
          return false;
        }
        return strategy.greatFactorRequirements.grandparents.every(
          (demand, index) =>
            demandSlotCount(
              remainingFactorDemand(
                demand,
                contributions.slice(index * 2, index * 2 + 2),
              ),
            ) <= 4,
        );
      };
      for (let total = 0; total <= 12; total += 1) {
        let result: number[] | undefined;
        const visit = (index: number, remaining: number, stars: number[]) => {
          if (result) return;
          if (index === 4) {
            if (!remaining && requirementsSatisfied(stars)) result = stars;
            return;
          }
          for (let value = 0; value <= Math.min(3, remaining); value += 1) {
            visit(index + 1, remaining - value, [...stars, value]);
          }
        };
        visit(0, total, []);
        if (result) return result;
      }
      return [3, 3, 3, 3];
    };
    const resolvedPositionCache = new WeakMap<
      BranchFactorStrategy,
      CompleteDesignPosition[]
    >();
    const resolvedPositions = (...strategies: BranchFactorStrategy[]) =>
      strategies.flatMap((strategy) => {
        const cached = resolvedPositionCache.get(strategy);
        if (cached) return cached;
        const greatStars = minimumGreatFactorStars(strategy);
        const directPositions = strategy.positions
          .filter((position) => position.generation !== 3)
          .map((position) => ({
            ...position,
            factor: {
              type: position.factor.type,
              stars: position.factor.stars,
              ...(position.factor.unconstrained
                ? { free: true, unconstrained: true }
                : {}),
            },
          }));
        const greatPositions = strategy.positions.filter(
          (position) => position.generation === 3,
        );
        const groupedGreatRequirements = [0, 2].map((start) => {
          const pair = greatPositions.slice(start, start + 2);
          const minimumDemand: FactorDemand = {};
          const suppliedFactors = pair.map((position, pairIndex) => ({
            type: position.factor.type,
            stars: greatStars[start + pairIndex] || 0,
            unconstrained: position.factor.unconstrained,
          }));
          pair.forEach((position, pairIndex) => {
            const stars = greatStars[start + pairIndex] || 0;
            if (stars > 0) {
              minimumDemand[position.factor.type] =
                (minimumDemand[position.factor.type] || 0) + stars;
            }
          });
          const totalDemand =
            strategy.cumulativeRequirements[start / 2]?.demand || {};
          return {
            minimumDemand,
            cumulativeDemand: remainingFactorDemand(
              totalDemand,
              suppliedFactors,
            ),
          };
        });
        let grandparentIndex = 0;
        const resolved = directPositions.map((position) => {
          if (position.generation !== 2) return position;
          const requirements = groupedGreatRequirements[grandparentIndex];
          grandparentIndex += 1;
          if (position.trainedFill) {
            return {
              ...position,
              minimumDemand: {},
              cumulativeDemand: {},
            };
          }
          return {
            ...position,
            minimumDemand: requirements?.minimumDemand || {},
            cumulativeDemand: requirements?.cumulativeDemand || {},
          };
        });
        resolvedPositionCache.set(strategy, resolved);
        return resolved;
      });
    const demandKey = (demand: FactorDemand) =>
      ALL_APTITUDES.filter((type) => (demand[type] || 0) > 0)
        .map((type) => `${type}:${demand[type]}`)
        .join(',');
    type BranchProbabilitySummary = {
      strategy: BranchFactorStrategy;
      parentId: number;
      parentPosition: CompleteDesignPosition;
      factors: Array<ProbabilityFactor & { parent: boolean }>;
      capturedParentFactors: CapturedInheritanceFactor[];
      capturedAncestorTargetMissProbabilities: number[];
      capturedTargetAvailability: boolean[];
      positionCompatibilities: Record<
        string,
        { total: number; formula: string; parent: boolean }
      >;
    };
    const branchSummaryCache: Record<
      BranchKey,
      WeakMap<BranchFactorStrategy, BranchProbabilitySummary | null>
    > = {
      paternal: new WeakMap(),
      maternal: new WeakMap(),
    };
    const summarizeBranch = (
      strategy: BranchFactorStrategy,
      branch: BranchKey,
    ): BranchProbabilitySummary | undefined => {
      const cached = branchSummaryCache[branch].get(strategy);
      if (cached !== undefined) return cached || undefined;
      const parentCode = branch === 'paternal' ? 'A' : 'B';
      const grandparentCodes =
        branch === 'paternal'
          ? (['AA', 'AB'] as const)
          : (['BA', 'BB'] as const);
      const positionByCode = new Map(
        strategy.positions.map((position) => [position.code, position]),
      );
      const parentPosition = positionByCode.get(parentCode);
      const grandparentPositions = grandparentCodes.map((code) =>
        positionByCode.get(code),
      );
      const parentId = parentPosition?.uma?.id || 0;
      if (
        !parentPosition ||
        !parentId ||
        grandparentPositions.some((position) => !position?.uma)
      ) {
        branchSummaryCache[branch].set(strategy, null);
        return undefined;
      }
      const parentSlot = branch === 'paternal' ? 'father' : 'mother';
      const grandparentSlots =
        branch === 'paternal'
          ? (['paternalA', 'paternalB'] as const)
          : (['maternalA', 'maternalB'] as const);
      const parentRoute = routeSettingForSlot(parentSlot, parentId).route;
      const grandparentCompatibilityDetails = grandparentPositions.map(
        (position, index) => {
          const grandparentId = position?.uma?.id || 0;
          const grandparentRoute = routeSettingForSlot(
            grandparentSlots[index],
            grandparentId,
          ).route;
          const base = relationScore(targetId, parentId, grandparentId);
          const parentDetailedMember = parentPosition.winSaddleIds?.length
            ? parentPosition
            : trainedMemberForSlot(parentSlot, parentId);
          const grandparentDetailedMember = position?.winSaddleIds?.length
            ? position
            : trainedMemberForSlot(grandparentSlots[index], grandparentId);
          const g1 = resolvedCommonG1(
            parentDetailedMember,
            parentRoute,
            grandparentDetailedMember,
            grandparentRoute,
          );
          return {
            umaName: umaById.get(grandparentId)?.name || `祖辈 ${index + 1}`,
            base,
            g1Count: g1.count,
            g1Source: g1.source,
            total: base + g1.count * G1_COMPATIBILITY_POINTS,
          };
        },
      );
      const parentBaseCompatibility = relationScore(targetId, parentId);
      const parentLocalCompatibility =
        parentBaseCompatibility +
        grandparentCompatibilityDetails.reduce(
          (total, detail) => total + detail.total,
          0,
        );
      const factors: BranchProbabilitySummary['factors'] = [];
      const positionCompatibilities: BranchProbabilitySummary['positionCompatibilities'] =
        {
          [parentCode]: {
            total: parentLocalCompatibility,
            parent: true,
            formula: [
              `与目标基础相性 ${parentBaseCompatibility}`,
              ...grandparentCompatibilityDetails.map(
                (detail) =>
                  `${detail.umaName}基础相性 ${detail.base}\n${detail.g1Source === 'detailed' ? `和${detail.umaName}的胜鞍` : '路线估算胜鞍'}：共同 G1 ${detail.g1Count} 场 × ${G1_COMPATIBILITY_POINTS}`,
              ),
            ].join(' + '),
          },
        };
      grandparentCodes.forEach((code, index) => {
        const detail = grandparentCompatibilityDetails[index];
        positionCompatibilities[code] = {
          total: detail.total,
          parent: false,
          formula: `三者基础相性 ${detail.base}\n${detail.g1Source === 'detailed' ? `和${detail.umaName}的胜鞍` : '路线估算胜鞍'}：共同 G1 ${detail.g1Count} 场 × ${G1_COMPATIBILITY_POINTS} = ${detail.total}`,
        };
      });
      if (
        !parentPosition.factor.unconstrained &&
        probabilityTargetTypes.includes(parentPosition.factor.type)
      ) {
        factors.push({
          ...parentPosition.factor,
          compatibility: parentLocalCompatibility,
          parent: true,
        });
      }
      grandparentPositions.forEach((position, index) => {
        if (
          position &&
          !position.factor.unconstrained &&
          probabilityTargetTypes.includes(position.factor.type)
        ) {
          factors.push({
            ...position.factor,
            compatibility: grandparentCompatibilityDetails[index].total,
            parent: false,
          });
        }
      });
      const capturedParentFactors =
        parentPosition.capturedInheritanceFactors || [];
      const capturedAncestorSources = grandparentPositions.flatMap(
        (position, index) =>
          (position?.capturedInheritanceFactors || []).map((factor) => ({
            factor,
            generation: 2 as const,
            compatibility: grandparentCompatibilityDetails[index].total,
          })),
      );
      const capturedBranchFactors = [
        ...capturedParentFactors,
        ...grandparentPositions.flatMap(
          (position) => position?.capturedInheritanceFactors || [],
        ),
      ];
      const summary = {
        strategy,
        parentId,
        parentPosition,
        factors,
        capturedParentFactors,
        capturedAncestorTargetMissProbabilities:
          effectiveCapturedFactorTargets.map(
            (target) =>
              1 -
              capturedFactorTargetProbability(
                capturedAncestorSources,
                target,
                successionFactorMeta,
              ),
          ),
        capturedTargetAvailability: effectiveCapturedFactorTargets.map(
          (target) =>
            capturedBranchFactors.some((factor) =>
              capturedFactorMatchesTarget(factor, target, successionFactorMeta),
            ),
        ),
        positionCompatibilities,
      };
      branchSummaryCache[branch].set(strategy, summary);
      return summary;
    };
    const compactBranch = (
      strategies: BranchFactorStrategy[],
      branch: BranchKey,
    ) => {
      const { parent, grandparents } = branchConfigs[branch];
      const positionRoles = new Map<string, string>([
        [SLOT_CODES[parent], 'P'],
        [SLOT_CODES[grandparents[0]], 'G0'],
        [SLOT_CODES[grandparents[1]], 'G1'],
      ]);
      const resolvedOptionKey = (position: CompleteDesignPosition) =>
        [
          position.uma?.id || 0,
          position.cardId || 0,
          position.raceClothId || 0,
          position.capturedSelectionId || '',
          factorAssignmentKey(position.factor),
          demandKey(position.minimumDemand || {}),
          demandKey(position.cumulativeDemand || {}),
          position.capturedFactorSummary?.blueFactor?.type || '',
          position.capturedFactorSummary?.blueFactor?.stars || 0,
          position.capturedFactorSummary?.uniqueFactorStars || 0,
          (position.capturedFactorSummary?.selectedSkillFactors || [])
            .map((skill) => `${skill.groupId}:${skill.count}`)
            .join(','),
          position.capturedFactorSummary?.whiteFactorCount || 0,
          (position.capturedInheritanceFactors || [])
            .map((factor) => factor.id)
            .sort((left, right) => left - right)
            .join(','),
        ].join('/');
      const summaries = new Map<
        string,
        {
          representative: BranchProbabilitySummary;
          positionOptions: Map<string, Map<string, CompleteDesignPosition>>;
        }
      >();
      strategies.forEach((strategy) => {
        const summary = summarizeBranch(strategy, branch);
        if (!summary) return;
        const resolved = resolvedPositions(strategy)
          .filter((position) => position.generation <= 2)
          .map((position) => {
            const compatibility =
              summary.positionCompatibilities[position.code];
            return {
              ...position,
              compatibility: compatibility?.total,
              compatibilityTitle: compatibility?.formula,
            };
          });
        // 在固定父辈下，祖辈身份不进入等价键；每个槽位的相性和因子
        // 相同即可归为同一概率/展示组，具体马娘保留为“或”选项。
        const key = [
          String(summary.parentId).padStart(10, '0'),
          ...[...(strategy.capturedSelectionIds || [])].sort(),
          ...BLUE_FACTOR_KEYS.map(
            (type) =>
              `${type}:${strategy.capturedBlueFactorTotals?.[type] || 0}`,
          ),
          ...resolved
            .map((position) => {
              const compatibility =
                summary.positionCompatibilities[position.code]?.total ?? -1;
              return `${positionRoles.get(position.code)}:${factorAssignmentKey(position.factor)}:${compatibility}:${position.fixed ? 1 : 0}`;
            })
            .sort(),
        ].join('|');
        let group = summaries.get(key);
        if (!group) {
          group = {
            representative: summary,
            positionOptions: new Map(),
          };
          summaries.set(key, group);
        }
        resolved
          .filter((position) => position.generation === 2)
          .forEach((position) => {
            let options = group!.positionOptions.get(position.code);
            if (!options) {
              options = new Map();
              group!.positionOptions.set(position.code, options);
            }
            options.set(resolvedOptionKey(position), position);
          });
      });
      return [...summaries.entries()].map(([orderKey, group]) => ({
        orderKey,
        ...group,
      }));
    };

    const probabilityCache = new Map<string, number>();
    type BranchProbabilityGroup = ReturnType<typeof compactBranch>[number];
    const combinedProbabilityFactors = (
      paternal: BranchProbabilitySummary,
      maternal: BranchProbabilitySummary,
    ) => {
      const parentPairCompatibility = parentPairScore(
        paternal.parentId,
        'father',
        maternal.parentId,
        'mother',
        paternal.parentPosition,
        maternal.parentPosition,
      ).total;
      return [...paternal.factors, ...maternal.factors].map((factor) => {
        const compatibility =
          factor.compatibility + (factor.parent ? parentPairCompatibility : 0);
        return {
          type: factor.type,
          stars: factor.stars,
          compatibility,
        } satisfies ProbabilityFactor;
      });
    };
    const targetDemandForMinReq: FactorDemand = Object.fromEntries(
      targetInheritanceAllocations.map((item) => [item.type, item.stars]),
    );
    const buildRankedResult = (
      probability: number,
      plan: TargetFactorPlan,
      paternal: BranchProbabilityGroup,
      maternal: BranchProbabilityGroup,
    ) => {
      const parentPair = parentPairScore(
        paternal.representative.parentId,
        'father',
        maternal.representative.parentId,
        'mother',
        paternal.representative.parentPosition,
        maternal.representative.parentPosition,
      );
      const parentPairCompatibility = parentPair.total;
      const toMinReqBranch = (
        group: BranchProbabilityGroup,
        branchKey: BranchKey,
      ): MinimumRequirementBranchInput | null => {
        const direct = resolvedPositions(group.representative.strategy);
        const parentPos = direct.find((pos) => pos.generation === 1);
        const gpPositions = direct.filter((pos) => pos.generation === 2);
        if (!parentPos || gpPositions.length < 2) return null;
        const gpSlots = branchConfigs[branchKey].grandparents;
        const trainedGrandparentParents: MinimumRequirementBranchInput['trainedGrandparentParents'] =
          [
            capturedReuseMode === 'off' && trainedUmaSettings[gpSlots[0]]
              ? [
                  trainedUmaSettings[gpSlots[0]]!.parents[0].factor,
                  trainedUmaSettings[gpSlots[0]]!.parents[1].factor,
                ]
              : undefined,
            capturedReuseMode === 'off' && trainedUmaSettings[gpSlots[1]]
              ? [
                  trainedUmaSettings[gpSlots[1]]!.parents[0].factor,
                  trainedUmaSettings[gpSlots[1]]!.parents[1].factor,
                ]
              : undefined,
          ];
        return {
          parent: parentPos,
          grandparents: [gpPositions[0], gpPositions[1]],
          greatPositions: group.representative.strategy.positions.filter(
            (pos) => pos.generation === 3,
          ),
          parentCareerDemand: group.representative.strategy.parentDemand || {},
          trainedGrandparentParents,
        };
      };
      const paternalMinBranch = toMinReqBranch(paternal, 'paternal');
      const maternalMinBranch = toMinReqBranch(maternal, 'maternal');
      const probabilityRaiseTypes = probabilityTargetTypes.filter(
        (type) => (probabilityRequiredRaises[type] || 0) > 0,
      );
      const minReqByCode =
        paternalMinBranch && maternalMinBranch
          ? computeDesignMinimumRequirements({
              targetDemand: targetDemandForMinReq,
              probabilityRaiseTypes,
              paternal: paternalMinBranch,
              maternal: maternalMinBranch,
            })
          : {};
      const materializeBranch = (group: BranchProbabilityGroup) => {
        const branchResolved = resolvedPositions(group.representative.strategy);
        const lockedGrandparentUmaIds = branchResolved
          .filter(
            (item) =>
              item.generation === 2 &&
              item.uma?.id &&
              (item.fixed || item.trainedFill || item.capturedSelectionId),
          )
          .map((item) => item.uma!.id);
        return branchResolved.map((position) => {
          const detail =
            group.representative.positionCompatibilities[position.code];
          const compatibility =
            detail?.total + (detail?.parent ? parentPairCompatibility : 0);
          const compatibilityTitle = detail?.parent
            ? `${detail.formula} + 父母基础相性 ${parentPair.base} + ${parentPair.g1Source === 'detailed' ? '双亲胜鞍' : '双亲路线估算胜鞍'}共同 G1 ${parentPair.g1Count} 场 × ${G1_COMPATIBILITY_POINTS} = ${compatibility}`
            : detail?.formula;
          const minimumRequirement = minReqByCode[position.code];
          const options = [
            ...(group.positionOptions.get(position.code)?.values() || []),
          ]
            .sort((left, right) => (left.uma?.id || 0) - (right.uma?.id || 0))
            .map((option) => ({
              ...option,
              ...(minimumRequirement ? { minimumRequirement } : {}),
            }));
          return {
            ...position,
            compatibility,
            compatibilityTitle,
            ...(minimumRequirement ? { minimumRequirement } : {}),
            ...(position.generation === 1 && lockedGrandparentUmaIds.length
              ? { requiredParentUmaIds: lockedGrandparentUmaIds }
              : {}),
            ...(options.length > 1
              ? {
                  alternatives: options,
                  alternativeCount: options.length,
                }
              : {}),
          };
        });
      };
      return {
        probability: Math.max(0, probability),
        plan,
        design: {
          positions: [
            ...materializeBranch(paternal),
            ...materializeBranch(maternal),
          ],
          cumulativeRequirements: [
            ...paternal.representative.strategy.cumulativeRequirements,
            ...maternal.representative.strategy.cumulativeRequirements,
          ],
          issues: [],
        } satisfies CompleteFactorDesign,
      };
    };
    type BestMatch = {
      plan: TargetFactorPlan;
      paternal: BranchProbabilityGroup;
      maternal: BranchProbabilityGroup;
    };
    const bestMatches: BestMatch[] = [];
    const bestMatchByKey = new Map<string, BestMatch>();
    const bestMatchKeys = new Set<string>();
    const mergeBranchGroupOptions = (
      target: BranchProbabilityGroup,
      source: BranchProbabilityGroup,
    ) => {
      source.positionOptions.forEach((sourceOptions, code) => {
        let targetOptions = target.positionOptions.get(code);
        if (!targetOptions) {
          targetOptions = new Map();
          target.positionOptions.set(code, targetOptions);
        }
        sourceOptions.forEach((position, optionKey) => {
          targetOptions!.set(optionKey, position);
        });
      });
    };
    const bestMatchKey = (
      paternal: BranchProbabilityGroup,
      maternal: BranchProbabilityGroup,
      branchesUnordered: boolean,
    ) => {
      const branchKeys = [paternal.orderKey, maternal.orderKey];
      if (branchesUnordered) branchKeys.sort();
      return branchKeys.join('||');
    };
    const recordBestMatch = (match: BestMatch, key: string) => {
      const existing = bestMatchByKey.get(key);
      if (existing) {
        mergeBranchGroupOptions(existing.paternal, match.paternal);
        mergeBranchGroupOptions(existing.maternal, match.maternal);
        return;
      }
      if (bestMatchKeys.has(key)) return;
      bestMatchKeys.add(key);
      bestMatchCount += 1;
      if (bestMatches.length >= MAX_EQUAL_MATCH_GROUPS) return;
      bestMatches.push(match);
      bestMatchByKey.set(key, match);
    };
    let bestCombinedProbability = -1;
    let bestSkillProbabilities: number[] = [];
    let bestMatchCount = 0;
    const rankedCapturedMatches: Array<{
      probability: number;
      targetProbabilities: number[];
      match: BestMatch;
    }> = [];
    const activeCapturedFactorTargets = effectiveCapturedFactorTargets;

    for (const completeDesignGroup of validCompleteDesigns) {
      const branchFactorPlansEquivalent =
        capturedReuseMode === 'off' &&
        branchesInterchangeable &&
        factorPlanBranchKey(completeDesignGroup.plan, 'paternal') ===
          factorPlanBranchKey(completeDesignGroup.plan, 'maternal');
      const paternalSummaries = compactBranch(
        completeDesignGroup.paternal,
        'paternal',
      );
      const maternalSummaries = compactBranch(
        completeDesignGroup.maternal,
        'maternal',
      );
      function* candidateSummaryPairs(): Generator<
        [BranchProbabilityGroup, BranchProbabilityGroup]
      > {
        const preparedPairFilter = capturedReusePairFilterRef.current;
        if (
          capturedReuseMode !== 'off' &&
          preparedPairFilter?.inputKey === currentCalculationInputKey
        ) {
          const paternalBySelectionId = new Map(
            paternalSummaries.map((summary) => [
              summary.representative.strategy.capturedSelectionIds?.[0] || '',
              summary,
            ]),
          );
          const maternalBySelectionId = new Map(
            maternalSummaries.map((summary) => [
              summary.representative.strategy.capturedSelectionIds?.[0] || '',
              summary,
            ]),
          );
          for (const pairKey of preparedPairFilter.allowedPairKeys) {
            const [paternalSelectionId, maternalSelectionId] =
              pairKey.split('|');
            const paternal = paternalBySelectionId.get(paternalSelectionId);
            const maternal = maternalBySelectionId.get(maternalSelectionId);
            if (paternal && maternal) yield [paternal, maternal];
          }
          return;
        }
        for (const paternal of paternalSummaries) {
          for (const maternal of maternalSummaries) {
            yield [paternal, maternal];
          }
        }
      }
      for (const [paternal, maternal] of candidateSummaryPairs()) {
        if (
          branchFactorPlansEquivalent &&
          paternal.orderKey > maternal.orderKey
        ) {
          continue;
        }
        const paternalSummary = paternal.representative;
        const maternalSummary = maternal.representative;
        if (paternalSummary.parentId === maternalSummary.parentId) continue;
        if (capturedReuseMode !== 'off') {
          const preparedPairFilter = capturedReusePairFilterRef.current;
          const paternalSelectionId =
            paternalSummary.strategy.capturedSelectionIds?.[0] || '';
          const maternalSelectionId =
            maternalSummary.strategy.capturedSelectionIds?.[0] || '';
          if (
            preparedPairFilter?.inputKey === currentCalculationInputKey &&
            !preparedPairFilter.allowedPairKeys.has(
              `${paternalSelectionId}|${maternalSelectionId}`,
            )
          ) {
            continue;
          }
          const identity = (
            summary: BranchProbabilitySummary,
          ): CapturedReuseBranchIdentity => {
            const directParent = summary.strategy.positions.find(
              (position) => position.generation === 1,
            );
            return {
              parentId: summary.parentId,
              parentSource: directParent?.capturedSource || 'planned',
              selectionIds: summary.strategy.capturedSelectionIds || [],
              sources: summary.strategy.capturedSources || [],
              umaIds: summary.strategy.positions
                .filter(
                  (position) => position.generation <= 2 && position.uma?.id,
                )
                .map((position) => position.uma!.id),
            };
          };
          if (
            !capturedReuseCombinationValid(
              identity(paternalSummary),
              identity(maternalSummary),
            )
          ) {
            continue;
          }
          if (
            !capturedBlueFactorMinimumsSatisfied(capturedBlueFactorMinimums, [
              paternalSummary.strategy.capturedBlueFactorTotals ||
                INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS,
              maternalSummary.strategy.capturedBlueFactorTotals ||
                INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS,
            ])
          ) {
            continue;
          }
          if (
            activeCapturedFactorTargets.some(
              (_, index) =>
                !paternalSummary.capturedTargetAvailability[index] &&
                !maternalSummary.capturedTargetAvailability[index],
            )
          ) {
            continue;
          }
        }
        if (
          !demandSatisfied(guaranteedFactorDemand, [
            ...paternalSummary.factors,
            ...maternalSummary.factors,
          ])
        ) {
          continue;
        }
        const factors = combinedProbabilityFactors(
          paternalSummary,
          maternalSummary,
        );
        const probabilityKey = factors
          .map(
            (factor) =>
              `${factor.type}:${factor.stars}:${factor.compatibility}`,
          )
          .sort()
          .join('|');
        let probability = probabilityCache.get(probabilityKey);
        if (probability === undefined) {
          probability = probabilityOfReachingTargets(
            factors,
            probabilityTargetTypes,
            probabilityRequiredRaises,
          );
          probabilityCache.set(probabilityKey, probability);
        }
        let targetProbabilities: number[] = [];
        if (activeCapturedFactorTargets.length) {
          const parentPairCompatibility = parentPairScore(
            paternalSummary.parentId,
            'father',
            maternalSummary.parentId,
            'mother',
            paternalSummary.parentPosition,
            maternalSummary.parentPosition,
          ).total;
          targetProbabilities = activeCapturedFactorTargets.map(
            (factorTarget, targetIndex) => {
              const parentMissProbability = (
                summary: BranchProbabilitySummary,
              ) => {
                const localCompatibility =
                  Object.values(summary.positionCompatibilities).find(
                    (detail) => detail.parent,
                  )?.total || 0;
                return (
                  1 -
                  capturedFactorTargetProbability(
                    summary.capturedParentFactors.map((factor) => ({
                      factor,
                      generation: 1 as const,
                      compatibility:
                        localCompatibility + parentPairCompatibility,
                    })),
                    factorTarget,
                    successionFactorMeta,
                  )
                );
              };
              const missProbability =
                paternalSummary.capturedAncestorTargetMissProbabilities[
                  targetIndex
                ] *
                maternalSummary.capturedAncestorTargetMissProbabilities[
                  targetIndex
                ] *
                parentMissProbability(paternalSummary) *
                parentMissProbability(maternalSummary);
              return 1 - missProbability;
            },
          );
          if (targetProbabilities.some((value) => value <= 0)) continue;
        }
        const combinedProbability = combinedSkillTargetProbability(
          probability,
          targetProbabilities,
        );
        if (
          capturedReuseMode === 'off'
            ? combinedProbability < MIN_DISPLAYED_PROBABILITY
            : combinedProbability <= 0
        ) {
          continue;
        }
        if (capturedReuseMode !== 'off') {
          rankedCapturedMatches.push({
            probability: combinedProbability,
            targetProbabilities,
            match: {
              plan: completeDesignGroup.plan,
              paternal,
              maternal,
            },
          });
          continue;
        }
        const priorityComparison = compareCombinedProbabilityPriority(
          combinedProbability,
          targetProbabilities,
          bestCombinedProbability,
          bestSkillProbabilities,
        );
        if (priorityComparison > 0) {
          bestCombinedProbability = combinedProbability;
          bestSkillProbabilities = targetProbabilities;
          bestMatches.length = 0;
          bestMatchByKey.clear();
          bestMatchKeys.clear();
          bestMatchCount = 0;
          const match = {
            plan: completeDesignGroup.plan,
            paternal,
            maternal,
          };
          recordBestMatch(
            match,
            bestMatchKey(paternal, maternal, branchFactorPlansEquivalent),
          );
        } else if (priorityComparison === 0) {
          const match = {
            plan: completeDesignGroup.plan,
            paternal,
            maternal,
          };
          recordBestMatch(
            match,
            bestMatchKey(paternal, maternal, branchFactorPlansEquivalent),
          );
        }
      }
    }

    if (capturedReuseMode !== 'off') {
      rankedCapturedMatches.sort((left, right) => {
        const comparison = compareCombinedProbabilityPriority(
          left.probability,
          left.targetProbabilities,
          right.probability,
          right.targetProbabilities,
        );
        return comparison === 0
          ? bestMatchKey(
              left.match.paternal,
              left.match.maternal,
              false,
            ).localeCompare(
              bestMatchKey(right.match.paternal, right.match.maternal, false),
            )
          : -comparison;
      });
      if (!rankedCapturedMatches.length) return undefined;
      const results = rankedCapturedMatches
        .slice(0, MAX_CAPTURED_RESULT_CANDIDATES)
        .map(({ probability, match }) =>
          buildRankedResult(
            probability,
            match.plan,
            match.paternal,
            match.maternal,
          ),
        );
      const preparedPairFilter = capturedReusePairFilterRef.current;
      return {
        results,
        truncated:
          Boolean(
            preparedPairFilter?.inputKey === currentCalculationInputKey &&
              preparedPairFilter.truncated,
          ) || rankedCapturedMatches.length > results.length,
        bestMatchCount: rankedCapturedMatches.length,
      };
    }

    if (!bestMatches.length) return undefined;
    const results: ReturnType<typeof buildRankedResult>[] = [];
    const maximumResults =
      capturedReuseMode === 'off'
        ? MAX_EQUAL_CANDIDATES
        : MAX_CAPTURED_RESULT_CANDIDATES;
    let truncated =
      bestMatchCount > bestMatches.length ||
      Boolean(
        capturedReusePairFilterRef.current?.inputKey ===
          currentCalculationInputKey &&
          capturedReusePairFilterRef.current.truncated,
      );
    for (const match of bestMatches) {
      results.push(
        buildRankedResult(
          bestCombinedProbability,
          match.plan,
          match.paternal,
          match.maternal,
        ),
      );
      if (results.length >= maximumResults) {
        truncated = true;
        break;
      }
    }
    return {
      results,
      truncated,
      bestMatchCount,
    };
  }, [
    calculationReady,
    calculationRequestId,
    currentCalculationInputKey,
    validCompleteDesigns,
    probabilityTargetTypes.join('|'),
    JSON.stringify(probabilityRequiredRaises),
    targetId,
    routes.paternal,
    routes.maternal,
    JSON.stringify(slotRouteOverrides),
    branchesInterchangeable,
    JSON.stringify(guaranteedFactorDemand),
    capturedReuseMode,
    JSON.stringify(capturedBlueFactorMinimums),
    JSON.stringify(effectiveCapturedFactorTargets),
    successionFactorMeta,
  ]);
  useEffect(() => {
    if (!isCalculating || !calculationReady) return;
    const runToken = calculationRunToken.current;
    const completedInputKey = currentCalculationInputKey;
    const completedResult = optimalCompleteDesign || null;
    setCalculationStage(4);
    setCalculationPairProgress({ current: 0, total: 0 });
    setCalculationProgress((current) => Math.max(current, 92));
    const completeTimer = window.setTimeout(() => {
      if (calculationRunToken.current !== runToken) return;
      setCalculationProgress(100);
    }, 140);
    const closeTimer = window.setTimeout(() => {
      if (calculationRunToken.current !== runToken) return;
      setCompletedCalculation({
        inputKey: completedInputKey,
        result: completedResult,
      });
      setCalculationInputKey('');
      setCalculationRequestId(0);
      setIsCalculating(false);
    }, 520);
    return () => {
      window.clearTimeout(completeTimer);
      window.clearTimeout(closeTimer);
    };
  }, [
    calculationReady,
    calculationRequestId,
    currentCalculationInputKey,
    optimalCompleteDesign,
  ]);

  const displayedCalculation =
    completedCalculation?.inputKey === currentCalculationInputKey
      ? completedCalculation
      : undefined;
  const calculationComplete =
    displayedCalculation !== undefined && !isCalculating;
  const completeFactorDesigns = displayedCalculation?.result?.results || [];
  const renderedCompleteFactorDesigns = completeFactorDesigns.slice(
    0,
    calculationResultVisibleCount,
  );
  const hasMoreCalculationResults =
    calculationResultVisibleCount < completeFactorDesigns.length;
  const singleBranchCompleteDesigns =
    completeFactorDesigns.length > 0 &&
    completeFactorDesigns.every(
      (result) => visibleCompleteDesignBranches(result.design).length === 1,
    );

  useEffect(() => {
    setCalculationResultVisibleCount(CALCULATION_RESULT_LAZY_BATCH);
  }, [completeFactorDesigns.length, currentCalculationInputKey]);

  const calculationResultLoadMoreRef = useScrollLoadMore({
    enabled: calculationComplete && hasMoreCalculationResults,
    itemCount: renderedCompleteFactorDesigns.length,
    resetKey: `${currentCalculationInputKey}:${completeFactorDesigns.length}`,
    onLoadMore: () => {
      setCalculationResultVisibleCount((current) =>
        Math.min(
          completeFactorDesigns.length,
          current + CALCULATION_RESULT_LAZY_BATCH,
        ),
      );
    },
  });

  const calculateOptimalDesign = () => {
    if (!target || isCalculating) return;
    const runToken = calculationRunToken.current + 1;
    const requestedInputKey = currentCalculationInputKey;
    calculationRunToken.current = runToken;
    setCompletedCalculation(undefined);
    setCalculationResultVisibleCount(CALCULATION_RESULT_LAZY_BATCH);
    setCalculationInputKey('');
    setCalculationPairProgress({ current: 0, total: 0 });
    setIsCalculating(true);
    if (capturedReuseMode !== 'off') {
      setCalculationStage(3);
      setCalculationProgress(0);
      if (hasActivePendingCapturedParent) {
        capturedReusePairFilterRef.current = undefined;
        preparedPendingBranchStrategiesRef.current = undefined;
        const searches: Array<{
          branch: BranchKey;
          label: string;
          search: NonNullable<
            ReturnType<typeof createPendingCapturedBranchSearch>
          >;
          firstIndex: number;
          secondIndex: number;
          processedPairs: number;
          best?: ScoredPendingBranchCandidate;
        }> = [];
        const preparedStrategies: Partial<
          Record<BranchKey, BranchFactorStrategy[]>
        > = {};
        (['paternal', 'maternal'] as BranchKey[]).forEach((branch) => {
          const setting = activePendingCapturedParents[branch];
          if (!setting) return;
          const search = createPendingCapturedBranchSearch(branch, setting);
          if (!search) {
            preparedStrategies[branch] = [];
            return;
          }
          searches.push({
            branch,
            label: branch === 'paternal' ? '父系' : '母系',
            search,
            firstIndex: 0,
            secondIndex: 1,
            processedPairs: 0,
          });
        });
        const totalPairs = searches.reduce(
          (total, item) => total + item.search.totalPairs,
          0,
        );
        let searchIndex = 0;
        let processedPairs = 0;
        const finishPendingSearch = () => {
          if (calculationRunToken.current !== runToken) return;
          preparedPendingBranchStrategiesRef.current = {
            inputKey: requestedInputKey,
            strategies: preparedStrategies,
          };
          setCalculationPairProgress({
            current: 0,
            total: 0,
            label: '待育成祖辈已选优，正在与另一侧种马路线比较',
          });
          setCalculationProgress(90);
          window.setTimeout(() => {
            if (calculationRunToken.current !== runToken) return;
            setCalculationProgress(96);
            setCalculationInputKey(requestedInputKey);
            setCalculationRequestId((current) => current + 1);
          }, 50);
        };
        const processPendingBatch = () => {
          if (calculationRunToken.current !== runToken) return;
          const batchStartedAt = window.performance.now();
          let batchPairs = 0;
          while (
            searchIndex < searches.length &&
            (batchPairs === 0 ||
              (batchPairs < 300 &&
                window.performance.now() - batchStartedAt < 12))
          ) {
            const currentSearch = searches[searchIndex];
            const { candidateCount } = currentSearch.search;
            if (
              candidateCount < 2 ||
              currentSearch.firstIndex >= candidateCount - 1
            ) {
              preparedStrategies[currentSearch.branch] =
                currentSearch.search.buildStrategies(currentSearch.best);
              searchIndex += 1;
              continue;
            }
            const candidates = currentSearch.search.evaluatePair(
              currentSearch.firstIndex,
              currentSearch.secondIndex,
            );
            candidates.forEach((candidate) => {
              if (
                !currentSearch.best ||
                comparePendingBranchGreedyPriority(
                  candidate.priority,
                  currentSearch.best.priority,
                ) > 0
              ) {
                currentSearch.best = candidate;
              }
            });
            currentSearch.processedPairs += 1;
            processedPairs += 1;
            batchPairs += 1;
            currentSearch.secondIndex += 1;
            if (currentSearch.secondIndex >= candidateCount) {
              currentSearch.firstIndex += 1;
              currentSearch.secondIndex = currentSearch.firstIndex + 1;
            }
          }
          const activeSearch = searches[searchIndex];
          setCalculationPairProgress({
            current: activeSearch?.processedPairs || 0,
            total: activeSearch?.search.totalPairs || 0,
            label: activeSearch
              ? `优化${activeSearch.label}待育成马娘的两个祖辈`
              : '整理待育成祖辈组合',
          });
          setCalculationProgress(
            totalPairs
              ? Math.min(86, 6 + Math.floor((processedPairs * 80) / totalPairs))
              : 86,
          );
          if (searchIndex < searches.length) {
            window.setTimeout(processPendingBatch, 0);
            return;
          }
          finishPendingSearch();
        };
        setCalculationPairProgress({
          current: 0,
          total: searches[0]?.search.totalPairs || 0,
          label: searches.length
            ? `准备优化${searches[0].label}待育成马娘的两个祖辈`
            : '没有满足条件的待育成祖辈组合',
        });
        setCalculationProgress(6);
        window.setTimeout(processPendingBatch, 0);
        return;
      }
      preparedPendingBranchStrategiesRef.current = undefined;
      const branchAcceptsCandidate = (
        candidate: CapturedTrainedUma,
        branch: BranchKey,
      ) => {
        const slots = BRANCH_SLOTS[branch];
        const members = [candidate, ...candidate.parents];
        if (new Set(members.map((member) => member.umaId)).size !== 3) {
          return false;
        }
        return slots.every((slot, index) => {
          const member = members[index];
          const trainedMember = trainedUmaSettings[slot]?.self;
          return capturedMemberMatchesSlotConstraint(member, {
            targetId,
            fixedUmaId: lineage[slot],
            trainedUmaId: trainedMember?.umaId,
            fixedDressCardId: trainedMember?.cardId || fixedDressSlots[slot],
            excluded: excludedUmaIdSet.has(member.umaId),
            allowTarget: slot !== slots[0],
          });
        });
      };
      const prepareBranchCandidate = (
        candidate: CapturedTrainedUma,
        branch: BranchKey,
      ) => {
        const members = [candidate, ...candidate.parents];
        const inheritanceFactors = members.flatMap(
          (member) => member.inheritanceFactors,
        );
        const { parent, grandparents } = branchConfigs[branch];
        const parentRoute = routeSettingForSlot(parent, candidate.umaId).route;
        const grandparentCompatibilityDetails = candidate.parents.map(
          (grandparent, index) => {
            const grandparentSlot = grandparents[index];
            const grandparentRoute = routeSettingForSlot(
              grandparentSlot,
              grandparent.umaId,
            ).route;
            const base = relationScore(
              targetId,
              candidate.umaId,
              grandparent.umaId,
            );
            const g1 = resolvedCommonG1(
              candidate.winSaddleIds.length
                ? candidate
                : trainedMemberForSlot(parent, candidate.umaId),
              parentRoute,
              grandparent.winSaddleIds.length
                ? grandparent
                : trainedMemberForSlot(grandparentSlot, grandparent.umaId),
              grandparentRoute,
            );
            return {
              total: base + g1.count * G1_COMPATIBILITY_POINTS,
            };
          },
        );
        const parentLocalCompatibility =
          relationScore(targetId, candidate.umaId) +
          grandparentCompatibilityDetails.reduce(
            (total, detail) => total + detail.total,
            0,
          );
        const probabilityFactors: Array<
          ProbabilityFactor & { parent: boolean }
        > = members.flatMap((member, index) =>
          probabilityTargetTypes.includes(member.factor.type)
            ? [
                {
                  type: member.factor.type,
                  stars: member.factor.stars,
                  compatibility:
                    index === 0
                      ? parentLocalCompatibility
                      : grandparentCompatibilityDetails[index - 1].total,
                  parent: index === 0,
                },
              ]
            : [],
        );
        const ancestorSources = candidate.parents.flatMap(
          (grandparent, index) =>
            grandparent.inheritanceFactors.map((factor) => ({
              factor,
              generation: 2 as const,
              compatibility: grandparentCompatibilityDetails[index].total,
            })),
        );
        return {
          candidate,
          identity: {
            parentId: candidate.umaId,
            parentSource: candidate.source,
            selectionIds: [candidate.selectionId],
            sources: [candidate.source],
            umaIds: members.map((member) => member.umaId),
          } satisfies CapturedReuseBranchIdentity,
          blueFactorTotals: capturedBlueFactorTotals(members),
          targetAvailability: effectiveCapturedFactorTargets.map(
            (factorTarget) =>
              inheritanceFactors.some((factor) =>
                capturedFactorMatchesTarget(
                  factor,
                  factorTarget,
                  successionFactorMeta,
                ),
              ),
          ),
          probabilityFactors,
          parentLocalCompatibility,
          ancestorTargetMissProbabilities: effectiveCapturedFactorTargets.map(
            (factorTarget) =>
              1 -
              capturedFactorTargetProbability(
                ancestorSources,
                factorTarget,
                successionFactorMeta,
              ),
          ),
        };
      };
      const paternalCandidates = calculationCapturedUmas
        .filter((candidate) => branchAcceptsCandidate(candidate, 'paternal'))
        .map((candidate) => prepareBranchCandidate(candidate, 'paternal'));
      const maternalCandidates = calculationCapturedUmas
        .filter((candidate) => branchAcceptsCandidate(candidate, 'maternal'))
        .map((candidate) => prepareBranchCandidate(candidate, 'maternal'));
      const candidateOrderKey = ({
        candidate,
      }: (typeof paternalCandidates)[number]) =>
        `${String(candidate.umaId).padStart(10, '0')}:${candidate.selectionId}`;
      const maternalOwnCandidates = maternalCandidates
        .filter(({ candidate }) => candidate.source === 'own')
        .sort((left, right) =>
          candidateOrderKey(left).localeCompare(candidateOrderKey(right)),
        );
      const maternalRentalCandidates = maternalCandidates.filter(
        ({ candidate }) => candidate.source === 'rental',
      );
      const pairRows = paternalCandidates
        .filter(
          ({ candidate }) =>
            capturedReusePairPolicy(candidate.source, branchesInterchangeable)
              .includePaternal,
        )
        .map((paternal) => {
          const pairPolicy = capturedReusePairPolicy(
            paternal.candidate.source,
            branchesInterchangeable,
          );
          const paternalOrderKey = candidateOrderKey(paternal);
          let low = 0;
          if (pairPolicy.canonicalizeOwnPair) {
            let high = maternalOwnCandidates.length;
            while (low < high) {
              const middle = Math.floor((low + high) / 2);
              if (
                candidateOrderKey(maternalOwnCandidates[middle]) <=
                paternalOrderKey
              ) {
                low = middle + 1;
              } else {
                high = middle;
              }
            }
          }
          const maternalRentalCount = pairPolicy.includeMaternalRentals
            ? maternalRentalCandidates.length
            : 0;
          return {
            paternal,
            maternalOwnStartIndex: low,
            maternalRentalCount,
            pairCount: maternalRentalCount + maternalOwnCandidates.length - low,
          };
        });
      const totalPairs = pairRows.reduce(
        (total, row) => total + row.pairCount,
        0,
      );
      const allowedPairKeys = new Set<string>();
      const probabilityCache = new Map<string, number>();
      const rankedPairCandidates: Array<{
        pairKey: string;
        combinedProbability: number;
        targetProbabilities: number[];
      }> = [];
      let positivePairCount = 0;
      let processedPairs = 0;
      let pairRowIndex = 0;
      let pairRowOffset = 0;
      const finishPreparation = () => {
        if (calculationRunToken.current !== runToken) return;
        rankedPairCandidates.forEach(({ pairKey }) =>
          allowedPairKeys.add(pairKey),
        );
        capturedReusePairFilterRef.current = {
          inputKey: requestedInputKey,
          allowedPairKeys,
          truncated: positivePairCount > allowedPairKeys.size,
        };
        setCalculationPairProgress({
          current: totalPairs,
          total: totalPairs,
        });
        setCalculationProgress(99);
        setCalculationInputKey(requestedInputKey);
        setCalculationRequestId((current) => current + 1);
      };
      const processBatch = () => {
        if (calculationRunToken.current !== runToken) return;
        const batchStartedAt = window.performance.now();
        const batchStartIndex = processedPairs;
        const batchEndIndex = Math.min(totalPairs, processedPairs + 500);
        while (
          processedPairs < batchEndIndex &&
          (processedPairs === batchStartIndex ||
            window.performance.now() - batchStartedAt < 12)
        ) {
          const pairRow = pairRows[pairRowIndex];
          if (!pairRow) break;
          const paternal = pairRow.paternal;
          const maternal =
            pairRowOffset < pairRow.maternalRentalCount
              ? maternalRentalCandidates[pairRowOffset]
              : maternalOwnCandidates[
                  pairRow.maternalOwnStartIndex +
                    pairRowOffset -
                    pairRow.maternalRentalCount
                ];
          processedPairs += 1;
          pairRowOffset += 1;
          if (pairRowOffset >= pairRow.pairCount) {
            pairRowIndex += 1;
            pairRowOffset = 0;
          }
          if (!paternal || !maternal) continue;
          if (
            !capturedReuseCombinationValid(paternal.identity, maternal.identity)
          ) {
            continue;
          }
          if (
            !capturedBlueFactorMinimumsSatisfied(capturedBlueFactorMinimums, [
              paternal.blueFactorTotals,
              maternal.blueFactorTotals,
            ])
          ) {
            continue;
          }
          if (
            effectiveCapturedFactorTargets.some(
              (_, index) =>
                !paternal.targetAvailability[index] &&
                !maternal.targetAvailability[index],
            )
          ) {
            continue;
          }
          if (
            !demandSatisfied(guaranteedFactorDemand, [
              ...paternal.probabilityFactors,
              ...maternal.probabilityFactors,
            ])
          ) {
            continue;
          }
          const parentPairCompatibility = parentPairScore(
            paternal.candidate.umaId,
            'father',
            maternal.candidate.umaId,
            'mother',
            paternal.candidate,
            maternal.candidate,
          ).total;
          const probabilityFactors = [
            ...paternal.probabilityFactors,
            ...maternal.probabilityFactors,
          ].map((factor) => ({
            type: factor.type,
            stars: factor.stars,
            compatibility:
              factor.compatibility +
              (factor.parent ? parentPairCompatibility : 0),
          }));
          const probabilityKey = probabilityFactors
            .map(
              (factor) =>
                `${factor.type}:${factor.stars}:${factor.compatibility}`,
            )
            .sort()
            .join('|');
          let probability = probabilityCache.get(probabilityKey);
          if (probability === undefined) {
            probability = probabilityOfReachingTargets(
              probabilityFactors,
              probabilityTargetTypes,
              probabilityRequiredRaises,
            );
            probabilityCache.set(probabilityKey, probability);
          }
          const targetProbabilities = effectiveCapturedFactorTargets.map(
            (factorTarget, targetIndex) => {
              const parentMissProbability = (prepared: typeof paternal) =>
                1 -
                capturedFactorTargetProbability(
                  prepared.candidate.inheritanceFactors.map((factor) => ({
                    factor,
                    generation: 1 as const,
                    compatibility:
                      prepared.parentLocalCompatibility +
                      parentPairCompatibility,
                  })),
                  factorTarget,
                  successionFactorMeta,
                );
              const missProbability =
                paternal.ancestorTargetMissProbabilities[targetIndex] *
                maternal.ancestorTargetMissProbabilities[targetIndex] *
                parentMissProbability(paternal) *
                parentMissProbability(maternal);
              return 1 - missProbability;
            },
          );
          if (targetProbabilities.some((value) => value <= 0)) continue;
          const combinedProbability = combinedSkillTargetProbability(
            probability,
            targetProbabilities,
          );
          if (combinedProbability <= 0) continue;
          const pairKey = `${paternal.candidate.selectionId}|${maternal.candidate.selectionId}`;
          positivePairCount += 1;
          const insertAt = rankedPairCandidates.findIndex((candidate) => {
            const comparison = compareCombinedProbabilityPriority(
              combinedProbability,
              targetProbabilities,
              candidate.combinedProbability,
              candidate.targetProbabilities,
            );
            return (
              comparison > 0 ||
              (comparison === 0 && pairKey < candidate.pairKey)
            );
          });
          const rankedCandidate = {
            pairKey,
            combinedProbability,
            targetProbabilities,
          };
          if (insertAt >= 0) {
            rankedPairCandidates.splice(insertAt, 0, rankedCandidate);
          } else if (rankedPairCandidates.length < MAX_EQUAL_MATCH_GROUPS) {
            rankedPairCandidates.push(rankedCandidate);
          }
          if (rankedPairCandidates.length > MAX_EQUAL_MATCH_GROUPS) {
            rankedPairCandidates.pop();
          }
        }
        setCalculationPairProgress({
          current: processedPairs,
          total: totalPairs,
        });
        if (processedPairs < totalPairs) {
          setCalculationProgress(
            Math.min(99, Math.floor((processedPairs * 100) / totalPairs)),
          );
          window.setTimeout(processBatch, 0);
          return;
        }
        finishPreparation();
      };
      if (totalPairs) {
        window.setTimeout(processBatch, 0);
      } else {
        finishPreparation();
      }
      return;
    }
    capturedReusePairFilterRef.current = undefined;
    setCalculationStage(1);
    setCalculationProgress(12);
    window.setTimeout(() => {
      if (calculationRunToken.current !== runToken) return;
      setCalculationStage(2);
      setCalculationProgress(32);
      window.setTimeout(() => {
        if (calculationRunToken.current !== runToken) return;
        setCalculationStage(3);
        setCalculationProgress(58);
        window.setTimeout(() => {
          if (calculationRunToken.current !== runToken) return;
          setCalculationInputKey(requestedInputKey);
          setCalculationRequestId((current) => current + 1);
        }, 100);
      }, 120);
    }, 120);
  };

  const updatePendingCapturedParent = (branch: BranchKey, umaId?: number) => {
    if (umaId && !umaById.has(umaId)) return;
    const { parent, grandparents } = branchConfigs[branch];
    calculationRunToken.current += 1;
    pendingCapturedRecalculationRef.current = true;
    setPendingCapturedParents((current) => {
      const next = { ...current };
      if (!umaId) {
        delete next[branch];
      } else {
        next[branch] = { umaId };
      }
      return next;
    });
    if (umaId) {
      setLineage((current) => {
        const next = { ...current, [parent]: umaId };
        grandparents.forEach((slot) => {
          next[slot] = 0;
        });
        return next;
      });
      setSlotRouteOverrides((current) => {
        const next = { ...current };
        grandparents.forEach((slot) => delete next[slot]);
        return next;
      });
      setTrainedUmaSettings((current) => {
        const next = { ...current };
        [parent, ...grandparents].forEach((slot) => delete next[slot]);
        return next;
      });
      setFixedDressSlots((current) => {
        const next = { ...current };
        [parent, ...grandparents].forEach((slot) => delete next[slot]);
        return next;
      });
    }
    capturedReusePairFilterRef.current = undefined;
    setCalculationInputKey('');
    setCalculationRequestId(0);
    setCompletedCalculation(undefined);
    setCalculationResultVisibleCount(CALCULATION_RESULT_LAZY_BATCH);
    setCalculationPairProgress({ current: 0, total: 0 });
    setIsCalculating(false);
    setCalculationProgress(0);
    setCalculationStage(0);
  };

  useEffect(() => {
    if (!pendingCapturedRecalculationRef.current || isCalculating || !target) {
      return;
    }
    pendingCapturedRecalculationRef.current = false;
    const timer = window.setTimeout(calculateOptimalDesign, 0);
    return () => window.clearTimeout(timer);
  }, [currentCalculationInputKey]);

  const updateLineage = (slot: LineageSlot, value: number) => {
    const changed = lineage[slot] !== value;
    setLineage((current) => ({ ...current, [slot]: value }));
    if (!changed) return;
    setSlotRouteOverrides((current) => {
      if (!current[slot]) return current;
      const next = { ...current };
      delete next[slot];
      return next;
    });
    setFixedDressSlots((current) => {
      if (!current[slot]) return current;
      const next = { ...current };
      delete next[slot];
      return next;
    });
    setTrainedUmaSettings((current) => {
      if (!current[slot]) return current;
      const next = { ...current };
      delete next[slot];
      return next;
    });
    if (slot === 'father' || slot === 'mother') {
      const branch: BranchKey = slot === 'father' ? 'paternal' : 'maternal';
      setPendingCapturedParents((current) => {
        if (!current[branch] || current[branch]?.umaId === value)
          return current;
        const next = { ...current };
        delete next[branch];
        return next;
      });
    }
  };

  const clearLineageSetting = (slot: LineageSlot) => {
    const clearedSlots = [
      slot,
      ...(trainedUmaSettings[slot] ? SLOT_UPSTREAM_SLOTS[slot] || [] : []),
    ];
    setLineage((current) => {
      const next = { ...current };
      clearedSlots.forEach((item) => {
        next[item] = 0;
      });
      return next;
    });
    setSlotRouteOverrides((current) => {
      const next = { ...current };
      clearedSlots.forEach((item) => delete next[item]);
      return next;
    });
    setTrainedUmaSettings((current) => {
      if (!current[slot]) return current;
      const next = { ...current };
      delete next[slot];
      return next;
    });
    setFixedDressSlots((current) => {
      const next = { ...current };
      clearedSlots.forEach((item) => delete next[item]);
      return next;
    });
    const branch =
      slot === 'father'
        ? 'paternal'
        : slot === 'mother'
          ? 'maternal'
          : undefined;
    if (branch) {
      setPendingCapturedParents((current) => {
        if (!current[branch]) return current;
        const next = { ...current };
        delete next[branch];
        return next;
      });
    }
  };

  const clearTrainedUmaFill = (slot: LineageSlot) => {
    const setting = trainedUmaSettings[slot];
    if (!setting) return;
    const upstreamSlots = SLOT_UPSTREAM_SLOTS[slot] || [];
    setTrainedUmaSettings((current) => {
      const next = { ...current };
      delete next[slot];
      upstreamSlots.forEach((upstreamSlot) => delete next[upstreamSlot]);
      return next;
    });
    setLineage((current) => {
      const next = { ...current, [slot]: setting.self.umaId };
      upstreamSlots.forEach((upstreamSlot) => {
        next[upstreamSlot] = 0;
      });
      return next;
    });
    setSlotRouteOverrides((current) => {
      const next = { ...current };
      upstreamSlots.forEach((upstreamSlot) => delete next[upstreamSlot]);
      return next;
    });
    setFixedDressSlots((current) => {
      const next = { ...current };
      delete next[slot];
      upstreamSlots.forEach((upstreamSlot) => delete next[upstreamSlot]);
      return next;
    });
  };

  const lineageSlotFromDragEvent = (event: ReactDragEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return null;
    const rawSlot = target.closest<HTMLElement>('[data-lineage-slot]')?.dataset
      .lineageSlot;
    return rawSlot && rawSlot in INITIAL_LINEAGE
      ? (rawSlot as LineageSlot)
      : null;
  };

  const clearLineageDragState = () => {
    setDraggedLineageSlot(null);
    setLineageDropSlot(null);
  };

  const handleLineageDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    const slot = lineageSlotFromDragEvent(event);
    if (!slot || !lineage[slot]) {
      event.preventDefault();
      return;
    }
    setDraggedLineageSlot(slot);
    setLineageDropSlot(null);
    event.dataTransfer?.setData('text/x-uma-lineage-slot', slot);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      const eventTarget = event.target;
      const slotElement =
        eventTarget instanceof Element
          ? eventTarget.closest<HTMLElement>('[data-lineage-slot]')
          : null;
      const trigger = slotElement?.querySelector<HTMLElement>(
        '.successionUmaTrigger',
      );
      if (trigger) {
        const preview = trigger.cloneNode(true) as HTMLElement;
        const bounds = trigger.getBoundingClientRect();
        preview.classList.add('successionLineageDragPreview');
        preview.style.width = `${bounds.width}px`;
        preview.setAttribute('aria-hidden', 'true');
        document.body.appendChild(preview);
        event.dataTransfer.setDragImage(
          preview,
          Math.min(bounds.width / 2, 52),
          Math.min(bounds.height / 2, 34),
        );
        window.setTimeout(() => preview.remove(), 0);
      }
    }
  };

  const handleLineageDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const slot = lineageSlotFromDragEvent(event);
    if (!draggedLineageSlot || !slot || slot === draggedLineageSlot) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (lineageDropSlot !== slot) setLineageDropSlot(slot);
  };

  const handleLineageDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const targetSlot = lineageSlotFromDragEvent(event);
    const rawSource =
      event.dataTransfer?.getData('text/x-uma-lineage-slot') ||
      draggedLineageSlot;
    const sourceSlot =
      rawSource && rawSource in INITIAL_LINEAGE
        ? (rawSource as LineageSlot)
        : null;
    if (!sourceSlot || !targetSlot || sourceSlot === targetSlot) {
      clearLineageDragState();
      return;
    }
    event.preventDefault();
    setLineage((current) => ({
      ...current,
      [sourceSlot]: current[targetSlot],
      [targetSlot]: current[sourceSlot],
    }));
    setSlotRouteOverrides((current) => ({
      ...current,
      [sourceSlot]: current[targetSlot],
      [targetSlot]: current[sourceSlot],
    }));
    setTrainedUmaSettings((current) => ({
      ...current,
      [sourceSlot]: current[targetSlot],
      [targetSlot]: current[sourceSlot],
    }));
    setFixedDressSlots((current) => ({
      ...current,
      [sourceSlot]: current[targetSlot],
      [targetSlot]: current[sourceSlot],
    }));
    if (
      sourceSlot === 'father' ||
      sourceSlot === 'mother' ||
      targetSlot === 'father' ||
      targetSlot === 'mother'
    ) {
      setPendingCapturedParents({});
    }
    clearLineageDragState();
  };

  const saveTrainedUmaSetting = (
    slot: LineageSlot,
    setting: TrainedUmaSetting,
  ) => {
    const upstreamSlots = SLOT_UPSTREAM_SLOTS[slot] || [];
    setTrainedUmaSettings((current) => {
      const next = { ...current, [slot]: setting };
      upstreamSlots.forEach((upstreamSlot) => delete next[upstreamSlot]);
      return next;
    });
    setFixedDressSlots((current) => {
      const next = { ...current };
      delete next[slot];
      upstreamSlots.forEach((upstreamSlot) => delete next[upstreamSlot]);
      return next;
    });
    setLineage((current) => {
      const next = { ...current, [slot]: setting.self.umaId };
      upstreamSlots.forEach((upstreamSlot, index) => {
        next[upstreamSlot] = setting.parents[index].umaId;
      });
      return next;
    });
    setSlotRouteOverrides((current) => {
      const next = {
        ...current,
        [slot]: {
          routeId: setting.self.routeId,
          minimums: { ...DEFAULT_APTITUDE_MINIMUMS },
        },
      };
      upstreamSlots.forEach((upstreamSlot, index) => {
        next[upstreamSlot] = {
          routeId: setting.parents[index].routeId,
          minimums: { ...DEFAULT_APTITUDE_MINIMUMS },
        };
      });
      return next;
    });
    if (slot === 'father' || slot === 'mother') {
      const branch: BranchKey = slot === 'father' ? 'paternal' : 'maternal';
      setPendingCapturedParents((current) => {
        if (!current[branch]) return current;
        const next = { ...current };
        delete next[branch];
        return next;
      });
    }
  };

  const updateSlotRoute = (slot: LineageSlot, routeId: string) => {
    const effective = routeSettingForSlot(slot);
    const uma = umaById.get(lineage[slot]);
    const nextRoute = ROUTES.find((route) => route.id === routeId) || ROUTES[0];
    setSlotRouteOverrides((current) => {
      const sourceMinimums = current[slot]?.minimums || effective.minimums;
      return {
        ...current,
        [slot]: {
          routeId,
          minimums: uma
            ? fitMinimumsForUma(sourceMinimums, uma, nextRoute)
            : { ...sourceMinimums },
        },
      };
    });
  };

  const updateSlotRouteMinimum = (
    slot: LineageSlot,
    type: AptitudeKey,
    value: number,
  ) => {
    const effective = routeSettingForSlot(slot);
    const uma = umaById.get(lineage[slot]);
    const limitedValue = uma
      ? Math.max(
          minimumRouteRank(uma.aptitudes[type]),
          Math.min(value, maximumInheritedRank(uma.aptitudes[type])),
        )
      : value;
    const nextMinimums = {
      ...effective.minimums,
      [type]: limitedValue,
    };
    setSlotRouteOverrides((current) => ({
      ...current,
      [slot]: {
        routeId: current[slot]?.routeId || effective.route.id,
        minimums: uma
          ? fitMinimumsForUma(nextMinimums, uma, effective.route)
          : nextMinimums,
      },
    }));
  };

  const resetSlotRoute = (slot: LineageSlot) => {
    setSlotRouteOverrides((current) => {
      if (!current[slot]) return current;
      const next = { ...current };
      delete next[slot];
      return next;
    });
  };

  const clearAllUmaSelections = () => {
    calculationRunToken.current += 1;
    setTargetId(0);
    setLineage({ ...INITIAL_LINEAGE });
    setSlotRouteOverrides({});
    setTrainedUmaSettings({});
    setPendingCapturedParents({});
    setFixedDressSlots({});
    setInheritanceTargets({});
    setProbabilityTargetRanks({});
    setConfiguredProbabilityTargetTypes([]);
    setCalculationInputKey('');
    setCalculationRequestId(0);
    setCompletedCalculation(undefined);
    setIsCalculating(false);
    setCalculationProgress(0);
    setCalculationStage(0);
  };

  const updateTarget = (value: number) => {
    if (!value) {
      clearAllUmaSelections();
      return;
    }
    setTargetId(value);
    setPendingCapturedParents({});
    setProbabilityTargetRanks({});
    setConfiguredProbabilityTargetTypes([]);
    const nextTarget = umaById.get(value);
    setInheritanceTargets((current) => {
      if (!nextTarget) return {};
      const next: InheritanceTargets = {};
      inheritanceAptitudes.forEach((type) => {
        const previousBase =
          target?.aptitudes[type] ?? nextTarget.aptitudes[type];
        const raises = Math.max(
          1,
          (Number(current[type]) || previousBase + 1) - previousBase,
        );
        const nextBase = nextTarget.aptitudes[type];
        const targetRank = Math.min(7, nextBase + raises);
        if (targetRank > nextBase) next[type] = targetRank;
      });
      return next;
    });
  };

  const toggleInheritanceAptitude = (type: FactorKey) => {
    const active = inheritanceAptitudes.includes(type);
    if (active) {
      setInheritanceAptitudes((current) =>
        current.filter((item) => item !== type),
      );
      setInheritanceTargets((current) => {
        const next = { ...current };
        delete next[type];
        return next;
      });
      setConfiguredProbabilityTargetTypes((current) =>
        current.filter((item) => item !== type),
      );
      return;
    }
    if (!target) return;
    const allocations = inheritanceAllocation(
      target,
      inheritanceAptitudes,
      inheritanceTargets,
    );
    const usedSlots = allocations.reduce((sum, item) => sum + item.slots, 0);
    if (usedSlots + 1 > MAX_INHERITANCE_SLOTS) {
      return;
    }
    setInheritanceAptitudes((current) => [...current, type]);
    if (target.aptitudes[type] < 7) {
      setInheritanceTargets((current) => ({
        ...current,
        [type]: target.aptitudes[type] + 1,
      }));
    }
  };

  const configureProbabilityTarget = (type: FactorKey, rank: number) => {
    const guaranteed = targetInheritanceAllocations.find(
      (item) => item.type === type,
    )?.target;
    if (guaranteed === undefined || rank < guaranteed || rank > 8) return;
    setProbabilityTargetRanks((current) => ({ ...current, [type]: rank }));
    setConfiguredProbabilityTargetTypes((current) =>
      current.includes(type) ? current : [...current, type],
    );
  };

  const configureInheritanceAptitude = (type: FactorKey, rank: number) => {
    if (!target || rank <= target.aptitudes[type]) return;
    const nextSelected = inheritanceAptitudes.includes(type)
      ? inheritanceAptitudes
      : [...inheritanceAptitudes, type];
    const nextTargets = { ...inheritanceTargets, [type]: rank };
    const totals = inheritanceAllocation(target, nextSelected, nextTargets);
    const usedSlots = totals.reduce((sum, item) => sum + item.slots, 0);
    if (usedSlots > MAX_INHERITANCE_SLOTS) {
      return;
    }
    setInheritanceAptitudes(nextSelected);
    setInheritanceTargets(nextTargets);
  };

  const toggleExcludedUma = (umaId: number) => {
    if (!umaById.has(umaId)) return;
    setExcludedUmaIds((current) =>
      current.includes(umaId)
        ? current.filter((id) => id !== umaId)
        : [...current, umaId],
    );
  };

  const toggleExcludedCapturedUma = (selectionId: string) => {
    if (!selectionId) return;
    setExcludedCapturedSelectionIds((current) =>
      current.includes(selectionId)
        ? current.filter((id) => id !== selectionId)
        : [...current, selectionId],
    );
  };

  const resetCalculationSettings = () => {
    calculationRunToken.current += 1;
    setInheritanceAptitudes([...INITIAL_INHERITANCE_APTITUDES]);
    setAllowInRaceFactorJump(false);
    setInRaceFactorJumpMinimumRank(6);
    setProbabilityTargetRanks({});
    setConfiguredProbabilityTargetTypes([]);
    setExcludedUmaIds([]);
    setExcludedCapturedSelectionIds([]);
    setCapturedReuseMode('off');
    setPendingCapturedParents({});
    setDisableCapturedRental(false);
    setCapturedBlueFactorMinimums({
      ...INITIAL_CAPTURED_BLUE_FACTOR_MINIMUMS,
    });
    setCapturedFactorTargets([]);
    setCapturedSkillPickerOpen(false);
    setCalculationInputKey('');
    setCalculationRequestId(0);
    setCompletedCalculation(undefined);
    setCalculationResultVisibleCount(CALCULATION_RESULT_LAZY_BATCH);
    setCalculationPairProgress({ current: 0, total: 0 });
    setCalculationProgress(0);
    setCalculationStage(0);

    if (target) {
      const nextTargets: InheritanceTargets = {};
      INITIAL_INHERITANCE_APTITUDES.forEach((type) => {
        if (target.aptitudes[type] < 7) {
          nextTargets[type] = target.aptitudes[type] + 1;
        }
      });
      setInheritanceTargets(nextTargets);
    } else {
      setInheritanceTargets({ ...INITIAL_INHERITANCE_TARGETS });
    }
  };

  const resetLineage = () => {
    calculationRunToken.current += 1;
    setLineage({ ...INITIAL_LINEAGE });
    setRoutes({ ...INITIAL_ROUTES });
    setRouteMinimums({
      paternal: { ...INITIAL_ROUTE_MINIMUMS.paternal },
      maternal: { ...INITIAL_ROUTE_MINIMUMS.maternal },
    });
    setSlotRouteOverrides({});
    setTrainedUmaSettings({});
    setPendingCapturedParents({});
    setFixedDressSlots({});
    setInheritanceAptitudes([...INITIAL_INHERITANCE_APTITUDES]);
    setAllowInRaceFactorJump(false);
    setInRaceFactorJumpMinimumRank(6);
    setProbabilityTargetRanks({});
    setConfiguredProbabilityTargetTypes([]);
    setCalculationInputKey('');
    setCalculationRequestId(0);
    setCompletedCalculation(undefined);
    setIsCalculating(false);
    setCalculationProgress(0);
    setCalculationStage(0);
    if (target) {
      const nextTargets: InheritanceTargets = {};
      INITIAL_INHERITANCE_APTITUDES.forEach((type) => {
        if (target.aptitudes[type] < 7) {
          nextTargets[type] = target.aptitudes[type] + 1;
        }
      });
      setInheritanceTargets(nextTargets);
    } else {
      setInheritanceTargets({ ...INITIAL_INHERITANCE_TARGETS });
    }
  };

  const inheritedTrainedMemberForSlot = (slot: LineageSlot) => {
    const mappings: Partial<
      Record<LineageSlot, { parent: LineageSlot; index: 0 | 1 }>
    > = {
      paternalA: { parent: 'father', index: 0 },
      paternalB: { parent: 'father', index: 1 },
      maternalA: { parent: 'mother', index: 0 },
      maternalB: { parent: 'mother', index: 1 },
    };
    const mapping = mappings[slot];
    if (!mapping) return undefined;
    const parentSetting = trainedUmaSettings[mapping.parent];
    if (!parentSetting) return undefined;
    return {
      member: parentSetting.parents[mapping.index],
      sourceLabel: SLOT_LABELS[mapping.parent],
    };
  };
  const trainedModalExcludedIds = (slot: LineageSlot) => {
    const replacedSlots = new Set([slot, ...(SLOT_UPSTREAM_SLOTS[slot] || [])]);
    const remainingLineage = { ...lineage };
    replacedSlots.forEach((replacedSlot) => {
      remainingLineage[replacedSlot] = 0;
    });
    return lineageSlotExcludedUmaIds(targetId, remainingLineage, slot);
  };
  const capturedCompatibilityPreviews = (
    slot: LineageSlot,
    candidate: CapturedTrainedUma,
  ): CapturedCompatibilityPreview[] => {
    if (!targetId) return [];
    const isParentSlot = slot === 'father' || slot === 'mother';
    const routeCompatibility = (route: Route) => {
      const detailed = detailedCommonG1Count(
        candidate.winSaddleIds,
        route.winSaddleIds,
        successionG1SaddleIds,
      );
      return {
        count: detailed ?? route.g1Count,
        detailed: detailed !== undefined,
      };
    };
    if (isParentSlot) {
      const branch = branchForSlot(slot);
      const route = routeSettingForSlot(slot, candidate.umaId).route;
      const coParentSlot: LineageSlot =
        branch === 'paternal' ? 'mother' : 'father';
      const coParentId = lineage[coParentSlot];
      const coParentPair = coParentId
        ? parentPairScore(
            candidate.umaId,
            slot,
            coParentId,
            coParentSlot,
            candidate,
          )
        : {
            base: 0,
            g1Count: 0,
            g1Source: 'route' as const,
            total: 0,
          };
      const ancestorBase = candidate.parents.reduce(
        (total, parent) =>
          total + relationScore(targetId, candidate.umaId, parent.umaId),
        0,
      );
      const base =
        relationScore(targetId, candidate.umaId) +
        coParentPair.base +
        ancestorBase;
      const ancestorG1Details = candidate.parents.map((parent) => {
        const exact = detailedCommonG1Count(
          candidate.winSaddleIds,
          parent.winSaddleIds,
          successionG1SaddleIds,
        );
        const fallback = routeCompatibility(route);
        return {
          label: `和${UMDB.cards[parent.cardId]?.name || parent.name}的胜鞍`,
          count: exact ?? fallback.count,
          detailed: exact !== undefined,
        };
      });
      const g1Details = [
        ...(coParentId
          ? [
              {
                label: `和另一亲代${umaById.get(coParentId)?.name || ''}的胜鞍`,
                count: coParentPair.g1Count,
                detailed: coParentPair.g1Source === 'detailed',
              },
            ]
          : []),
        ...ancestorG1Details,
      ];
      const g1Count = g1Details.reduce(
        (total, detail) => total + detail.count,
        0,
      );
      return [
        {
          label: `${route.shortName}当前位置`,
          base,
          g1Count,
          total:
            base +
            winSaddleCompatibilityBonus(
              g1Details.map((detail) => detail.count),
            ),
          detailed: g1Details.every((detail) => detail.detailed),
          g1Details,
        },
      ];
    }

    const parentSlot: LineageSlot =
      slot === 'paternalA' || slot === 'paternalB' ? 'father' : 'mother';
    const parentId = lineage[parentSlot];
    const base = relationScore(targetId, parentId, candidate.umaId);
    const parentMember = trainedMemberForSlot(parentSlot, parentId);
    const exact = detailedCommonG1Count(
      parentMember?.winSaddleIds,
      candidate.winSaddleIds,
      successionG1SaddleIds,
    );
    if (exact !== undefined) {
      return [
        {
          label: `和${umaById.get(parentId)?.name || '父辈'}的胜鞍`,
          base,
          g1Count: exact,
          total: base + exact * G1_COMPATIBILITY_POINTS,
          detailed: true,
        },
      ];
    }
    return ROUTES.filter((route) => route.id !== 'none').map((route) => {
      const g1 = routeCompatibility(route);
      return {
        label: `父辈按${route.shortName}`,
        base,
        g1Count: g1.count,
        total: base + g1.count * G1_COMPATIBILITY_POINTS,
        detailed: g1.detailed,
      };
    });
  };

  const capturedMatchScore = (
    candidate: CapturedTrainedUma,
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ): CapturedMatchScore => {
    const branch: BranchKey = position.code.startsWith('A')
      ? 'paternal'
      : 'maternal';
    const { parent: parentSlot, grandparents } = branchConfigs[branch];
    const parentCode = SLOT_CODES[parentSlot];
    let compatibility = 0;
    let g1Count = 0;

    if (position.generation === 1) {
      const coParentCode = branch === 'paternal' ? 'B' : 'A';
      const coParentPosition = design.positions.find(
        (item) => item.code === coParentCode,
      );
      const coParentId = coParentPosition?.uma?.id || 0;
      const coParentSlot: LineageSlot =
        branch === 'paternal' ? 'mother' : 'father';
      const parentRoute = routeSettingForSlot(
        parentSlot,
        candidate.umaId,
      ).route;
      const parentPair = parentPairScore(
        candidate.umaId,
        parentSlot,
        coParentId,
        coParentSlot,
        candidate,
        coParentPosition,
      );
      compatibility =
        relationScore(targetId, candidate.umaId) + parentPair.total;
      g1Count = parentPair.g1Count;
      candidate.parents.forEach((grandparent, index) => {
        const grandparentRoute = routeSettingForSlot(
          grandparents[index],
          grandparent.umaId,
        ).route;
        const g1 = resolvedCommonG1(
          candidate,
          parentRoute,
          grandparent,
          grandparentRoute,
        );
        g1Count += g1.count;
        compatibility +=
          relationScore(targetId, candidate.umaId, grandparent.umaId) +
          g1.count * G1_COMPATIBILITY_POINTS;
      });
    } else {
      const parentPosition = design.positions.find(
        (item) => item.code === parentCode,
      );
      const parentId = parentPosition?.uma?.id || 0;
      const grandparentSlot = position.code.endsWith('A')
        ? grandparents[0]
        : grandparents[1];
      const parentRoute = routeSettingForSlot(parentSlot, parentId).route;
      const grandparentRoute = routeSettingForSlot(
        grandparentSlot,
        candidate.umaId,
      ).route;
      const parentMember = parentPosition?.winSaddleIds?.length
        ? parentPosition
        : trainedMemberForSlot(parentSlot, parentId);
      const g1 = resolvedCommonG1(
        parentMember,
        parentRoute,
        candidate,
        grandparentRoute,
      );
      g1Count = g1.count;
      compatibility =
        relationScore(targetId, parentId, candidate.umaId) +
        g1.count * G1_COMPATIBILITY_POINTS;
    }

    return {
      compatibility,
      g1Count,
      probability: probabilityAtLeastOnce(
        redFactorInheritanceProbability(candidate.factor.stars, compatibility),
      ),
    };
  };

  const showCapturedMatchesForMode = capturedReuseMode === 'off';

  const rankPositionAlternatives = (
    position: CompleteDesignPosition,
    design: CompleteFactorDesign,
  ): RankedPositionAlternative[] => {
    const slot = CODE_TO_SLOT[position.code];
    if (!slot || !targetId) return [];
    const branch: BranchKey = position.code.startsWith('A')
      ? 'paternal'
      : 'maternal';
    const { parent: parentSlot, grandparents } = branchConfigs[branch];
    const parentCode = SLOT_CODES[parentSlot];
    const grandparentCodes = grandparents.map((gSlot) => SLOT_CODES[gSlot]);
    const coParentCode = branch === 'paternal' ? 'B' : 'A';
    const coParentSlot: LineageSlot =
      branch === 'paternal' ? 'mother' : 'father';
    const coParentPosition = design.positions.find(
      (item) => item.code === coParentCode,
    );
    const coParentId = coParentPosition?.uma?.id || 0;
    const parentPosition = design.positions.find(
      (item) => item.code === parentCode,
    );
    const parentId = parentPosition?.uma?.id || 0;
    const grandparentPositions = grandparentCodes.map((code) =>
      design.positions.find((item) => item.code === code),
    );

    if (position.capturedSelectionId) {
      const siblingCode =
        position.code === grandparentCodes[0]
          ? grandparentCodes[1]
          : grandparentCodes[0];
      const siblingId =
        design.positions.find((item) => item.code === siblingCode)?.uma?.id ||
        0;
      const pool = calculationCapturedUmas.length
        ? calculationCapturedUmas
        : capturedUmas;
      return pool
        .filter((candidate) => {
          const isCurrent =
            candidate.selectionId === position.capturedSelectionId;
          if (isCurrent) return true;
          if (
            excludedUmaIdSet.has(candidate.umaId) ||
            excludedCapturedSelectionIdSet.has(candidate.selectionId)
          ) {
            return false;
          }
          if (position.generation === 1) {
            if (candidate.umaId === targetId || candidate.umaId === coParentId) {
              return false;
            }
            const memberIds = [
              candidate.umaId,
              candidate.parents[0].umaId,
              candidate.parents[1].umaId,
            ];
            return new Set(memberIds).size === 3;
          }
          return (
            candidate.umaId !== parentId && candidate.umaId !== siblingId
          );
        })
        .map(
          (candidate): RankedCapturedPositionAlternative => ({
            kind: 'captured',
            slot,
            candidate,
            score: capturedMatchScore(candidate, position, design),
            isCurrent: candidate.selectionId === position.capturedSelectionId,
          }),
        )
        .sort(
          (left, right) =>
            right.score.probability - left.score.probability ||
            right.score.compatibility - left.score.compatibility ||
            right.candidate.factor.stars - left.candidate.factor.stars ||
            right.candidate.rankScore - left.candidate.rankScore ||
            left.candidate.selectionId.localeCompare(
              right.candidate.selectionId,
            ),
        );
    }

    const disallowedIds = new Set<number>();
    if (position.generation === 1) {
      disallowedIds.add(targetId);
      if (coParentId) disallowedIds.add(coParentId);
      grandparentPositions.forEach((gp) => {
        if (gp?.uma?.id) disallowedIds.add(gp.uma.id);
      });
    } else {
      if (parentId) disallowedIds.add(parentId);
      const siblingCode =
        position.code === grandparentCodes[0]
          ? grandparentCodes[1]
          : grandparentCodes[0];
      const siblingId =
        design.positions.find((item) => item.code === siblingCode)?.uma?.id ||
        0;
      if (siblingId) disallowedIds.add(siblingId);
    }

    const reqSelfType = effectivePositionMinimumRequirement(position).self?.type;
    const producedType =
      reqSelfType ??
      (position.factor.free || position.factor.unconstrained
        ? undefined
        : position.factor.type);
    const factorProductionMinRank = allowInRaceFactorJump
      ? inRaceFactorJumpMinimumRank
      : 7;
    const factorStars = position.factor.stars || 3;

    const twoSlotPairs = (types: FactorKey[]) => {
      const pool = types.length ? types : (['turf'] as FactorKey[]);
      const pairs: Array<[FactorAssignment, FactorAssignment]> = [];
      for (let i = 0; i < pool.length; i += 1) {
        for (let j = i; j < pool.length; j += 1) {
          pairs.push([
            { type: pool[i], stars: 3 },
            { type: pool[j], stars: 3 },
          ]);
        }
      }
      return pairs;
    };

    type SolvedBranchGreat = {
      minimumDemand: FactorDemand;
      cumulativeDemand: FactorDemand;
      usedSlots: number;
      freeSlots: number;
      minParentStars: number;
    };

    const usedSlotsForUpstream = (
      candDemand: FactorDemand,
      minDemand: FactorDemand,
      cumDemand: FactorDemand,
    ) => {
      const combined: FactorDemand = {};
      ALL_APTITUDES.forEach((type) => {
        const total = Math.max(
          candDemand[type] || 0,
          (minDemand[type] || 0) + (cumDemand[type] || 0),
        );
        if (total > 0) combined[type] = total;
      });
      return demandSlotCount(combined);
    };

    const solveBranchGreatSlots = (
      parentRem: FactorDemand,
      firstGpDemand: FactorDemand,
      secondGpDemand: FactorDemand,
      firstFixedParents?: [FactorAssignment, FactorAssignment],
      secondFixedParents?: [FactorAssignment, FactorAssignment],
    ): SolvedBranchGreat | null => {
      const universe = ALL_APTITUDES.filter(
        (type) =>
          (parentRem[type] || 0) > 0 ||
          (firstGpDemand[type] || 0) > 0 ||
          (secondGpDemand[type] || 0) > 0,
      );
      const firstChoices: Array<[FactorAssignment, FactorAssignment]> =
        firstFixedParents
          ? [firstFixedParents]
          : twoSlotPairs(universe).filter(
              (pair) =>
                demandSlotCount(remainingFactorDemand(firstGpDemand, pair)) <=
                4,
            );
      if (!firstChoices.length) return null;
      const secondChoices: Array<[FactorAssignment, FactorAssignment]> =
        secondFixedParents
          ? [secondFixedParents]
          : twoSlotPairs(universe).filter(
              (pair) =>
                demandSlotCount(remainingFactorDemand(secondGpDemand, pair)) <=
                4,
            );
      if (!secondChoices.length) return null;

      let best: SolvedBranchGreat | null = null;
      for (const firstPair of firstChoices) {
        const remAfterFirst = remainingFactorDemand(parentRem, firstPair);
        if (!secondFixedParents && demandSlotCount(remAfterFirst) > 2) continue;
        for (const secondPair of secondChoices) {
          if (!demandSatisfied(remAfterFirst, secondPair)) continue;
          const minimumDemand = remainingFactorDemand(parentRem, secondPair);
          const minParentFactors = ALL_APTITUDES.filter(
            (type) => (minimumDemand[type] || 0) > 0,
          ).map((type) => ({
            type,
            stars: minimumDemand[type]!,
          }));
          const cumulativeDemand = remainingFactorDemand(
            firstGpDemand,
            minParentFactors,
          );
          const usedSlots = usedSlotsForUpstream(
            firstGpDemand,
            minimumDemand,
            cumulativeDemand,
          );
          const freeSlots = Math.max(0, MAX_INHERITANCE_SLOTS - usedSlots);
          const minParentStars = ALL_APTITUDES.reduce(
            (sum, type) => sum + (minimumDemand[type] || 0),
            0,
          );
          if (
            !best ||
            usedSlots < best.usedSlots ||
            (usedSlots === best.usedSlots &&
              minParentStars < best.minParentStars)
          ) {
            best = {
              minimumDemand,
              cumulativeDemand,
              usedSlots,
              freeSlots,
              minParentStars,
            };
          }
        }
      }
      return best;
    };

    const sibIndex = position.code === grandparentCodes[0] ? 1 : 0;
    const sibSlot = grandparents[sibIndex];
    const sibPosition = grandparentPositions[sibIndex];
    const sibTrained =
      capturedReuseMode === 'off' ? trainedUmaSettings[sibSlot] : undefined;
    const sibFixedParents: [FactorAssignment, FactorAssignment] | undefined =
      sibTrained
        ? [
            {
              type: sibTrained.parents[0].factor.type,
              stars: sibTrained.parents[0].factor.stars,
            },
            {
              type: sibTrained.parents[1].factor.type,
              stars: sibTrained.parents[1].factor.stars,
            },
          ]
        : undefined;
    const parentTrained =
      capturedReuseMode === 'off' ? trainedUmaSettings[parentSlot] : undefined;
    const parentCardDemand: FactorDemand | undefined = (() => {
      if (position.generation !== 2) return undefined;
      if (parentTrained || parentPosition?.trainedFill) return {};
      const activeParentUma =
        umaById.get(lineage[parentSlot]) || parentPosition?.uma;
      if (!activeParentUma) return undefined;
      const pSetting = routeSettingForSlot(parentSlot, activeParentUma.id);
      const pProduced =
        parentPosition?.factor && !parentPosition.factor.unconstrained
          ? parentPosition.factor.type
          : undefined;
      return factorDemandForUma(
        activeParentUma,
        pSetting.route,
        pSetting.minimums,
        pProduced,
        factorProductionMinRank,
      ).demand;
    })();
    const sibDemandForCheck: FactorDemand = (() => {
      if (
        position.generation !== 2 ||
        sibTrained ||
        sibPosition?.trainedFill ||
        !sibPosition?.uma
      ) {
        return {};
      }
      const sSetting = routeSettingForSlot(sibSlot, sibPosition.uma.id);
      const sProduced =
        sibPosition.factor && !sibPosition.factor.unconstrained
          ? sibPosition.factor.type
          : undefined;
      return factorDemandForUma(
        sibPosition.uma,
        sSetting.route,
        sSetting.minimums,
        sProduced,
        factorProductionMinRank,
      ).demand;
    })();
    const currentParentPairTotal =
      position.generation === 1 && parentId && coParentId
        ? parentPairScore(
            parentId,
            parentSlot,
            coParentId,
            coParentSlot,
            parentPosition,
            coParentPosition,
          ).total
        : 0;

    const probabilityRaiseTypes = probabilityTargetTypes.filter(
      (type) => (probabilityRequiredRaises[type] || 0) > 0,
    );
    const otherFivePositions = design.positions.filter(
      (item) => item.generation <= 2 && item.code !== position.code,
    );
    const forcedTargetType = ALL_APTITUDES.find((type) => {
      const need = guaranteedFactorDemand[type] || 0;
      if (need <= 0) return false;
      const otherFiveMax = otherFivePositions.reduce(
        (sum, item) =>
          sum +
          (!item.factor.free &&
          !item.factor.unconstrained &&
          item.factor.type === type
            ? item.factor.stars
            : 0),
        0,
      );
      return need > otherFiveMax;
    });
    const forcedTargetMinStars = forcedTargetType
      ? Math.min(
          3,
          Math.max(
            1,
            (guaranteedFactorDemand[forcedTargetType] || 0) -
              otherFivePositions.reduce(
                (sum, item) =>
                  sum +
                  (!item.factor.free &&
                  !item.factor.unconstrained &&
                  item.factor.type === forcedTargetType
                    ? item.factor.stars
                    : 0),
                0,
              ),
          ),
        )
      : 0;

    const results: RankedUmaPositionAlternative[] = [];
    data.umas.forEach((candidate) => {
      const isCurrent = candidate.id === position.uma?.id;
      if (!isCurrent && disallowedIds.has(candidate.id)) return;
      if (!isCurrent && excludedUmaIdSet.has(candidate.id)) return;
      const setting = routeSettingForSlot(slot, candidate.id);
      const baseRouteRequirement = factorDemandForUma(
        candidate,
        setting.route,
        setting.minimums,
        undefined,
        factorProductionMinRank,
      );
      if (
        !isCurrent &&
        (baseRouteRequirement.impossible.length > 0 ||
          demandSlotCount(baseRouteRequirement.demand) > MAX_INHERITANCE_SLOTS)
      ) {
        return;
      }

      let compatibility = 0;
      let g1Count = 0;
      const updatedCompatByCode = new Map<string, number>(
        design.positions
          .filter((item) => item.generation <= 2)
          .map((item) => [item.code, item.compatibility ?? 0]),
      );
      if (position.generation === 1) {
        const parentMember = trainedMemberForSlot(parentSlot, candidate.id);
        const parentPair = coParentId
          ? parentPairScore(
              candidate.id,
              parentSlot,
              coParentId,
              coParentSlot,
              parentMember,
              coParentPosition,
            )
          : { total: 0, g1Count: 0 };
        compatibility = relationScore(targetId, candidate.id) + parentPair.total;
        g1Count = parentPair.g1Count;
        grandparentPositions.forEach((gp, idx) => {
          const gpId = gp?.uma?.id || 0;
          if (!gpId) return;
          const gpSlot = grandparents[idx];
          const gpRoute = routeSettingForSlot(gpSlot, gpId).route;
          const gpMember = gp?.winSaddleIds?.length
            ? gp
            : trainedMemberForSlot(gpSlot, gpId);
          const g1 = resolvedCommonG1(
            parentMember,
            setting.route,
            gpMember,
            gpRoute,
          );
          g1Count += g1.count;
          const gpCompat =
            relationScore(targetId, candidate.id, gpId) +
            g1.count * G1_COMPATIBILITY_POINTS;
          compatibility += gpCompat;
          if (gp?.code) updatedCompatByCode.set(gp.code, gpCompat);
        });
        updatedCompatByCode.set(position.code, compatibility);
        if (coParentPosition) {
          updatedCompatByCode.set(
            coParentCode,
            Math.max(
              0,
              (coParentPosition.compatibility ?? 0) -
                currentParentPairTotal +
                parentPair.total,
            ),
          );
        }
      } else {
        const parentRoute = routeSettingForSlot(parentSlot, parentId).route;
        const parentMember = parentPosition?.winSaddleIds?.length
          ? parentPosition
          : trainedMemberForSlot(parentSlot, parentId);
        const g1 = resolvedCommonG1(
          parentMember,
          parentRoute,
          trainedMemberForSlot(slot, candidate.id),
          setting.route,
        );
        g1Count = g1.count;
        compatibility =
          relationScore(targetId, parentId, candidate.id) +
          g1.count * G1_COMPATIBILITY_POINTS;
        const compDelta = compatibility - (position.compatibility ?? 0);
        updatedCompatByCode.set(position.code, compatibility);
        if (parentPosition) {
          updatedCompatByCode.set(
            parentCode,
            Math.max(0, (parentPosition.compatibility ?? 0) + compDelta),
          );
        }
      }

      const overallProbForFactor = (candFactor: FactorAssignment) => {
        const updatedFactors: ProbabilityFactor[] = design.positions
          .filter((item) => item.generation <= 2)
          .flatMap((item) => {
            const effectiveFactor =
              item.code === position.code ? candFactor : item.factor;
            if (
              effectiveFactor.unconstrained ||
              !probabilityTargetTypes.includes(effectiveFactor.type)
            ) {
              return [];
            }
            return [
              {
                type: effectiveFactor.type,
                stars: effectiveFactor.stars,
                compatibility:
                  updatedCompatByCode.get(item.code) ?? item.compatibility ?? 0,
              },
            ];
          });
        return probabilityOfReachingTargets(
          updatedFactors,
          probabilityTargetTypes,
          probabilityRequiredRaises,
        );
      };

      const freeAssignment: FactorAssignment = {
        type: 'turf',
        stars: 3,
        free: true,
        unconstrained: true,
      };
      const buildFactorOptions = (): FactorAssignment[] => {
        if (forcedTargetType) {
          return [{ type: forcedTargetType, stars: 3 }];
        }
        const options: FactorAssignment[] = [freeAssignment];
        const seenTypes = new Set<FactorKey>();
        const pushType = (type: FactorKey) => {
          if (seenTypes.has(type)) return;
          seenTypes.add(type);
          options.push({ type, stars: 3 });
        };
        probabilityRaiseTypes.forEach(pushType);
        if (position.generation === 2 && parentCardDemand) {
          ALL_APTITUDES.forEach((type) => {
            if ((parentCardDemand[type] || 0) > 0) pushType(type);
          });
        }
        return options;
      };

      let resolvedFactor: FactorAssignment = position.factor;
      let resolvedDemand: FactorDemand = baseRouteRequirement.demand;
      let resolvedMinimumDemand: FactorDemand = position.minimumDemand || {};
      let resolvedCumulativeDemand: FactorDemand =
        position.cumulativeDemand || {};
      let resolvedUsedSlots = demandSlotCount(baseRouteRequirement.demand);
      let resolvedFreeSlots = Math.max(
        0,
        MAX_INHERITANCE_SLOTS - resolvedUsedSlots,
      );
      let overallProbability = overallProbForFactor(position.factor);
      let resolvedSelfMinStars = 0;

      if (isCurrent) {
        const currentReq = factorDemandForUma(
          candidate,
          setting.route,
          setting.minimums,
          producedType,
          factorProductionMinRank,
        );
        resolvedDemand = currentReq.demand;
        resolvedMinimumDemand = position.minimumDemand || {};
        resolvedCumulativeDemand = position.cumulativeDemand || {};
        resolvedUsedSlots =
          position.generation === 2
            ? usedSlotsForUpstream(
                currentReq.demand,
                resolvedMinimumDemand,
                resolvedCumulativeDemand,
              )
            : demandSlotCount(currentReq.demand);
        resolvedFreeSlots = Math.max(
          0,
          MAX_INHERITANCE_SLOTS - resolvedUsedSlots,
        );
        overallProbability = overallProbForFactor(position.factor);
      } else if (position.generation === 2) {
        const sibFactor: FactorAssignment = sibTrained
          ? {
              type: sibTrained.self.factor.type,
              stars: sibTrained.self.factor.stars,
            }
          : sibPosition?.factor || freeAssignment;
        const gpFactorOptions = buildFactorOptions();
        let bestOption:
          | {
              factor: FactorAssignment;
              demand: FactorDemand;
              solved: SolvedBranchGreat;
              overallProb: number;
              selfMinStars: number;
            }
          | undefined;
        gpFactorOptions.forEach((candFactor) => {
          const candReq = candFactor.unconstrained
            ? baseRouteRequirement
            : factorDemandForUma(
                candidate,
                setting.route,
                setting.minimums,
                candFactor.type,
                factorProductionMinRank,
              );
          if (
            candReq.impossible.length > 0 ||
            demandSlotCount(candReq.demand) > MAX_INHERITANCE_SLOTS
          ) {
            return;
          }
          let solved: SolvedBranchGreat | null;
          let selfNeedForParent = 0;
          if (parentCardDemand) {
            const parentRem = remainingFactorDemand(parentCardDemand, [
              sibFactor,
              candFactor,
            ]);
            solved = solveBranchGreatSlots(
              parentRem,
              candReq.demand,
              sibDemandForCheck,
              undefined,
              sibFixedParents,
            );
            if (!solved) return;
            if (!candFactor.unconstrained) {
              const sibSelf =
                !sibFactor.unconstrained && sibFactor.type === candFactor.type
                  ? sibFactor.stars
                  : 0;
              const sibParentSupply = sibFixedParents
                ? sibFixedParents.reduce(
                    (sum, f) =>
                      sum + (f.type === candFactor.type ? f.stars : 0),
                    0,
                  )
                : 0;
              const remainingOnOurSide = Math.max(
                0,
                (parentCardDemand[candFactor.type] || 0) -
                  sibSelf -
                  sibParentSupply,
              );
              const otherParentSlots = ALL_APTITUDES.reduce(
                (sum, type) =>
                  type === candFactor.type
                    ? sum
                    : sum + factorSlotsForStars(solved!.minimumDemand[type] || 0),
                0,
              );
              const availParentMax = Math.max(0, 2 - otherParentSlots) * 3;
              if (remainingOnOurSide > availParentMax) {
                selfNeedForParent = remainingOnOurSide - availParentMax;
              }
            }
          } else {
            const usedSlots = demandSlotCount(candReq.demand);
            solved = {
              minimumDemand: {},
              cumulativeDemand: candReq.demand,
              usedSlots,
              freeSlots: Math.max(0, MAX_INHERITANCE_SLOTS - usedSlots),
              minParentStars: 0,
            };
          }
          const optionProb = overallProbForFactor(candFactor);
          const selfNeedForTarget =
            !candFactor.unconstrained && candFactor.type === forcedTargetType
              ? forcedTargetMinStars
              : !candFactor.unconstrained &&
                  probabilityRaiseTypes.includes(candFactor.type)
                ? 1
                : 0;
          const selfMinStars = candFactor.unconstrained
            ? 0
            : Math.min(3, Math.max(selfNeedForTarget, selfNeedForParent));
          if (
            !bestOption ||
            optionProb > bestOption.overallProb + 1e-9 ||
            (Math.abs(optionProb - bestOption.overallProb) <= 1e-9 &&
              (solved.freeSlots > bestOption.solved.freeSlots ||
                (solved.freeSlots === bestOption.solved.freeSlots &&
                  (solved.minParentStars < bestOption.solved.minParentStars ||
                    (solved.minParentStars === bestOption.solved.minParentStars &&
                      candFactor.unconstrained &&
                      !bestOption.factor.unconstrained)))))
          ) {
            bestOption = {
              factor: candFactor,
              demand: candReq.demand,
              solved,
              overallProb: optionProb,
              selfMinStars,
            };
          }
        });
        if (!bestOption) return;
        resolvedFactor = bestOption.factor;
        resolvedDemand = bestOption.demand;
        resolvedMinimumDemand = bestOption.solved.minimumDemand;
        resolvedCumulativeDemand = bestOption.solved.cumulativeDemand;
        resolvedUsedSlots = bestOption.solved.usedSlots;
        resolvedFreeSlots = bestOption.solved.freeSlots;
        overallProbability = bestOption.overallProb;
        resolvedSelfMinStars = bestOption.selfMinStars;
      } else {
        const fixedGpEntries = grandparents.map((gpSlot, idx) => {
          const gpTrained =
            capturedReuseMode === 'off'
              ? trainedUmaSettings[gpSlot]
              : undefined;
          const gpFixedId = lineage[gpSlot];
          const gpUma = gpTrained
            ? umaById.get(gpTrained.self.umaId)
            : gpFixedId
              ? umaById.get(gpFixedId)
              : undefined;
          const gpPos = grandparentPositions[idx];
          return { gpSlot, gpTrained, gpUma, gpPos };
        });
        const hasFixedGp = fixedGpEntries.some((entry) => entry.gpUma);
        const gpFactors: FactorAssignment[] = hasFixedGp
          ? fixedGpEntries.map((entry) =>
              entry.gpTrained
                ? {
                    type: entry.gpTrained.self.factor.type,
                    stars: entry.gpTrained.self.factor.stars,
                  }
                : entry.gpPos?.factor || freeAssignment,
            )
          : [];
        const gpDemands: [FactorDemand, FactorDemand] = hasFixedGp
          ? [
              fixedGpEntries[0].gpTrained || !fixedGpEntries[0].gpUma
                ? {}
                : factorDemandForUma(
                    fixedGpEntries[0].gpUma,
                    routeSettingForSlot(
                      fixedGpEntries[0].gpSlot,
                      fixedGpEntries[0].gpUma.id,
                    ).route,
                    routeSettingForSlot(
                      fixedGpEntries[0].gpSlot,
                      fixedGpEntries[0].gpUma.id,
                    ).minimums,
                    gpFactors[0].unconstrained ? undefined : gpFactors[0].type,
                    factorProductionMinRank,
                  ).demand,
              fixedGpEntries[1].gpTrained || !fixedGpEntries[1].gpUma
                ? {}
                : factorDemandForUma(
                    fixedGpEntries[1].gpUma,
                    routeSettingForSlot(
                      fixedGpEntries[1].gpSlot,
                      fixedGpEntries[1].gpUma.id,
                    ).route,
                    routeSettingForSlot(
                      fixedGpEntries[1].gpSlot,
                      fixedGpEntries[1].gpUma.id,
                    ).minimums,
                    gpFactors[1].unconstrained ? undefined : gpFactors[1].type,
                    factorProductionMinRank,
                  ).demand,
            ]
          : [{}, {}];
        const gpFixedParents = hasFixedGp
          ? fixedGpEntries.map((entry) =>
              entry.gpTrained
                ? ([
                    {
                      type: entry.gpTrained.parents[0].factor.type,
                      stars: entry.gpTrained.parents[0].factor.stars,
                    },
                    {
                      type: entry.gpTrained.parents[1].factor.type,
                      stars: entry.gpTrained.parents[1].factor.stars,
                    },
                  ] as [FactorAssignment, FactorAssignment])
                : undefined,
            )
          : [undefined, undefined];

        const parentFactorOptions = buildFactorOptions();
        let bestParentOption:
          | {
              factor: FactorAssignment;
              demand: FactorDemand;
              usedSlots: number;
              freeSlots: number;
              overallProb: number;
              selfMinStars: number;
            }
          | undefined;
        parentFactorOptions.forEach((candFactor) => {
          const candReq = candFactor.unconstrained
            ? baseRouteRequirement
            : factorDemandForUma(
                candidate,
                setting.route,
                setting.minimums,
                candFactor.type,
                factorProductionMinRank,
              );
          if (
            candReq.impossible.length > 0 ||
            demandSlotCount(candReq.demand) > MAX_INHERITANCE_SLOTS
          ) {
            return;
          }
          if (hasFixedGp) {
            const parentRem = remainingFactorDemand(candReq.demand, gpFactors);
            if (
              !solveBranchGreatSlots(
                parentRem,
                gpDemands[0],
                gpDemands[1],
                gpFixedParents[0],
                gpFixedParents[1],
              )
            ) {
              return;
            }
          }
          const usedSlots = demandSlotCount(candReq.demand);
          const freeSlots = Math.max(0, MAX_INHERITANCE_SLOTS - usedSlots);
          const optionProb = overallProbForFactor(candFactor);
          const selfMinStars = candFactor.unconstrained
            ? 0
            : candFactor.type === forcedTargetType
              ? forcedTargetMinStars
              : probabilityRaiseTypes.includes(candFactor.type)
                ? 1
                : 0;
          if (
            !bestParentOption ||
            optionProb > bestParentOption.overallProb + 1e-9 ||
            (Math.abs(optionProb - bestParentOption.overallProb) <= 1e-9 &&
              (freeSlots > bestParentOption.freeSlots ||
                (freeSlots === bestParentOption.freeSlots &&
                  candFactor.unconstrained &&
                  !bestParentOption.factor.unconstrained)))
          ) {
            bestParentOption = {
              factor: candFactor,
              demand: candReq.demand,
              usedSlots,
              freeSlots,
              overallProb: optionProb,
              selfMinStars,
            };
          }
        });
        if (!bestParentOption) return;
        resolvedFactor = bestParentOption.factor;
        resolvedDemand = bestParentOption.demand;
        resolvedUsedSlots = bestParentOption.usedSlots;
        resolvedFreeSlots = bestParentOption.freeSlots;
        overallProbability = bestParentOption.overallProb;
        resolvedSelfMinStars = bestParentOption.selfMinStars;
      }

      const resolvedProducedType = resolvedFactor.unconstrained
        ? undefined
        : resolvedFactor.type;
      let inRaceFactorJump: CompleteDesignPosition['inRaceFactorJump'];
      if (
        allowInRaceFactorJump &&
        resolvedProducedType &&
        candidate.aptitudes[resolvedProducedType] < 7
      ) {
        const fromRank = Math.max(
          setting.route.aptitudes.includes(resolvedProducedType)
            ? setting.minimums[resolvedProducedType]
            : 0,
          factorProductionMinRank,
        );
        if (
          fromRank < 7 &&
          minimumStarsForRank(candidate.aptitudes[resolvedProducedType], fromRank)
        ) {
          inRaceFactorJump = {
            type: resolvedProducedType,
            fromRank,
            toRank: 7,
          };
        }
      }

      const probability = resolvedProducedType
        ? probabilityAtLeastOnce(
            redFactorInheritanceProbability(factorStars, compatibility),
          )
        : undefined;
      const altFactorSummary = summarizeAlternativeFactorDemand(
        candidate,
        setting.route,
        setting.minimums,
        resolvedProducedType,
        factorProductionMinRank,
      );
      const baseAltMinReq = effectivePositionMinimumRequirement(position);
      const altMinimumRequirement: PositionMinimumRequirement = isCurrent
        ? baseAltMinReq
        : (() => {
            const self =
              !resolvedFactor.unconstrained && resolvedSelfMinStars > 0
                ? {
                    type: resolvedFactor.type,
                    minStars: Math.min(3, Math.max(1, resolvedSelfMinStars)) as
                      | 1
                      | 2
                      | 3,
                  }
                : undefined;
            const parents: FactorDemand =
              position.generation === 2 ? { ...resolvedMinimumDemand } : {};
            const combined: FactorDemand = { ...parents };
            if (self) {
              combined[self.type] = (combined[self.type] || 0) + self.minStars;
            }
            return {
              ...(self ? { self } : {}),
              parents,
              combined,
            };
          })();
      const altPosition: CompleteDesignPosition = {
        ...position,
        uma: candidate,
        cardId: undefined,
        rarity: undefined,
        raceClothId: undefined,
        factor: resolvedFactor,
        minimumDemand: resolvedMinimumDemand,
        cumulativeDemand: resolvedCumulativeDemand,
        minimumRequirement: altMinimumRequirement,
        compatibility,
        inRaceFactorJump,
        fixed: lineage[slot] === candidate.id,
      };
      const matchingCapturedCount = showCapturedMatchesForMode
        ? capturedUmas.filter((c) =>
            capturedUmaMatchesGeneratedCandidate(c, altPosition),
          ).length
        : 0;
      results.push({
        kind: 'uma',
        slot,
        uma: candidate,
        compatibility,
        g1Count,
        probability,
        overallProbability,
        inRaceFactorJump,
        matchingCapturedCount,
        routeShortName: setting.route.shortName,
        trainingDemand: resolvedDemand,
        trainingSlots: resolvedUsedSlots,
        freeSlots: resolvedFreeSlots,
        aptitudeRequirements: altFactorSummary.aptitudeRequirements,
        isCurrent,
        position: altPosition,
      });
    });

    return results.sort(
      (left, right) =>
        right.overallProbability - left.overallProbability ||
        right.compatibility - left.compatibility ||
        right.freeSlots - left.freeSlots ||
        (left.inRaceFactorJump ? 1 : 0) - (right.inRaceFactorJump ? 1 : 0) ||
        right.g1Count - left.g1Count ||
        right.matchingCapturedCount - left.matchingCapturedCount ||
        left.uma.id - right.uma.id,
    );
  };

  const selectPositionAlternativeUma = (slot: LineageSlot, umaId: number) => {
    pendingCapturedRecalculationRef.current = true;
    updateLineage(slot, umaId);
  };

  return (
    <section className="successionPlanner">
      <section className="successionPanel successionLineagePanel">
        <div className={`successionTargetSetup${target ? ' hasTarget' : ''}`}>
          <div className={`successionTargetBar${target ? ' hasTarget' : ''}`}>
            <div className="successionTargetInline">
              <UmaSelect
                label="养成马娘"
                value={targetId}
                required
                exclude={[lineage.father, lineage.mother].filter(Boolean)}
                onChange={updateTarget}
              />
            </div>
          </div>
        </div>
        {target ? (
          <>
            <div
              className={`successionLineageGrid${draggedLineageSlot ? ' draggingUma' : ''}`}
              onDragStart={handleLineageDragStart}
              onDragOver={handleLineageDragOver}
              onDrop={handleLineageDrop}
              onDragEnd={clearLineageDragState}
            >
              <article className="successionBranch paternal">
                <div className="successionBranchLineage">
                  <LineageUmaSetting
                    slot="father"
                    branch="paternal"
                    value={lineage.father}
                    exclude={excludedIdsForSlot('father')}
                    compatibility={positionCompatibility.father}
                    route={routeSettingForSlot('father').route}
                    minimums={routeSettingForSlot('father').minimums}
                    followsDefault={!slotRouteOverrides.father}
                    trainedSetting={trainedUmaSettings.father}
                    trainedModalExclude={trainedModalExcludedIds('father')}
                    capturedUmas={capturedUmas}
                    compatibilityPreviews={(candidate) =>
                      capturedCompatibilityPreviews('father', candidate)
                    }
                    draggedSlot={draggedLineageSlot}
                    dropSlot={lineageDropSlot}
                    onPlanUmaChange={(value) => updateLineage('father', value)}
                    onClear={() => clearLineageSetting('father')}
                    onTrainedSettingChange={(setting) =>
                      saveTrainedUmaSetting('father', setting)
                    }
                    onTrainedSettingClear={() => clearTrainedUmaFill('father')}
                    allowPendingTraining={capturedReuseMode !== 'off'}
                    pendingTraining={Boolean(
                      activePendingCapturedParents.paternal,
                    )}
                    onPendingTrainingChange={() =>
                      updatePendingCapturedParent(
                        'paternal',
                        activePendingCapturedParents.paternal
                          ? undefined
                          : lineage.father,
                      )
                    }
                    fixedDressCardId={fixedDressSlots.father}
                    onFixedDressChange={(cardId) =>
                      setFixedDressSlots((current) => ({
                        ...current,
                        father: cardId,
                      }))
                    }
                    onRouteChange={(value) => updateSlotRoute('father', value)}
                    onMinimumChange={(type, value) =>
                      updateSlotRouteMinimum('father', type, value)
                    }
                    onResetRoute={() => resetSlotRoute('father')}
                  />
                  <div className="successionGrandparents">
                    <LineageUmaSetting
                      slot="paternalA"
                      branch="paternal"
                      value={lineage.paternalA}
                      exclude={excludedIdsForSlot('paternalA')}
                      compatibility={positionCompatibility.paternalA}
                      route={routeSettingForSlot('paternalA').route}
                      minimums={routeSettingForSlot('paternalA').minimums}
                      followsDefault={!slotRouteOverrides.paternalA}
                      trainedSetting={trainedUmaSettings.paternalA}
                      inheritedMember={
                        inheritedTrainedMemberForSlot('paternalA')?.member
                      }
                      inheritedSourceLabel={
                        inheritedTrainedMemberForSlot('paternalA')?.sourceLabel
                      }
                      trainedModalExclude={trainedModalExcludedIds('paternalA')}
                      capturedUmas={capturedUmas}
                      compatibilityPreviews={(candidate) =>
                        capturedCompatibilityPreviews('paternalA', candidate)
                      }
                      draggedSlot={draggedLineageSlot}
                      dropSlot={lineageDropSlot}
                      onPlanUmaChange={(value) =>
                        updateLineage('paternalA', value)
                      }
                      onClear={() => clearLineageSetting('paternalA')}
                      onTrainedSettingChange={(setting) =>
                        saveTrainedUmaSetting('paternalA', setting)
                      }
                      onTrainedSettingClear={() =>
                        clearTrainedUmaFill('paternalA')
                      }
                      fixedDressCardId={fixedDressSlots.paternalA}
                      onFixedDressChange={(cardId) =>
                        setFixedDressSlots((current) => ({
                          ...current,
                          paternalA: cardId,
                        }))
                      }
                      onRouteChange={(value) =>
                        updateSlotRoute('paternalA', value)
                      }
                      onMinimumChange={(type, value) =>
                        updateSlotRouteMinimum('paternalA', type, value)
                      }
                      onResetRoute={() => resetSlotRoute('paternalA')}
                    />
                    <LineageUmaSetting
                      slot="paternalB"
                      branch="paternal"
                      value={lineage.paternalB}
                      exclude={excludedIdsForSlot('paternalB')}
                      compatibility={positionCompatibility.paternalB}
                      route={routeSettingForSlot('paternalB').route}
                      minimums={routeSettingForSlot('paternalB').minimums}
                      followsDefault={!slotRouteOverrides.paternalB}
                      trainedSetting={trainedUmaSettings.paternalB}
                      inheritedMember={
                        inheritedTrainedMemberForSlot('paternalB')?.member
                      }
                      inheritedSourceLabel={
                        inheritedTrainedMemberForSlot('paternalB')?.sourceLabel
                      }
                      trainedModalExclude={trainedModalExcludedIds('paternalB')}
                      capturedUmas={capturedUmas}
                      compatibilityPreviews={(candidate) =>
                        capturedCompatibilityPreviews('paternalB', candidate)
                      }
                      draggedSlot={draggedLineageSlot}
                      dropSlot={lineageDropSlot}
                      onPlanUmaChange={(value) =>
                        updateLineage('paternalB', value)
                      }
                      onClear={() => clearLineageSetting('paternalB')}
                      onTrainedSettingChange={(setting) =>
                        saveTrainedUmaSetting('paternalB', setting)
                      }
                      onTrainedSettingClear={() =>
                        clearTrainedUmaFill('paternalB')
                      }
                      fixedDressCardId={fixedDressSlots.paternalB}
                      onFixedDressChange={(cardId) =>
                        setFixedDressSlots((current) => ({
                          ...current,
                          paternalB: cardId,
                        }))
                      }
                      onRouteChange={(value) =>
                        updateSlotRoute('paternalB', value)
                      }
                      onMinimumChange={(type, value) =>
                        updateSlotRouteMinimum('paternalB', type, value)
                      }
                      onResetRoute={() => resetSlotRoute('paternalB')}
                    />
                  </div>
                </div>
                <BranchRouteCard
                  branch="paternal"
                  route={selectedRoutes.paternal}
                  minimums={routeMinimums.paternal}
                  onRouteChange={(value) =>
                    setRoutes((current) => ({ ...current, paternal: value }))
                  }
                  onMinimumChange={(type, value) =>
                    setRouteMinimums((current) => ({
                      ...current,
                      paternal: { ...current.paternal, [type]: value },
                    }))
                  }
                />
              </article>
              <article className="successionBranch maternal">
                <div className="successionBranchLineage">
                  <LineageUmaSetting
                    slot="mother"
                    branch="maternal"
                    value={lineage.mother}
                    exclude={excludedIdsForSlot('mother')}
                    compatibility={positionCompatibility.mother}
                    route={routeSettingForSlot('mother').route}
                    minimums={routeSettingForSlot('mother').minimums}
                    followsDefault={!slotRouteOverrides.mother}
                    trainedSetting={trainedUmaSettings.mother}
                    trainedModalExclude={trainedModalExcludedIds('mother')}
                    capturedUmas={capturedUmas}
                    compatibilityPreviews={(candidate) =>
                      capturedCompatibilityPreviews('mother', candidate)
                    }
                    draggedSlot={draggedLineageSlot}
                    dropSlot={lineageDropSlot}
                    onPlanUmaChange={(value) => updateLineage('mother', value)}
                    onClear={() => clearLineageSetting('mother')}
                    onTrainedSettingChange={(setting) =>
                      saveTrainedUmaSetting('mother', setting)
                    }
                    onTrainedSettingClear={() => clearTrainedUmaFill('mother')}
                    allowPendingTraining={capturedReuseMode !== 'off'}
                    pendingTraining={Boolean(
                      activePendingCapturedParents.maternal,
                    )}
                    onPendingTrainingChange={() =>
                      updatePendingCapturedParent(
                        'maternal',
                        activePendingCapturedParents.maternal
                          ? undefined
                          : lineage.mother,
                      )
                    }
                    fixedDressCardId={fixedDressSlots.mother}
                    onFixedDressChange={(cardId) =>
                      setFixedDressSlots((current) => ({
                        ...current,
                        mother: cardId,
                      }))
                    }
                    onRouteChange={(value) => updateSlotRoute('mother', value)}
                    onMinimumChange={(type, value) =>
                      updateSlotRouteMinimum('mother', type, value)
                    }
                    onResetRoute={() => resetSlotRoute('mother')}
                  />
                  <div className="successionGrandparents">
                    <LineageUmaSetting
                      slot="maternalA"
                      branch="maternal"
                      value={lineage.maternalA}
                      exclude={excludedIdsForSlot('maternalA')}
                      compatibility={positionCompatibility.maternalA}
                      route={routeSettingForSlot('maternalA').route}
                      minimums={routeSettingForSlot('maternalA').minimums}
                      followsDefault={!slotRouteOverrides.maternalA}
                      trainedSetting={trainedUmaSettings.maternalA}
                      inheritedMember={
                        inheritedTrainedMemberForSlot('maternalA')?.member
                      }
                      inheritedSourceLabel={
                        inheritedTrainedMemberForSlot('maternalA')?.sourceLabel
                      }
                      trainedModalExclude={trainedModalExcludedIds('maternalA')}
                      capturedUmas={capturedUmas}
                      compatibilityPreviews={(candidate) =>
                        capturedCompatibilityPreviews('maternalA', candidate)
                      }
                      draggedSlot={draggedLineageSlot}
                      dropSlot={lineageDropSlot}
                      onPlanUmaChange={(value) =>
                        updateLineage('maternalA', value)
                      }
                      onClear={() => clearLineageSetting('maternalA')}
                      onTrainedSettingChange={(setting) =>
                        saveTrainedUmaSetting('maternalA', setting)
                      }
                      onTrainedSettingClear={() =>
                        clearTrainedUmaFill('maternalA')
                      }
                      fixedDressCardId={fixedDressSlots.maternalA}
                      onFixedDressChange={(cardId) =>
                        setFixedDressSlots((current) => ({
                          ...current,
                          maternalA: cardId,
                        }))
                      }
                      onRouteChange={(value) =>
                        updateSlotRoute('maternalA', value)
                      }
                      onMinimumChange={(type, value) =>
                        updateSlotRouteMinimum('maternalA', type, value)
                      }
                      onResetRoute={() => resetSlotRoute('maternalA')}
                    />
                    <LineageUmaSetting
                      slot="maternalB"
                      branch="maternal"
                      value={lineage.maternalB}
                      exclude={excludedIdsForSlot('maternalB')}
                      compatibility={positionCompatibility.maternalB}
                      route={routeSettingForSlot('maternalB').route}
                      minimums={routeSettingForSlot('maternalB').minimums}
                      followsDefault={!slotRouteOverrides.maternalB}
                      trainedSetting={trainedUmaSettings.maternalB}
                      inheritedMember={
                        inheritedTrainedMemberForSlot('maternalB')?.member
                      }
                      inheritedSourceLabel={
                        inheritedTrainedMemberForSlot('maternalB')?.sourceLabel
                      }
                      trainedModalExclude={trainedModalExcludedIds('maternalB')}
                      capturedUmas={capturedUmas}
                      compatibilityPreviews={(candidate) =>
                        capturedCompatibilityPreviews('maternalB', candidate)
                      }
                      draggedSlot={draggedLineageSlot}
                      dropSlot={lineageDropSlot}
                      onPlanUmaChange={(value) =>
                        updateLineage('maternalB', value)
                      }
                      onClear={() => clearLineageSetting('maternalB')}
                      onTrainedSettingChange={(setting) =>
                        saveTrainedUmaSetting('maternalB', setting)
                      }
                      onTrainedSettingClear={() =>
                        clearTrainedUmaFill('maternalB')
                      }
                      fixedDressCardId={fixedDressSlots.maternalB}
                      onFixedDressChange={(cardId) =>
                        setFixedDressSlots((current) => ({
                          ...current,
                          maternalB: cardId,
                        }))
                      }
                      onRouteChange={(value) =>
                        updateSlotRoute('maternalB', value)
                      }
                      onMinimumChange={(type, value) =>
                        updateSlotRouteMinimum('maternalB', type, value)
                      }
                      onResetRoute={() => resetSlotRoute('maternalB')}
                    />
                  </div>
                </div>
                <BranchRouteCard
                  branch="maternal"
                  route={selectedRoutes.maternal}
                  minimums={routeMinimums.maternal}
                  onRouteChange={(value) =>
                    setRoutes((current) => ({ ...current, maternal: value }))
                  }
                  onMinimumChange={(type, value) =>
                    setRouteMinimums((current) => ({
                      ...current,
                      maternal: { ...current.maternal, [type]: value },
                    }))
                  }
                />
              </article>
            </div>
            <section className="successionCalculationPanel">
              <div className="successionCalculationWorkspace compact">
                <div className="successionCalculationActions">
                  <button
                    className="successionResetLineage"
                    type="button"
                    disabled={isCalculating}
                    onClick={resetLineage}
                  >
                    <span aria-hidden="true">↺</span>
                    重置种马路线
                  </button>
                  <button
                    type="button"
                    className="successionCalculationSettingsButton"
                    disabled={isCalculating}
                    onClick={() => setCalculationSettingsOpen(true)}
                    title="计算设置"
                  >
                    <Settings size={18} aria-hidden="true" />
                    <span>设置</span>
                    {capturedReuseMode !== 'off' && <i />}
                  </button>
                  <button
                    type="button"
                    className="successionCalculateButton"
                    disabled={
                      isCalculating ||
                      capturedOwnershipInvalid ||
                      capturedReuseUnavailable
                    }
                    onClick={calculateOptimalDesign}
                  >
                    {isCalculating
                      ? '计算中'
                      : calculationComplete
                        ? '重新计算最优种马路线'
                        : '计算最优种马路线'}
                  </button>
                </div>
              </div>
              {calculationSettingsOpen && (
                <div
                  className="successionCalculationSettingsBackdrop"
                  role="presentation"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) {
                      setCalculationSettingsOpen(false);
                    }
                  }}
                >
                  <section
                    className="successionCalculationSettingsDialog"
                    role="dialog"
                    aria-modal="true"
                    aria-label="最优种马路线计算设置"
                  >
                    <header>
                      <div>
                        <h2>最优种马路线设置</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCalculationSettingsOpen(false)}
                        aria-label="关闭设置"
                      >
                        ×
                      </button>
                    </header>
                    <div className="successionCalculationSettingsBody">
                      <section>
                        <header>
                          <strong>继承与概率</strong>
                        </header>
                        <div className="successionCalculationPlanning">
                          <InRaceFactorJumpOption
                            enabled={allowInRaceFactorJump}
                            minimumRank={inRaceFactorJumpMinimumRank}
                            onEnabledChange={setAllowInRaceFactorJump}
                            onMinimumRankChange={setInRaceFactorJumpMinimumRank}
                            footer={
                              <ProbabilityTargetInput
                                targetName={target.name}
                                probabilityOptions={targetInheritanceAllocations.map(
                                  (item) => ({
                                    type: item.type,
                                    guaranteed: item.target,
                                    target:
                                      probabilityTargetRanks[item.type] ||
                                      item.target,
                                  }),
                                )}
                                onConfigureProbabilityTarget={
                                  configureProbabilityTarget
                                }
                                embedded
                              />
                            }
                          />
                          <div className="successionCalculationInheritance">
                            <InheritanceAptitudes
                              target={target}
                              selected={inheritanceAptitudes}
                              targets={inheritanceTargets}
                              onToggle={toggleInheritanceAptitude}
                              onConfigure={configureInheritanceAptitude}
                            />
                          </div>
                        </div>
                      </section>
                      <section>
                        <div className="successionCalculationControls">
                          <UmaExclusionList
                            excludedIds={excludedUmaIds}
                            excludedCapturedSelectionIds={
                              excludedCapturedSelectionIds
                            }
                            capturedUmas={allCapturedUmas}
                            fixedIds={[targetId, ...selectedLineageIds]}
                            onToggle={toggleExcludedUma}
                            onToggleCaptured={toggleExcludedCapturedUma}
                          />
                        </div>
                      </section>
                      <section>
                        <div className="successionCapturedReuseControls settings">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={capturedReuseMode !== 'off'}
                            className={`successionSettingsSwitchRow${capturedReuseMode !== 'off' ? ' isOn' : ''}`}
                            disabled={
                              isCalculating ||
                              (capturedReuseMode === 'off' &&
                                !capturedUmas.length)
                            }
                            onClick={() =>
                              setCapturedReuseMode((current) =>
                                current === 'off' ? 'parents' : 'off',
                              )
                            }
                          >
                            <span
                              className="successionSettingsSwitch"
                              aria-hidden="true"
                            >
                              <i />
                            </span>
                            <span className="successionSettingsSwitchCopy">
                              <strong>只使用已育成马娘</strong>
                            </span>
                          </button>
                          {capturedOwnershipInvalid && (
                            <div
                              className="successionCapturedOwnershipWarning settings"
                              role="alert"
                            >
                              两个直接父代不能同时使用借用马娘。请将其中一个改为计划马娘或自己的已有马娘。
                            </div>
                          )}
                          {capturedReuseUnavailable && (
                            <div
                              className="successionCapturedOwnershipWarning settings"
                              role="alert"
                            >
                              {disableCapturedRental
                                ? '禁用借用后至少需要两匹自己的已育成马娘。'
                                : '只使用已育成马娘至少需要两匹可用记录。'}
                            </div>
                          )}
                          {capturedReuseMode !== 'off' && (
                            <>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={disableCapturedRental}
                                className={`successionSettingsSwitchRow isSubSetting${disableCapturedRental ? ' isOn' : ''}`}
                                disabled={isCalculating}
                                onClick={() =>
                                  setDisableCapturedRental(
                                    (current) => !current,
                                  )
                                }
                              >
                                <span
                                  className="successionSettingsSwitch"
                                  aria-hidden="true"
                                >
                                  <i />
                                </span>
                                <span className="successionSettingsSwitchCopy">
                                  <strong>禁用借用</strong>
                                  <small>
                                    只遍历自己的已育成马娘，不使用好友或额外添加记录
                                  </small>
                                </span>
                              </button>
                              <CapturedBlueFactorMinimumEditor
                                minimums={capturedBlueFactorMinimums}
                                onChange={(type, stars) =>
                                  setCapturedBlueFactorMinimums((current) => {
                                    const next = { ...current, [type]: stars };
                                    return capturedBlueFactorMinimumSlotCount(
                                      next,
                                    ) <= 6
                                      ? next
                                      : current;
                                  })
                                }
                                disabled={isCalculating}
                              />
                              <CapturedSkillPriorityEditor
                                options={capturedFactorTargetOptions}
                                selected={capturedFactorTargets}
                                onAdd={() => setCapturedSkillPickerOpen(true)}
                                onRemove={toggleCapturedFactorTarget}
                                onReorder={reorderCapturedFactorTarget}
                                disabled={
                                  isCalculating ||
                                  !Object.keys(successionFactorMeta).length
                                }
                              />
                            </>
                          )}
                        </div>
                      </section>
                    </div>
                    <footer>
                      <span>修改后自动生效，下次计算直接套用</span>
                      <div className="successionCalculationSettingsFooterActions">
                        <button
                          className="successionCalculationSettingsReset"
                          type="button"
                          disabled={isCalculating}
                          onClick={resetCalculationSettings}
                        >
                          <RefreshCw size={15} aria-hidden="true" />
                          重置
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalculationSettingsOpen(false)}
                        >
                          完成
                        </button>
                      </div>
                    </footer>
                  </section>
                </div>
              )}
              <SkillSelector
                open={
                  capturedReuseMode !== 'off' &&
                  calculationSettingsOpen &&
                  capturedSkillPickerOpen
                }
                title="选择希望继承的技能"
                description="只显示可通过已有因子获得的普通技能和基础固有技能；支持按效果、跑法和距离筛选。"
                skills={capturedSkillPickerSkills}
                selectedNames={selectedCapturedFactorTargetLabels}
                blockedNames={capturedFactorTargetOptions
                  .filter((option) => !option.availableCount)
                  .map((option) => option.name)}
                showRarityFilter={false}
                showSkillPoints={false}
                elevated
                onToggle={(skill) =>
                  toggleCapturedFactorTarget({
                    kind: 'skill',
                    groupId: skill.group_id,
                  })
                }
                onClose={() => setCapturedSkillPickerOpen(false)}
              />
              {isCalculating && (
                <div
                  className="successionCalculationProgress"
                  aria-live="polite"
                >
                  <header>
                    <div>
                      <strong>
                        阶段 {calculationStage} / {CALCULATION_PHASES.length}
                      </strong>
                      <span>
                        {calculationPairProgress.total
                          ? `${calculationPairProgress.label || '计算已有马娘组合'} ${calculationPairProgress.current} / ${calculationPairProgress.total}`
                          : calculationPairProgress.label ||
                            CALCULATION_PHASES[
                              Math.max(0, calculationStage - 1)
                            ]}
                      </span>
                    </div>
                    <b>{calculationProgress}%</b>
                  </header>
                  <progress max="100" value={calculationProgress} />
                  <ol>
                    {CALCULATION_PHASES.map((phase, index) => {
                      const phaseNumber = index + 1;
                      return (
                        <li
                          className={
                            phaseNumber < calculationStage
                              ? 'completed'
                              : phaseNumber === calculationStage
                                ? 'active'
                                : ''
                          }
                          key={phase}
                        >
                          <i>
                            {phaseNumber < calculationStage ? '✓' : phaseNumber}
                          </i>
                          <span>{phase}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </section>
            {calculationComplete && completeFactorDesigns.length ? (
              <div
                className={`successionOptimalResults${singleBranchCompleteDesigns ? ' singleBranchResults' : ''}`}
              >
                {capturedReuseMode !== 'off' &&
                  selectedCapturedFactorTargetLabels.length > 0 && (
                    <div className="successionOptimalResultsNotice factorTargets">
                      {selectedCapturedFactorTargetLabels
                        .map((label, index) => `${index + 1}.${label}`)
                        .join('　')}
                    </div>
                  )}
                {displayedCalculation?.result?.truncated && (
                  <div className="successionOptimalResultsNotice">
                    候选过多，仅显示前
                    {capturedReuseMode === 'off'
                      ? MAX_EQUAL_CANDIDATES
                      : MAX_CAPTURED_RESULT_CANDIDATES}
                    个候选。
                  </div>
                )}
                {renderedCompleteFactorDesigns.map((result, index) => (
                  <CompleteDesignResult
                    rank={index + 1}
                    design={result.design}
                    probability={result.probability}
                    probabilityTargets={targetInheritanceAllocations.map(
                      (item) => ({
                        type: item.type,
                        rank: probabilityTargetRanks[item.type] || item.target,
                      }),
                    )}
                    hasCapturedFactorTargets={
                      capturedReuseMode !== 'off' &&
                      effectiveCapturedFactorTargets.length > 0
                    }
                    capturedUmas={capturedUmas}
                    showCapturedMatches={capturedReuseMode === 'off'}
                    capturedMatchScore={capturedMatchScore}
                    rankPositionAlternatives={rankPositionAlternatives}
                    onSelectSlotUma={selectPositionAlternativeUma}
                    defaultAccountId={defaultAccountId}
                    key={index}
                  />
                ))}
                {hasMoreCalculationResults ? (
                  <div
                    ref={calculationResultLoadMoreRef}
                    className="py-3 text-center text-caption text-slate-400"
                  >
                    继续下拉加载更多方案…
                  </div>
                ) : null}
              </div>
            ) : calculationComplete ? (
              <div className="successionCompleteDesignIssues successionStandaloneIssue">
                <strong>未找到可行的种马路线</strong>
                {capturedReuseMode !== 'off' && !hasOwnCapturedUma ? (
                  <span>
                    {embedded
                      ? '当前尚未载入自有马娘数据，请先登录账号或刷新种马数据后重试。'
                      : '请进入“优俊少女名人堂” 和 养成选种马界面，让程序获取自己的马娘信息。'}
                  </span>
                ) : (
                  <span>
                    当前固定马娘、赛程适性要求和红因子目标凑不到一起，可以放宽适性要求或换掉部分固定位再试。
                  </span>
                )}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </section>
  );
}

export type SuccessionPlannerPageProps = {
  embedded?: boolean;
  dashboardParents?: Dashboard['parents'];
  defaultAccountId?: string;
};

export default function SuccessionPlannerPage({
  embedded = false,
  dashboardParents = [],
  defaultAccountId = '',
}: SuccessionPlannerPageProps = {}) {
  const [snapshot, setSnapshot] = useState<SuccessionIndexSnapshot | null>(
    null,
  );
  const scanQueue = useSuccessionScanQueue();
  const [playerScanOpen, setPlayerScanOpen] = useState(false);
  const [successionG1SaddleIds, setSuccessionG1SaddleIds] = useState<number[]>(
    [],
  );
  const [successionFactorMeta, setSuccessionFactorMeta] = useState<
    Record<number, SuccessionFactorMeta>
  >({});

  const effectiveSnapshot = useMemo(
    () =>
      mergeScannedSuccessionPlayers(
        snapshot,
        scanQueue.players as StoredSuccessionPlayer[],
      ),
    [snapshot, scanQueue.players],
  );

  const capturedUmas = useMemo(() => {
    const fromSnapshot = normalizeSuccessionIndex(effectiveSnapshot);
    const fromDashboard = dashboardParentsToCapturedUmas(dashboardParents);
    if (!fromDashboard.length) return fromSnapshot;
    if (!fromSnapshot.length) return fromDashboard;
    const merged = new Map<string, CapturedTrainedUma>();
    fromDashboard.forEach((row) => merged.set(row.selectionId, row));
    fromSnapshot.forEach((row) => merged.set(row.selectionId, row));
    return [...merged.values()].sort(
      (left, right) =>
        (left.source === right.source ? 0 : left.source === 'own' ? -1 : 1) ||
        right.rankScore - left.rankScore,
    );
  }, [effectiveSnapshot, dashboardParents]);

  useEffect(() => {
    loadUMDB()
      .then(() => {
        setSuccessionG1SaddleIds([...UMDB.successionG1SaddleIds]);
        setSuccessionFactorMeta({ ...UMDB.successionFactorMeta });
      })
      .catch(() => undefined);
    scanQueue.refreshPlayers().catch(() => undefined);
    const packetListener = window.electron?.packetListener;
    packetListener
      ?.getSuccessionIndex?.()
      .then((value) => setSnapshot(value as SuccessionIndexSnapshot | null))
      .catch(() => undefined);
    const unsubscribe = packetListener?.onSuccessionIndex?.((value) => {
      setSnapshot(value as SuccessionIndexSnapshot);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  const scannedViewerIds = useMemo(
    () =>
      new Set(
        scanQueue.players
          .map((player) => Number(player.viewerId || 0))
          .filter(Boolean),
      ),
    [scanQueue.players],
  );
  const sourceCounts = useMemo(() => {
    let own = 0;
    let scanned = 0;
    let rental = 0;
    capturedUmas.forEach((uma) => {
      if (uma.source === 'own') own += 1;
      else if (scannedViewerIds.has(uma.viewerId)) scanned += 1;
      else rental += 1;
    });
    return { own, rental, scanned };
  }, [capturedUmas, scannedViewerIds]);

  const hasData = Boolean(effectiveSnapshot || dashboardParents.length > 0);
  const activeQueueCount = scanQueue.pendingCount;
  const canScanPlayers = Boolean(window.electron?.successionPlayerScan);

  const statusControls = (
    <div className="flex flex-wrap items-center gap-1.5">
      <span
        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-semibold tabular-nums ${
          hasData
            ? 'bg-emerald-100 text-emerald-700'
            : 'bg-amber-100 text-amber-700'
        }`}
      >
        {hasData ? `已载入 ${capturedUmas.length} 匹` : '等待数据'}
      </span>
      {canScanPlayers ? (
        <button
          type="button"
          className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          onClick={() => setPlayerScanOpen(true)}
        >
          <Plus size={14} />
          增加马娘
          {activeQueueCount > 0 ? (
            <span className="ml-0.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
              {activeQueueCount}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );

  return (
    <main
      className={`successionPlannerPage${embedded ? ' successionPlannerEmbedded' : ''}`}
    >
      {embedded ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5 text-caption tabular-nums">
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
              自有 {sourceCounts.own}
            </span>
            <span className="rounded-md bg-violet-50 px-2 py-0.5 font-medium text-violet-700">
              好友借用 {sourceCounts.rental}
            </span>
            <span className="rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
              本地爬取 {sourceCounts.scanned}
            </span>
          </div>
          {statusControls}
        </div>
      ) : (
        <AppMenuPortal>{statusControls}</AppMenuPortal>
      )}
      <SuccessionPlanner
        capturedUmas={capturedUmas}
        successionG1SaddleIds={successionG1SaddleIds}
        successionFactorMeta={successionFactorMeta}
        defaultAccountId={defaultAccountId}
        embedded={embedded}
      />
      <ScanQueueDialog
        open={playerScanOpen}
        onClose={() => setPlayerScanOpen(false)}
        defaultAccountId={defaultAccountId}
      />
    </main>
  );
}
