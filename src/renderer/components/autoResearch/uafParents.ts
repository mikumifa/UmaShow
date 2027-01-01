import { isOwnDesignParent } from 'renderer/utils/offlineCareerDesign';
import { PLANNER_CATALOG } from 'renderer/utils/racePlannerCatalog';
import {
  G1_COMPATIBILITY_POINTS,
  parentCompatibilityPreview,
  relationScore,
} from './successionCompatibility';
import type { Dashboard } from './types';

type Parent = Dashboard['parents'][number];
type Candidate = {
  parent: Parent;
  base: number;
  g1: number[];
  groups: Set<number>;
};
type Pair = { first: Parent; second: Parent; total: number };

export function uafParentTotal(
  target: number,
  first: Parent,
  second: Parent,
  g1Ids: number[],
) {
  // Each slot preview includes the same cross-parent bonus. Count it once.
  return (
    parentCompatibilityPreview(target, first, second, g1Ids).total +
    parentCompatibilityPreview(target, second, undefined, g1Ids).total
  );
}

function betterPair(total: number, a: Parent, b: Parent, best: Pair) {
  if (total !== best.total) return total > best.total;
  const rank = a.rank_score + b.rank_score;
  const bestRank = best.first.rank_score + best.second.rank_score;
  if (rank !== bestRank) return rank > bestRank;
  return a.instance_id === best.first.instance_id
    ? b.instance_id > best.second.instance_id
    : a.instance_id > best.first.instance_id;
}

/** Match OnlineCareerService.best_own_parents, including ordered G1 scoring. */
export function bestOwnUafParents(
  target: number,
  parents: Dashboard['parents'],
  g1Ids: number[],
): Pair | undefined {
  if (!target || !g1Ids.length) return undefined;
  const g1 = new Set(g1Ids);
  const groupOf = (id: number) => PLANNER_CATALOG.saddleGroups[id] ?? id;
  const seen = new Set<number>();
  const byChara = new Map<number, Candidate[]>();
  parents.forEach((parent) => {
    const { instance_id: id, chara_id: chara } = parent;
    if (
      !parent.selection_id ||
      !isOwnDesignParent(parent) ||
      parent.viewer_id !== 0 ||
      !(id > 0) ||
      seen.has(id)
    )
      return;
    seen.add(id);
    if (!(chara > 0) || chara === target) return;
    const wins = (parent.win_saddle_ids ?? []).filter(Boolean);
    const group = byChara.get(chara) ?? [];
    group.push({
      parent,
      base: parentCompatibilityPreview(target, parent, undefined, g1).total,
      g1: wins
        .filter((win) => g1.has(win))
        .map(groupOf)
        .filter(Boolean),
      groups: new Set(wins.map(groupOf).filter(Boolean)),
    });
    byChara.set(chara, group);
  });

  let best: Pair | undefined;
  byChara.forEach((group) => group.sort((a, b) => b.base - a.base));
  byChara.forEach((firsts, firstId) => {
    byChara.forEach((seconds, secondId) => {
      if (firstId === secondId) return;
      const cross = relationScore(firstId, secondId);
      firsts.forEach((a) => {
        const base = a.base + cross;
        const limit = base + a.g1.length * G1_COMPATIBILITY_POINTS;
        for (let i = 0; i < seconds.length; i += 1) {
          const b = seconds[i];
          // The first side retains duplicate G1 wins. Even matching all of
          // them cannot beat this bound. Equal scores still need tie breaks.
          if (best && limit + b.base < best.total) break;
          if (a.parent.selection_id !== b.parent.selection_id) {
            const total = a.g1.reduce(
              (score, id) =>
                score + (b.groups.has(id) ? G1_COMPATIBILITY_POINTS : 0),
              base + b.base,
            );
            if (!best || betterPair(total, a.parent, b.parent, best)) {
              best = { first: a.parent, second: b.parent, total };
            }
          }
        }
      });
    });
  });
  return best;
}
