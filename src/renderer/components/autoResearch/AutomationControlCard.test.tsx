import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import AutomationControlCard from './AutomationControlCard';
import { AccountAutomation } from './types';

jest.mock('renderer/components/trainingHistory/AssetIcon', () => ({
  __esModule: true,
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

function buildAutomation(
  overrides?: Partial<AccountAutomation>,
): AccountAutomation {
  return {
    schedule: {
      id: 'sched-1',
      revision: 3,
      cadence: 'daily',
      start_time: '05:00',
      end_time: '23:00',
      paused: false,
      items: [
        {
          id: 'item-daily',
          career_setting_id: 'cfg-daily',
          career_setting_name: '每日挂钻',
          career_mode: 'offline',
          goal: 'jewel_full',
          target: 1,
          cadence: 'daily',
          start_time: '05:00',
          end_time: '23:00',
          max_steps: 2500,
          burn_clocks: false,
          clock_use_limit: 1,
          preset: {},
          request: { card_id: 100101, parent_1_viewer_id: 12345 },
        },
        {
          id: 'item-once',
          career_setting_id: 'cfg-once',
          career_setting_name: '借马种马',
          career_mode: 'offline',
          goal: 'rental_exhausted',
          target: 1,
          cadence: 'once',
          start_time: '05:00',
          end_time: '05:00',
          max_steps: 2500,
          burn_clocks: false,
          clock_use_limit: 1,
          preset: {},
          request: { card_id: 100201, parent_1_viewer_id: 67890 },
        },
      ],
    },
    observation: {
      phase: 'running',
      reason: '',
      last_error: '',
      current_item_id: 'item-daily',
      current_index: 0,
      completed_runs: 2,
      jewel_drops: 14,
      wake_at: '',
      daily_completed_runs: 2,
      daily_jewel_drops: 14,
      item_progress: [
        {
          id: 'item-daily',
          completed_runs: 2,
          jewel_drops: 14,
          rental_exhausted: false,
          active: true,
        },
        {
          id: 'item-once',
          completed_runs: 0,
          jewel_drops: 0,
          rental_exhausted: false,
          active: false,
        },
      ],
      runner: { running: true },
    },
    ...overrides,
  };
}

test('renders unified task card with Add/Settings/Pause/Close in the header, without the old 4 inline mode buttons', () => {
  const openScheduleSettings = jest.fn();
  const openAppendCareerPlan = jest.fn();

  render(
    <AutomationControlCard
      automation={buildAutomation()}
      runnerStopping={false}
      runnerPaused={false}
      busy=""
      runDailyTasksWithCareer
      openScheduleSettings={openScheduleSettings}
      pauseCareer={jest.fn()}
      resumeCareer={jest.fn()}
      closeCareerPlan={jest.fn()}
      editPreset={jest.fn()}
      canAppendCareerPlan
      openAppendCareerPlan={openAppendCareerPlan}
      currentCareerActive
      currentRunnerStats={{}}
      offlineMode
      serverHostedMode
      idleSingleMode={{
        detected: true,
        active: true,
        state: 'playing',
        state_code: 1,
        ends_at: '2026-12-07T22:35:00+08:00',
      }}
      rentalSuccession={{ known: true, used: 2, max: 5, remaining: 3 }}
      abandonCareer={jest.fn()}
    />,
  );

  // Header action row has 添加 / 设置 / 暂停 / 关闭 together
  const addBtn = screen.getByRole('button', { name: '添加' });
  const settingsBtn = screen.getByRole('button', { name: '设置' });
  expect(addBtn).toBeEnabled();
  expect(settingsBtn).toBeEnabled();
  expect(screen.getByRole('button', { name: '暂停' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '添加配置' })).toBeNull();

  // Old 4 inline mode switcher buttons must not exist on the card
  expect(screen.queryByRole('button', { name: '单次' })).toBeNull();
  expect(screen.queryByRole('button', { name: '持续' })).toBeNull();
  expect(screen.queryByRole('button', { name: '完成 X 次' })).toBeNull();
  expect(screen.queryByRole('button', { name: '获得 X 次' })).toBeNull();
  expect(screen.queryByRole('button', { name: '应用修改' })).toBeNull();

  // Unified card shows merged task status, mixed cadence badge, and queue items
  expect(screen.getByText('每日 + 单次')).toBeInTheDocument();
  expect(screen.getByText('队列 1/2')).toBeInTheDocument();
  expect(screen.getAllByText(/刷满 14\/20 钻/).length).toBeGreaterThan(0);
  expect(screen.getByText('借马种马')).toBeInTheDocument();
  expect(screen.getByText('借马剩 3/5')).toBeInTheDocument();
  expect(screen.getByText(/预计 .*22:35 完成/)).toBeInTheDocument();

  // Clicking Settings opens settings for the active item
  fireEvent.click(settingsBtn);
  expect(openScheduleSettings).toHaveBeenCalledWith('item-daily');

  // Clicking a specific queue item opens settings focused on that item
  fireEvent.click(screen.getByRole('button', { name: /借马种马/ }));
  expect(openScheduleSettings).toHaveBeenCalledWith('item-once');

  // Header 添加 button triggers queue append flow
  fireEvent.click(addBtn);
  expect(openAppendCareerPlan).toHaveBeenCalledTimes(1);
});

test('renders visual vitality gauge, motivation badge, deduplicated once labels, and collapsible long queue', () => {
  const manyItems = Array.from({ length: 12 }, (_, index) => ({
    id: `item-${index + 1}`,
    career_setting_id: `cfg-${index + 1}`,
    career_setting_name: `UAF 配置 ${index + 1}`,
    career_mode: 'online' as const,
    goal: 'single' as const,
    target: 1,
    cadence: 'once' as const,
    start_time: '05:00',
    end_time: '05:00',
    max_steps: 2500,
    burn_clocks: false,
    clock_use_limit: 1,
    preset: {},
    request: { card_id: 106003 },
  }));

  const automation = buildAutomation({
    schedule: {
      id: 'sched-long',
      revision: 5,
      cadence: 'once',
      start_time: '05:00',
      end_time: '05:00',
      paused: false,
      items: manyItems,
    },
    observation: {
      phase: 'running',
      reason: '',
      last_error: '',
      current_item_id: 'item-1',
      current_index: 0,
      completed_runs: 0,
      jewel_drops: 0,
      wake_at: '',
      daily_completed_runs: 0,
      daily_jewel_drops: 0,
      item_progress: [],
      runner: { running: true, turn: 11 },
    },
  });

  render(
    <AutomationControlCard
      automation={automation}
      runnerStopping={false}
      runnerPaused={false}
      busy=""
      runDailyTasksWithCareer={false}
      openScheduleSettings={jest.fn()}
      pauseCareer={jest.fn()}
      resumeCareer={jest.fn()}
      closeCareerPlan={jest.fn()}
      editPreset={jest.fn()}
      canAppendCareerPlan
      openAppendCareerPlan={jest.fn()}
      currentCareerActive
      currentRunnerStats={{
        hp: 62,
        max_hp: 108,
        motivation: 5,
        speed: 254,
        stamina: 145,
        power: 140,
        guts: 210,
        wit: 242,
        skill_point: 331,
      }}
      runner={{
        running: true,
        turn: 11,
        live_activity: {
          stage: 'request',
          endpoint: 'single_mode_sport/check_event',
          detail: '',
          delay: 0,
          updated_at: 0,
        },
      }}
      offlineMode={false}
      serverHostedMode
      abandonCareer={jest.fn()}
    />,
  );

  // Visual vitality gauge & mood badge instead of raw "干劲 5"
  expect(screen.getByLabelText('体力 62/108')).toBeInTheDocument();
  expect(screen.getByText('极好')).toBeInTheDocument();
  expect(screen.queryByText('干劲 5')).toBeNull();
  expect(screen.queryByText('点击条目可修改设置或顺序')).toBeNull();

  // Long queue collapses to 6 items and expands to all 12 on demand
  expect(
    screen.getByRole('heading', { name: 'UAF 配置 1' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('UAF 配置 12')).toBeNull();
  // First queue item should NOT duplicate "单次" twice
  const firstQueueRow = screen.getByRole('button', { name: /UAF 配置 1\b/ });
  expect(firstQueueRow.textContent?.match(/单次/g)).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: '展开全部 (12)' }));
  expect(screen.getByText('UAF 配置 12')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '收起队列' }));
  expect(screen.queryByText('UAF 配置 12')).toBeNull();
});

test('keeps the trainee character icon unboxed without border or background wrapper', () => {
  render(
    <AutomationControlCard
      automation={buildAutomation()}
      runnerStopping={false}
      runnerPaused={false}
      busy=""
      runDailyTasksWithCareer={false}
      openScheduleSettings={jest.fn()}
      pauseCareer={jest.fn()}
      resumeCareer={jest.fn()}
      closeCareerPlan={jest.fn()}
      editPreset={jest.fn()}
      canAppendCareerPlan
      openAppendCareerPlan={jest.fn()}
      currentCareerActive
      activeCareerIconPath="trained_chr_icon/1001_100101.png"
      activeCareer={{ name: '特别周' } as never}
      currentRunnerStats={{}}
      offlineMode={false}
      serverHostedMode
      abandonCareer={jest.fn()}
    />,
  );

  const portrait = screen.getByAltText('特别周');
  const wrapper = portrait.parentElement;
  expect(wrapper).not.toBeNull();
  expect(wrapper?.className).not.toMatch(
    /\bborder\b|\bbg-|\brounded-|\boverflow-hidden\b/,
  );
});
