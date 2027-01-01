import { fireEvent, render, screen } from '@testing-library/react';
import type { CharInfo } from 'types/gameTypes';
import { TrainingEventsSection } from 'renderer/components/monitor/SharedSections';
import ArcMonitor from './ArcMonitor';

const mockRecommendation = jest.fn();
jest.mock('renderer/components/MonteCarloProvider', () => ({
  useMonteCarloRecommendation: () => mockRecommendation(),
}));
jest.mock('renderer/utils/umdb', () => ({
  UMDB: {
    supportCards: {},
    charaIconPath: () => 'test.png',
    charaName: () => '伙伴甲',
  },
}));

test.each(['compact', 'desktop'])(
  'UAF %s offers local advice on the active event only',
  async (mode) => {
    const previous = window.electron;
    const analyze = jest
      .fn()
      .mockResolvedValue({ ok: true, eventScores: [15, 25] });
    Object.defineProperty(window, 'electron', {
      value: { monteCarlo: { analyze } },
      configurable: true,
    });
    const cardId = [301544, 301614, 301884, 301724, 301474, 301604];
    const event = {
      eventId: 999154002,
      uafEventId: 72,
      eventName: '本地推演测试',
      options: [1, 2].map((choiceNumber) => ({
        choiceNumber,
        desp: '',
        detail: '',
        type: 'unknown',
      })),
      uafRewards: {
        1: [{ vital: 5, probability: 1 }],
        2: [{ vital: 10, probability: 1 }],
      },
      uafBoard: {
        turn: 9,
        cardId,
        persons: cardId.map(() => ({ friendship: 60 })),
      },
    };
    const info = {
      scenarioType: 'uaf',
      gameStats: { turn: 10 },
      gameEvents: [event],
      partnerStats: [],
      commands: [],
      stats: { vital: { value: 50, max: 100 } },
    } as unknown as CharInfo;
    const makeView = (data: CharInfo) =>
      mode === 'compact' ? (
        <ArcMonitor info={data} connected fullscreen toggle={jest.fn()} />
      ) : (
        <TrainingEventsSection charInfo={data} />
      );
    try {
      mockRecommendation.mockReturnValue({ settings: { enabled: false } });
      const { rerender } = render(makeView(info));
      expect(screen.getByText(/启用育成推荐后/)).toBeTruthy();
      expect(analyze).not.toHaveBeenCalled();
      let release!: () => void;
      const stopped = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockRecommendation.mockReturnValue({
        settings: { enabled: true },
        waitForWorkerStops: () => stopped,
      });
      rerender(makeView(info));
      expect(analyze).not.toHaveBeenCalled();
      release();
      expect(await screen.findByText(/本地推演推荐第 2 项/)).toBeTruthy();
      expect(analyze).toHaveBeenCalledTimes(1);
      rerender(
        makeView({
          ...info,
          gameEvents: [
            {
              ...info.gameEvents[0],
              uafEventId: 73,
              uafRewards: undefined,
              uafBoard: undefined,
            },
          ],
        }),
      );
      expect(screen.queryByText(/本地推演推荐第/)).toBeNull();
      expect(screen.getByText(/在游戏内点「i」/)).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'electron', {
        value: previous,
        configurable: true,
      });
    }
  },
);

test('training shows partners and scenario bonuses without expanding a row', () => {
  mockRecommendation.mockReturnValue({ settings: { enabled: false } });
  const info = {
    scenarioType: 'arc',
    gameStats: { turn: 9 },
    gameEvents: [],
    partnerStats: [{ position: 1, charaId: 1001, evaluation: 72 }],
    commands: [
      {
        commandId: 101,
        level: 2,
        isEnable: 1,
        trainingPartners: [1],
        tipsPartners: [1],
        failureRate: 8,
        params: [{ targetType: 1, value: 11 }],
      },
    ],
    arcData: {
      approvalRate: 200,
      globalExp: 40,
      commandInfo: [{ commandId: 101, params: [{ targetType: 1, value: 4 }] }],
      potentials: [],
      rivals: [],
      evaluationInfo: [],
      rivalBoostBlockedCharaIds: [],
    },
  } as unknown as CharInfo;
  render(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(screen.getByAltText('伙伴甲')).toBeTruthy();
  expect(screen.getByText('72')).toBeTruthy();
  expect(screen.getByText('+15')).toBeTruthy();
  expect(screen.getByText('+4')).toBeTruthy();
  expect(screen.queryByText(/第.*回合|体力/)).toBeNull();
  expect(screen.getByRole('button', { name: '退出全屏' })).toBeTruthy();
});

test('only the training tab shows compact event outcomes and shared gains appear once', () => {
  mockRecommendation.mockReturnValue({ settings: { enabled: true } });
  const info = {
    scenarioType: 'arc',
    gameStats: { turn: 10 },
    stats: { vital: { value: 60, max: 100 } },
    partnerStats: [],
    commands: [],
    gameEvents: [
      {
        eventId: 23,
        eventName: '小栗帽惹人喜爱事件',
        options: [{ desp: '选项1' }, { desp: '选项2' }],
      },
    ],
    eventDetails: {
      23: {
        optionList: [
          {
            option: '选项1',
            gainList: [
              '技能[营养补给]灵感等级提升[2]',
              '技能[营养补给]灵感等级提升[2] / 获得[惹人喜爱○]',
            ],
          },
          {
            option: '选项2',
            gainList: [
              '力量提升[10] / 毅力提升[5]',
              '力量提升[10] / 体力降低[5]',
            ],
          },
        ],
      },
    },
  } as unknown as CharInfo;
  render(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(screen.getAllByText('营养补给')).toHaveLength(1);
  expect(screen.getAllByText('+10')).toHaveLength(1);
  expect(screen.getByText('可能额外')).toBeTruthy();
  expect(screen.getByText('或')).toBeTruthy();
  expect(screen.getByText('-5')).toBeTruthy();
  expect(screen.queryByText('等待可计算的训练回合')).toBeNull();
  ['成员', '羁绊与技能'].forEach((name) => {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.queryByText('小栗帽惹人喜爱事件')).toBeNull();
  });
  fireEvent.click(screen.getByRole('button', { name: '训练' }));
  expect(screen.getByText('小栗帽惹人喜爱事件')).toBeTruthy();
});

test('all team gauges include only the current reward, even outside training', () => {
  mockRecommendation.mockReturnValue({ settings: { enabled: false } });
  const info = {
    scenarioType: 'arc',
    gameStats: { turn: 9 },
    commands: [],
    partnerStats: [],
    arcData: {
      potentials: [],
      evaluationInfo: [],
      globalExp: 345,
      rivals: [0, 1, 2, 3].map((rivalBoost) => ({
        charaId: 1001 + rivalBoost,
        rivalBoost,
        selectionEffects: [
          { effectNum: 2, effectGroupId: 4, effectValue: 3 },
          { effectNum: 1, effectGroupId: 1, effectValue: 5 },
        ],
      })),
    },
  } as unknown as CharInfo;
  render(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  const team = screen.getByLabelText('全员群星槽');
  expect(team.querySelectorAll('.us-gauge')).toHaveLength(4);
  expect(
    Array.from(
      team.querySelectorAll('.us-gauge'),
      (gauge) => gauge.querySelectorAll('.filled').length,
    ),
  ).toEqual([3, 2, 1, 0]);
  expect(info.arcData?.rivals.map((rival) => rival.rivalBoost)).toEqual([
    0, 1, 2, 3,
  ]);
  expect(team.querySelectorAll('.us-gauge .filled')).toHaveLength(6);
  expect(team.querySelectorAll('img.us-reward')).toHaveLength(4);
  expect(team.querySelectorAll('img[src$="bonus_01.png"]')).toHaveLength(4);
  expect(screen.queryByText(/期待|适性 345/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '成员' }));
  expect(screen.getByLabelText('伙伴充电统计')).toBeTruthy();
  expect(
    screen.getByLabelText('全员群星槽').querySelectorAll('.us-reward'),
  ).toHaveLength(4);
  expect(screen.queryByText(/海外适应性|凯旋门计划成员|远征与适性/)).toBeNull();
});

test('the best action moves the highlight between training and other actions', () => {
  const info = {
    scenarioType: 'arc',
    gameStats: { turn: 9 },
    gameEvents: [],
    partnerStats: [],
    commands: [101, 105, 102, 103, 106].map((commandId) => ({
      commandId,
      level: 1,
      isEnable: 1,
      trainingPartners: [],
      tipsPartners: [],
      failureRate: 0,
      params: [],
    })),
  } as unknown as CharInfo;
  const actions = [
    { id: 31, train: 3, label: '毅力训练', scoreMean: 25001, deltaFromBest: 0 },
    {
      id: 32,
      train: 5,
      label: 'SS/SSS 对战',
      scoreMean: 24901,
      deltaFromBest: 100,
    },
    ...['休息', '佐岳外出', '普通外出', '比赛'].map((label, i) => ({
      id: 33 + i,
      train: 6 + i,
      label,
      scoreMean: 24801 - i,
      deltaFromBest: 200 + i,
    })),
  ];
  const view = (
    <ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />
  );
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    result: { ok: true, bestActionId: 31, actions },
  });
  const { container, rerender } = render(view);
  expect(
    screen.getByLabelText('毅力训练 · 推荐').classList.contains('is-best'),
  ).toBe(true);
  expect(container.querySelectorAll('.us-training.is-best')).toHaveLength(1);
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    busy: true,
    refining: true,
    refinementStatus: { totalSearches: 4800 },
    result: { ok: true, bestActionId: 31, actions },
  });
  rerender(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(screen.getByLabelText('毅力训练 · 推荐')).toBeTruthy();
  expect(screen.queryByText('正在计算推荐…')).toBeNull();
  expect(container.querySelector('.us-alternatives h3')?.textContent).toContain(
    '4,800 次',
  );
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    result: { ok: true, bestActionId: 32, actions },
  });
  rerender(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(container.querySelectorAll('.us-training.is-best')).toHaveLength(0);
  const others = screen.getByLabelText('其他行动');
  expect(others.textContent).not.toMatch(/SS|匹配|胜|群星槽/);
  expect(
    Array.from(
      others.querySelectorAll(':scope > div > b'),
      (b) => b.textContent,
    ),
  ).toEqual(['休息', '佐岳外出', '普通外出', '比赛']);
  expect(screen.getByRole('status').textContent).toContain('SS/SSS 对战');
  expect(others.querySelector('.is-best')).toBeNull();
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    result: { ok: true, bestActionId: 33, actions },
  });
  rerender(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(
    container.querySelector('.us-alternatives.is-best .is-best')?.textContent,
  ).toContain('休息');
  mockRecommendation.mockReturnValue({
    settings: { enabled: true },
    result: { ok: true, bestActionId: 32, actions },
    busy: true,
  });
  rerender(<ArcMonitor info={info} connected fullscreen toggle={jest.fn()} />);
  expect(container.querySelector('.is-best')).toBeNull();
});
