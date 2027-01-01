import { fireEvent, render, screen, within } from '@testing-library/react';
import { UAF_COMMAND_IDS, extractUafData } from 'constant/uaf';
import type { CharInfo } from 'types/gameTypes';
import MobileMonitor from 'umashow/ArcMonitor';
import UafPanel from './UafPanel';

const mockRecommendation = jest.fn();
jest.mock('renderer/components/MonteCarloProvider', () => ({
  useMonteCarloRecommendation: () => mockRecommendation(),
}));
jest.mock('renderer/utils/umdb', () => ({
  UMDB: {
    supportCards: {},
    charas: {},
    charaIconPath: () => '',
    charaName: () => '',
  },
}));

const commandIds = [2101, 2202, 2103, 2304, 2205];
const info = {
  scenarioType: 'uaf',
  stats: {
    vital: { value: 70, max: 100 },
    speed: { value: 920 },
    stamina: { value: 471 },
    power: { value: 640 },
    guts: { value: 488 },
    wiz: { value: 460 },
    skillPoint: 400,
  },
  gameStats: { turn: 34, motivation: 4 },
  gameEvents: [],
  partnerStats: [],
  commands: commandIds.map((commandId, i) => ({
    commandId,
    isEnable: 1,
    failureRate: i * 2,
    level: 2,
    trainingPartners: [],
    tipsPartners: [],
    params: [
      { targetType: i + 1, value: 12 },
      { targetType: 30, value: 6 },
      { targetType: 10, value: -15 },
    ],
  })),
  uafData: extractUafData({
    training_array: UAF_COMMAND_IDS.map((command_id, i) => ({
      command_id,
      sport_rank: 17 + i,
    })),
    item_id_array: [6, 6],
    effected_stance_array: [{ stance_id: 201, remain_count: 2 }],
    training_gain_rank_array: commandIds.map((command_id, i) => ({
      command_id,
      gain_rank: i + 4,
    })),
    command_info_array: [
      {
        command_id: 2101,
        params_inc_dec_info_array: [
          { target_type: 1, value: 5 },
          { target_type: 3, value: 3 },
          { target_type: 10, value: -1 },
        ],
      },
    ],
  }),
} as unknown as CharInfo;

beforeEach(() => {
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    capturedState: { scenarioId: 7, turn: 33 },
    result: {
      ok: true,
      bestActionId: 5,
      searchStats: { simulations: 192, maxDepth: 4, terminal: 12 },
      actions: [
        {
          id: 5,
          train: 0,
          xiangtanType: 1,
          label: '蓝→红 · 速度训练',
          trainValue: [30, 2, 2, 0, 3, 14],
          uafTrainLevelGain: [4, 5, 6, 0, 8],
          scoreMean: 28475,
          deltaFromBest: 0,
          value: 28475,
        },
        {
          id: 0,
          train: 0,
          label: '速度训练',
          scoreMean: 28100,
          deltaFromBest: 375,
          value: 28100,
        },
        {
          id: 50,
          train: 5,
          label: '休息',
          scoreMean: 28000,
          deltaFromBest: 475,
          value: 28000,
        },
      ],
    },
  });
});

test('shows all sports, current links, merged gains, conversion costs and recommendations', () => {
  render(<UafPanel charInfo={info} />);
  const board = screen.getByLabelText('UAF 竞技进度');
  expect(board.querySelectorAll('.uaf-sport img')).toHaveLength(15);
  expect(board.textContent).toContain('12/15');
  expect(board.textContent).toContain('全胜还差 3 项');
  expect(board.textContent).toContain('蓝→红 · 速度训练');
  expect(board.textContent).toContain('最深 4 回合');
  const card = screen.getByRole('button', { name: /速度 · 机枪接球/ });
  expect(card.querySelector('img')?.getAttribute('src')).toContain(
    'sport_2101.png',
  );
  expect(card.textContent).toContain('2 连携竞技 +10');
  expect(card.textContent).toContain('用 1 次');
  expect(card.textContent).toContain('换色前总计+20');
  expect(card.textContent).toContain('换色后预计 总 +37');
  expect(card.textContent).toContain('28475');
  expect(card.textContent).not.toContain('28100');
  expect(within(card).getByText('+17')).toBeTruthy();
  expect(within(card).getByText('+3')).toBeTruthy();
  expect(within(card).getByText('-16')).toBeTruthy();
  fireEvent.mouseEnter(card);
  expect(board.querySelectorAll('[data-active]')).toHaveLength(2);
  fireEvent.mouseLeave(card);
  expect(board.querySelectorAll('[data-active]')).toHaveLength(5);
  expect(screen.getByText('休息')).toBeTruthy();
});

test('mobile keeps the UAF advice and non-training actions visible and provides the competition table', () => {
  render(<MobileMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  const card = screen.getByLabelText('速度训练 · 推荐');
  expect(card.textContent).toContain('蓝→红');
  expect(card.textContent).toContain('换前 +20');
  expect(card.textContent).toContain('预计总 +37');
  expect(screen.getByLabelText('其他行动').textContent).toContain('休息');
  expect(screen.queryByText(/充电|群星槽/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '竞技' }));
  expect(screen.getByAltText('音速击剑').getAttribute('src')).toContain(
    'sport_2205.png',
  );
  expect(screen.getByText('选拔赛第 1 轮')).toBeTruthy();
});

test('neither panel suggests a conversion from an earlier board on the same turn', () => {
  const previous = mockRecommendation();
  mockRecommendation.mockReturnValue({
    ...previous,
    capturedState: {
      ...previous.capturedState,
      state: { uaf_trainingColor: [2, 2, 1, 3, 2], uaf_xiangtanRemain: 2 },
    },
  });
  const desktop = render(<UafPanel charInfo={info} />);
  expect(desktop.container.textContent).not.toContain('蓝→红');
  expect(desktop.container.textContent).not.toContain('28475');
  desktop.unmount();
  const mobile = render(
    <MobileMonitor info={info} connected fullscreen toggle={jest.fn()} />,
  );
  expect(mobile.container.textContent).not.toContain('蓝→红');
  expect(mobile.container.textContent).not.toContain('28475');
});

test('converted five-stat totals use the displayed gain across the 1200 threshold', () => {
  const late = {
    ...info,
    stats: {
      ...info.stats,
      speed: { value: 1190, max: 1700 },
      stamina: { value: 1220, max: 1500 },
      power: { value: 1200, max: 1500 },
    },
  };
  // 30 internal speed points become 10 + 10, stamina and power add 1 each,
  // wisdom adds 3. Skill points and competition ranks are independent.
  const { unmount } = render(<UafPanel charInfo={late} />);
  const board = screen.getByLabelText('UAF 竞技进度');
  const card = screen.getByRole('button', { name: /速度 · 机枪接球/ });
  [board, card].forEach((area) => {
    expect(area.textContent).toContain('换色后预计 总 +25');
    expect(area.textContent).toContain('技 +14');
    expect(area.textContent).toContain('竞技 +23');
  });
  unmount();
  render(<MobileMonitor info={late} connected fullscreen toggle={jest.fn()} />);
  expect(screen.getByLabelText('速度训练 · 推荐').textContent).toContain(
    '预计总 +25',
  );
});
