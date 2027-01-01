import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, FolderOpen, RotateCcw, X } from 'lucide-react';
import LArcSettingsFields from './LArcSettingsFields';
import {
  DEFAULT_UMA_AI_SETTINGS,
  type UmaAiSettings,
  useMonteCarloRecommendation,
} from './MonteCarloProvider';
import UafTargetFields from './UafTargetFields';

const scenarios = [
  { id: 7, name: 'UAF', path: 'uafModelPath', fallback: '内置 V3 D256' },
  { id: 6, name: '凯旋门', path: 'modelPath', fallback: '内置模拟' },
] as const;

type Scenario = (typeof scenarios)[number];

function resetScenario(
  current: UmaAiSettings,
  id: Scenario['id'],
): UmaAiSettings {
  const defaults = DEFAULT_UMA_AI_SETTINGS;
  const uaf = id === 7 ? defaults.options : current.options;
  const other = id === 7 ? current : defaults;
  return {
    ...other,
    enabled: current.enabled,
    options: {
      ...other.options,
      uafTargets: uaf.uafTargets,
      uafModelPath: uaf.uafModelPath,
    },
  };
}

function RecommendationSettings({ onClose }: { onClose: () => void }) {
  const { status, settings, saveSettings, result } =
    useMonteCarloRecommendation();
  const [draft, setDraft] = useState(settings);
  const [scenario, setScenario] = useState<Scenario>(scenarios[0]);
  const [modelError, setModelError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const path = draft.options[scenario.path];
  const fileName = path.split(/[\\/]/).pop();
  const unavailable = status?.engines?.[scenario.id] === false;
  const fallback = result?.scenarioId === scenario.id && result.fallbackReason;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const changeTab = (next: Scenario) => {
    setScenario(next);
    setModelError('');
  };

  const setModel = (value: string) => {
    setModelError('');
    setDraft((current) => ({
      ...current,
      options: { ...current.options, [scenario.path]: value },
    }));
  };

  const selectModel = async () => {
    setModelError('');
    try {
      const selected = await window.electron.monteCarlo.selectModel();
      if (typeof selected === 'string' && selected) setModel(selected);
    } catch (reason) {
      setModelError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="recommendation-settings-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="app-no-drag uma-dialog uma-dialog-surface m-auto max-h-none w-[calc(100%_-_2rem)] max-w-lg overflow-hidden rounded-2xl bg-white p-0 text-slate-800 backdrop:bg-slate-950/45 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[calc(100dvh_-_2rem)] flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2
            id="recommendation-settings-title"
            className="text-title font-semibold text-slate-900"
          >
            推荐设置
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭推荐设置"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto px-5">
          <div className="flex items-center justify-between gap-3 py-4">
            <div>
              <h3 className="text-section font-semibold">启用推荐</h3>
              <p className="mt-0.5 text-label text-slate-500">
                育成时自动匹配当前剧本。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="启用育成推荐"
              aria-checked={draft.enabled}
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  enabled: !current.enabled,
                }))
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${draft.enabled ? 'bg-indigo-600' : 'bg-slate-300'}`}
            >
              <span
                className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${draft.enabled ? 'translate-x-5' : 'translate-x-0'}`}
              />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="剧本设置"
            ref={tabList}
            className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          >
            {scenarios.map((item, index) => {
              const active = item.id === scenario.id;
              return (
                <button
                  key={item.id}
                  id={`recommendation-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`recommendation-panel-${item.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => changeTab(item)}
                  onKeyDown={(event) => {
                    const next = {
                      ArrowRight: (index + 1) % scenarios.length,
                      ArrowLeft:
                        (index + scenarios.length - 1) % scenarios.length,
                      Home: 0,
                      End: scenarios.length - 1,
                    }[event.key];
                    if (next == null) return;
                    event.preventDefault();
                    changeTab(scenarios[next]);
                    tabList.current?.querySelectorAll('button')[next].focus();
                  }}
                  className={`h-9 rounded-md text-data font-semibold ${active ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  {item.name}
                </button>
              );
            })}
          </div>

          {scenarios.map(({ id }) => (
            <div
              key={id}
              id={`recommendation-panel-${id}`}
              role="tabpanel"
              aria-labelledby={`recommendation-tab-${id}`}
              hidden={id !== scenario.id}
            >
              {id === scenario.id && (
                <>
                  {unavailable && (
                    <p role="status" className="mt-4 text-label text-amber-700">
                      {scenario.name} 推荐引擎不可用
                    </p>
                  )}
                  {id === 7 && (
                    <section className="mt-5 border-b border-slate-200 pb-4">
                      <UafTargetFields
                        value={draft.options.uafTargets}
                        onChange={(uafTargets) =>
                          setDraft((current) => ({
                            ...current,
                            options: { ...current.options, uafTargets },
                          }))
                        }
                      />
                      <p className="mt-2 text-label text-slate-500">
                        超过软上限后，AI 会逐步降低该属性的优先级。
                      </p>
                    </section>
                  )}

                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-3 py-4 text-data">
                      <span className="shrink-0 font-semibold">推荐模型</span>
                      <span
                        className="ml-auto truncate text-slate-600"
                        title={path || scenario.fallback}
                      >
                        {fileName || scenario.fallback}
                      </span>
                      <ChevronDown
                        size={16}
                        className="shrink-0 text-slate-500 transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <div className="pb-4">
                      {path && path !== fileName && (
                        <p className="mb-2 break-all text-label text-slate-500">
                          {path}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={selectModel}
                          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-label font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <FolderOpen size={15} /> 选择 ONNX 模型
                        </button>
                        {path && (
                          <button
                            type="button"
                            onClick={() => setModel('')}
                            className="h-9 rounded-md px-3 text-label font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            {id === 7 ? '使用内置模型' : '使用内置模拟'}
                          </button>
                        )}
                      </div>
                      {id === 7 &&
                        path &&
                        draft.options.uafTargets.some(Boolean) && (
                          <p className="mt-2 text-label text-slate-500">
                            如果模型不支持软上限，将使用完整模拟。
                          </p>
                        )}
                      {modelError && (
                        <p
                          role="alert"
                          className="mt-2 text-label text-rose-600"
                        >
                          {modelError}
                        </p>
                      )}
                    </div>
                  </details>
                  {!unavailable &&
                    fallback &&
                    settings.options[scenario.path] === path && (
                      <p
                        role="status"
                        className="mb-4 text-label text-amber-700"
                      >
                        {fallback}
                      </p>
                    )}
                  {id === 6 && (
                    <LArcSettingsFields draft={draft} setDraft={setDraft} />
                  )}
                </>
              )}
            </div>
          ))}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={() => {
              setDraft((current) => resetScenario(current, scenario.id));
              setModelError('');
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg text-label font-semibold text-slate-500 hover:text-slate-800"
          >
            <RotateCcw size={14} /> 恢复本页默认
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-slate-200 px-4 text-label font-semibold text-slate-600 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                saveSettings(draft);
                onClose();
              }}
              className="h-9 rounded-lg bg-indigo-600 px-4 text-label font-semibold text-white hover:bg-indigo-700"
            >
              保存设置
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}

export default function UmaAiSettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return open
    ? createPortal(<RecommendationSettings onClose={onClose} />, document.body)
    : null;
}
