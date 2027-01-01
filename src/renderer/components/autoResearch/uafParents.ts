import { parentCompatibilityPreview } from './successionCompatibility';
import type { Dashboard } from './types';

type Parent = Dashboard['parents'][number];

export default function uafParentTotal(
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
