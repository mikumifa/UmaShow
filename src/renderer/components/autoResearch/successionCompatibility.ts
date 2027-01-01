import successionData from 'renderer/data/succession_data.json';
import { detailedCommonG1Count } from 'renderer/utils/saddleCompatibility';
import { UMDB } from 'renderer/utils/umdb';

import type { Dashboard } from './types';

export const G1_COMPATIBILITY_POINTS = 3;

export type ParentCompatibilityPreview = {
  label: string;
  base: number;
  total: number;
  g1Details: Array<{
    label: string;
    count: number;
  }>;
};

// Older app versions only supply the bundled planner snapshot. Prefer the
// current master for both the picker preview and automatic selection.
const fallback: NonNullable<typeof UMDB.successionRelations> = {
  relationPoints: successionData.relationPoints,
  typesByChara: Object.fromEntries(
    successionData.umas.map((uma) => [uma.id, uma.relationTypes]),
  ),
};

function baseCharaId(value: unknown) {
  const id = Number(value) || 0;
  if (!id) return 0;
  return Number(String(id).slice(0, 4)) || 0;
}

export function relationScore(...rawIds: number[]) {
  const ids = rawIds.map(baseCharaId);
  if (
    !ids.length ||
    ids.some((id) => !id) ||
    new Set(ids).size !== ids.length
  ) {
    return 0;
  }
  const { typesByChara, relationPoints } = UMDB.successionRelations ?? fallback;
  const [first, ...others] = ids.map((id) => typesByChara[id] ?? []);
  return first.reduce((total, type) => {
    if (!others.every((types) => types.includes(type))) return total;
    return total + (relationPoints[type] || 0);
  }, 0);
}

export function parentCompatibilityPreview(
  targetCharaId: number,
  candidate: Dashboard['parents'][number],
  otherParent: Dashboard['parents'][number] | undefined,
  successionG1SaddleIds: Iterable<number>,
  candidateIsFirst = true,
): ParentCompatibilityPreview {
  const candidateId = baseCharaId(candidate.chara_id);
  const targetId = baseCharaId(targetCharaId);
  const g1Details: ParentCompatibilityPreview['g1Details'] = [];
  let base = relationScore(targetId, candidateId);

  if (otherParent) {
    base += relationScore(candidateId, otherParent.chara_id);
    const count = detailedCommonG1Count(
      (candidateIsFirst ? candidate : otherParent).win_saddle_ids,
      (candidateIsFirst ? otherParent : candidate).win_saddle_ids,
      successionG1SaddleIds,
    );
    if (count !== undefined) {
      g1Details.push({ label: `和另一亲代 ${otherParent.name}`, count });
    }
  }

  const ancestors = new Map(
    candidate.ancestors.map((ancestor) => [ancestor.position_id, ancestor]),
  );
  [10, 20].forEach((position, index) => {
    const ancestor = ancestors.get(position);
    if (!ancestor) return;
    base += relationScore(targetId, candidateId, ancestor.chara_id);
    const count = detailedCommonG1Count(
      candidate.win_saddle_ids,
      ancestor.win_saddle_ids,
      successionG1SaddleIds,
    );
    if (count !== undefined) {
      g1Details.push({
        label: `和祖辈 ${index + 1} ${ancestor.name}`,
        count,
      });
    }
  });

  return {
    label: '当前继承位',
    base,
    total:
      base +
      g1Details.reduce(
        (total, detail) => total + detail.count * G1_COMPATIBILITY_POINTS,
        0,
      ),
    g1Details,
  };
}

export function parentCompatibilityTitle(
  compatibility: ParentCompatibilityPreview,
) {
  return [
    `基础相性 ${compatibility.base}`,
    ...compatibility.g1Details.map(
      (detail) =>
        `${detail.label}的胜鞍：共同 G1 ${detail.count} 场 × ${G1_COMPATIBILITY_POINTS}`,
    ),
    `总计 ${compatibility.total}`,
  ].join('\n');
}
