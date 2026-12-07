import { type ReactNode, useEffect } from 'react';
import {
  BookMarked,
  CalendarCheck,
  ChevronLeft,
  GitFork,
  LogIn,
  RefreshCw,
} from 'lucide-react';
import { useFavoriteParents } from 'renderer/utils/favoriteParents';

export type ToolMiniAppId = 'daily' | 'succession' | 'library';

type Props = {
  activeApp: ToolMiniAppId | null;
  onSelectApp: (app: ToolMiniAppId | null) => void;
  showDaily?: boolean;
  requiresLogin?: boolean;
  loggedIn?: boolean;
  loginBusy?: boolean;
  loginDetail?: string;
  serverHostedMode?: boolean;
  onLogin?: () => void;
  dailyContent?: ReactNode;
  successionContent?: ReactNode;
  libraryContent?: ReactNode;
};

const APP_TITLES: Record<ToolMiniAppId, string> = {
  daily: '日常',
  succession: '种马设计',
  library: '种马库',
};

export default function ToolsHub({
  activeApp,
  onSelectApp,
  showDaily = true,
  requiresLogin = false,
  loggedIn = true,
  loginBusy = false,
  loginDetail = '',
  serverHostedMode = false,
  onLogin,
  dailyContent,
  successionContent,
  libraryContent,
}: Props) {
  const { favoriteCount } = useFavoriteParents();

  useEffect(() => {
    if (!activeApp) return undefined;
    const handleBack = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      onSelectApp(null);
    };
    window.addEventListener('autouma:back', handleBack, true);
    return () => window.removeEventListener('autouma:back', handleBack, true);
  }, [activeApp, onSelectApp]);

  if (requiresLogin && !loggedIn) {
    return (
      <section className="flex min-h-full flex-col items-center justify-center p-8 text-center sm:p-12">
        {loginBusy ? (
          <RefreshCw
            className="mx-auto animate-spin text-indigo-600"
            size={40}
          />
        ) : (
          <LogIn className="mx-auto text-slate-300" size={40} />
        )}
        <h2 className="mt-3 text-section font-bold text-slate-800">
          {loginBusy ? '正在登录本地账号' : '进入工具前请先登录'}
        </h2>
        <p className="uma-prose mt-1.5 max-w-md text-data text-slate-500">
          {loginBusy
            ? loginDetail || '正在建立本地游戏会话…'
            : serverHostedMode
              ? '当前正在进行服务器离线托管，仍可直接登录本地账号使用日常、种马设计与种马库。'
              : '登录本地游戏账号后即可使用日常、种马设计与种马库等工具。'}
        </p>
        {onLogin ? (
          <button
            type="button"
            disabled={loginBusy}
            onClick={onLogin}
            className="uma-clay-button-primary mt-5 inline-flex min-h-10 items-center gap-2 px-5 py-2.5 text-data font-semibold disabled:opacity-50"
          >
            <LogIn size={16} />
            <span>{loginBusy ? '登录中…' : '登录本地账号'}</span>
          </button>
        ) : null}
      </section>
    );
  }

  if (activeApp) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="mb-4 flex items-center gap-2 border-b border-slate-200/80 pb-2.5">
          <button
            type="button"
            onClick={() => onSelectApp(null)}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-label font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
          >
            <ChevronLeft size={16} />
            <span>返回工具</span>
          </button>
          <h2 className="text-section font-bold text-slate-900">
            {APP_TITLES[activeApp]}
          </h2>
        </header>
        <div className="min-h-0 flex-1">
          {activeApp === 'daily' ? dailyContent : null}
          {activeApp === 'succession' ? successionContent : null}
          {activeApp === 'library' ? libraryContent : null}
        </div>
      </div>
    );
  }

  const miniApps: Array<{
    id: ToolMiniAppId;
    label: string;
    subtitle: string;
    icon: typeof CalendarCheck;
    iconBg: string;
    badge?: number;
  }> = [
    ...(showDaily
      ? [
          {
            id: 'daily' as const,
            label: '日常',
            subtitle: '竞赛与商店',
            icon: CalendarCheck,
            iconBg: 'bg-indigo-600 text-white shadow-sm',
          },
        ]
      : []),
    {
      id: 'succession',
      label: '种马设计',
      subtitle: '谱系与胜鞍',
      icon: GitFork,
      iconBg: 'bg-rose-500 text-white shadow-sm',
    },
    {
      id: 'library',
      label: '种马库',
      subtitle: '自有、借用与B站',
      icon: BookMarked,
      iconBg: 'bg-sky-600 text-white shadow-sm',
      badge: favoriteCount > 0 ? favoriteCount : undefined,
    },
  ];

  return (
    <section className="mx-auto w-full max-w-4xl py-2 sm:py-4">
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-5 md:grid-cols-5">
        {miniApps.map((item) => {
          const IconComponent = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectApp(item.id)}
              className="group flex flex-col items-center rounded-2xl p-2 text-center transition-ui hover:bg-white/70 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <span
                className={`relative flex h-16 w-16 items-center justify-center rounded-2xl transition-transform group-hover:-translate-y-0.5 sm:h-[4.25rem] sm:w-[4.25rem] ${item.iconBg}`}
              >
                <IconComponent size={28} strokeWidth={2} />
                {item.badge !== undefined ? (
                  <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-900 shadow-sm">
                    {item.badge}
                  </span>
                ) : null}
              </span>
              <strong className="mt-2 text-data font-semibold text-slate-800">
                {item.label}
              </strong>
              <span className="mt-0.5 hidden text-caption text-slate-500 sm:block">
                {item.subtitle}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
