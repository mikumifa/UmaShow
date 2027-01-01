import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  RaceSimulateData,
  RaceSimulateEventData_SimulateEventType,
} from 'umdb/race_data_pb';
import type { UMDB } from 'renderer/utils/umdb';
import RaceDataPresenter from './RaceDataPresenter';
import RaceTelemetryOverview from './RaceTelemetryOverview';

jest.mock('echarts-for-react/lib/core', () => {
  function MockECharts() {
    return <div data-testid="mock-echarts" />;
  }
  return MockECharts;
});
jest.mock('echarts/charts', () => ({ LineChart: {} }));
jest.mock('echarts/components', () => ({
  DataZoomSliderComponent: {},
  GridComponent: {},
  LegendComponent: {},
  MarkAreaComponent: {},
  MarkLineComponent: {},
  TooltipComponent: {},
}));
jest.mock('echarts/core', () => ({ use: jest.fn() }));
jest.mock('echarts/renderers', () => ({ SVGRenderer: {} }));
jest.mock('./trainingHistory/AssetIcon', () => ({
  __esModule: true,
  default: ({ alt, className }: { alt: string; className?: string }) => (
    <img alt={alt} className={className} />
  ),
}));

const mockUmdb = {
  raceInstances: {
    1001: { courseSet: 10902 },
  },
  skillName: (id: number) => {
    if (id === 200201) return '良场之鬼';
    if (id === 200332) return '弧线教授';
    return `技能${id}`;
  },
} as unknown as typeof UMDB;

function makeRaceData(): RaceSimulateData {
  return new RaceSimulateData({
    frame: [
      {
        time: 0,
        horseFrame: [
          {
            distance: 0,
            lanePosition: 200,
            speed: 1500,
            hp: 1200,
            blockFrontHorseIndex: -1,
            temptationMode: 0,
          },
          {
            distance: 0,
            lanePosition: 600,
            speed: 1450,
            hp: 1150,
            blockFrontHorseIndex: -1,
            temptationMode: 0,
          },
        ],
      },
      {
        time: 2,
        horseFrame: [
          {
            distance: 35,
            lanePosition: 220,
            speed: 1850,
            hp: 1100,
            blockFrontHorseIndex: 1,
            temptationMode: 0,
          },
          {
            distance: 40,
            lanePosition: 500,
            speed: 1950,
            hp: 1060,
            blockFrontHorseIndex: -1,
            temptationMode: 1,
          },
        ],
      },
      {
        time: 5,
        horseFrame: [
          {
            distance: 110,
            lanePosition: 240,
            speed: 2050,
            hp: 950,
            blockFrontHorseIndex: -1,
            temptationMode: 0,
          },
          {
            distance: 102,
            lanePosition: 480,
            speed: 1900,
            hp: 910,
            blockFrontHorseIndex: -1,
            temptationMode: 0,
          },
        ],
      },
    ],
    horseResult: [
      { finishOrder: 0, finishTimeRaw: 5 },
      { finishOrder: 1, finishTimeRaw: 5.4 },
    ],
    event: [
      {
        event: {
          frameTime: 0,
          type: RaceSimulateEventData_SimulateEventType.SKILL,
          param: [0, 200201, -1],
        },
      },
      {
        event: {
          frameTime: 2,
          type: RaceSimulateEventData_SimulateEventType.SKILL,
          param: [0, 200332, 24000],
        },
      },
    ],
  });
}

test('renders empty state gracefully when frame data is missing', () => {
  render(
    <RaceTelemetryOverview
      displayNames={{}}
      raceData={new RaceSimulateData({ frame: [], horseResult: [], event: [] })}
      umdb={mockUmdb}
      iconPathByFrameOrder={{}}
    />,
  );
  expect(screen.getByText(/没有可用帧数据/)).toBeInTheDocument();
});

test('supports frame stepping, skill-bar click seeking, unboxed portraits, permanent popover, and roster controls', () => {
  render(
    <RaceTelemetryOverview
      displayNames={{
        0: '[1 号 1 名] 特别周-18000',
        1: '[2 号 2 名] 无声铃鹿-17500',
      }}
      raceData={makeRaceData()}
      raceMetaInfo={{
        race_instance_id: 1001,
        season: 1,
        weather: 1,
        ground_condition: 1,
        random_seed: 1,
      }}
      umdb={mockUmdb}
      courseDistance={1400}
      iconPathByFrameOrder={{
        0: 'trained_chr_icon/1001_100101.png',
        1: 'trained_chr_icon/1002_100201.png',
      }}
    />,
  );

  // Defaults to winner (frameOrder 0 = 特别周) and keeps portraits unboxed
  expect(
    screen.getByRole('heading', { name: '特别周-18000' }),
  ).toBeInTheDocument();
  screen.getAllByAltText('特别周-18000').forEach((img) => {
    const parent = img.parentElement;
    expect(parent?.className).not.toMatch(
      /\bborder\b|\bbg-|\brounded-|\boverflow-hidden\b/,
    );
  });

  // Step forward one frame -> 2.00s, showing blocked warning & live skill pill
  fireEvent.click(screen.getByRole('button', { name: '下一帧' }));
  expect(screen.getByText('2.00s')).toBeInTheDocument();
  expect(screen.getByText(/被 无声铃鹿-17500 阻挡/)).toBeInTheDocument();

  // Reset returns to 0.00s
  fireEvent.click(screen.getByRole('button', { name: '复位' }));
  expect(screen.getByText('0.00s')).toBeInTheDocument();

  // Clicking skill bar seeks directly to its trigger timestamp (2.00s)
  fireEvent.click(screen.getByRole('button', { name: '弧线教授' }));
  expect(screen.getByText('2.00s')).toBeInTheDocument();

  // Keyboard ArrowRight advances to 5.00s, ArrowLeft goes back to 2.00s
  fireEvent.keyDown(window, { code: 'ArrowRight' });
  expect(screen.getByText('5.00s')).toBeInTheDocument();
  // Pressing play at finish restarts cleanly from 0.00s instead of blocking
  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  expect(screen.getByText('0.00s')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '暂停' }));

  // Permanent skills popover opens and closes on Escape
  fireEvent.click(screen.getByRole('button', { name: /永久技能/ }));
  expect(screen.getByText('良场之鬼')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByText('良场之鬼')).not.toBeInTheDocument();

  // Roster visibility filter toggles between 仅聚焦 and 全显
  fireEvent.click(screen.getByRole('button', { name: '仅聚焦' }));
  expect(screen.getByRole('button', { name: '全显' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '全显' }));
  expect(screen.getByRole('button', { name: '仅聚焦' })).toBeInTheDocument();

  // Metric switch updates pressed state
  const hpBtn = screen.getByRole('button', { name: '体力' });
  fireEvent.click(hpBtn);
  expect(hpBtn).toHaveAttribute('aria-pressed', 'true');
});

test('focus-only mode follows newly selected horse, zero finishTimeRaw does not block playback, and Space works on range slider', () => {
  const zeroFinishData = new RaceSimulateData({
    frame: [
      {
        time: 0,
        horseFrame: [
          { distance: 0, lanePosition: 200, speed: 1500, hp: 1200 },
          { distance: 0, lanePosition: 600, speed: 1450, hp: 1150 },
        ],
      },
      {
        time: 3,
        horseFrame: [
          { distance: 60, lanePosition: 220, speed: 1850, hp: 1100 },
          { distance: 55, lanePosition: 500, speed: 1800, hp: 1060 },
        ],
      },
      {
        time: 6,
        horseFrame: [
          { distance: 120, lanePosition: 240, speed: 1950, hp: 950 },
          { distance: 115, lanePosition: 480, speed: 1900, hp: 910 },
        ],
      },
    ],
    horseResult: [
      { finishOrder: 0, finishTimeRaw: 0 },
      { finishOrder: 1, finishTimeRaw: 0 },
    ],
    event: [],
  });

  const { rerender } = render(
    <RaceTelemetryOverview
      displayNames={{
        0: '[1 号 1 名] 特别周',
        1: '[2 号 2 名] 无声铃鹿',
      }}
      raceData={zeroFinishData}
      umdb={mockUmdb}
      courseDistance={1400}
      iconPathByFrameOrder={{
        0: 'trained_chr_icon/1001_100101.png',
        1: 'trained_chr_icon/1002_100201.png',
      }}
    />,
  );

  // Switch to focus-only mode, then click the second horse in roster:
  // the newly selected horse must become visible instead of staying hidden.
  fireEvent.click(screen.getByRole('button', { name: '仅聚焦' }));
  fireEvent.click(screen.getByText('无声铃鹿'));
  expect(screen.getByRole('heading', { name: '无声铃鹿' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '隐藏 无声铃鹿' })).toBeVisible();

  // With finishTimeRaw === 0 (unset protobuf default), Play starts cleanly from 0s
  const slider = screen.getByRole('slider', { name: '回放进度' });
  fireEvent.change(slider, { target: { value: '3' } });
  expect(screen.getByText('3.00s')).toBeInTheDocument();

  // Space pressed while range slider has focus still toggles playback
  slider.focus();
  fireEvent.keyDown(slider, { code: 'Space' });
  expect(screen.getByRole('button', { name: '暂停' })).toBeInTheDocument();
  fireEvent.keyDown(slider, { code: 'Space' });
  expect(screen.getByRole('button', { name: '播放' })).toBeInTheDocument();

  // Replacing raceData resets playhead back to 0.00s
  rerender(
    <RaceTelemetryOverview
      displayNames={{
        0: '[1 号 1 名] 特别周',
        1: '[2 号 2 名] 无声铃鹿',
      }}
      raceData={makeRaceData()}
      umdb={mockUmdb}
      courseDistance={1400}
      iconPathByFrameOrder={{
        0: 'trained_chr_icon/1001_100101.png',
        1: 'trained_chr_icon/1002_100201.png',
      }}
    />,
  );
  expect(screen.getByText('0.00s')).toBeInTheDocument();
});

test('playing after seeking past selected horse finish time continues forward instead of resetting to 0s', () => {
  const extendedRace = new RaceSimulateData({
    frame: [
      {
        time: 0,
        horseFrame: [
          { distance: 0, lanePosition: 200, speed: 1500, hp: 1200 },
          { distance: 0, lanePosition: 600, speed: 1450, hp: 1150 },
        ],
      },
      {
        time: 5,
        horseFrame: [
          { distance: 100, lanePosition: 220, speed: 2000, hp: 1000 },
          { distance: 90, lanePosition: 500, speed: 1900, hp: 980 },
        ],
      },
      {
        time: 7,
        horseFrame: [
          { distance: 140, lanePosition: 240, speed: 1800, hp: 920 },
          { distance: 130, lanePosition: 480, speed: 1850, hp: 900 },
        ],
      },
    ],
    horseResult: [
      { finishOrder: 0, finishTimeRaw: 5 },
      { finishOrder: 1, finishTimeRaw: 6.8 },
    ],
    event: [],
  });

  render(
    <RaceTelemetryOverview
      displayNames={{ 0: '[1 号 1 名] 特别周', 1: '[2 号 2 名] 无声铃鹿' }}
      raceData={extendedRace}
      umdb={mockUmdb}
      courseDistance={1400}
      iconPathByFrameOrder={{}}
    />,
  );

  const slider = screen.getByRole('slider', { name: '回放进度' });
  fireEvent.change(slider, { target: { value: '5.5' } });
  expect(screen.getByText('5.50s')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  // Must stay at 5.50s (playing forward toward 7.00s) rather than jumping back to 0.00s
  expect(screen.getByText('5.50s')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '暂停' }));
});

test('RaceDataPresenter handles non-array horseInfo without crashing in replay and summary views', () => {
  const { rerender } = render(
    <RaceDataPresenter
      raceHorseInfo={{} as unknown as []}
      raceData={makeRaceData()}
      umdb={mockUmdb}
      showLegacyPage={false}
    />,
  );
  expect(
    screen.getByRole('region', { name: '回放控制栏' }),
  ).toBeInTheDocument();

  rerender(
    <RaceDataPresenter
      raceHorseInfo={{} as unknown as []}
      raceData={makeRaceData()}
      umdb={mockUmdb}
      showLegacyPage
    />,
  );
  expect(screen.getByText('当前记录缺少出赛马娘明细')).toBeInTheDocument();
});
