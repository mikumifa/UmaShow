import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Gem,
  Minus,
  Sparkles,
  Ticket,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { DailyAssetSnapshot } from './types';
import { AssetMetric, AssetTrackingRow } from './useHistoryPages';
import './History.css';

const items = [
  ['jewels', '宝石', Gem],
  ['support_tickets', '协助卡招募券', Ticket],
  ['character_tickets', '优俊少女招募券', Sparkles],
  ['energy_drinks', '能量饮料', Zap],
] as const;

type AssetKey = (typeof items)[number][0];
const dayNumber = (day: string) =>
  Date.parse(`${day}T00:00:00+08:00`) / 86400000;

export function assetHistoryRows(
  snapshots: DailyAssetSnapshot[],
  key: AssetKey,
) {
  const ordered = [...snapshots].sort((a, b) =>
    a.business_day.localeCompare(b.business_day),
  );
  return ordered.map((snapshot, index) => {
    const previous = ordered[index - 1];
    const consecutive =
      previous &&
      dayNumber(snapshot.business_day) - dayNumber(previous.business_day) === 1;
    return {
      ...snapshot,
      value: snapshot[key],
      delta: consecutive ? snapshot[key] - previous[key] : null,
    };
  });
}

const formatDelta = (delta: number | null) =>
  delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta.toLocaleString()}`;

const formatShortDay = (day: string) => day.slice(5).replace('-', '/');

const compactNumberFormatter = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const mobileCaptureFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const desktopCaptureFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function deltaBadgeClass(delta: number | null) {
  if (delta !== null && delta > 0) {
    return 'border-emerald-200/80 bg-emerald-50 text-emerald-700';
  }
  if (delta !== null && delta < 0) {
    return 'border-rose-200/80 bg-rose-50 text-rose-700';
  }
  return 'border-slate-200/80 bg-slate-100/80 text-slate-600';
}

function deltaTextClass(delta: number | null) {
  if (delta !== null && delta > 0) return 'text-emerald-700';
  if (delta !== null && delta < 0) return 'text-rose-700';
  return 'text-slate-600';
}

function renderDeltaIcon(delta: number | null) {
  if (delta !== null && delta > 0) {
    return <ArrowUpRight size={13} aria-hidden="true" />;
  }
  if (delta !== null && delta < 0) {
    return <ArrowDownRight size={13} aria-hidden="true" />;
  }
  return <Minus size={11} aria-hidden="true" />;
}

function xTickAnchor(rowCount: number, tickPos: number, tickCount: number) {
  if (rowCount === 1) return 'middle';
  if (tickPos === 0) return 'start';
  if (tickPos === tickCount - 1) return 'end';
  return 'middle';
}

function AssetTracking({
  snapshots,
  loading,
  metric,
  onMetricChange,
  pagedRows,
  error,
}: {
  snapshots: DailyAssetSnapshot[];
  loading: boolean;
  metric?: AssetMetric;
  onMetricChange?: (metric: AssetMetric) => void;
  pagedRows?: AssetTrackingRow[];
  error?: string;
}) {
  const [localSelected, setLocalSelected] = useState<AssetKey>('jewels');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const selected = metric ?? localSelected;
  const setSelected = onMetricChange ?? setLocalSelected;
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(420);
  const gradientId = useId().replace(/:/g, '');
  const hasSnapshots = (pagedRows ?? snapshots).length > 0;

  useEffect(() => {
    setHoveredIndex(null);
  }, [selected, snapshots, pagedRows]);

  useEffect(() => {
    const element = chartRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setChartWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasSnapshots]);

  const rows = useMemo(
    () =>
      pagedRows
        ? [...pagedRows].sort((a, b) =>
            a.business_day.localeCompare(b.business_day),
          )
        : assetHistoryRows(snapshots, selected),
    [selected, snapshots, pagedRows],
  );
  const reversedRows = useMemo(() => [...rows].reverse(), [rows]);
  const latest = rows.at(-1);
  const earliest = rows[0];
  const [, name, ActiveIcon] = items.find(([key]) => key === selected)!;

  const periodStats = useMemo(() => {
    if (!rows.length) return null;
    let peak = rows[0].value;
    let low = rows[0].value;
    rows.forEach((row) => {
      if (row.value > peak) peak = row.value;
      if (row.value < low) low = row.value;
    });
    const spanDelta =
      rows.length > 1 ? rows[rows.length - 1].value - rows[0].value : null;
    return { peak, low, spanDelta, days: rows.length };
  }, [rows]);

  const maximum = Math.max(
    2,
    Math.ceil(Math.max(0, ...rows.map((row) => row.value)) / 2) * 2,
  );
  const plotLeft = 52;
  const plotRight = Math.max(plotLeft + 60, chartWidth - 16);
  const plotTop = 18;
  const plotBottom = 184;
  const firstDay = rows.length ? dayNumber(rows[0].business_day) : 0;
  const span = latest ? dayNumber(latest.business_day) - firstDay : 0;

  const points = useMemo(
    () =>
      rows.map((row) => ({
        x: span
          ? plotLeft +
            ((dayNumber(row.business_day) - firstDay) / span) *
              (plotRight - plotLeft)
          : (plotLeft + plotRight) / 2,
        y: plotBottom - (row.value / maximum) * (plotBottom - plotTop),
      })),
    [rows, span, firstDay, plotLeft, plotRight, plotBottom, plotTop, maximum],
  );

  // Build consecutive area polygons & line paths so missing days stay visibly broken
  const chartSegments = useMemo(() => {
    const segments: Array<{
      key: string;
      linePath: string;
      areaPath: string;
    }> = [];
    let current: Array<{ x: number; y: number }> = [];
    let startKey = '';

    const flush = () => {
      if (current.length >= 2) {
        const linePath = current
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
          .join(' ');
        const first = current[0];
        const last = current[current.length - 1];
        const areaPath = `${linePath} L ${last.x} ${plotBottom} L ${first.x} ${plotBottom} Z`;
        segments.push({ key: startKey, linePath, areaPath });
      }
      current = [];
    };

    rows.forEach((row, index) => {
      const point = points[index];
      const previous = rows[index - 1];
      const isGap =
        index === 0 ||
        row.delta === null ||
        dayNumber(row.business_day) - dayNumber(previous.business_day) !== 1;
      if (isGap) {
        flush();
        startKey = row.business_day;
        current = [point];
      } else {
        current.push(point);
      }
    });
    flush();
    return segments;
  }, [points, plotBottom, rows]);

  const xTickIndices = useMemo(() => {
    if (rows.length <= 1) return rows.length ? [0] : [];
    const maxTicks = chartWidth < 360 ? 3 : 5;
    const minSpacingPx = 48;
    const lastIdx = rows.length - 1;
    const candidates = new Set<number>([0, lastIdx]);
    if (rows.length <= maxTicks) {
      rows.forEach((_, idx) => candidates.add(idx));
    } else {
      const steps = maxTicks - 1;
      for (let step = 1; step < steps; step += 1) {
        candidates.add(Math.round((step * lastIdx) / steps));
      }
    }
    const ordered = [...candidates].sort((a, b) => a - b);
    const filtered: number[] = [];
    ordered.forEach((idx) => {
      const x = points[idx]?.x ?? 0;
      if (filtered.length === 0) {
        filtered.push(idx);
        return;
      }
      const prevX = points[filtered[filtered.length - 1]]?.x ?? 0;
      if (idx === lastIdx) {
        if (filtered.length > 1 && x - prevX < minSpacingPx) {
          filtered.pop();
        }
        if (x - (points[filtered[filtered.length - 1]]?.x ?? 0) >= 24) {
          filtered.push(idx);
        }
        return;
      }
      if (x - prevX >= minSpacingPx) {
        filtered.push(idx);
      }
    });
    return filtered;
  }, [chartWidth, points, rows]);

  const hoveredRow = hoveredIndex != null ? rows[hoveredIndex] : null;
  const hoveredPoint = hoveredIndex != null ? points[hoveredIndex] : null;

  const updateHoveredFromPointer = (
    event: ReactPointerEvent<SVGSVGElement>,
  ) => {
    if (!points.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * chartWidth;
    let nearest = 0;
    let bestDist = Infinity;
    points.forEach((pt, idx) => {
      const dist = Math.abs(pt.x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = idx;
      }
    });
    setHoveredIndex(nearest);
  };

  return (
    <section
      className="historyTracking uma-task-card"
      data-asset={selected}
      aria-busy={loading}
    >
      <div
        className="historyAssetSwitch"
        role="group"
        aria-label="选择追踪物品"
      >
        {items.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={selected === key}
            onClick={() => setSelected(key)}
            className="historyAssetTab"
          >
            <Icon size={15} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {latest ? (
        <>
          <div className="historyAssetOverview">
            <div className="historyAssetBalance">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-data font-semibold text-slate-800">
                  <ActiveIcon
                    size={16}
                    aria-hidden="true"
                    className="historyAssetAccentIcon shrink-0"
                  />
                  {name}持有量
                </h3>
                <span className="rounded-md bg-white/80 px-2 py-0.5 text-caption font-medium tabular-nums text-slate-500">
                  {latest.business_day}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                <p className="historyAssetValue font-bold leading-none tabular-nums">
                  {latest.value.toLocaleString()}
                </p>
                <span
                  className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-caption font-semibold tabular-nums ${deltaBadgeClass(latest.delta)}`}
                  title="较前一日变化"
                >
                  {renderDeltaIcon(latest.delta)}
                  <span>较前日 {formatDelta(latest.delta)}</span>
                </span>
              </div>

              {periodStats && periodStats.days > 1 ? (
                <div className="mt-3.5 grid grid-cols-3 gap-1.5 border-t border-black/5 pt-3 text-caption">
                  <div className="rounded-lg bg-white/70 px-2 py-1.5">
                    <div className="text-slate-500">净变动</div>
                    <div
                      className={`mt-0.5 font-semibold tabular-nums ${deltaTextClass(periodStats.spanDelta)}`}
                    >
                      {formatDelta(periodStats.spanDelta)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/70 px-2 py-1.5">
                    <div className="text-slate-500">最高</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-slate-800">
                      {periodStats.peak.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/70 px-2 py-1.5">
                    <div className="text-slate-500">统计天数</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-slate-800">
                      {periodStats.days} 天
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="historyAssetChart" ref={chartRef}>
              <div className="mb-1 flex items-center justify-between gap-2 text-caption text-slate-500">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-slate-600">
                  <TrendingUp
                    size={13}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span>趋势变化</span>
                </span>
                {earliest ? (
                  <span className="whitespace-nowrap tabular-nums">
                    {formatShortDay(earliest.business_day)}
                    {rows.length > 1
                      ? ` – ${formatShortDay(latest.business_day)}`
                      : ''}
                  </span>
                ) : null}
              </div>

              <div className="relative">
                <svg
                  viewBox={`0 0 ${chartWidth} 214`}
                  height="214"
                  className="historyAssetChartSvg w-full select-none"
                  role="img"
                  aria-label={`${name}每日持有量趋势`}
                  onPointerMove={updateHoveredFromPointer}
                  onPointerDown={updateHoveredFromPointer}
                  onPointerLeave={() => setHoveredIndex(null)}
                >
                  <title>{`${name}每日持有量趋势，详细数量见下方表格`}</title>
                  <defs>
                    <linearGradient
                      id={`asset-area-${gradientId}`}
                      x1="0"
                      x2="0"
                      y1="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="var(--tracking-accent)"
                        stopOpacity="0.22"
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--tracking-accent)"
                        stopOpacity="0.01"
                      />
                    </linearGradient>
                  </defs>

                  {[0, 0.5, 1].map((ratio) => {
                    const y = plotBottom - ratio * (plotBottom - plotTop);
                    return (
                      <g key={ratio}>
                        <line
                          x1={plotLeft}
                          x2={plotRight}
                          y1={y}
                          y2={y}
                          className="historyChartGrid"
                        />
                        <text
                          x={plotLeft - 8}
                          y={y}
                          textAnchor="end"
                          dominantBaseline="middle"
                          className="historyChartLabel"
                        >
                          {compactNumberFormatter.format(maximum * ratio)}
                        </text>
                      </g>
                    );
                  })}

                  {chartSegments.map((segment) => (
                    <g key={segment.key}>
                      <path
                        d={segment.areaPath}
                        fill={`url(#asset-area-${gradientId})`}
                      />
                      <path
                        d={segment.linePath}
                        fill="none"
                        className="historyChartLine"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ))}

                  {hoveredPoint ? (
                    <line
                      x1={hoveredPoint.x}
                      x2={hoveredPoint.x}
                      y1={plotTop}
                      y2={plotBottom}
                      className="historyChartCrosshair"
                    />
                  ) : null}

                  {rows.map((row, index) => {
                    const point = points[index];
                    const isHovered = index === hoveredIndex;
                    const denseSeries = rows.length > 20;
                    let pointRadius = 3.5;
                    if (isHovered) pointRadius = 5;
                    else if (denseSeries) pointRadius = 2;
                    return (
                      <g key={row.business_day}>
                        {isHovered ? (
                          <circle
                            cx={point.x}
                            cy={point.y}
                            r="8"
                            className="historyChartPointHalo"
                          />
                        ) : null}
                        <circle
                          cx={point.x}
                          cy={point.y}
                          r={pointRadius}
                          className={
                            denseSeries && !isHovered
                              ? 'historyChartPointDense'
                              : 'historyChartPoint'
                          }
                        >
                          <title>
                            {`${row.business_day}：${row.value.toLocaleString()}，较前日 ${formatDelta(row.delta)}`}
                          </title>
                        </circle>
                      </g>
                    );
                  })}

                  {xTickIndices.map((idx, tickPos) => {
                    const row = rows[idx];
                    const pt = points[idx];
                    if (!row || !pt) return null;
                    const anchor = xTickAnchor(
                      rows.length,
                      tickPos,
                      xTickIndices.length,
                    );
                    return (
                      <text
                        key={row.business_day}
                        x={pt.x}
                        y="204"
                        textAnchor={anchor}
                        className="historyChartLabel"
                      >
                        {formatShortDay(row.business_day)}
                      </text>
                    );
                  })}
                </svg>

                {hoveredRow && hoveredPoint ? (
                  <div
                    className="pointer-events-none absolute top-1 z-10 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-caption shadow-md"
                    style={{
                      left:
                        hoveredPoint.x > chartWidth * 0.62
                          ? undefined
                          : `${Math.max(8, Math.min(hoveredPoint.x + 10, chartWidth - 150))}px`,
                      right:
                        hoveredPoint.x > chartWidth * 0.62
                          ? `${Math.max(8, chartWidth - hoveredPoint.x + 10)}px`
                          : undefined,
                    }}
                  >
                    <div className="font-medium tabular-nums text-slate-500">
                      {hoveredRow.business_day}
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                      <strong className="text-data text-slate-900">
                        {hoveredRow.value.toLocaleString()}
                      </strong>
                      <span
                        className={`font-semibold ${deltaTextClass(hoveredRow.delta)}`}
                      >
                        {formatDelta(hoveredRow.delta)}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="historyAssetTableScroll">
            <table className="historyAssetTable">
              <caption className="sr-only">{name}每日持有量与变化</caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-caption text-slate-500">
                <tr>
                  <th scope="col">游戏日</th>
                  <th scope="col" className="text-right">
                    持有量
                  </th>
                  <th scope="col" className="text-right">
                    较前日
                  </th>
                  <th scope="col" className="historyAssetCapture text-right">
                    记录时间
                  </th>
                </tr>
              </thead>
              <tbody>
                {reversedRows.map((row) => {
                  const capturedDate = new Date(row.captured_at);
                  const validCapturedDate = !Number.isNaN(
                    capturedDate.getTime(),
                  );
                  return (
                    <tr
                      key={row.business_day}
                      className="border-b border-slate-100 last:border-0"
                    >
                      <td className="font-medium tabular-nums text-slate-700">
                        {row.business_day}
                        <span className="historyAssetCaptureMobile">
                          {validCapturedDate
                            ? mobileCaptureFormatter.format(capturedDate)
                            : ''}
                        </span>
                      </td>
                      <td className="text-right font-semibold tabular-nums text-slate-900">
                        {row.value.toLocaleString()}
                      </td>
                      <td className="text-right tabular-nums">
                        <span
                          className={`inline-flex min-w-[3.25rem] justify-end whitespace-nowrap rounded-md border px-1.5 py-0.5 text-caption font-semibold ${deltaBadgeClass(row.delta)}`}
                        >
                          {formatDelta(row.delta)}
                        </span>
                      </td>
                      <td className="historyAssetCapture text-right text-caption tabular-nums text-slate-500">
                        {validCapturedDate
                          ? desktopCaptureFormatter.format(capturedDate)
                          : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {!latest && !error ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center py-14 text-center text-data text-slate-500"
        >
          <TrendingUp
            size={28}
            aria-hidden="true"
            className="mb-2 text-slate-300"
          />
          <p>{loading ? '读取中…' : '暂无追踪记录'}</p>
        </div>
      ) : null}
    </section>
  );
}

export default memo(AssetTracking);
