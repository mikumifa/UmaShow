/* eslint-disable jsx-a11y/label-has-associated-control */
import type { Dispatch, SetStateAction } from 'react';
import EditableNumberInput from './autoResearch/EditableNumberInput';
import type { UmaAiOptions, UmaAiSettings } from './MonteCarloProvider';

type NumberFieldProps = {
  label: string;
  description: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
};

function NumberField({
  label,
  description,
  value,
  min,
  max,
  step = 1,
  onChange,
}: NumberFieldProps) {
  return (
    <label className="block min-w-0">
      <span className="text-label font-semibold text-slate-700">{label}</span>
      <EditableNumberInput
        integer={Number.isInteger(step)}
        value={value}
        min={min}
        max={max}
        step={step}
        onValueChange={onChange}
        className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-right font-mono tabular-nums text-data font-semibold text-slate-800 outline-none transition-colors focus:border-indigo-400 focus:ring-1 focus:ring-indigo-100"
      />
      <span className="mt-1 block text-caption text-slate-400">
        {description}
      </span>
    </label>
  );
}

type AttributeFieldProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
};

function AttributeField({ label, value, onChange }: AttributeFieldProps) {
  return (
    <label className="min-w-0">
      <span className="text-label font-semibold text-slate-700">{label}</span>
      <EditableNumberInput
        integer
        value={value}
        min={0}
        max={3000}
        onValueChange={onChange}
        className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-right font-mono tabular-nums text-data font-semibold text-slate-800 outline-none transition-colors focus:border-indigo-400 focus:ring-1 focus:ring-indigo-100"
      />
    </label>
  );
}

export default function LArcSettingsFields({
  draft,
  setDraft,
}: {
  draft: UmaAiSettings;
  setDraft: Dispatch<SetStateAction<UmaAiSettings>>;
}) {
  const usingModel = Boolean(draft.options.modelPath);
  const updateOption = <Key extends keyof UmaAiOptions>(
    key: Key,
    value: UmaAiOptions[Key],
  ) => {
    setDraft((current) => ({
      ...current,
      options: { ...current.options, [key]: value },
    }));
  };

  return (
    <details className="border-t border-slate-200">
      <summary className="cursor-pointer py-4 text-data font-semibold text-slate-700">
        凯旋门参数
      </summary>
      <section className="pb-5">
        <div className="mb-4">
          <h3 className="text-section font-semibold text-slate-800">
            计算设置
          </h3>
        </div>
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <NumberField
            label="追加计算间隔 (ms)"
            description="每轮追加计算前的等待时间，0 表示不等待。"
            value={draft.refinementIntervalMs}
            min={0}
            max={10000}
            step={100}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                refinementIntervalMs: value,
              }))
            }
          />
          <NumberField
            label="追加计算并行数"
            description="同时运行的完整计算批次。"
            value={draft.refinementParallelism}
            min={1}
            max={4}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                refinementParallelism: value,
              }))
            }
          />
        </div>
        {usingModel ? (
          <details>
            <summary className="cursor-pointer select-none text-label font-semibold text-slate-700">
              凯旋门模型搜索参数
              <span className="ml-2 font-normal text-slate-400">
                通常保持默认即可
              </span>
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block min-w-0 sm:col-span-2">
                <span className="text-label font-semibold text-slate-700">
                  根搜索算法
                </span>
                <select
                  value={draft.options.graphRootSelection}
                  onChange={(event) =>
                    updateOption(
                      'graphRootSelection',
                      event.target.value as UmaAiOptions['graphRootSelection'],
                    )
                  }
                  className="mt-1.5 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-data font-semibold text-slate-800 outline-none transition-colors focus:border-indigo-400 focus:ring-1 focus:ring-indigo-100"
                >
                  <option value="puct">PUCT（稳定通用）</option>
                  <option value="gumbel">
                    Gumbel Sequential Halving（低预算）
                  </option>
                </select>
                <span className="mt-1 block text-caption text-slate-400">
                  Gumbel 会先覆盖更多当前回合行动，再把预算集中到较优 候选。
                </span>
              </label>
              {draft.options.graphRootSelection === 'gumbel' ? (
                <>
                  <NumberField
                    label="根候选行动数"
                    description="最多纳入逐轮淘汰的当前回合行动；低预算建议 8～16。"
                    value={draft.options.graphRootGumbelMaxActions}
                    min={1}
                    max={48}
                    onChange={(value) =>
                      updateOption('graphRootGumbelMaxActions', value)
                    }
                  />
                  <NumberField
                    label="Gumbel 探索强度"
                    description="0 为固定选择，1 为标准探索；越高越容易尝试冷门行动。"
                    value={draft.options.graphRootGumbelScale}
                    min={0}
                    max={10}
                    step={0.1}
                    onChange={(value) =>
                      updateOption('graphRootGumbelScale', value)
                    }
                  />
                </>
              ) : null}
              <NumberField
                label="搜索局数"
                description="每回合最多搜索的局数。"
                value={draft.options.graphSearchNodes}
                min={16}
                max={8192}
                step={16}
                onChange={(value) => updateOption('graphSearchNodes', value)}
              />
              <NumberField
                label="模型规划回合"
                description="模型显式展开的回合数，之后由模型评估局面。"
                value={draft.options.graphSearchDepth}
                min={1}
                max={16}
                onChange={(value) => updateOption('graphSearchDepth', value)}
              />
              <NumberField
                label="timeout (ms)"
                description="达到时间预算后停止追加搜索。"
                value={draft.options.graphSearchTimeMs}
                min={50}
                max={30000}
                step={50}
                onChange={(value) => updateOption('graphSearchTimeMs', value)}
              />
              <NumberField
                label="batchsize"
                description="批量计算的局数。"
                value={draft.options.graphInferenceBatchSize}
                min={1}
                max={64}
                onChange={(value) =>
                  updateOption('graphInferenceBatchSize', value)
                }
              />
              <NumberField
                label="后续行动分支"
                description="后续回合按模型先验保留的候选行动数。"
                value={draft.options.graphSearchTopK}
                min={1}
                max={12}
                onChange={(value) => updateOption('graphSearchTopK', value)}
              />
              <NumberField
                label="随机结果分支"
                description="同一行动保留的失败、事件等随机结果数。"
                value={draft.options.graphSearchChanceOutcomes}
                min={1}
                max={32}
                onChange={(value) =>
                  updateOption('graphSearchChanceOutcomes', value)
                }
              />
              <NumberField
                label="探索系数"
                description="越高越倾向尝试访问较少的行动。"
                value={draft.options.graphSearchCpuct}
                min={0}
                max={20}
                step={0.1}
                onChange={(value) => updateOption('graphSearchCpuct', value)}
              />
            </div>
          </details>
        ) : null}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <NumberField
            label="模拟预算"
            description="每个行动的模拟次数上限。"
            value={draft.options.searchSingleMax}
            min={16}
            max={65536}
            step={16}
            onChange={(value) => updateOption('searchSingleMax', value)}
          />
          <NumberField
            label="并行线程数"
            description="建议接近 CPU 物理核心数，过高可能影响游戏流畅度。"
            value={draft.options.threadNum}
            min={1}
            max={32}
            onChange={(value) => updateOption('threadNum', value)}
          />
        </div>
      </section>

      <section className="border-t border-slate-200 py-5">
        <div className="mb-4">
          <h3 className="text-section font-semibold text-slate-800">
            推荐偏好
          </h3>
          <p className="mt-1 max-w-prose text-data leading-relaxed text-slate-500">
            调整高收益路线和未来随机事件收益的取舍。
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label="路线倾向"
            description="数值越高越偏向高收益路线，育成后期会自动收敛。"
            value={draft.options.radicalFactor}
            min={0}
            max={20}
            step={0.25}
            onChange={(value) => updateOption('radicalFactor', value)}
          />
          <NumberField
            label="事件收益预留"
            description="预估后续支援卡随机事件带来的属性和技能点。"
            value={draft.options.eventStrength}
            min={0}
            max={1000}
            onChange={(value) => updateOption('eventStrength', value)}
          />
        </div>
      </section>
      <section className="border-t border-slate-200 py-5">
        <div className="mb-4">
          <div>
            <h3 className="text-section font-semibold text-slate-800">
              属性上限
            </h3>
            <p className="mt-1 max-w-prose text-data leading-relaxed text-slate-500">
              填写本次育成希望达到的属性上限，0 表示自动使用本局实际上限。
            </p>
          </div>
        </div>
        <div className="grid gap-4 grid-cols-2 sm:grid-cols-3">
          <AttributeField
            label="速度"
            value={draft.options.targetSpeed}
            onChange={(value) => updateOption('targetSpeed', value)}
          />
          <AttributeField
            label="耐力"
            value={draft.options.targetStamina}
            onChange={(value) => updateOption('targetStamina', value)}
          />
          <AttributeField
            label="力量"
            value={draft.options.targetPower}
            onChange={(value) => updateOption('targetPower', value)}
          />
          <AttributeField
            label="毅力"
            value={draft.options.targetGuts}
            onChange={(value) => updateOption('targetGuts', value)}
          />
          <AttributeField
            label="智力"
            value={draft.options.targetWisdom}
            onChange={(value) => updateOption('targetWisdom', value)}
          />
        </div>
      </section>
    </details>
  );
}
