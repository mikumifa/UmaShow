import { useEffect, useState } from 'react';

type Quota = { business_day: string; remaining: number };
type Query = (path: string, init: RequestInit) => Promise<Quota>;

export default function useJewelDropQuota(
  open: boolean,
  server: string,
  uid: string | undefined,
  query: Query,
) {
  const [result, setResult] = useState<{
    server: string;
    uid: string;
    remaining: number | null;
  } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!open || !server || !uid) return undefined;
    const controller = new AbortController();
    let resetTimer: number;
    const load = async () => {
      setResult(null);
      try {
        const quota = await query('/api/account/career/jewel-quota/query', {
          method: 'POST',
          body: JSON.stringify({ uid }),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const nextReset =
          Date.parse(`${quota.business_day}T05:00:00+08:00`) + 86_400_000;
        if (
          !Number.isFinite(nextReset) ||
          !Number.isInteger(quota.remaining) ||
          quota.remaining < 0
        ) {
          throw new Error('无效的周期掉钻记录');
        }
        const delay = nextReset - Date.now();
        if (delay > 0) setResult({ server, uid, remaining: quota.remaining });
        resetTimer = window.setTimeout(load, Math.max(1000, delay));
      } catch {
        if (controller.signal.aborted) return;
        setResult({ server, uid, remaining: null });
        resetTimer = window.setTimeout(load, 15_000);
      }
    };
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(resetTimer);
    };
  }, [open, server, uid, query]);

  if (!server || !uid) return '本周期剩余次数暂不可用';
  if (!result || result.server !== server || result.uid !== uid)
    return '正在查询本周期余量';
  return result.remaining === null
    ? '本周期剩余次数暂不可用'
    : `本周期剩余 ${result.remaining} 次`;
}
