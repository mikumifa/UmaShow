import { fireEvent, render, screen } from '@testing-library/react';
import AssetTracking, { assetHistoryRows } from './AssetTracking';
import DailyTasksProgress from './DailyTasksProgress';
import { DailyAssetSnapshot, DailyTasksConfig } from './types';

const snapshots: DailyAssetSnapshot[] = [
  {
    business_day: '2026-09-22',
    captured_at: '2026-09-22T08:00:00+08:00',
    jewels: 80,
    support_tickets: 1,
    character_tickets: 2,
    energy_drinks: 0,
  },
  {
    business_day: '2026-09-19',
    captured_at: '2026-09-19T08:00:00+08:00',
    jewels: 100,
    support_tickets: 2,
    character_tickets: 2,
    energy_drinks: 3,
  },
  {
    business_day: '2026-09-20',
    captured_at: '2026-09-20T08:00:00+08:00',
    jewels: 120,
    support_tickets: 2,
    character_tickets: 4,
    energy_drinks: 2,
  },
];

test('compares adjacent game days without presenting missing days as zero', () => {
  expect(assetHistoryRows(snapshots, 'jewels').map((row) => row.delta)).toEqual(
    [null, 20, null],
  );
  expect(
    assetHistoryRows(snapshots, 'energy_drinks').map((row) => row.delta),
  ).toEqual([null, -1, null]);
});

test('switching the tracked item updates the chart and daily changes', () => {
  render(<AssetTracking snapshots={snapshots} loading={false} />);
  expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
    '宝石每日持有量趋势',
  );
  expect(screen.getByText('+20')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '优俊少女招募券' }));
  expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
    '优俊少女招募券每日持有量趋势',
  );
  expect(screen.getByText('+2')).toBeTruthy();
  expect(screen.queryByText('+20')).toBeNull();
});

test('scopes chart svg class away from header icons, prevents clustered x-tick overlap, and uses opaque table header', () => {
  const sparseSnapshots: DailyAssetSnapshot[] = [
    ...Array.from({ length: 8 }, (_, idx) => ({
      business_day: `2026-01-${String(idx + 1).padStart(2, '0')}`,
      captured_at: `2026-01-${String(idx + 1).padStart(2, '0')}T08:00:00+08:00`,
      jewels: 1000 + idx * 50,
      support_tickets: 1,
      character_tickets: 1,
      energy_drinks: 1,
    })),
    {
      business_day: '2026-03-15',
      captured_at: '2026-03-15T08:00:00+08:00',
      jewels: 5000,
      support_tickets: 2,
      character_tickets: 2,
      energy_drinks: 2,
    },
  ];

  const { container } = render(
    <AssetTracking snapshots={sparseSnapshots} loading={false} />,
  );

  // Only the main trend chart SVG carries historyAssetChartSvg (not the 13px TrendingUp Lucide icon)
  const chartSvgs = container.querySelectorAll('.historyAssetChartSvg');
  expect(chartSvgs).toHaveLength(1);
  const allSvgsInChartBox = container.querySelectorAll(
    '.historyAssetChart svg',
  );
  expect(allSvgsInChartBox.length).toBeGreaterThan(1);
  expect(allSvgsInChartBox[0].classList.contains('historyAssetChartSvg')).toBe(
    false,
  );

  // Clustered January days + distant March day should not stack x-axis labels on top of each other
  const xTickTexts = Array.from(chartSvgs[0].querySelectorAll('text[y="204"]'));
  const xs = xTickTexts.map((node) => Number(node.getAttribute('x')));
  for (let i = 1; i < xs.length; i += 1) {
    expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(24);
  }
  expect(xTickTexts[0].textContent).toBe('01/01');
  expect(xTickTexts[xTickTexts.length - 1].textContent).toBe('03/15');

  // Table header must use solid background (not semi-transparent /95)
  const thead = container.querySelector('.historyAssetTable thead');
  expect(thead?.className).toContain('bg-slate-50');
  expect(thead?.className).not.toMatch(/bg-slate-50\/\d+/);
});

test('daily work shows the current task and completed results as updates arrive', () => {
  const daily: DailyTasksConfig = {
    run_with_career: true,
    daily_race: {
      enabled: true,
      daily_race_id: 1,
      trained_chara_id: 1,
      running_style: 1,
    },
    daily_legend_race: {
      enabled: false,
      daily_legend_race_id: 0,
      trained_chara_id: 0,
      running_style: 0,
    },
    team_stadium: { enabled: true, opponent_strength: 3 },
    limited_shop: { enabled: false, buy_all: true },
    status: 'running',
    current_task: 'daily_race',
  };
  const { rerender } = render(<DailyTasksProgress daily={daily} />);
  expect(screen.getByText('正在执行日常')).toBeTruthy();
  expect(screen.getByText('执行中').parentElement?.textContent).toContain(
    '每日赛事',
  );
  rerender(
    <DailyTasksProgress
      daily={{
        ...daily,
        current_task: 'team_stadium',
        task_results: {
          daily_race: { status: 'completed', detail: '已使用 3 张入场券' },
        },
      }}
    />,
  );
  expect(screen.getByText('执行中').parentElement?.textContent).toContain(
    '团队竞技场',
  );
  expect(screen.getByText('已使用 3 张入场券')).toBeTruthy();
});
