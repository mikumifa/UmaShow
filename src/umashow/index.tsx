import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  HashRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  Activity,
  ArrowLeft,
  ChartColumn,
  Check,
  ChevronRight,
  GitBranch,
  History,
  LayoutGrid,
  Monitor,
  Settings2,
  Smartphone,
  Trophy,
  Wifi,
} from 'lucide-react';
import {
  MonteCarloProvider,
  useMonteCarloRecommendation,
} from 'renderer/components/MonteCarloProvider';
import { dispatchAndroidBack } from 'renderer/utils/androidBack';
import { type CharInfo, mergeCharInfo } from 'types/gameTypes';
import { initialize, receive, monitor, type Status } from './bridge';
import TrainingMonitor from './ArcMonitor';
import 'tailwindcss/tailwind.css';
import 'renderer/styles/typography.css';
import 'renderer/styles/motion.css';
import 'renderer/styles/clay.css';
import './mobile.css';
import './localify.css';

const Races = lazy(() => import('renderer/ui/RaceList'));
const Race = lazy(() => import('renderer/ui/RaceDataPage'));
const Stats = lazy(() => import('renderer/ui/RaceStats'));
const Records = lazy(() => import('renderer/ui/TrainingHistory'));
const Inheritance = lazy(() => import('renderer/ui/SuccessionPlanner'));
const Ranking = lazy(() => import('renderer/ui/LeaderboardAnalysis'));
const LocalifySettings = lazy(() => import('./LocalifySettings'));
const nav = [
  ['/', '监控', Activity],
  ['/tools', '工具', LayoutGrid],
  ['/settings', '连接', Settings2],
] as const;
const tools = [
  ['/races', '比赛复盘', Trophy],
  ['/training-history', '育成记录', History],
  ['/race-stats', '比赛统计', ChartColumn],
  ['/loh', 'LOH 排行榜', Trophy],
  ['/succession', '继承规划', GitBranch],
] as const;

function Connection({ state }: { state: Status }) {
  const { settings, saveSettings, autoRefine, setAutoRefine } =
    useMonteCarloRecommendation();
  const [error, setError] = useState('');
  const configure = (share: boolean, options = {}) => {
    monitor
      .configure({ share, ...options })
      .catch(() => setError('切换失败，请重新打开 UmaShow'));
  };
  return (
    <div className="us-monitor">
      <section className="us-card us-settings us-localify-link">
        <Link to="/settings/localify">
          <Settings2 size={22} />
          <span>
            Localify 游戏设置<small>分屏自动适配、画质、字体与翻译</small>
          </span>
          <ChevronRight size={18} />
        </Link>
      </section>
      <section className="us-card us-settings">
        <h2>显示方式</h2>
        {[false, true].map((share) => (
          <button
            key={String(share)}
            type="button"
            aria-pressed={!!state.share === share}
            onClick={() => configure(share)}
          >
            {share ? <Monitor /> : <Smartphone />}
            <span>
              {share ? '同时共享给电脑' : '仅本机'}
              <small>
                {share
                  ? '同一 Wi-Fi 下自动发现，首次连接需确认'
                  : '只在这台设备接收和显示'}
              </small>
            </span>
            {!!state.share === share && <Check />}
          </button>
        ))}
        {error && <p role="alert">{error}</p>}
      </section>
      {state.share && (
        <section className="us-card us-settings">
          <h2>
            <Wifi size={18} /> 电脑共享
          </h2>
          <p>{state.status || state.address || '正在启动…'}</p>
          {state.code ? (
            <>
              <p>请核对电脑 {state.peer} 上显示的配对码</p>
              <strong className="us-code">{state.code}</strong>
              <button
                type="button"
                onClick={() => configure(true, { accept: state.code })}
              >
                允许这台电脑连接
              </button>
            </>
          ) : (
            <p>
              {state.connected
                ? '已连接 ' + state.peer + ' · ' + state.pairedCode
                : '等待桌面端 UmaShow'}
            </p>
          )}
          {state.paired && (
            <button
              type="button"
              onClick={() => configure(false, { forget: true })}
            >
              取消配对并停止共享
            </button>
          )}
        </section>
      )}
      <section className="us-card us-settings">
        <h2>凯旋门与 UAF 助手</h2>
        <button
          type="button"
          aria-pressed={settings.enabled}
          onClick={() =>
            saveSettings({
              ...settings,
              enabled: !settings.enabled,
              options: {
                ...settings.options,
                threadNum: 2,
                searchSingleMax:
                  settings.options.searchSingleMax > 1024
                    ? 256
                    : settings.options.searchSingleMax,
              },
            })
          }
        >
          <Activity />
          <span>
            本机训练推荐<small>用手机处理器计算，可能增加耗电</small>
          </span>
          {settings.enabled && <Check />}
        </button>
        {settings.enabled && (
          <button
            type="button"
            aria-pressed={autoRefine}
            onClick={() => setAutoRefine(!autoRefine)}
          >
            <ChartColumn />
            <span>
              持续计算
              <small>
                监控时追加模拟并更新排名，离开监控页或切到后台时暂停
              </small>
            </span>
            {autoRefine && <Check />}
          </button>
        )}
        {settings.enabled && (
          <label className="flex items-center justify-between p-3">
            {autoRefine ? '每批每项模拟次数' : '每项模拟次数'}
            <select
              className="rounded-lg border bg-white p-2"
              value={settings.options.searchSingleMax}
              onChange={(event) =>
                saveSettings({
                  ...settings,
                  options: {
                    ...settings.options,
                    searchSingleMax: Number(event.target.value),
                  },
                })
              }
            >
              {[64, 128, 256, 512, 1024].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </section>
      <section className="us-card us-settings">
        <h2>LSPosed 模块</h2>
        <p>
          {state.game
            ? '已连接游戏进程'
            : state.listening
              ? '正在监听 127.0.0.1:4639'
              : '等待本机服务'}
        </p>
        <ol>
          <li>在 LSPosed 中启用 UmaShow，勾选「闪耀！优俊少女」。</li>
          <li>关闭其他模块的数据转发，完全退出并重新启动游戏。</li>
          <li>分屏打开 UmaShow，进入凯旋门、UAF 育成或比赛结果页。</li>
        </ol>
      </section>
    </div>
  );
}

function Shell({ onMonitoring }: { onMonitoring: (active: boolean) => void }) {
  const { pathname } = useLocation();
  const go = useNavigate();
  const [info, setInfo] = useState<CharInfo | null>(null);
  const [state, setState] = useState<Status>({});
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [immersive, setImmersive] = useState(
    () => localStorage.getItem('umashow.fullscreen') !== 'off',
  );
  const supported =
    info?.scenarioType === 'arc' || info?.scenarioType === 'uaf';
  const fullscreen = immersive && pathname === '/' && supported;
  useEffect(() => {
    const update = () =>
      onMonitoring(
        pathname === '/' && supported && !!state.game && !document.hidden,
      );
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [pathname, supported, state.game, onMonitoring]);
  const toggleFullscreen = () => {
    localStorage.setItem('umashow.fullscreen', fullscreen ? 'off' : 'on');
    setImmersive(!fullscreen);
  };
  useEffect(() => {
    if (Capacitor.isNativePlatform())
      monitor.fullscreen({ enabled: fullscreen }).catch(console.warn);
  }, [fullscreen]);
  const tool = tools.find(([path]) => path === pathname);
  const isLocalify = pathname === '/settings/localify';
  const section = isLocalify
    ? '/settings'
    : pathname === '/race' || tool
      ? '/tools'
      : pathname;
  const title = isLocalify
    ? 'Localify 游戏设置'
    : tool?.[1] ||
      (pathname === '/race'
        ? '比赛复盘'
        : nav.find(([path]) => path === section)?.[1]);
  useEffect(() => {
    const unsubscribe = window.electron.packetListener.onCharInfo(
      (next: CharInfo) => {
        setInfo((prev) =>
          prev && prev.gameStats.startTime === next.gameStats.startTime
            ? mergeCharInfo(prev, next)
            : next,
        );
      },
    );
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let delay = 750;
      try {
        const { packet, ...status } = await monitor.poll();
        if (disposed) return;
        setState((prev) =>
          JSON.stringify(prev) === JSON.stringify(status) ? prev : status,
        );
        if (packet) {
          delay = 0;
          await receive(packet);
          setError('');
        }
      } catch (reason) {
        console.error(reason);
        setError('未能读取本次数据，将继续接收');
      }
      if (!disposed) timer = setTimeout(poll, delay);
    };
    if (Capacitor.isNativePlatform()) poll();
    const failed = () => setStorageError(true);
    window.addEventListener('archive-error', failed);
    return () => {
      disposed = true;
      clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener('archive-error', failed);
    };
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const subscription = App.addListener('backButton', () => {
      if (dispatchAndroidBack()) return;
      if (fullscreen) toggleFullscreen();
      else if (isLocalify || tool || pathname === '/race') go(-1);
      else if (pathname !== '/') go('/', { replace: true });
      else App.minimizeApp();
    });
    return () => {
      subscription.then((s) => s.remove());
    };
  }, [go, pathname, tool, fullscreen]);
  return (
    <div className={fullscreen ? 'us-shell us-full' : 'us-shell'}>
      <header className="us-header">
        {section !== pathname ? (
          <button type="button" aria-label="返回" onClick={() => go(-1)}>
            <ArrowLeft size={20} />
          </button>
        ) : (
          <img src="./icon.png" alt="" />
        )}
        <h1>{pathname === '/' ? 'UmaShow' : title}</h1>
        <Link to="/settings" className={state.game ? 'is-live' : ''}>
          {state.game
            ? state.connected
              ? '已共享'
              : '游戏已连接'
            : state.listening
              ? '等待游戏'
              : '未连接'}
        </Link>
      </header>
      <div id="app-page-actions" />
      {storageError && (
        <p role="alert" className="us-notice">
          记录保存失败，请检查剩余存储空间
        </p>
      )}
      {(state.error || error) && (
        <p role="alert" className="us-notice">
          {state.error || error}
        </p>
      )}
      {state.code && pathname !== '/settings' && (
        <Link className="us-notice" to="/settings">
          有电脑请求连接，点此核对配对码
        </Link>
      )}
      <div key={pathname} className="us-page">
        <Suspense fallback={<p className="us-hint">正在加载…</p>}>
          <Routes>
            <Route
              path="/"
              element={
                info && supported ? (
                  <TrainingMonitor
                    key={info.scenarioType}
                    info={info}
                    fullscreen={fullscreen}
                    connected={!!state.game}
                    toggle={toggleFullscreen}
                  />
                ) : (
                  <div className="us-empty">
                    <Activity size={42} />
                    <h2>
                      {info
                        ? '支持凯旋门与 UAF'
                        : state.game
                          ? '等待凯旋门或 UAF 育成'
                          : '等待游戏连接'}
                    </h2>
                    <p>
                      {state.game
                        ? '进入训练界面后，回合数据会自动显示。'
                        : '在 LSPosed 中启用 UmaShow，再重新启动游戏。'}
                    </p>
                    <Link to="/settings">
                      连接设置 <ChevronRight size={17} />
                    </Link>
                  </div>
                )
              }
            />
            <Route path="/settings" element={<Connection state={state} />} />
            <Route
              path="/settings/localify"
              element={<LocalifySettings game={!!state.game} />}
            />
            <Route
              path="/tools"
              element={
                <div className="us-monitor">
                  <div className="us-card us-settings us-tools">
                    {tools.map(([path, label, Icon]) => (
                      <Link key={path} to={path}>
                        <Icon size={20} />
                        <span>{label}</span>
                        <ChevronRight size={17} />
                      </Link>
                    ))}
                  </div>
                </div>
              }
            />
            <Route path="/races" element={<Races />} />
            <Route path="/race" element={<Race />} />
            <Route path="/race-stats" element={<Stats />} />
            <Route path="/training-history" element={<Records />} />
            <Route path="/loh" element={<Ranking />} />
            <Route path="/succession" element={<Inheritance />} />
          </Routes>
        </Suspense>
      </div>
      <nav className="us-nav">
        {nav.map(([path, label, Icon]) => (
          <Link
            key={path}
            to={path}
            replace
            aria-current={path === section ? 'page' : undefined}
          >
            <Icon size={21} />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function MobileApp() {
  const [monitoring, setMonitoring] = useState(false);
  return (
    <MonteCarloProvider defaultAutoRefine refinementActive={monitoring}>
      <Shell onMonitoring={setMonitoring} />
    </MonteCarloProvider>
  );
}

const root = createRoot(document.getElementById('root')!);
initialize()
  .then(() =>
    root.render(
      <HashRouter>
        <MobileApp />
      </HashRouter>,
    ),
  )
  .catch((reason) =>
    root.render(<p className="us-hint">加载失败 · {String(reason)}</p>),
  );
