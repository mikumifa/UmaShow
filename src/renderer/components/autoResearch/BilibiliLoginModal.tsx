import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, KeyRound, RefreshCw, Smartphone } from 'lucide-react';
import { PlannerButton } from 'renderer/components/succession/PlannerComponents';
import { SuccessionPickerDialog } from 'renderer/components/succession/SuccessionPicker';
import {
  type BilibiliUmaAuthInfo,
  getBilibiliUmaBridge,
} from 'renderer/utils/bilibiliUmaLibrary';
import { qrSvgPath } from 'renderer/utils/qrcodeSvg';

type Props = {
  open: boolean;
  onClose: () => void;
  onLoggedIn: (auth: BilibiliUmaAuthInfo) => void;
};

export default function BilibiliLoginModal({
  open,
  onClose,
  onLoggedIn,
}: Props) {
  const [qrUrl, setQrUrl] = useState('');
  const [qrcodeKey, setQrcodeKey] = useState('');
  const [status, setStatus] = useState<
    'loading' | 'waiting' | 'scanned' | 'expired' | 'error'
  >('loading');
  const [statusMessage, setStatusMessage] = useState('正在获取 B 站登录二维码…');
  const [windowBusy, setWindowBusy] = useState(false);
  const [manualCookie, setManualCookie] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [error, setError] = useState('');
  const pollingRef = useRef(false);

  const isAutoUmaShell =
    typeof document !== 'undefined' &&
    document.documentElement.dataset.autouma === 'true';

  const loadQr = useCallback(async () => {
    const bridge = getBilibiliUmaBridge();
    if (!bridge) {
      setStatus('error');
      setError('当前环境不支持 B 站登录桥接，请尝试手动粘贴 Cookie');
      return;
    }
    setStatus('loading');
    setError('');
    setStatusMessage('正在获取 B 站登录二维码…');
    try {
      const next = await bridge.qrGenerate();
      setQrUrl(next.url);
      setQrcodeKey(next.qrcodeKey);
      setStatus('waiting');
      setStatusMessage('请使用 B 站扫码，或点击下方按钮跳转登录确认');
    } catch (caught) {
      setStatus('error');
      setError((caught as Error).message || '获取二维码失败');
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setQrUrl('');
      setQrcodeKey('');
      setError('');
      return;
    }
    void loadQr();
  }, [loadQr, open]);

  const pollOnce = useCallback(async () => {
    if (!open || !qrcodeKey || pollingRef.current) return;
    if (status !== 'waiting' && status !== 'scanned') return;
    const bridge = getBilibiliUmaBridge();
    if (!bridge) return;
    pollingRef.current = true;
    try {
      const result = await bridge.qrPoll(qrcodeKey);
      if (result.status === 'confirmed' && result.auth?.loggedIn) {
        onLoggedIn(result.auth);
        onClose();
        return;
      }
      if (result.status === 'scanned') {
        setStatus('scanned');
        setStatusMessage(result.message || '已扫码，请在 B 站点击确认登录');
      } else if (result.status === 'expired') {
        setStatus('expired');
        setStatusMessage(result.message || '登录二维码已过期，请刷新');
      }
    } catch (caught) {
      setError((caught as Error).message || '检查登录状态失败');
    } finally {
      pollingRef.current = false;
    }
  }, [onClose, onLoggedIn, open, qrcodeKey, status]);

  useEffect(() => {
    if (!open || !qrcodeKey || (status !== 'waiting' && status !== 'scanned')) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      void pollOnce();
    }, 2000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void pollOnce();
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [open, pollOnce, qrcodeKey, status]);

  const qrSvg = useMemo(() => {
    if (!qrUrl) return null;
    try {
      return qrSvgPath(qrUrl, 3);
    } catch {
      return null;
    }
  }, [qrUrl]);

  const openUrlExternally = async (targetUrl: string) => {
    if (!targetUrl) return;
    try {
      if (window.electron?.appShell?.openExternal) {
        await window.electron.appShell.openExternal(targetUrl);
      } else if (/^bilibili:/i.test(targetUrl)) {
        window.location.href = targetUrl;
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (caught) {
      setError((caught as Error).message || '打开外部链接失败');
    }
  };

  const openElectronLoginWindow = async () => {
    const bridge = getBilibiliUmaBridge();
    if (!bridge?.openLoginWindow) return;
    setWindowBusy(true);
    setError('');
    try {
      const auth = await bridge.openLoginWindow();
      if (auth?.loggedIn) {
        onLoggedIn(auth);
        onClose();
      }
    } catch (caught) {
      setError((caught as Error).message || '打开 B 站登录窗口失败');
    } finally {
      setWindowBusy(false);
    }
  };

  const saveManualCookie = async () => {
    const bridge = getBilibiliUmaBridge();
    if (!bridge) {
      setError('当前环境不支持保存 Cookie');
      return;
    }
    if (!manualCookie.trim()) {
      setError('请粘贴包含 SESSDATA 的 B 站 Cookie');
      return;
    }
    setManualBusy(true);
    setError('');
    try {
      const auth = await bridge.setCookie(manualCookie);
      setManualCookie('');
      onLoggedIn(auth);
      onClose();
    } catch (caught) {
      setError((caught as Error).message || '保存 Cookie 失败');
    } finally {
      setManualBusy(false);
    }
  };

  if (!open) return null;

  return (
    <SuccessionPickerDialog
      ariaLabel="登录 B 站种马库"
      title="登录 B 站账号"
      description="用于访问 game.bilibili.com/tool/pd 官方种马库，登录凭证仅保存在本地。"
      onClose={onClose}
      overlayClassName="successionPickerCompactOverlay plannerElevatedOverlay"
      dialogClassName="max-w-md"
      footer={
        <div className="flex w-full justify-end">
          <PlannerButton size="small" variant="secondary" onClick={onClose}>
            取消
          </PlannerButton>
        </div>
      }
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 text-center">
          {qrSvg ? (
            <div className="relative rounded-lg border border-slate-100 bg-white p-2">
              <svg
                viewBox={qrSvg.viewBox}
                className={`h-44 w-44 ${status === 'expired' ? 'opacity-25' : ''}`}
                role="img"
                aria-label="B 站登录二维码"
              >
                <rect width="100%" height="100%" fill="#ffffff" />
                <path d={qrSvg.path} fill="#171d26" />
              </svg>
              {status === 'expired' ? (
                <button
                  type="button"
                  onClick={() => void loadQr()}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-white/85 text-data font-semibold text-indigo-700"
                >
                  <RefreshCw size={20} />
                  <span>点击刷新二维码</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-lg border border-dashed border-slate-200 text-caption text-slate-400">
              {status === 'loading' ? (
                <RefreshCw size={22} className="animate-spin text-indigo-600" />
              ) : (
                '暂无二维码'
              )}
            </div>
          )}

          <p className="mt-3 text-label font-medium text-slate-700">
            {statusMessage}
          </p>

          <div className="mt-3 flex w-full flex-col gap-2">
            {qrUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => void openUrlExternally(qrUrl)}
                  className="uma-clay-button-primary inline-flex min-h-10 w-full items-center justify-center gap-1.5 px-3 py-2 text-data font-semibold"
                >
                  <ExternalLink size={15} />
                  <span>跳转浏览器登录并返回</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void openUrlExternally(
                        `bilibili://browser/?url=${encodeURIComponent(qrUrl)}`,
                      )
                    }
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                  >
                    <Smartphone size={14} />
                    <span>唤起 B 站 App</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadQr()}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-caption font-medium text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                  >
                    <RefreshCw size={14} />
                    <span>刷新二维码</span>
                  </button>
                </div>
              </>
            ) : null}

            {!isAutoUmaShell ? (
              <button
                type="button"
                disabled={windowBusy}
                onClick={() => void openElectronLoginWindow()}
                className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-label font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                <KeyRound size={14} />
                <span>
                  {windowBusy ? '等待 B 站窗口登录完成…' : '在内置窗口登录 B 站'}
                </span>
              </button>
            ) : null}
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-label text-red-700"
          >
            {error}
          </p>
        ) : null}

        <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <summary className="cursor-pointer text-label font-medium text-slate-700">
            手动粘贴 Cookie（备用）
          </summary>
          <div className="mt-2.5 space-y-2">
            <textarea
              value={manualCookie}
              onChange={(event) => setManualCookie(event.target.value)}
              rows={3}
              placeholder="粘贴含 SESSDATA=... 的 B 站 Cookie"
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-label text-slate-800"
            />
            <button
              type="button"
              disabled={manualBusy || !manualCookie.trim()}
              onClick={() => void saveManualCookie()}
              className="w-full rounded-md bg-indigo-600 px-3 py-2 text-label font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {manualBusy ? '保存中…' : '保存 Cookie'}
            </button>
          </div>
        </details>
      </div>
    </SuccessionPickerDialog>
  );
}
