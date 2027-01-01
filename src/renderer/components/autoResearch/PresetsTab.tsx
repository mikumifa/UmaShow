/* eslint-disable jsx-a11y/label-has-associated-control, no-nested-ternary */
import { Dispatch, memo, SetStateAction, useMemo } from 'react';
import {
  Check,
  ChevronLeft,
  Download,
  GripVertical,
  Plus,
  Save,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import type { Story } from 'umdb/UMDatabaseUtils';
import { AutoResearchSkill, skillIconPath } from './SkillSelector';
import EditableNumberInput from './EditableNumberInput';
import AppFloatingAction from '../AppFloatingAction';
import {
  DEFAULT_PRESET_NAME,
  MONTH_OPTIONS,
  normalizeOnlineScenarioId,
  onlineScenarioLabel,
  scrollToSection,
  skillPurchaseTurn,
  skillPurchaseTurnLabel,
  SKILL_PURCHASE_YEAR_OPTIONS,
  STAT_LABELS,
  statusBadgeClass,
  UAF_SCENARIO_ID,
} from './shared';
import RaceSchedulePicker from './RaceSchedulePicker';
import { uafRaceCalendar } from './uafCareer';
import EventChoiceSelector from './EventChoiceSelector';
import ReorderControls from './ReorderControls';
import {
  CareerSetting,
  Preset,
  RaceOption,
  SkillLearningSetting,
  SkillSelectionEntry,
  TargetAttributeStage,
} from './types';

type PresetsTabProps = {
  cardId?: number;
  presetEditorOpen: boolean;
  presets: Preset[];
  newPresetName: string;
  setNewPresetName: Dispatch<SetStateAction<string>>;
  createPresetSlot: () => void;
  openPresetEditor: (name: string) => void;
  renamePreset: (name: string, nextName: string) => Promise<boolean> | boolean;
  careerSettings: CareerSetting[];
  exportPreset: (preset: Preset) => void;
  deletePreset: (name: string) => void;
  importPreset: (file: File) => Promise<void>;
  setPresetEditorOpen: Dispatch<SetStateAction<boolean>>;
  savePreset: () => Promise<boolean>;
  busy: string;
  presetSaved: boolean;
  presetDirty: boolean;
  presetSyncError: boolean;
  scenarioId: number;
  setScenarioId: Dispatch<SetStateAction<number>>;
  runningStyle: number;
  setRunningStyle: Dispatch<SetStateAction<number>>;
  skillSelections: SkillSelectionEntry[];
  draggedPrioritySkill: string;
  setDraggedPrioritySkill: Dispatch<SetStateAction<string>>;
  reorderPrioritySkill: (sourceId: string, targetId: string) => void;
  setEditingSkillSelectionId: Dispatch<SetStateAction<string>>;
  setSkillSettingYearOffset: Dispatch<SetStateAction<number>>;
  setSkillPickerOpen: Dispatch<SetStateAction<boolean>>;
  skillByName: Map<string, AutoResearchSkill>;
  skillLearningConditionLabel: (entry: SkillSelectionEntry) => string;
  setSkillSelections: Dispatch<SetStateAction<SkillSelectionEntry[]>>;
  skipDoubleCircle: boolean;
  setSkipDoubleCircle: Dispatch<SetStateAction<boolean>>;
  maximizeSkillScoreAtEnd: boolean;
  setMaximizeSkillScoreAtEnd: Dispatch<SetStateAction<boolean>>;
  skillPurchaseYearOffset: number;
  setSkillPurchaseYearOffset: Dispatch<SetStateAction<number>>;
  skillPurchaseTurns: number[];
  setSkillPurchaseTurns: Dispatch<SetStateAction<number[]>>;
  fixedEventChoices: Record<string, number>;
  setFixedEventChoices: Dispatch<SetStateAction<Record<string, number>>>;
  stories: Story[];
  editingSkillSelectionId: string;
  setSkillLearningSettings: Dispatch<
    SetStateAction<Record<string, SkillLearningSetting>>
  >;
  targetAttributes: number[];
  setTargetAttributes: Dispatch<SetStateAction<number[]>>;
  targetAttributeStages: TargetAttributeStage[];
  setTargetAttributeStages: Dispatch<SetStateAction<TargetAttributeStage[]>>;
  targetAttributeStageYearOffset: number;
  setTargetAttributeStageYearOffset: Dispatch<SetStateAction<number>>;
  races: RaceOption[];
  selectedRaceIds: number[];
  setSelectedRaceIds: Dispatch<SetStateAction<number[]>>;
};

function PresetsTab(props: PresetsTabProps) {
  const {
    cardId,
    presetEditorOpen,
    presets,
    newPresetName,
    setNewPresetName,
    createPresetSlot,
    openPresetEditor,
    renamePreset,
    careerSettings,
    exportPreset,
    deletePreset,
    importPreset,
    setPresetEditorOpen,
    savePreset,
    busy,
    presetSaved,
    presetDirty,
    presetSyncError,
    scenarioId,
    setScenarioId,
    runningStyle,
    setRunningStyle,
    skillSelections,
    draggedPrioritySkill,
    setDraggedPrioritySkill,
    reorderPrioritySkill,
    setEditingSkillSelectionId,
    setSkillSettingYearOffset,
    setSkillPickerOpen,
    skillByName,
    skillLearningConditionLabel,
    setSkillSelections,
    skipDoubleCircle,
    setSkipDoubleCircle,
    maximizeSkillScoreAtEnd,
    setMaximizeSkillScoreAtEnd,
    skillPurchaseYearOffset,
    setSkillPurchaseYearOffset,
    skillPurchaseTurns,
    setSkillPurchaseTurns,
    fixedEventChoices,
    setFixedEventChoices,
    stories,
    editingSkillSelectionId,
    setSkillLearningSettings,
    targetAttributes,
    setTargetAttributes,
    targetAttributeStages,
    setTargetAttributeStages,
    targetAttributeStageYearOffset,
    setTargetAttributeStageYearOffset,
    races,
    selectedRaceIds,
    setSelectedRaceIds,
  } = props;

  const isUaf = scenarioId === UAF_SCENARIO_ID;
  const calendar = useMemo(
    () => (isUaf && cardId ? uafRaceCalendar(cardId) : undefined),
    [cardId, isUaf],
  );
  const raceOptions = useMemo(
    () =>
      calendar
        ? races.filter(
            ({ id, turn }) =>
              calendar.allowed.has(id) || calendar.lockedRaces[turn]?.includes(id),
          )
        : races,
    [races, calendar],
  );

  const toggleTargetAttributeStage = (turn: number) => {
    setTargetAttributeStages((current) => {
      if (current.some((stage) => stage.turn === turn)) {
        return current.filter((stage) => stage.turn !== turn);
      }
      const nextStage = [...current]
        .sort((left, right) => left.turn - right.turn)
        .find((stage) => stage.turn > turn);
      return [
        ...current,
        {
          turn,
          target_attributes: [
            ...(nextStage?.target_attributes || targetAttributes),
          ],
        },
      ].sort((left, right) => left.turn - right.turn);
    });
  };

  const updateTargetAttributeStage = (
    turn: number,
    attributeIndex: number,
    value: number,
  ) => {
    setTargetAttributeStages((current) =>
      current.map((stage) =>
        stage.turn === turn
          ? {
              ...stage,
              target_attributes: stage.target_attributes.map(
                (attribute, index) =>
                  index === attributeIndex ? value : attribute,
              ),
            }
          : stage,
      ),
    );
  };
  const referencedCountByPreset = useMemo(() => {
    const counts = new Map<string, number>();
    careerSettings.forEach((setting) => {
      if (setting.preset_name) {
        counts.set(
          setting.preset_name,
          (counts.get(setting.preset_name) || 0) + 1,
        );
      }
    });
    return counts;
  }, [careerSettings]);
  const skillPurchaseTurnSet = useMemo(
    () => new Set(skillPurchaseTurns),
    [skillPurchaseTurns],
  );
  const targetStageTurnSet = useMemo(
    () => new Set(targetAttributeStages.map((stage) => stage.turn)),
    [targetAttributeStages],
  );

  return !presetEditorOpen ? (
    <div className="autoResearchForm contents">
      <AppFloatingAction>
        <label
          className="uma-clay-button-primary cursor-pointer text-label font-semibold"
          title="导入预设"
        >
          <Upload size={15} />
          <span>导入预设</span>
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="导入预设"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) importPreset(file);
              event.target.value = '';
            }}
          />
        </label>
      </AppFloatingAction>
      <section className="autoResearchSettingsList flex-1">
        <div className="mb-3 flex items-center justify-end sm:hidden">
          <label className="uma-clay-button inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 px-3.5 text-data font-semibold">
            <Upload size={15} />
            <span>导入预设</span>
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) importPreset(file);
                event.target.value = '';
              }}
            />
          </label>
        </div>
        <div className="grid auto-rows-fr gap-4 md:grid-cols-2 xl:grid-cols-3">
          {presets.map((preset) => {
            const isDefault = preset.name === DEFAULT_PRESET_NAME;
            const referencedCount =
              referencedCountByPreset.get(preset.name) || 0;
            const skillCount = (preset.learn_skill_list || []).flat().length;
            return (
              <article
                key={preset.name}
                className="uma-setting-card relative flex h-full flex-col p-4"
              >
                {isDefault ? (
                  <span
                    className={`absolute right-3 top-3 ${statusBadgeClass('emerald')}`}
                  >
                    默认预设
                  </span>
                ) : null}
                <div className="flex items-start gap-3">
                  <span className="flex h-12 w-12 flex-none items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Settings2 size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    {isDefault ? (
                      <div className="pr-24">
                        <p className="truncate pt-1 font-semibold text-gray-800">
                          {preset.name}
                        </p>
                      </div>
                    ) : (
                      <label className="block text-label text-gray-500">
                        <span className="sr-only">
                          重命名预设：{preset.name}
                        </span>
                        <input
                          key={preset.name}
                          defaultValue={preset.name}
                          onBlur={async (event) => {
                            const input = event.currentTarget;
                            if (
                              !(await renamePreset(preset.name, input.value))
                            ) {
                              input.value = preset.name;
                            }
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.currentTarget.blur();
                            }
                          }}
                          className="mt-1 w-full rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-data font-semibold text-gray-800"
                        />
                      </label>
                    )}
                    <p className="mt-2 text-label text-gray-500">
                      {`${onlineScenarioLabel(preset.scenario_id)} · ${skillCount} 个技能 · ${Object.keys(preset.fixed_event_choices || {}).length} 个事件 · ${(preset.extra_race_list || []).length} 场赛事`}
                    </p>
                    {referencedCount ? (
                      <p className="mt-1 text-label text-slate-500">
                        被 {referencedCount} 个养马详设使用
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="mt-auto flex gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => openPresetEditor(preset.name)}
                    className="uma-clay-button-primary min-h-10 flex-1 px-3 py-2 text-data font-semibold sm:min-h-9"
                  >
                    进入预设
                  </button>
                  <button
                    type="button"
                    onClick={() => exportPreset(preset)}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border border-gray-200 bg-white px-3 py-2 text-gray-600 hover:bg-gray-50 sm:min-h-9 sm:min-w-0"
                    aria-label={`导出预设${preset.name}`}
                    title="导出预设"
                  >
                    <Download size={15} />
                  </button>
                  {!isDefault ? (
                    <button
                      type="button"
                      onClick={() => deletePreset(preset.name)}
                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border border-red-200 bg-white px-3 py-2 text-data text-red-600 hover:bg-red-50 sm:min-h-9 sm:min-w-0"
                      aria-label={`删除预设${preset.name}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}

          <article className="rounded-lg border-2 border-dashed border-indigo-200 bg-indigo-50/40 p-4">
            <h3 className="text-section font-semibold text-indigo-950">
              新建预设槽位
            </h3>
            <label className="mt-3 block text-label text-indigo-900">
              预设名称
              <input
                value={newPresetName}
                onChange={(event) => setNewPresetName(event.target.value)}
                onKeyDown={(event) =>
                  event.key === 'Enter' && createPresetSlot()
                }
                placeholder={`例如：URA 预设 ${presets.length}`}
                className="mt-1 w-full rounded-md border border-indigo-200 bg-white px-3 py-2 text-data"
              />
            </label>
            <button
              type="button"
              onClick={createPresetSlot}
              className="mt-2 w-full rounded-md border border-indigo-200 bg-white px-3 py-2 text-data font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <Plus size={15} className="mr-1 inline" />
              新建并进入
            </button>
          </article>
        </div>
      </section>
    </div>
  ) : (
    <div className="autoResearchForm contents">
      <header className="autoResearchEditorToolbar">
        <div className="autoResearchEditorNav">
          <button
            type="button"
            aria-label="返回"
            onClick={() => setPresetEditorOpen(false)}
            className="autoResearchBackButton"
          >
            <ChevronLeft size={20} strokeWidth={2.25} />
            <span className="autoResearchBackLabel">返回</span>
          </button>
          <span className="autoResearchEditorTitle">预设设置</span>
        </div>

        <nav className="autoResearchEditorTabs">
          {[
            ['preset-basic', '基础'],
            ['preset-skills', '技能'],
            ['preset-training', '养成'],
            ['preset-races', '赛事'],
          ].map(([target, label]) => (
            <button
              key={target}
              type="button"
              onClick={() => scrollToSection(target)}
              className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-caption font-medium text-gray-600 hover:bg-indigo-50 hover:text-indigo-700"
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="autoResearchEditorActions">
          <span
            role="status"
            className={`${!presetDirty && !presetSyncError ? 'sr-only' : 'autoResearchEditorStatus text-label'} ${
              presetDirty || presetSyncError
                ? 'text-amber-800'
                : 'text-emerald-700'
            }`}
          >
            {presetDirty
              ? '未保存'
              : presetSyncError
                ? '预设已保存到云端，运行配置同步失败'
                : '已保存'}
          </span>
          <button
            type="button"
            onClick={savePreset}
            disabled={busy === 'preset'}
            className="autoResearchEditorSave uma-clay-button-primary flex flex-none items-center gap-1.5 px-3 text-label font-semibold disabled:opacity-50"
          >
            {presetSaved ? <Check size={14} /> : <Save size={14} />}
            {busy === 'preset'
              ? '保存中…'
              : presetDirty
                ? '保存'
                : presetSyncError
                  ? '重试同步'
                  : presetSaved
                    ? '已保存'
                    : '保存'}
          </button>
        </div>
      </header>
      <section id="preset-basic" className="scroll-mt-28">
        <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-caption font-semibold text-white">
              1
            </span>
            <h3 className="text-section font-semibold text-gray-800">
              基础设置
            </h3>
          </div>
          <div className="mt-3 grid max-w-xl gap-4 sm:grid-cols-2">
            <label className="text-label">
              育成剧本
              <select
                value={scenarioId}
                disabled={isUaf}
                onChange={(event) =>
                  setScenarioId(normalizeOnlineScenarioId(event.target.value))
                }
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2"
              >
                {isUaf ? (
                  <option value={UAF_SCENARIO_ID}>UAF 在线</option>
                ) : (
                  <>
                    <option value={1}>URA</option>
                    <option value={5}>荣耀女神杯</option>
                  </>
                )}
              </select>
            </label>
            <label className="text-label">
              跑法
              <select
                value={runningStyle}
                onChange={(event) =>
                  setRunningStyle(Number(event.target.value))
                }
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2"
              >
                <option value={0}>默认（使用游戏当前跑法）</option>
                <option value={1}>逃</option>
                <option value={2}>先行</option>
                <option value={3}>差</option>
                <option value={4}>追</option>
              </select>
            </label>
          </div>
        </div>

        <div id="preset-skills" className="mt-4 scroll-mt-28">
          <section className="overflow-hidden rounded-lg border border-gray-200 bg-gray-50/60 text-data">
            <div className="autoResearchSectionHeader border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-indigo-600 text-caption font-semibold text-white">
                  2
                </span>
                <p className="font-semibold text-slate-800">育成中技能选择</p>
              </div>
              <button
                type="button"
                onClick={() => setSkillPickerOpen(true)}
                className="flex flex-none items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-caption font-semibold text-white hover:bg-indigo-700"
              >
                <Plus size={14} />
                添加技能
              </button>
            </div>
            <div
              className="grid min-h-[104px] auto-rows-max content-start gap-2 p-3"
              style={{
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(100%, 435px), 1fr))',
              }}
            >
              {skillSelections.map((entry, index) => {
                const isGroup = entry.skill_names.length > 1;
                const primaryName = entry.skill_names[0];
                const skill = skillByName.get(primaryName);
                return (
                  <div
                    key={entry.id}
                    draggable
                    onDragStart={(event) => {
                      setDraggedPrioritySkill(entry.id);
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', entry.id);
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      reorderPrioritySkill(
                        event.dataTransfer.getData('text/plain') ||
                          draggedPrioritySkill,
                        entry.id,
                      );
                      setDraggedPrioritySkill('');
                    }}
                    onDragEnd={() => setDraggedPrioritySkill('')}
                    className={`flex min-w-0 flex-wrap cursor-grab items-center gap-2 rounded-lg border bg-white p-1.5 shadow-sm active:cursor-grabbing ${
                      draggedPrioritySkill === entry.id
                        ? 'border-indigo-300 opacity-45'
                        : 'border-slate-200'
                    }`}
                  >
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-indigo-50 text-caption font-bold text-indigo-700">
                      {index + 1}
                    </span>
                    <span className="relative h-9 w-12 flex-none">
                      {entry.skill_names
                        .slice(0, isGroup ? 3 : 1)
                        .map((name, iconIndex) => {
                          const memberSkill = skillByName.get(name);
                          const memberIconPath = skillIconPath(memberSkill);
                          return (
                            <span
                              key={name}
                              className="absolute top-0 h-9 w-9 overflow-hidden rounded-md border border-slate-200 bg-slate-100 shadow-sm"
                              style={{
                                left: `${iconIndex * 7}px`,
                                zIndex: 3 - iconIndex,
                              }}
                            >
                              {memberSkill && memberIconPath ? (
                                <AssetIcon
                                  path={memberIconPath}
                                  alt={name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="flex h-full items-center justify-center text-caption font-bold text-slate-500">
                                  ?
                                </span>
                              )}
                            </span>
                          );
                        })}
                    </span>
                    <span className="min-w-0 flex-[1_1_8rem]">
                      <span className="block truncate font-semibold text-slate-800">
                        {isGroup ? entry.label || '技能组' : primaryName}
                      </span>
                      <span
                        className="mt-0.5 block truncate text-caption text-slate-500"
                        title={`${entry.skill_names.join('、')} · ${skillLearningConditionLabel(entry)}`}
                      >
                        {isGroup
                          ? `包含 ${entry.skill_names.length} 个技能 · ${skillLearningConditionLabel(entry)}`
                          : skill
                            ? skillLearningConditionLabel(entry)
                            : '当前技能数据中未找到'}
                      </span>
                    </span>
                    <ReorderControls
                      label={`育成中技能：${isGroup ? entry.label || entry.skill_names.join('、') : primaryName}`}
                      index={index}
                      count={skillSelections.length}
                      onMove={(targetIndex) =>
                        reorderPrioritySkill(
                          entry.id,
                          skillSelections[targetIndex].id,
                        )
                      }
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSkillSettingYearOffset(0);
                        setEditingSkillSelectionId(entry.id);
                      }}
                      title="设置学习条件"
                      className="flex flex-none items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-caption text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Settings2 size={13} />
                      设置
                    </button>
                    <GripVertical
                      size={18}
                      className="flex-none text-slate-300"
                      aria-label="拖动调整顺序"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSkillSelections((current) =>
                          current.filter(
                            (currentEntry) => currentEntry.id !== entry.id,
                          ),
                        );
                        setSkillLearningSettings((current) => {
                          const next = { ...current };
                          entry.skill_names.forEach(
                            (name) => delete next[name],
                          );
                          return next;
                        });
                        if (editingSkillSelectionId === entry.id) {
                          setEditingSkillSelectionId('');
                        }
                      }}
                      title="移除技能"
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              })}
              {!skillSelections.length ? (
                <button
                  type="button"
                  onClick={() => setSkillPickerOpen(true)}
                  className="col-span-full flex min-h-[80px] w-full items-center justify-center rounded-xl border border-dashed border-slate-300 text-data text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-600"
                >
                  <Plus size={16} className="mr-1" />
                  添加育成中学习的技能
                </button>
              ) : null}
            </div>
          </section>
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,2fr)]">
          <div className="divide-y divide-slate-200 rounded-lg border border-gray-200 bg-gray-50/60">
            <label className="flex items-start gap-3 px-3 py-3 text-label text-slate-700">
              <input
                type="checkbox"
                checked={skipDoubleCircle}
                onChange={(event) => setSkipDoubleCircle(event.target.checked)}
                className="mt-1"
              />
              <span>
                <strong className="block font-medium text-slate-800">
                  技能 Hint 等级不足 4 时跳过 ◎ 技能
                </strong>
              </span>
            </label>
            <label className="flex items-start gap-3 px-3 py-3 text-label text-slate-700">
              <input
                type="checkbox"
                checked={maximizeSkillScoreAtEnd}
                onChange={(event) =>
                  setMaximizeSkillScoreAtEnd(event.target.checked)
                }
                className="mt-1"
              />
              <span>
                <strong className="block font-medium text-slate-800">
                  结束时用剩余技能点最大化评价分
                </strong>
                <span className="mt-0.5 block text-caption leading-5 text-slate-500">
                  优先学习上方技能，剩余点数自动按最高评价分配
                </span>
              </span>
            </label>
          </div>

          <section className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-data font-semibold text-slate-800">
                  统一购买技能时间
                </p>
                <p className="mt-0.5 text-label text-slate-500">
                  到达所选日期统一购买；留空则仅在结算前购买
                </p>
              </div>
              {skillPurchaseTurns.length ? (
                <button
                  type="button"
                  onClick={() => setSkillPurchaseTurns([])}
                  className="rounded-md px-2 py-1 text-caption text-slate-500 hover:bg-slate-100"
                >
                  清空
                </button>
              ) : null}
            </div>
            <div className="mt-3 flex gap-1 rounded-lg bg-slate-100 p-1">
              {SKILL_PURCHASE_YEAR_OPTIONS.map((year) => (
                <button
                  key={year.offset}
                  type="button"
                  onClick={() => setSkillPurchaseYearOffset(year.offset)}
                  className={`flex-1 rounded-md px-3 py-1.5 text-caption font-medium transition ${
                    skillPurchaseYearOffset === year.offset
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {year.label}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4 2xl:grid-cols-6">
              {MONTH_OPTIONS.map((month) => (
                <div
                  key={month}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                >
                  <p className="mb-1 text-center text-label font-medium text-slate-500">
                    {month}月
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {([1, 2] as const).map((half) => {
                      const turn = skillPurchaseTurn(
                        skillPurchaseYearOffset,
                        month,
                        half,
                      );
                      const selected = skillPurchaseTurnSet.has(turn);
                      return (
                        <button
                          key={half}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setSkillPurchaseTurns((current) =>
                              current.includes(turn)
                                ? current.filter((value) => value !== turn)
                                : [...current, turn].sort(
                                    (left, right) => left - right,
                                  ),
                            )
                          }
                          className={`rounded px-1 py-1 text-caption font-medium ${
                            selected
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white text-slate-500 hover:bg-indigo-50 hover:text-indigo-700'
                          }`}
                        >
                          {half === 1 ? '上' : '下'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex min-h-7 flex-wrap gap-1.5">
              {skillPurchaseTurns.map((turn) => (
                <button
                  key={turn}
                  type="button"
                  onClick={() =>
                    setSkillPurchaseTurns((current) =>
                      current.filter((value) => value !== turn),
                    )
                  }
                  title="点击移除"
                  className="rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-1 text-caption text-indigo-700 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                >
                  {skillPurchaseTurnLabel(turn)} ×
                </button>
              ))}
              {!skillPurchaseTurns.length ? (
                <span className="py-1 text-caption text-slate-500">
                  尚未设置额外购买时间
                </span>
              ) : null}
            </div>
          </section>
        </div>

        <EventChoiceSelector
          key={isUaf ? 'uaf' : 'standard'}
          isUaf={isUaf}
          stories={stories}
          fixedEventChoices={fixedEventChoices}
          setFixedEventChoices={setFixedEventChoices}
        />

        <section id="preset-training" className="mt-4 scroll-mt-28">
          {isUaf ? (
            <p className="rounded-lg border border-gray-200 bg-gray-50/60 p-4 text-data text-slate-700">
              UAF 的训练、咨询与休息由 AI 模型根据每回合的游戏状态决定。
            </p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-4">
                <div className="flex items-start gap-2">
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-indigo-600 text-caption font-semibold text-white">
                    4
                  </span>
                  <div>
                    <p className="text-data font-semibold text-slate-800">
                      最终目标属性
                    </p>
                    <p className="mt-0.5 text-label text-slate-500">
                      达标后不再点对应训练；填 0 表示不限
                    </p>
                  </div>
                </div>
                <div className="mt-3 autoResearchStatFields grid gap-2">
                  {STAT_LABELS.map((label, index) => (
                    <label key={label} className="text-label text-slate-600">
                      {label}
                      <EditableNumberInput
                        min={0}
                        step={10}
                        value={targetAttributes[index] ?? 0}
                        onValueChange={(nextValue) =>
                          setTargetAttributes((current) =>
                            current.map((value, valueIndex) =>
                              valueIndex === index ? nextValue : value,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-data text-slate-800"
                      />
                    </label>
                  ))}
                </div>

                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-data font-semibold text-slate-800">
                        分阶段目标属性
                      </p>
                      <p className="mt-0.5 text-label text-slate-500">
                        选中日期设置阶段上限，到期后自动切换至下一阶段或最终目标
                      </p>
                    </div>
                    {targetAttributeStages.length ? (
                      <button
                        type="button"
                        onClick={() => setTargetAttributeStages([])}
                        className="rounded-md px-2 py-1 text-caption text-slate-500 hover:bg-slate-100"
                      >
                        清空阶段
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-3 flex gap-1 rounded-lg bg-slate-100 p-1">
                    {SKILL_PURCHASE_YEAR_OPTIONS.map((year) => (
                      <button
                        key={year.offset}
                        type="button"
                        onClick={() =>
                          setTargetAttributeStageYearOffset(year.offset)
                        }
                        className={`flex-1 rounded-md px-3 py-1.5 text-caption font-medium transition ${
                          targetAttributeStageYearOffset === year.offset
                            ? 'bg-white text-indigo-700 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700'
                        }`}
                      >
                        {year.label}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4 2xl:grid-cols-6">
                    {MONTH_OPTIONS.map((month) => (
                      <div
                        key={month}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                      >
                        <p className="mb-1 text-center text-label font-medium text-slate-500">
                          {month}月
                        </p>
                        <div className="grid grid-cols-2 gap-1">
                          {([1, 2] as const).map((half) => {
                            const turn = skillPurchaseTurn(
                              targetAttributeStageYearOffset,
                              month,
                              half,
                            );
                            const selected = targetStageTurnSet.has(turn);
                            return (
                              <button
                                key={half}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => toggleTargetAttributeStage(turn)}
                                className={`rounded px-1 py-1 text-caption font-medium ${
                                  selected
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-white text-slate-500 hover:bg-indigo-50 hover:text-indigo-700'
                                }`}
                              >
                                {half === 1 ? '上' : '下'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {targetAttributeStages.map((stage) => (
                      <div
                        key={stage.turn}
                        className="rounded-lg border border-slate-200 bg-white/80 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-caption font-semibold text-slate-700">
                            截至 {skillPurchaseTurnLabel(stage.turn)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              toggleTargetAttributeStage(stage.turn)
                            }
                            title="删除此阶段"
                            className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-5">
                          {STAT_LABELS.map((label, index) => (
                            <label
                              key={label}
                              className="text-label text-slate-600"
                            >
                              {label}
                              <EditableNumberInput
                                min={0}
                                step={10}
                                value={stage.target_attributes[index] ?? 0}
                                onValueChange={(nextValue) =>
                                  updateTargetAttributeStage(
                                    stage.turn,
                                    index,
                                    nextValue,
                                  )
                                }
                                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-data text-slate-800"
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                    {!targetAttributeStages.length ? (
                      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-label text-slate-500 md:col-span-2 xl:col-span-3">
                        未设置阶段目标
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
        <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
          {isUaf && !cardId ? (
            <p id="preset-races" className="text-data text-slate-600">
              请先选择育成马娘，再安排预设比赛。
            </p>
          ) : (
            <>
              {calendar && selectedRaceIds.some((id) => !calendar.allowed.has(id)) && (
                <button
                  type="button"
                  className="mb-3 text-data text-amber-800"
                  onClick={() =>
                    setSelectedRaceIds((ids) => ids.filter((id) => calendar.allowed.has(id)))
                  }
                >
                  当前马娘的生涯目标与预设有冲突，点击移除不可用的比赛
                </button>
              )}
              <RaceSchedulePicker
                id="preset-races"
                title="预设比赛"
                step={5}
                races={raceOptions}
                lockedRaces={calendar?.lockedRaces}
                selectedRaceIds={selectedRaceIds}
                setSelectedRaceIds={setSelectedRaceIds}
              />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default memo(PresetsTab);
