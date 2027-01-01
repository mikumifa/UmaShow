import { useState } from 'react';
import { WandSparkles } from 'lucide-react';
import { PlannerButton } from 'renderer/components/succession/PlannerComponents';
import { UMDB } from 'renderer/utils/umdb';
import type { Dashboard } from './types';
import { bestOwnUafParents, uafParentTotal } from './uafParents';

type Parent = Dashboard['parents'][number];

export default function UafParentButton({
  target,
  parents,
  first,
  second,
  g1Ids,
  busy,
  onSelect,
}: {
  target: number;
  parents: Parent[];
  first?: Parent;
  second?: Parent;
  g1Ids: number[];
  busy: boolean;
  onSelect: (firstId: string, secondId: string) => void;
}) {
  const [error, setError] = useState('');
  const ready =
    g1Ids.length > 0 && !!UMDB.successionRelations?.typesByChara[target];
  const total =
    ready && first && second
      ? uafParentTotal(target, first, second, g1Ids)
      : undefined;

  const selectParents = () => {
    if (!ready) {
      setError('相性数据未就绪');
      return;
    }
    const pair = bestOwnUafParents(target, parents, g1Ids);
    if (!pair) {
      setError('可用自有种马不足两位，已保留当前选择');
      return;
    }
    setError('');
    onSelect(pair.first.selection_id, pair.second.selection_id);
  };

  return (
    <>
      {total !== undefined && (
        <span
          role="status"
          className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-indigo-700 ring-1 ring-inset ring-indigo-200/70"
        >
          总相性 {total}
        </span>
      )}
      <PlannerButton
        size="small"
        className="ml-auto"
        disabled={!target || busy}
        title="匹配总相性最高的两位自有种马"
        onClick={selectParents}
      >
        <WandSparkles size={15} />
        一键设置种马
      </PlannerButton>
      {error && (
        <p role="alert" className="basis-full text-label text-rose-700">
          {error}
        </p>
      )}
    </>
  );
}
