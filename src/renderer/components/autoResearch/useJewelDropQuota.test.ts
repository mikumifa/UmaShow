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
