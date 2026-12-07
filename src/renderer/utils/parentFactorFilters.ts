import type { Dashboard } from 'renderer/components/autoResearch/types';

export type ParentFactorFilter = {
  groupId: number;
  scope: 'self' | 'lineage';
  minimumStars: number;
};

export type FactorColorBaseRequirement = {
  self?: { groupId: number; minStars: number };
  parents?: Record<number, number>;
  combined?: Record<number, number>;
};

export type ParentFactorFilterConstraints = {
  redBase?: FactorColorBaseRequirement;
  blueBase?: FactorColorBaseRequirement;
  /** Max API filter entries per factor color (e.g. 3 for Bilibili search). */
  maxApiEntriesPerColor?: number;
};

const BLUE_FACTOR_GROUP_IDS = new Set([1, 2, 3, 4, 5]);
const RED_FACTOR_GROUP_IDS = new Set([11, 12, 21, 22, 23, 24, 31, 32, 33, 34]);

export function isBlueFactorGroupId(groupId: number): boolean {
  return BLUE_FACTOR_GROUP_IDS.has(groupId);
}

export function isRedFactorGroupId(groupId: number): boolean {
  return RED_FACTOR_GROUP_IDS.has(groupId);
}

type ColorFeasibilityResult =
  | { feasible: true }
  | { feasible: false; reason: 'self_conflict' | 'slots_exceeded' | 'api_limit' };

function checkColorFiltersFeasibility(
  colorFilters: ParentFactorFilter[],
  base?: FactorColorBaseRequirement,
  maxApiEntries?: number,
): ColorFeasibilityResult {
  const selfRequired = new Map<number, number>();
  const parentsRequired = new Map<number, number>();
  const totalRequired = new Map<number, number>();
  const allGroups = new Set<number>();

  if (base?.self && base.self.minStars > 0) {
    const g = base.self.groupId;
    const stars = Math.trunc(base.self.minStars);
    selfRequired.set(g, Math.max(selfRequired.get(g) || 0, stars));
    allGroups.add(g);
  }
  Object.entries(base?.parents || {}).forEach(([groupKey, rawStars]) => {
    const stars = Math.trunc(Number(rawStars) || 0);
    if (stars <= 0) return;
    const g = Number(groupKey);
    parentsRequired.set(g, Math.max(parentsRequired.get(g) || 0, stars));
    allGroups.add(g);
  });
  Object.entries(base?.combined || {}).forEach(([groupKey, rawStars]) => {
    const stars = Math.trunc(Number(rawStars) || 0);
    if (stars <= 0) return;
    const g = Number(groupKey);
    totalRequired.set(g, Math.max(totalRequired.get(g) || 0, stars));
    allGroups.add(g);
  });

  colorFilters.forEach((filter) => {
    const g = filter.groupId;
    const stars = Math.max(1, Math.trunc(filter.minimumStars || 0));
    allGroups.add(g);
    if (filter.scope === 'self') {
      selfRequired.set(g, Math.max(selfRequired.get(g) || 0, stars));
    } else {
      totalRequired.set(g, Math.max(totalRequired.get(g) || 0, stars));
    }
  });

  if (selfRequired.size > 1) {
    return { feasible: false, reason: 'self_conflict' };
  }
  const forcedSelfGroup =
    selfRequired.size === 1 ? [...selfRequired.keys()][0] : undefined;
  if (
    forcedSelfGroup !== undefined &&
    (selfRequired.get(forcedSelfGroup) || 0) > 3
  ) {
    return { feasible: false, reason: 'slots_exceeded' };
  }

  const candidateSelfGroups =
    forcedSelfGroup !== undefined ? [forcedSelfGroup] : [...allGroups, 0];

  let physicallyFeasible = false;
  for (const selfGroup of candidateSelfGroups) {
    let parentSlots = 0;
    let ok = true;
    for (const g of allGroups) {
      const pReq = parentsRequired.get(g) || 0;
      const tReq = totalRequired.get(g) || 0;
      const sReq = selfRequired.get(g) || 0;
      let parentNeed: number;
      if (g === selfGroup) {
        parentNeed = Math.max(pReq, tReq - 3);
      } else {
        if (sReq > 0) {
          ok = false;
          break;
        }
        parentNeed = Math.max(pReq, tReq);
      }
      if (parentNeed > 6) {
        ok = false;
        break;
      }
      if (parentNeed > 0) {
        parentSlots += Math.ceil(parentNeed / 3);
      }
    }
    if (ok && parentSlots <= 2) {
      physicallyFeasible = true;
      break;
    }
  }
  if (!physicallyFeasible) {
    return { feasible: false, reason: 'slots_exceeded' };
  }

  if (maxApiEntries !== undefined && maxApiEntries > 0) {
    const apiSelf = new Map<number, number>();
    const apiTotal = new Map<number, number>();
    const apiGroups = new Set<number>();
    const recordApi = (g: number, s?: number, t?: number) => {
      if (!g) return;
      apiGroups.add(g);
      if (s && s > 0) {
        const clamped = Math.min(3, Math.trunc(s));
        apiSelf.set(g, Math.max(apiSelf.get(g) || 0, clamped));
      }
      if (t && t > 0) {
        const clamped = Math.min(9, Math.trunc(t));
        apiTotal.set(g, Math.max(apiTotal.get(g) || 0, clamped));
      }
    };

    const baseSelfGroup =
      base?.self && base.self.minStars > 0 ? base.self.groupId : undefined;
    if (baseSelfGroup !== undefined && base?.self) {
      const selfMin = Math.min(3, Math.max(1, Math.trunc(base.self.minStars)));
      const combinedStars = Math.trunc(base.combined?.[baseSelfGroup] || 0);
      const parentStars = Math.trunc(base.parents?.[baseSelfGroup] || 0);
      const totalNeeded = Math.max(
        combinedStars,
        parentStars > 0 ? selfMin + parentStars : 0,
      );
      recordApi(
        baseSelfGroup,
        selfMin,
        totalNeeded > selfMin ? totalNeeded : undefined,
      );
    }
    const baseOtherGroups = new Set<number>([
      ...Object.keys(base?.parents || {}).map(Number),
      ...Object.keys(base?.combined || {}).map(Number),
    ]);
    baseOtherGroups.forEach((g) => {
      if (!g || g === baseSelfGroup) return;
      const need = Math.max(
        Math.trunc(base?.combined?.[g] || 0),
        Math.trunc(base?.parents?.[g] || 0),
      );
      if (need <= 0) return;
      const cap = baseSelfGroup !== undefined ? 6 : 9;
      recordApi(g, undefined, Math.min(cap, need));
    });

    colorFilters.forEach((filter) => {
      const stars = Math.max(1, Math.trunc(filter.minimumStars || 0));
      if (filter.scope === 'self') {
        recordApi(filter.groupId, Math.min(3, stars), undefined);
      } else {
        recordApi(filter.groupId, undefined, Math.min(9, stars));
      }
    });

    let apiEntries = 0;
    apiGroups.forEach((g) => {
      const s = apiSelf.get(g) || 0;
      const t = apiTotal.get(g) || 0;
      if (s > 0) apiEntries += 1;
      if (t > 0 && (!s || t > s)) apiEntries += 1;
    });
    if (apiEntries > maxApiEntries) {
      return { feasible: false, reason: 'api_limit' };
    }
  }

  return { feasible: true };
}

export function isParentFactorFilterSetFeasible(
  filters: ParentFactorFilter[],
  constraints?: ParentFactorFilterConstraints,
): boolean {
  const redResult = checkColorFiltersFeasibility(
    filters.filter((item) => isRedFactorGroupId(item.groupId)),
    constraints?.redBase,
    constraints?.maxApiEntriesPerColor,
  );
  if (!redResult.feasible) return false;
  const blueResult = checkColorFiltersFeasibility(
    filters.filter((item) => isBlueFactorGroupId(item.groupId)),
    constraints?.blueBase,
    constraints?.maxApiEntriesPerColor,
  );
  return blueResult.feasible;
}

export function getFactorFilterDisabledReason(
  filters: ParentFactorFilter[],
  groupId: number,
  constraints?: ParentFactorFilterConstraints,
): string {
  if (filters.some((item) => item.groupId === groupId)) return '';
  const isRed = isRedFactorGroupId(groupId);
  const isBlue = isBlueFactorGroupId(groupId);
  if (!isRed && !isBlue) return '';
  const nextColorFilters = [
    ...filters.filter((item) =>
      isRed ? isRedFactorGroupId(item.groupId) : isBlueFactorGroupId(item.groupId),
    ),
    { groupId, scope: 'lineage' as const, minimumStars: 0 },
  ];
  const result = checkColorFiltersFeasibility(
    nextColorFilters,
    isRed ? constraints?.redBase : constraints?.blueBase,
    constraints?.maxApiEntriesPerColor,
  );
  if (result.feasible) return '';
  const colorLabel = isRed ? '红因子' : '蓝因子';
  if (result.reason === 'api_limit') {
    return `已达${colorLabel}筛选上限（最多 ${constraints?.maxApiEntriesPerColor || 3} 项）`;
  }
  return `${colorLabel}槽位已满（最多 3 槽），无法再选择`;
}

export function matchesParentFactorFilters(
  parent: Dashboard['parents'][number],
  filters: ParentFactorFilter[],
) {
  return filters.every((filter) => {
    const members =
      filter.scope === 'self'
        ? [parent]
        : [parent, ...(parent.ancestors || [])];
    const stars = members.reduce(
      (total, member) =>
        total +
        (member.factors || [])
          .filter((factor) => factor.factor_group_id === filter.groupId)
          .reduce((sum, factor) => sum + factor.stars, 0),
      0,
    );
    return stars >= Math.max(1, filter.minimumStars);
  });
}
