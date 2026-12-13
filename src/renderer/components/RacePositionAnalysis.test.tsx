import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { RaceRecord } from 'types/gameTypes';
import {
  RaceSimulateData,
  RaceSimulateEventData_SimulateEventType,
} from 'umdb/race_data_pb';
import { deserializeFromBase64 } from 'umdb/RaceDataParser';
import {
  laterSkills,
  hasRemainingWindow,
  loadPositionGroups,
  positionRows,
} from 'renderer/utils/racePositionAnalysis';
import RacePositionAnalysis from './RacePositionAnalysis';
import RaceSkillName, { compareRaceSkills } from './RaceSkillName';
import RaceStats from '../ui/RaceStats';

jest.mock('react-activation', () => ({
  useActivate: jest.fn(),
  useUnactivate: jest.fn(),
}));
jest.mock('renderer/utils/umdb', () => ({
  loadUMDB: jest.fn().mockResolvedValue({}),
  UMDB: {
    skillName: (id: number) => (id === 77 ? '快速' : '试跑'),
    raceInstances: {
      1: { name: '甲', distance: 1000 },
      2: { name: '乙', distance: 1200 },
      3: { name: '阪神', courseSet: 10902 },
    },
  },
}));
jest.mock('umdb/RaceDataParser', () => ({ deserializeFromBase64: jest.fn() }));

function replay(finishOrder: number) {
  const frame = (time: number, opponent: number, self: number) => ({
    time,
    horseFrame: [{ distance: opponent }, { distance: self }],
  });
  const event = (frameTime: number, gate = 1) => ({
    event: {
      frameTime,
      type: RaceSimulateEventData_SimulateEventType.SKILL,
      param: [gate, 77],
    },
  });
  return new RaceSimulateData({
    // At 500 m the other horse is still ahead. At 600 m it is behind.
    frame: [
      frame(0, 0, 0),
      frame(4, 440, 400),
      frame(6, 580, 600),
      frame(11, 1100, 1100),
    ],
    horseResult: [{ finishOrder: 1 - finishOrder }, { finishOrder }],
    event: finishOrder
      ? [event(1, 0)]
      : [event(1, 0), event(5), event(5.1), event(6)],
  });
}

function record(scenario: string, instance = 1, gate = 2): RaceRecord {
  return {
    filename: 'race.json',
    fullPath: 'race.json',
    createdAt: 0,
    raceMetaInfo: {
      race_instance_id: instance,
      season: 1,
      weather: 1,
      ground_condition: 1,
      random_seed: 1,
    },
    scenario,
    horses: [
      { owner_viewer_id: 7, trained_chara_id: 9, frame_order: gate },
      { owner_viewer_id: 7, trained_chara_id: 8, frame_order: 1 },
    ],
  };
}
const records = [record('win'), record('lose'), record('lose')];
const read = async (races: RaceRecord[]) =>
  (await loadPositionGroups(races, () => false, jest.fn())).forHorse('7|9');

beforeEach(() => {
  jest.mocked(deserializeFromBase64).mockImplementation((value) => {
    if (value === 'bad') throw new Error('invalid');
    return replay(value === 'win' ? 0 : 1);
  });
});

test('interpolates along the selected gate and counts a repeat once per race', async () => {
  const {
    groups: [group],
  } = await read(records);
  const later = laterSkills(group, 500, 2);
  expect(later).toMatchObject({ total: 3, atRank: 3 });
  expect(later.skills.get(77)).toMatchObject({
    first: 510,
    last: 600,
    count: 1,
    atRank: 1,
  });
  expect(laterSkills(group, 500, 1).skills.get(77)?.atRank).toBe(0);
  expect(laterSkills(group, 600, 1).skills.size).toBe(0);
  expect(laterSkills(group, 1000, 1).skills.size).toBe(0);
  expect(positionRows(group, 500)[1]).toEqual({
    rank: 2,
    count: 3,
    finishes: [1, 2],
  });
  expect(positionRows(group, 600)[0].count).toBe(3);
  expect(positionRows(group, 1000)[1].finishes).toEqual([0, 2]);
});

test('filters expired alternatives and permanent skills out of unobserved candidates', async () => {
  const {
    groups: [group],
  } = await read([record('win', 3)]);
  expect(hasRemainingWindow(200201, group, 1)).toBe(false);
  expect(hasRemainingWindow(100421, group, 1200)).toBe(true);
  expect(hasRemainingWindow(100421, group, 1202)).toBe(false);
  expect(hasRemainingWindow(200332, group, 1200)).toBe(false);
  expect(hasRemainingWindow(200652, group, 1200)).toBe(false);
  expect(hasRemainingWindow(210101, group, 1200)).toBe(true);
  expect(hasRemainingWindow(104201111, group, 1200)).toBe(true);
  expect(hasRemainingWindow(104201111, group, 1400)).toBe(false);
});

test('separates courses and skips broken replays or missing gates', async () => {
  const { groups, skipped } = await read([
    ...records,
    record('win', 2),
    record('bad'),
    record('win', 1, 0),
  ]);
  expect(skipped).toBe(2);
  expect(groups.map((g) => [g.length, g.samples.length])).toEqual([
    [1000, 3],
    [1200, 1],
  ]);
});

test('switches same-name horses without changing course, distance, rank or comparison', async () => {
  const tableRow = (
    key: string,
    speed: number,
    wins: number,
    skillId: number,
  ) => ({
    key,
    label: '采珠',
    winRate: wins / 3,
    top2Rate: 1,
    top3Rate: 1,
    wins,
    total: 3,
    top2: 3,
    top3: 3,
    horses: [
      {
        key,
        name: '采珠',
        trainerName: '训练员',
        status: [{ label: '速', value: speed }],
        properGroups: [],
        finalHpTotal: 0,
        finalHpCount: 0,
        winFinalHpTotal: 0,
        winFinalHpCount: 0,
        appearances: 3,
        winAppearances: wins,
        procStats: [],
        interferenceSkillStats: [],
        skillStats: [
          {
            skillId,
            label: skillId === 77 ? '快速' : '试跑',
            triggerRate: 0,
            winTriggerRate: 0,
            totalCount: 3,
            triggeredCount: 0,
            winTriggeredCount: 0,
            winCount: wins,
          },
        ],
      },
    ],
  });
  const single = [tableRow('7|9', 1620, 1, 77), tableRow('7|8', 1571, 2, 88)];
  const otherCourse = record('win', 2);
  otherCourse.horses.pop();
  const list = jest.fn().mockResolvedValue([...records, otherCourse]);
  jest.mocked(deserializeFromBase64).mockClear();
  window.electron = {
    race: {
      list,
      archives: jest.fn().mockResolvedValue({ archives: [] }),
      getStatsCache: jest.fn().mockResolvedValue({
        version: 7,
        archiveUpdatedAt: 1,
        cachedArchiveUpdatedAt: 1,
        cacheUpdatedAt: 1,
        data: { rowsBySize: { single, double: [], triple: [] } },
      }),
    },
  } as unknown as typeof window.electron;
  render(
    <MemoryRouter>
      <RaceStats />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /采珠.*1620/ }));
  expect(screen.queryByRole('button', { name: '技能发动位置' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '途中位次' }));
  fireEvent.change(await screen.findByRole('spinbutton'), {
    target: { value: '500' },
  });
  fireEvent.blur(screen.getByRole('spinbutton'));
  fireEvent.change(screen.getByLabelText('对比'), { target: { value: '7|9' } });
  fireEvent.click(screen.getByRole('button', { name: /第 2 名.*33.3%/ }));
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  fireEvent.click(screen.getByRole('button', { name: /^1\. 采珠.*1571/ }));
  expect(screen.getByRole('spinbutton')).toHaveValue(501);
  expect(screen.getByText(/途中第 2 名 → 完赛名次/)).toHaveTextContent('0 场');
  expect(screen.getByText(/出场 3 场，胜场 2/)).toBeVisible();
  expect(screen.getByLabelText('对比')).toHaveValue('7|9');
  expect(screen.getByRole('region', { name: '后续技能' })).toHaveTextContent(
    '无样本',
  );
  fireEvent.click(screen.getByRole('button', { name: '下一匹' }));
  expect(screen.getByLabelText('对比')).toHaveValue('7|9');
  expect(screen.getByText(/途中第 2 名 → 完赛名次/)).toHaveTextContent('3 场');
  fireEvent.change(screen.getByLabelText('赛道与参赛人数'), {
    target: { value: 'race-2/1200/2' },
  });
  fireEvent.click(screen.getByRole('button', { name: '上一匹' }));
  expect(screen.getByLabelText('赛道与参赛人数')).toHaveValue('race-2/1200/2');
  expect(screen.getByText(/没有可用回放/)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
  expect(deserializeFromBase64).toHaveBeenCalledTimes(4);
});

function Analysis() {
  return (
    <RacePositionAnalysis
      archiveId="archive"
      horseKey="7|9"
      page="position"
      horses={[
        {
          key: '7|9',
          name: '采珠',
          trainerName: '甲',
          status: [],
          skillStats: [{ skillId: 77, label: '快速' }],
        },
        {
          key: '7|8',
          name: '测试',
          trainerName: '乙',
          status: [],
          skillStats: [],
        },
      ]}
    />
  );
}

test('updates later skills with distance, rank and comparison, without rereading the archive', async () => {
  const list = jest.fn().mockResolvedValue(records);
  window.electron = { race: { list } } as unknown as typeof window.electron;
  render(<Analysis />);
  fireEvent.change(await screen.findByRole('spinbutton'), {
    target: { value: '500' },
  });
  fireEvent.click(screen.getByRole('button', { name: /第 2 名.*33.3%/ }));
  const section = screen.getByRole('region', { name: '后续技能' });
  expect(section).toHaveTextContent('快速');
  expect(section).toHaveTextContent('510–600 米');
  expect(section).toHaveTextContent('33.3%1/3');
  fireEvent.change(screen.getByRole('slider'), { target: { value: '550' } });
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.change(screen.getByLabelText('对比'), { target: { value: '7|8' } });
  expect(section).toHaveTextContent('无样本');
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  expect(section).toHaveTextContent('未习得');
  fireEvent.change(screen.getByLabelText('赛道位置'), {
    target: { value: '600' },
  });
  expect(section).toHaveTextContent('此位置之后没有技能发动记录');
  fireEvent.click(screen.getByRole('button', { name: '终点' }));
  expect(section).toHaveTextContent('已到终点');
  expect(list).toHaveBeenCalledTimes(1);
});

test('uses actual icon metadata and distinguishes evolution, base and inherited skills even with legacy labels', () => {
  expect(
    [210291, 910531, 104201111, 900101, 202552, 100421, 200201].sort(
      compareRaceSkills,
    ),
  ).toEqual([100421, 104201111, 900101, 910531, 200201, 202552, 210291]);
  const { container } = render(
    <>
      <RaceSkillName skillId={104201111} label="[本体] 进化技" />
      <RaceSkillName skillId={100421} label="大招" />
      <RaceSkillName skillId={900101} label="[继承] 大招" />
      <RaceSkillName skillId={202552} label="快速" />
    </>,
  );
  expect(screen.getByText('进化')).toHaveClass('text-pink-800');
  expect(screen.getByText('本体')).toBeVisible();
  expect(screen.getByText('继承')).toBeVisible();
  expect(screen.getByText('普通')).toBeVisible();
  expect(
    Array.from(container.querySelectorAll('img')).map((img) => img.src),
  ).toEqual(
    [20016, 20013, 20041, 20011].map((id) => `asset:///skill_icons/${id}.png`),
  );
});
test('steps through course boundaries and respects editing, endpoints and closing the view', async () => {
  const list = jest.fn().mockResolvedValue([record('win', 3)]);
  window.electron = { race: { list } } as unknown as typeof window.electron;
  const { unmount } = render(<Analysis />);
  const key = (target: Window | HTMLElement, value: string) =>
    fireEvent.keyDown(target, { key: value });
  const input = await screen.findByRole('spinbutton');
  fireEvent.change(input, { target: { value: '500' } });
  fireEvent.blur(input);
  fireEvent.click(screen.getByRole('button', { name: /第 2 名.*100.0%/ }));
  const slider = screen.getByRole('slider');
  key(slider, 'ArrowUp');
  expect(screen.getByText(/途中第 1 名 → 完赛名次/)).toHaveTextContent('0 场');
  key(window, 'ArrowUp');
  expect(screen.getByText(/途中第 1 名 → 完赛名次/)).toBeVisible();
  key(window, 'ArrowDown');
  key(window, 'ArrowDown');
  expect(screen.getByText(/途中第 2 名 → 完赛名次/)).toHaveTextContent('1 场');
  expect(input).toHaveValue(500);
  fireEvent.click(screen.getByRole('button', { name: '终盘起点' }));
  expect(input).toHaveValue(934);
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('终盘前半 · 弯道 2 · ↘ 下坡'),
  );
  key(window, 'ArrowLeft');
  expect(input).toHaveValue(933);
  expect(screen.getByText(/途中第 2 名 → 完赛名次/)).toBeVisible();
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('中盘'),
  );
  key(input, 'ArrowRight');
  expect(input).toHaveValue(933);
  fireEvent.click(screen.getByRole('button', { name: '剩余 200 米' }));
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('最终直线 · ↗ 上坡'),
  );
  fireEvent.click(screen.getByRole('button', { name: '后退 1 米' }));
  expect(input).toHaveValue(1199);
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('平地'),
  );
  key(window, 'ArrowRight');
  expect(input).toHaveValue(1200);
  fireEvent.click(screen.getByRole('button', { name: '终点' }));
  key(window, 'ArrowRight');
  expect(input).toHaveValue(1400);
  expect(screen.getByRole('button', { name: '前进 1 米' })).toBeDisabled();
  fireEvent.change(input, { target: { value: '1' } });
  key(window, 'ArrowLeft');
  expect(input).toHaveValue(1);
  expect(screen.getByRole('button', { name: '后退 1 米' })).toBeDisabled();
  unmount();
  expect(key(window, 'ArrowLeft')).toBe(true);
});
