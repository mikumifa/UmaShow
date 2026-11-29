import { act, renderHook, waitFor } from '@testing-library/react';
import useJewelDropQuota from './useJewelDropQuota';

test('the run dialog uses the selected account quota and discards late responses', async () => {
  let finishFirst!: (value: {
    business_day: string;
    remaining: number;
  }) => void;
  const day = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  const query = jest
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    )
    .mockResolvedValueOnce({ business_day: day, remaining: 0 })
    .mockRejectedValueOnce(new Error('offline'));
  const { result, rerender } = renderHook(
    ({ uid }) => useJewelDropQuota(true, 'server', uid, query),
    { initialProps: { uid: 'first' } },
  );
  expect(result.current).toBe('正在查询本周期余量');
  rerender({ uid: 'second' });
  await waitFor(() => expect(result.current).toBe('本周期剩余 0 次'));
  await act(async () => finishFirst({ business_day: day, remaining: 13 }));
  expect(result.current).toBe('本周期剩余 0 次');
  rerender({ uid: 'third' });
  await waitFor(() => expect(result.current).toBe('本周期剩余次数暂不可用'));
});

test('an open dialog recovers after the quota service restarts and stops querying when closed', async () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2026-11-29T12:00:00+08:00'));
    const query = jest.fn()
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValue({ business_day: '2026-11-29', remaining: 13 });
    const { result, rerender } = renderHook(
      ({ open }) => useJewelDropQuota(open, 'server', 'first', query),
      { initialProps: { open: true } },
    );
    await act(async () => {});
    expect(result.current).toBe('本周期剩余次数暂不可用');
    await act(async () => { jest.advanceTimersByTime(15_000); });
    expect(result.current).toBe('本周期剩余 13 次');
    rerender({ open: false });
    await act(async () => { jest.advanceTimersByTime(86_400_000); });
    expect(query).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});
