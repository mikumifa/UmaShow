import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import SchedulePlanDialog from './SchedulePlanDialog';
import { ScheduleIntent } from './types';

test('supports all 6 goals, disables rental_exhausted when no rental parent, and allows full timing in append mode', () => {
  const onConfirmSingle = jest.fn();

  const { rerender } = render(
    <SchedulePlanDialog
      open
      mode="append"
      settingName="非借马详设"
      usesRental={false}
      jewelQuotaLabel="本周期剩余 12 次"
      busy={false}
      onClose={jest.fn()}
      onConfirmSingle={onConfirmSingle}
    />,
  );

  // All 6 goals rendered
  expect(screen.getByRole('button', { name: /单次/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /持续/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /完成 X 次/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /获得 X 次/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /直到刷满钻石/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /直到借马用完/ })).toBeDisabled();

  // Full 3-way timing selector available even in append mode (mixed daily + once)
  expect(screen.getByRole('button', { name: '立即启动' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '定时启动' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '每日重复' })).toBeInTheDocument();

  // Pick 直到刷满钻石 + 每日重复 and confirm
  fireEvent.click(screen.getByRole('button', { name: /直到刷满钻石/ }));
  fireEvent.click(screen.getByRole('button', { name: '每日重复' }));
  fireEvent.click(screen.getByRole('button', { name: '加入队列' }));

  expect(onConfirmSingle).toHaveBeenCalledWith(
    expect.objectContaining({
      goal: 'jewel_full',
      cadence: 'daily',
    }),
  );

  // When usesRental is true, 直到借马用完 is enabled and displays live remaining count
  onConfirmSingle.mockClear();
  rerender(
    <SchedulePlanDialog
      open
      mode="start"
      settingName="借马种马"
      usesRental
      rentalSuccession={{ known: true, used: 1, max: 5, remaining: 4 }}
      jewelQuotaLabel="本周期剩余 12 次"
      busy={false}
      onClose={jest.fn()}
      onConfirmSingle={onConfirmSingle}
    />,
  );

  const rentalBtn = screen.getByRole('button', { name: /直到借马用完/ });
  expect(rentalBtn).toBeEnabled();
  expect(rentalBtn).toHaveTextContent('今日剩余 4/5 次');

  fireEvent.click(rentalBtn);
  fireEvent.click(screen.getByRole('button', { name: '开始运行' }));
  expect(onConfirmSingle).toHaveBeenCalledWith(
    expect.objectContaining({
      goal: 'rental_exhausted',
      cadence: 'once',
    }),
  );
});

test('edit mode edits mixed daily + once queue items, reorders, removes, and saves updated items', () => {
  const onSaveScheduleItems = jest.fn();
  const schedule: ScheduleIntent = {
    id: 'sched-1',
    revision: 2,
    cadence: 'daily',
    start_time: '05:00',
    end_time: '23:00',
    items: [
      {
        id: 'item-1',
        career_setting_id: 'cfg-1',
        career_setting_name: '挂钻一号',
        career_mode: 'offline',
        goal: 'jewel_drops',
        target: 20,
        cadence: 'daily',
        start_time: '05:00',
        end_time: '23:00',
        max_steps: 2500,
        burn_clocks: false,
        clock_use_limit: 1,
        preset: {},
        request: { card_id: 100101 },
      },
      {
        id: 'item-2',
        career_setting_id: 'cfg-2',
        career_setting_name: '借马二号',
        career_mode: 'offline',
        goal: 'single',
        target: 1,
        cadence: 'once',
        start_time: '05:00',
        end_time: '05:00',
        max_steps: 2500,
        burn_clocks: false,
        clock_use_limit: 1,
        preset: {},
        request: { card_id: 100201, parent_1_viewer_id: 99999 },
      },
    ],
  };

  render(
    <SchedulePlanDialog
      open
      mode="edit"
      schedule={schedule}
      initialEditItemId="item-2"
      rentalSuccession={{ known: true, used: 0, max: 5, remaining: 5 }}
      jewelQuotaLabel="本周期剩余 20 次"
      busy={false}
      onClose={jest.fn()}
      onSaveScheduleItems={onSaveScheduleItems}
    />,
  );

  expect(screen.getByText('任务设置')).toBeInTheDocument();
  // Focused on item-2 (which has rental parent -> rental_exhausted enabled)
  const rentalBtn = screen.getByRole('button', { name: /直到借马用完/ });
  expect(rentalBtn).toBeEnabled();
  fireEvent.click(rentalBtn);

  // Move item-2 up to position 0
  fireEvent.click(screen.getByRole('button', { name: '上移当前配置' }));

  // Save settings
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
  expect(onSaveScheduleItems).toHaveBeenCalledTimes(1);
  const savedItems = onSaveScheduleItems.mock.calls[0][0];
  expect(savedItems).toHaveLength(2);
  expect(savedItems[0].id).toBe('item-2');
  expect(savedItems[0].goal).toBe('rental_exhausted');
  expect(savedItems[0].cadence).toBe('once');
  expect(savedItems[1].id).toBe('item-1');
  expect(savedItems[1].cadence).toBe('daily');

  // Removing the selected item leaves the remaining item in the queue
  onSaveScheduleItems.mockClear();
  fireEvent.click(screen.getByRole('button', { name: '移出队列' }));
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
  expect(onSaveScheduleItems).toHaveBeenCalledTimes(1);
  expect(onSaveScheduleItems.mock.calls[0][0]).toHaveLength(1);
  expect(onSaveScheduleItems.mock.calls[0][0][0].id).toBe('item-1');
});
