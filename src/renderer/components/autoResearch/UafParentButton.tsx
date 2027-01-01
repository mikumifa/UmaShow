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
      setError('相性数据未就绪，请稍后重试。');
      return;
    }
    const pair = bestOwnUafParents(target, parents, g1Ids);
    if (!pair) {
      setError('没有两位符合条件的自有种马，已保留当前选择。');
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
          className="text-label font-medium tabular-nums text-indigo-700"
        >
          总相性 {total}
        </span>
      )}
      <PlannerButton
        size="small"
        className="ml-auto"
        disabled={!target || busy}
        title="选择总相性最高的两位自有种马，之后仍可手动更换"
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
