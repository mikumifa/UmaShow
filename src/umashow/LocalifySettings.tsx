import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  FileUp,
  FolderOpen,
  Gauge,
  PanelLeft,
  ScrollText,
  Type,
  X,
} from 'lucide-react';
import { monitor } from './bridge';
import {
  choices,
  defaults,
  exportProfile,
  fields,
  readProfile,
  type Profile,
  type ProfileStatus,
} from './localify';

type KeysOf<T> = {
  [K in keyof Profile]: Profile[K] extends T ? K : never;
}[keyof Profile];
const displayName = (s: string) => s.replace(/^@files\/[a-f0-9-]+\//, '');
export default function LocalifySettings({ game }: { game: boolean }) {
  const [status, setStatus] = useState<ProfileStatus>();
  const [p, setProfile] = useState<Profile>(defaults);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Profile>();
  const [path, setPath] = useState('');
  const revision = useRef(0);
  const queue = useRef(Promise.resolve());
  const problem = (e: unknown) =>
    setMessage(e instanceof Error ? e.message : '配置操作失败');
  function refresh() {
    const seq = revision.current;
    monitor
      .localify({})
      .then((data) => {
        if (seq !== revision.current) return;
        setStatus(data);
        if (!seq) setProfile(readProfile(data.profile));
        setMessage('');
      })
      .catch(problem);
  }
  useEffect(refresh, [game]);
  function change(edit: Partial<Profile>) {
    const profile = { ...p, ...edit };
    setProfile(profile);
    setPending(undefined);
    setMessage('');
    setBusy(true);
    const seq = ++revision.current;
    queue.current = queue.current.then(async () => {
      try {
        const data = await monitor.localify({ profile: readProfile(profile) });
        if (seq === revision.current) setStatus(data);
      } catch (e) {
        if (seq === revision.current) {
          problem(e);
          setProfile(status?.profile ? readProfile(status.profile) : defaults);
        }
      } finally {
        if (seq === revision.current) setBusy(false);
      }
    });
  }
  const toggle = (key: KeysOf<boolean>, label: string, hint?: string) => (
    <label className="us-option">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={p[key]}
        onChange={(e) => change({ [key]: e.target.checked })}
      />
    </label>
  );
  const select = (key: keyof typeof choices, label: string) => (
    <label className="us-option">
      {label}
      <select
        value={p[key]}
        onChange={(e) => change({ [key]: Number(e.target.value) })}
      >
        {choices[key].map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  const range = (key: keyof typeof fields, label: string) => {
    const [min, max] = fields[key];
    return (
      <label className="us-slider">
        <span>
          {label}
          <strong>
            {key === 'maxFps' ? p[key] + ' FPS' : p[key].toFixed(1) + '×'}
          </strong>
        </span>
        <input
          type="range"
          min={min}
          max={max}
          step={key === 'maxFps' ? 1 : 0.1}
          value={p[key]}
          onChange={(e) => change({ [key]: Number(e.target.value) })}
        />
      </label>
    );
  };
  function addDict(value: string) {
    if (!value.trim() || p.dicts.includes(value.trim())) return;
    try {
      change({
        dicts: readProfile({ dicts: [...p.dicts, value.trim()] }).dicts,
      });
      setPath('');
    } catch (e) {
      problem(e);
    }
  }
  async function pick(key: KeysOf<string> | 'dicts' | 'config') {
    try {
      const data = await monitor.pickResource({
        folder: key === 'replaceAssetsPath',
        config: key === 'config',
      });
      if (data?.json)
        setPending(readProfile(JSON.parse(data.json.replace(/^\uFEFF/, ''))));
      else if (data?.path) {
        if (key === 'dicts') addDict(data.path);
        else change({ [key]: data.path });
      }
    } catch (e) {
      problem(e);
    }
  }
  const file = (key: KeysOf<string>, label: string, withPicker = true) => (
    <div className="us-resource">
      <label>
        {label}
        <input
          type="text"
          maxLength={512}
          value={displayName(p[key])}
          readOnly={p[key].startsWith('@files/')}
          onChange={(e) => change({ [key]: e.target.value })}
          placeholder={withPicker ? '选择文件或填写游戏内路径' : '输入资源名'}
        />
      </label>
      {withPicker && (
        <button
          type="button"
          aria-label={'选择' + label}
          onClick={() => pick(key)}
        >
          <FolderOpen size={18} />
        </button>
      )}
      {p[key] && (
        <button
          type="button"
          aria-label={'清除' + label}
          onClick={() => change({ [key]: '' })}
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
  const font = p.replaceToBuiltinFont
    ? 'builtin'
    : p.replaceToCustomFont
      ? 'custom'
      : 'game';
  const mode = p.staticEntriesUseTextIdName
    ? 'name'
    : p.staticEntriesUseHash
      ? 'hash'
      : 'id';
  const group = (Icon: typeof Gauge, title: string, hint: string) => (
    <summary>
      <Icon size={20} />
      <span>
        {title}
        <small>{hint}</small>
      </span>
      <ChevronRight size={17} />
    </summary>
  );
  if (!status)
    return (
      <div className="us-hint">
        {message || '正在读取设置…'}
        {message && (
          <button type="button" onClick={refresh}>
            重试
          </button>
        )}
      </div>
    );
  return (
    <div className="us-monitor us-localify">
      <div className="us-config-status" role="status">
        {message ? (
          <span role="alert">{message}</span>
        ) : busy ? (
          '正在保存…'
        ) : !status.loaded ? (
          '已保存 · 下次启动游戏时读取'
        ) : game ? (
          '游戏已读取当前配置'
        ) : (
          '上次启动已读取当前配置'
        )}
        {!busy && status.report && <small>{status.report}</small>}
        {message && (
          <button type="button" onClick={() => setMessage('')}>
            关闭
          </button>
        )}
      </div>
      <section className="us-card">
        <h2>
          <PanelLeft size={20} />
          分屏与画面
        </h2>
        {toggle(
          'autoFitWindow',
          '分屏自动适配宽度',
          '分屏时按游戏窗口重算画面，窄窗口优先竖向布局。系统兼容模式可能保留黑边。',
        )}
        {toggle('uiUseSystemResolution', '使用系统分辨率')}
        {toggle(
          'forceLandscape',
          '强制横屏',
          p.autoFitWindow ? '分屏时优先自动适配' : undefined,
        )}
        {p.forceLandscape && range('forceLandscapeUiScale', '横屏界面比例')}
      </section>
      <details className="us-card">
        {group(
          Gauge,
          '画质与帧率',
          (p.maxFps === -1
            ? '跟随游戏'
            : p.maxFps
              ? p.maxFps + ' FPS'
              : '不限帧率') +
            ' · 3D ' +
            p.resolution3dScale.toFixed(1) +
            '×',
        )}
        <label className="us-option">
          帧率上限
          <select
            value={p.maxFps > 0 ? 'custom' : p.maxFps}
            onChange={(e) =>
              change({
                maxFps:
                  e.target.value === 'custom' ? 60 : Number(e.target.value),
              })
            }
          >
            <option value={-1}>跟随游戏</option>
            <option value={0}>不限帧率</option>
            <option value="custom">自定义</option>
          </select>
        </label>
        {p.maxFps > 0 && range('maxFps', '目标帧率')}
        <div className="us-row">
          {[30, 60, 90, 120, 144].map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={p.maxFps === v}
              onClick={() => change({ maxFps: v })}
            >
              {v}
            </button>
          ))}
        </div>
        {range('uiAnimationScale', '界面动画速度')}
        {range('resolution3dScale', '3D 分辨率')}
        {select('graphicsQuality', '画质等级')}
        {select('antiAliasing', '抗锯齿')}
        {select('cySpringUpdateMode', '物理更新模式')}
      </details>
      <details className="us-card">
        {group(Type, '字体与界面', '字体替换、加载画面、语音字幕、禁止抽卡')}
        {toggle('uiLoadingShowOrientationGuide', '显示旋转屏幕提示')}
        {toggle('hideNowLoading', '隐藏加载画面')}
        {toggle('characterSystemTextCaption', '角色系统语音字幕')}
        {toggle(
          'blockGacha',
          '禁止抽卡',
          '拦截本机抽卡入口，包含免费及抽卡券。游戏更新可能影响拦截。',
        )}
        <label className="us-option">
          字体
          <select
            value={font}
            onChange={(e) =>
              change({
                replaceToBuiltinFont: e.target.value === 'builtin',
                replaceToCustomFont: e.target.value === 'custom',
              })
            }
          >
            <option value="game">游戏默认</option>
            <option value="builtin">Unity 内置</option>
            <option value="custom">自定义</option>
          </select>
        </label>
        {font === 'custom' && (
          <>
            {file('fontAssetBundlePath', '字体资源包')}
            {file('fontAssetName', '字体资源名', false)}
            {file('tmproFontAssetName', 'TextMeshPro 字体资源名', false)}
            {(!p.fontAssetBundlePath ||
              (!p.fontAssetName && !p.tmproFontAssetName)) && (
              <small>选择资源包并填写至少一个资源名后才会替换。</small>
            )}
          </>
        )}
      </details>
      <details className="us-card">
        {group(
          BookOpen,
          '资源与翻译',
          p.dicts.length + ' 个翻译词典 · 资源包和静态文本',
        )}
        <small>
          只选择可信的游戏资源。可填写相对原 Localify
          目录的路径，或从本机复制文件。
        </small>
        {file('replaceAssetsPath', '替换资源目录')}
        {file('replaceAssetBundleFilePath', '替换资源包')}
        <label className="us-option">
          静态文本索引
          <select
            value={mode}
            onChange={(e) =>
              change({
                staticEntriesUseHash: e.target.value === 'hash',
                staticEntriesUseTextIdName: e.target.value === 'name',
              })
            }
          >
            <option value="id">数字 ID</option>
            <option value="hash">文本哈希</option>
            <option value="name">TextId 名称</option>
          </select>
        </label>
        {file('textIdDict', 'TextId 词典')}
        <h3>翻译词典</h3>
        <small>排在前面的词典优先匹配。</small>
        {p.dicts.map((d, i) => (
          <div className="us-option" key={d}>
            <span>{displayName(d)}</span>
            {i > 0 && (
              <button
                type="button"
                onClick={() =>
                  change({ dicts: [d, ...p.dicts.filter((x) => x !== d)] })
                }
              >
                置顶
              </button>
            )}
            <button
              type="button"
              aria-label={'移除' + d}
              onClick={() => change({ dicts: p.dicts.filter((x) => x !== d) })}
            >
              <X size={18} />
            </button>
          </div>
        ))}
        <div className="us-resource">
          <input
            aria-label="词典路径"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="填写词典路径"
          />
          <button
            type="button"
            disabled={!path.trim()}
            onClick={() => addDict(path)}
          >
            添加
          </button>
          <button
            type="button"
            aria-label="导入词典"
            onClick={() => pick('dicts')}
          >
            <FolderOpen size={18} />
          </button>
        </div>
      </details>
      <details
        className="us-card"
        onToggle={(e) => {
          if (e.currentTarget.open) refresh();
        }}
      >
        {group(ScrollText, '日志与数据', '文本导出、展示数据历史')}
        {toggle(
          'enableLogger',
          '记录未翻译文本',
          '保存到游戏外部文件目录下的 UmaShow 文件夹。',
        )}
        {p.enableLogger && (
          <>
            {toggle('dumpStaticEntries', '导出已显示的静态文本')}
            {toggle('dumpDbEntries', '导出主数据库文本')}
          </>
        )}
        {toggle(
          'dumpMsgPack',
          '保存展示数据',
          '本机保留最近 20 条过滤后的数据，最多 32 MB。电脑转发在「连接」中配对，不记录请求。',
        )}
        <div className="us-option">
          <strong>历史记录</strong>
          <button type="button" onClick={refresh}>
            刷新
          </button>
        </div>
        {!status.history.length && <small>暂无记录</small>}
        {status.history.map(({ name, size }) => (
          <div key={name} className="us-option">
            <span>
              {new Date(Number(name.split('.')[0])).toLocaleString()}
              <small>{Math.ceil(size / 1024)} KB</small>
            </span>
            {[false, true].map((json) => (
              <button
                type="button"
                key={String(json)}
                onClick={() =>
                  monitor.exportPacket({ name, json }).catch(problem)
                }
              >
                {json ? 'JSON' : 'MsgPack'}
              </button>
            ))}
          </div>
        ))}
      </details>
      <section className="us-card">
        <h2>
          <FileUp size={20} />
          配置管理
        </h2>
        <small>
          自动保存，完整退出并重开游戏后生效。导出只包含设置和资源引用，不包含资源文件。
        </small>
        <div className="us-row">
          <button type="button" onClick={() => pick('config')}>
            导入配置
          </button>
          <button
            type="button"
            onClick={() =>
              monitor
                .saveJson({ name: 'config.json', json: exportProfile(p) })
                .catch(problem)
            }
          >
            导出配置
          </button>
          <button type="button" onClick={() => setPending(defaults)}>
            恢复默认
          </button>
        </div>
        {pending && (
          <div className="us-confirm" role="alert">
            {pending === defaults ? '恢复默认设置' : '导入国服设置'}
            将覆盖当前配置。电脑配对和育成记录会保留。
            <div className="us-row">
              <button type="button" onClick={() => setPending(undefined)}>
                取消
              </button>
              <button type="button" onClick={() => change(pending)}>
                确认覆盖
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
