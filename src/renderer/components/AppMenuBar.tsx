import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { PhoneStatus } from 'main/handle/PhoneLink';
import {
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  Copy,
  Database,
  GitBranch,
  History,
  Loader2,
  Maximize2,
  Minus,
  RefreshCw,
  Settings2,
  Square,
  X,
} from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import UmaAiSettingsDialog from 'renderer/components/UmaAiSettingsDialog';
import { useMonteCarloRecommendation } from 'renderer/components/MonteCarloProvider';

type AppShellInfo = {
  version: string;
  platform: string;
  serverPort: number;
  serverPortOptions: number[];
  development: boolean;
  maximized: boolean;
  fullScreen?: boolean;
};

const navigationItems = [
  {
    label: '比赛',
    path: '/races',
    icon: BarChart3,
    matches: ['/races', '/race', '/race-stats'],
  },
  {
    label: 'LOH',
    path: '/loh',
    icon: Database,
    matches: ['/loh', '/leaderboard-analysis'],
  },
  {
    label: '育成',
    path: '/auto-research',
    icon: Bot,
    matches: ['/auto-research'],
  },
  {
    label: '继承',
    path: '/succession',
    icon: GitBranch,
    matches: ['/succession'],
  },
  {
    label: '记录',
    path: '/training-history',
    icon: History,
    matches: ['/training-history'],
  },
] as const;

export default function AppMenuBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [umaAiSettingsOpen, setUmaAiSettingsOpen] = useState(false);
  const [info, setInfo] = useState<AppShellInfo | null>(null);
  const [fullScreen, setFullScreen] = useState(false);
  const [changingPort, setChangingPort] = useState<number | null>(null);
  const [phone, setPhone] = useState<PhoneStatus>();
  const { settings } = useMonteCarloRecommendation();
  const initialPlatform =
    window.electron?.appShell?.platform ||
    (typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent || '')
      ? 'darwin'
      : '');
  const platform = info?.platform || initialPlatform;
  const reserveMacTrafficLights = platform === 'darwin' && !fullScreen;

  useEffect(() => {
    const api = window.electron.appShell;
    api.phoneStatus?.().then(setPhone).catch(console.warn);
    return api.onPhoneStatus?.(setPhone);
  }, []);

  useEffect(() => {
    window.electron.appShell
      .getInfo()
      .then((result) => {
        const nextInfo = result as AppShellInfo;
        setInfo(nextInfo);
        setFullScreen(Boolean(nextInfo.fullScreen));
        return nextInfo;
      })
      .catch(() => undefined);
  }, []);

  useEffect(
    () =>
      window.electron.appShell.onMaximizedChanged((maximized) => {
        setInfo((current) => (current ? { ...current, maximized } : current));
      }),
    [],
  );

  useEffect(
    () =>
      window.electron.appShell.onFullScreenChanged?.((nextFullScreen) => {
        setFullScreen(nextFullScreen);
        setInfo((current) =>
          current ? { ...current, fullScreen: nextFullScreen } : current,
        );
      }),
    [],
  );

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeMenu = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', closeMenu);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeMenu);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);

  const changeServerPort = async (port: number) => {
    if (!info || port === info.serverPort || changingPort !== null) return;
    setChangingPort(port);
    try {
      const serverPort = Number(
        await window.electron.appShell.setServerPort(port),
      );
      setInfo((current) => (current ? { ...current, serverPort } : current));
    } catch (error) {
      window.alert(
        `监听端口切换失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      setChangingPort(null);
    }
  };

  const portStatusIcon = (port: number) => {
    if (changingPort === port) {
      return <Loader2 size={12} className="animate-spin" />;
    }
    if (port === info?.serverPort) {
      return <Check size={12} />;
    }
    return null;
  };

  return (
    <header
      className={`uma-app-header app-drag-region sticky top-0 z-[100] flex h-9 flex-none select-none items-center border-b border-slate-200 bg-white/95 pr-2 shadow-sm backdrop-blur-xl transition-[padding-left] duration-150 ${
        reserveMacTrafficLights ? 'pl-[86px]' : 'pl-2'
      }`}
    >
      <button
        type="button"
        onClick={() => navigate('/')}
        aria-current={location.pathname === '/' ? 'page' : undefined}
        className={`app-no-drag mr-2 flex h-7 flex-none items-center gap-1.5 rounded-md px-2 text-left transition-colors ${
          location.pathname === '/'
            ? 'bg-indigo-50 text-indigo-700'
            : 'text-slate-800 hover:bg-slate-100'
        }`}
        title="UmaShow（概览）"
      >
        <AssetIcon
          path="icon.ico"
          alt="UmaShow"
          className="h-6 w-6 rounded object-contain"
          loading="eager"
        />
        <span className="hidden text-data font-semibold tracking-normal md:inline">
          UmaShow
        </span>
      </button>

      <nav className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
        {navigationItems.map((item) => {
          const active = item.matches.some(
            (path) => path === location.pathname,
          );
          const Icon = item.icon;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={active ? 'page' : undefined}
              className={`app-no-drag flex h-7 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-label font-medium transition-colors ${
                active
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              title={item.label}
            >
              <Icon size={15} className="flex-none" />
              <span className="hidden lg:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div
        id="app-page-actions"
        className="app-no-drag ml-2 flex max-w-[55vw] flex-none items-center gap-1.5 overflow-hidden"
      />

      {location.pathname === '/' ? (
        <button
          type="button"
          onClick={() => setUmaAiSettingsOpen(true)}
          className="app-no-drag ml-1.5 flex h-7 flex-none items-center gap-1.5 rounded-md px-2 text-label font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          title="配置推荐"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              settings.enabled ? 'bg-emerald-500' : 'bg-slate-300'
            }`}
          />
          <Bot size={14} />
          <span className="hidden md:inline">助手</span>
        </button>
      ) : null}

      <div
        id="app-page-secondary-tabs"
        className="app-no-drag pointer-events-none absolute left-0 top-[calc(100%-1px)] z-20"
      />

      <div
        id="app-page-tabs"
        className="app-no-drag pointer-events-none absolute left-1/2 top-[calc(100%-1px)] z-20 -translate-x-1/2"
      />

      <div
        id="app-page-context-actions"
        className="app-no-drag pointer-events-none absolute right-0 top-[calc(100%-1px)] z-20"
      />

      <div ref={menuRef} className="app-no-drag relative ml-2 flex-none">
        <button
          type="button"
          onClick={() => setMenuOpen((current) => !current)}
          aria-expanded={menuOpen}
          className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-label font-medium transition-colors ${
            menuOpen
              ? 'bg-slate-100 text-slate-900'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Settings2 size={15} />
          {phone?.code && (
            <span className="font-bold text-amber-700">
              手机配对 {phone.code}
            </span>
          )}
          {phone?.connected && (
            <span className="text-emerald-700">手机已连接</span>
          )}
          <span className="hidden md:inline">应用</span>
          <ChevronDown
            size={14}
            className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {menuOpen ? (
          <div className="uma-menu absolute right-0 top-full mt-2 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            {phone && (
              <div className="border-b border-slate-100 px-3 py-2.5 text-label text-slate-700">
                <div className="flex items-center justify-between font-semibold">
                  手机自动发现
                  <button
                    type="button"
                    role="switch"
                    aria-label="手机自动发现"
                    aria-checked={phone.enabled}
                    className="rounded-md bg-slate-100 px-2 py-1"
                    onClick={() =>
                      window.electron.appShell.phoneConfigure(
                        phone.enabled ? 'disable' : 'enable',
                      )
                    }
                  >
                    {phone.enabled ? '已开启' : '已关闭'}
                  </button>
                </div>
                {phone.enabled && (
                  <p className="mt-1">
                    {phone.error ||
                      (phone.connected
                        ? '已连接 ' + phone.address
                        : phone.code
                          ? '请核对手机 ' +
                            phone.address +
                            ' 上的配对码，并在两端确认'
                          : phone.address
                            ? '等待手机确认'
                            : '等待手机在同一 Wi-Fi 开启共享')}
                  </p>
                )}
                {phone.code && (
                  <button
                    type="button"
                    className="mt-2 w-full rounded-md bg-emerald-700 p-2 font-bold text-white"
                    onClick={() =>
                      window.electron.appShell.phoneConfigure(
                        'trust',
                        phone.code,
                      )
                    }
                  >
                    确认配对 {phone.code}
                  </button>
                )}
                {phone.paired && (
                  <button
                    type="button"
                    className="mt-1 text-rose-700"
                    onClick={() =>
                      window.electron.appShell.phoneConfigure('forget')
                    }
                  >
                    取消手机配对
                  </button>
                )}
              </div>
            )}
            <div className="border-b border-slate-100 px-3 py-2.5">
              <div className="text-label font-semibold text-slate-800">
                监听端口
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {(info?.serverPortOptions || []).map((port) => (
                  <button
                    key={port}
                    type="button"
                    onClick={() => changeServerPort(port)}
                    disabled={changingPort !== null}
                    className={`flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-label transition-colors disabled:opacity-50 ${
                      port === info?.serverPort
                        ? 'border-indigo-200 bg-indigo-50 font-semibold text-indigo-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {portStatusIcon(port)}
                    {port}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-1.5">
              <button
                type="button"
                onClick={() => {
                  window.electron.appShell.toggleFullScreen();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-data text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <Maximize2 size={16} />
                切换全屏
              </button>
              <button
                type="button"
                onClick={() => {
                  window.electron.appShell.checkForUpdates();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-data text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <RefreshCw size={16} />
                检查更新
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-caption text-slate-400">
              <span>UmaShow {info?.version ? `v${info.version}` : ''}</span>
              <span>{info?.platform || ''}</span>
            </div>
          </div>
        ) : null}
      </div>

      {info?.platform === 'win32' ? (
        <div className="app-no-drag -mr-2 ml-1 flex h-9 flex-none items-stretch border-l border-slate-200">
          <button
            type="button"
            onClick={() => window.electron.appShell.minimize()}
            className="flex w-11 items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="最小化"
            aria-label="最小化窗口"
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            onClick={async () => {
              const maximized = Boolean(
                await window.electron.appShell.toggleMaximize(),
              );
              setInfo((current) =>
                current ? { ...current, maximized } : current,
              );
            }}
            className="flex w-11 items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title={info.maximized ? '还原' : '最大化'}
            aria-label={info.maximized ? '还原窗口' : '最大化窗口'}
          >
            {info.maximized ? <Copy size={14} /> : <Square size={13} />}
          </button>
          <button
            type="button"
            onClick={() => window.electron.appShell.close()}
            className="flex w-12 items-center justify-center text-slate-500 hover:bg-red-500 hover:text-white"
            title="关闭"
            aria-label="关闭窗口"
          >
            <X size={17} />
          </button>
        </div>
      ) : null}
      <UmaAiSettingsDialog
        open={umaAiSettingsOpen}
        onClose={() => setUmaAiSettingsOpen(false)}
      />
    </header>
  );
}
