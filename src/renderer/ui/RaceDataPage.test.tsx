import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { SimulationStatus } from 'types/practiceRaceSimulation';
import PracticeRaceSimulationStatus from 'renderer/components/PracticeRaceSimulationStatus';
import RaceDataPage from './RaceDataPage';

jest.mock('renderer/utils/umdb', () => ({
  loadUMDB: jest.fn().mockResolvedValue({}),
  UMDB: { raceInstances: { 1: { name: '练习测试' } } },
}));
jest.mock('umdb/RaceDataParser', () => ({
  deserializeFromBase64: jest.fn(() => ({})),
}));
jest.mock('renderer/components/RaceDataPresenter', () => {
  function Presenter({ showLegacyPage }: { showLegacyPage?: boolean }) {
    return <div>{showLegacyPage ? '比赛内容' : '比赛回放视图'}</div>;
  }
  return Presenter;
});
jest.mock('renderer/components/RacePageLayout', () => ({
  __esModule: true,
  default: ({
    actions,
    children,
  }: {
    actions: ReactNode;
    children: ReactNode;
  }) => (
    <div>
      {actions}
      {children}
    </div>
  ),
}));

async function openDialog(status: SimulationStatus) {
  let notify!: (status: SimulationStatus) => void;
  const stop = jest.fn().mockResolvedValue({ ...status, stopping: true });
  window.electron = {
    race: {
      getRepeatSimulationStatus: jest.fn().mockResolvedValue(status),
      onRepeatSimulationStatus: jest.fn((callback) => {
        notify = callback;
        return jest.fn();
      }),
      stopRepeatSimulation: stop,
      archives: jest.fn().mockResolvedValue({ archives: [] }),
      repeatSimulation: jest.fn(),
    },
    autoResearch: {
      accounts: jest
        .fn()
        .mockResolvedValue([{ id: 'account', uid: '123', label: '测试账号' }]),
    },
  } as unknown as typeof window.electron;
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/race',
          state: {
            scenario: 'race',
            horseInfo: '[]',
            raceMetaInfo: { race_instance_id: 1 },
          },
        },
      ]}
    >
      <PracticeRaceSimulationStatus />
      <Routes>
        <Route path="/race" element={<RaceDataPage />} />
        <Route path="/races" element={<div>存档页面</div>} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByText('比赛内容');
  fireEvent.click(screen.getByRole('button', { name: '重复模拟' }));
  await screen.findByText('测试账号');
  return { stop, notify };
}

test('simulation count stays empty during replacement and submits the new number', async () => {
  await openDialog({ running: false, stopping: false });
  const count = screen.getByLabelText('2. 模拟次数');
  expect(count).toHaveValue(10);
  fireEvent.change(count, { target: { value: '' } });
  expect(count).toHaveValue(null);
  fireEvent.change(count, { target: { value: '35' } });
  fireEvent.blur(count);
  expect(count).toHaveValue(35);
  fireEvent.click(screen.getByRole('button', { name: '开始模拟' }));
  expect(window.electron.race.repeatSimulation).toHaveBeenCalledWith(
    expect.objectContaining({ count: 35 }),
  );
});

test('simulation count restores empty edits and normalizes only when editing ends', async () => {
  await openDialog({ running: false, stopping: false });
  const count = screen.getByLabelText('2. 模拟次数');
  fireEvent.change(count, { target: { value: '' } });
  fireEvent.blur(count);
  expect(count).toHaveValue(10);
  count.focus();
  fireEvent.change(count, { target: { value: '1234' } });
  expect(count).toHaveValue(1234);
  fireEvent.keyDown(count, { key: 'Enter' });
  expect(count).toHaveValue(1000);
  fireEvent.change(count, { target: { value: '0' } });
  expect(count).toHaveValue(0);
  fireEvent.blur(count);
  expect(count).toHaveValue(1);
  fireEvent.change(count, { target: { value: '25.9' } });
  fireEvent.blur(count);
  expect(count).toHaveValue(25);
});

test('a running dialog can close and reopen without stopping, and its task stays accessible after navigation', async () => {
  const running: SimulationStatus = {
    running: true,
    stopping: false,
    accountId: 'account',
    progress: {
      stage: 'save',
      detail: '第 3 场已保存',
      current: 3,
      total: 20,
      archiveId: 'archive',
      archiveName: '测试模拟',
    },
  };
  const { notify, stop } = await openDialog(running);
  let dialog = await screen.findByRole('dialog', { name: '重复模拟' });
  await waitFor(() =>
    expect(within(dialog).getByLabelText('2. 模拟次数')).toHaveValue(20),
  );
  expect(
    within(dialog).getByRole('button', { name: '关闭重复模拟' }),
  ).toBeEnabled();
  const exitButton = within(dialog).getByRole('button', { name: '退出模拟' });
  expect(exitButton).toBeEnabled();
  expect(exitButton.parentElement).toBe(
    within(dialog).getByRole('button', { name: '模拟中…' }).parentElement,
  );
  fireEvent.click(within(dialog).getByRole('button', { name: '关闭重复模拟' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(stop).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('3/20');
  fireEvent.click(screen.getByRole('button', { name: '重复模拟' }));
  dialog = await screen.findByRole('dialog', { name: '重复模拟' });
  expect(dialog).toHaveTextContent('第 3 场已保存');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '查看存档' }));
  await screen.findByText('存档页面');
  expect(screen.getByRole('status')).toHaveTextContent('3/20');
  fireEvent.click(screen.getByRole('button', { name: '退出模拟' }));
  expect(stop).toHaveBeenCalledTimes(1);
  act(() => notify({ ...running, stopping: true }));
  expect(screen.getByRole('button', { name: '正在退出…' })).toBeDisabled();
  act(() =>
    notify({
      ...running,
      running: false,
      progress: {
        ...running.progress!,
        stage: 'stopped',
        detail: '已停止，已保存 3 场模拟',
      },
      result: {
        ok: true,
        cancelled: true,
        completed: 3,
        total: 20,
        archiveId: 'archive',
      },
    }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    '已停止，已保存 3 场模拟',
  );
});

test('supports opening directly in replay view and switching between detail and replay tabs', async () => {
  window.electron = {
    race: {
      getRepeatSimulationStatus: jest
        .fn()
        .mockResolvedValue({ running: false, stopping: false }),
      onRepeatSimulationStatus: jest.fn(() => jest.fn()),
    },
  } as unknown as typeof window.electron;

  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/race',
          state: {
            scenario: 'race',
            horseInfo: '[]',
            raceMetaInfo: { race_instance_id: 1 },
            initialView: 'replay',
          },
        },
      ]}
    >
      <Routes>
        <Route path="/race" element={<RaceDataPage />} />
      </Routes>
    </MemoryRouter>,
  );

  expect(await screen.findByText('比赛回放视图')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '回放' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: '详情' }));
  expect(screen.getByText('比赛内容')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '详情' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
