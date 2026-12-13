import { useMemo, useState, type PointerEvent } from 'react';
import type { PositionGroup } from 'renderer/utils/racePositionAnalysis';

type Section = {
  start: number;
  end: number;
  label: string;
  color: string;
};

function courseBands({ length, course }: PositionGroup) {
  const phases: Section[] = [
    {
      start: 0,
      end: length / 6,
      label: '序盘',
      color: 'bg-sky-100 text-sky-900',
    },
    {
      start: length / 6,
      end: (length * 2) / 3,
      label: '中盘',
      color: 'bg-violet-100 text-violet-900',
    },
    {
      start: (length * 2) / 3,
      end: (length * 5) / 6,
      label: '终盘前半',
      color: 'bg-amber-100 text-amber-900',
    },
    {
      start: (length * 5) / 6,
      end: length,
      label: '终盘后半',
      color: 'bg-rose-100 text-rose-900',
    },
  ];
  const bands = [{ name: '阶段', sections: phases }];
  if (!course) return bands;
  const turns = [
    ...course.straights.map(({ start, end }, i) => ({
      start,
      end,
      label: i === course.straights.length - 1 ? '最终直线' : `直线 ${i + 1}`,
      color: 'bg-sky-100 text-sky-900',
    })),
    ...course.corners.map(({ start, length: distance }, i) => ({
      start,
      end: start + distance,
      label: `弯道 ${i + 1}`,
      color: 'bg-orange-100 text-orange-900',
    })),
  ].sort((a, b) => a.start - b.start);
  const slopes: Section[] = [];
  const flat = (start: number, end: number) => {
    if (end > start)
      slopes.push({
        start,
        end,
        label: '平地',
        color: 'bg-gray-100 text-gray-600',
      });
  };
  let cursor = 0;
  [...course.slopes]
    .sort((a, b) => a.start - b.start)
    .forEach(({ start, length: distance, slope }) => {
      if (!slope || distance <= 0) return;
      flat(cursor, start);
      cursor = start + distance;
      slopes.push({
        start,
        end: cursor,
        label: slope > 0 ? '↗ 上坡' : '↘ 下坡',
        color:
          slope > 0
            ? 'bg-amber-100 text-amber-900'
            : 'bg-emerald-100 text-emerald-900',
      });
    });
  flat(cursor, length);
  return [
    ...bands,
    { name: '弯直', sections: turns },
    { name: '坡道', sections: slopes },
  ];
}

function sectionText(label: string, fraction: number) {
  if (fraction >= 0.075) return label;
  if (fraction >= 0.035) return label.slice(0, 1);
  return '';
}

function anchor(fraction: number, margin: number) {
  if (fraction <= margin) return '';
  if (fraction >= 1 - margin) return '-translate-x-full';
  return '-translate-x-1/2';
}

export default function RaceCourseDiagram({
  group,
  meters,
  onChange,
}: {
  group: PositionGroup;
  meters: number;
  onChange: (meters: number) => void;
}) {
  const [hover, setHover] = useState<number>();
  const { length } = group;
  const bands = useMemo(() => courseBands(group), [group]);
  const step = Math.ceil(length / 800) * 100;
  const ticks = Array.from(
    { length: Math.ceil(length / step) },
    (_, i) => i * step,
  )
    .filter((m) => length - m >= step * 0.65)
    .concat(length);
  const pct = (m: number) => `${(m / length) * 100}%`;
  const locate = (m: number) =>
    bands.map(({ sections }) =>
      sections.find(
        (s) =>
          s.start <= m && (m < s.end || (m === length && s.end === length)),
      ),
    );
  const current = locate(meters)
    .map((s) => s?.label ?? '未标注')
    .join(' · ');
  const point = (e: PointerEvent<HTMLInputElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    return Math.min(
      length,
      Math.max(1, Math.round(((e.clientX - left) * length) / width)),
    );
  };
  return (
    <div className="text-xs tabular-nums text-gray-600">
      <div className="relative ml-10">
        <div className="space-y-0.5" aria-hidden="true">
          {bands.map(({ name, sections }) => (
            <div key={name} className="relative h-5">
              <span className="absolute -left-10 leading-5">{name}</span>
              <div className="relative h-full overflow-hidden rounded bg-gray-50">
                {sections.map(({ start, end, label, color }) => (
                  <span
                    key={`${start}-${label}`}
                    className={`absolute inset-y-0 flex items-center justify-center overflow-hidden whitespace-nowrap border-r border-white ${color}`}
                    style={{ left: pct(start), width: pct(end - start) }}
                  >
                    {sectionText(label, (end - start) / length)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-blue-700"
          style={{ left: pct(meters) }}
        >
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-blue-700 ring-1 ring-white" />
        </div>
        {hover != null && (
          <div
            className="pointer-events-none absolute inset-y-0 z-10 border-l border-dashed border-gray-700"
            style={{ left: pct(hover) }}
          >
            <div
              className={`absolute left-0 top-full mt-1 whitespace-nowrap rounded bg-gray-900 px-2 py-1.5 leading-5 text-white shadow ${anchor(hover / length, 0.25)}`}
            >
              <b>{hover} 米</b>
              {locate(hover).map(
                (s, i) =>
                  s && (
                    <div key={bands[i].name}>
                      {s.label} · {Math.ceil(s.start)}–
                      {Math.min(
                        length,
                        Math.ceil(s.end) - (s.end < length ? 1 : 0),
                      )}{' '}
                      米
                    </div>
                  ),
              )}
            </div>
          </div>
        )}
        <input
          type="range"
          min={1}
          max={length}
          step={1}
          value={meters}
          aria-label="赛道位置"
          aria-valuetext={`${meters} 米，${current}`}
          className="absolute inset-0 m-0 h-full w-full cursor-crosshair touch-none appearance-none bg-transparent opacity-0 focus-visible:opacity-100 focus-visible:outline-blue-600 [&::-webkit-slider-thumb]:appearance-none"
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
            setHover(undefined);
            onChange(point(e));
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              onChange(point(e));
            else setHover(point(e));
          }}
          onPointerLeave={() => setHover(undefined)}
          onBlur={() => setHover(undefined)}
        />
      </div>
      <div className="relative ml-10 mt-0.5 h-5 text-gray-500">
        {ticks.map((m) => (
          <span
            key={m}
            className={`absolute ${anchor(m / length, 0)}`}
            style={{ left: pct(m) }}
          >
            {m}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-x-2">
        <span className="font-medium text-blue-800">
          {meters} 米 · {current}
        </span>
        <span>
          {group.course ? '点击或拖动选点' : '缺少弯直和坡道数据'} · ← → 移动 1
          米 · ↑ ↓ 切换位次
        </span>
      </div>
    </div>
  );
}
