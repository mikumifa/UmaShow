import { useId } from 'react';
import { UAF_TARGETS } from '../../constant/uafTargets';

export default function UafTargetFields({
  value,
  onChange,
  disabled = false,
}: {
  value: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-2 gap-3">
      {UAF_TARGETS.map(({ label, index, min, max }) => (
        <label
          key={label}
          htmlFor={`${id}-${index}`}
          className="min-w-0 text-label font-semibold text-slate-700"
        >
          {label}软上限
          <select
            id={`${id}-${index}`}
            className="mt-1.5 h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-data font-medium tabular-nums text-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-200"
            disabled={disabled}
            value={value[index]}
            onChange={(event) => {
              const next = [...value];
              next[index] = Number(event.target.value);
              onChange(next);
            }}
          >
            <option value={0}>无上限</option>
            {Array.from(
              { length: (max - min) / 100 + 1 },
              (_, i) => min + i * 100,
            ).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
