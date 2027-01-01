/* eslint-disable no-nested-ternary, jsx-a11y/label-has-associated-control */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarCheck,
  CalendarClock,
  Gem,
  ListChecks,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import RunTargetInput from './RunTargetInput';
import {
  effectiveItemCadence,
  effectiveItemEndTime,
  effectiveItemStartTime,
  formatScheduleItemWindowSummary,
  isScheduledDateTimeValue,
  scheduleItemUsesRental,
} from './shared';
import {
  ScheduleGoal,
  ScheduleIntent,
  ScheduleItem,
  ScheduleTiming,
  SessionAccount,
} from './types';

export type ScheduleItemDraft = {
  goal: ScheduleGoal;
  target: number;
  cadence: 'once' | 'daily';
  scheduleTiming: ScheduleTiming;
  scheduledStartAt: string;
  scheduleStartTime: string;
  scheduleEndTime: string;
};

type SchedulePlanDialogProps = {
  open: boolean;
  mode: 'start' | 'append' | 'edit';
  settingName?: string;
  usesRental?: boolean;
  rentalSuccession?: SessionAccount['rental_succession'];
  jewelQuotaLabel: string;
  busy: boolean;
  /** Used in start/append modes as initial draft. */
  initialDraft?: Partial<ScheduleItemDraft>;
  /** Used in edit mode to edit the active schedule queue. */
  schedule?: ScheduleIntent | null;
  initialEditItemId?: string;
  onClose: () => void;
  onConfirmSingle?: (draft: ScheduleItemDraft) => Promise<unknown> | void;
  onSaveScheduleItems?: (items: ScheduleItem[]) => Promise<unknown> | void;
};

const defaultScheduledDateTime = () => {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

const scheduledDateTimeIsFuture = (value: string) =>
  isScheduledDateTimeValue(value) && new Date(value).getTime() > Date.now();

const toLocalDateTimeInput = (value?: string) =>
  isScheduledDateTimeValue(value) ? String(value).slice(0, 16) : '';

const buildStartTimeValue = (draft: ScheduleItemDraft) => {
  if (draft.cadence === 'daily') return draft.scheduleStartTime || '05:00';
  if (draft.scheduleTiming === 'scheduled' && draft.scheduledStartAt) {
    return `${draft.scheduledStartAt}:00+08:00`;
  }
  return '05:00';
};

const draftFromScheduleItem = (
  item: ScheduleItem,
  schedule?: ScheduleIntent | null,
): ScheduleItemDraft => {
  const cadence = effectiveItemCadence(item, schedule);
  const startTime = effectiveItemStartTime(item, schedule);
  const endTime = effectiveItemEndTime(item, schedule);
  const delayed = cadence === 'once' && isScheduledDateTimeValue(startTime);
  return {
    goal: item.goal,
    target: Math.max(1, item.target || 1),
    cadence,
    scheduleTiming: delayed ? 'scheduled' : 'now',
    scheduledStartAt: delayed ? toLocalDateTimeInput(startTime) : '',
    scheduleStartTime: cadence === 'daily' ? startTime || '05:00' : '05:00',
    scheduleEndTime: cadence === 'daily' ? endTime || '05:00' : '05:00',
  };
};

const applyDraftToScheduleItem = (
  item: ScheduleItem,
  draft: ScheduleItemDraft,
): ScheduleItem => {
  const maxTarget = draft.goal === 'jewel_drops' ? 20 : 100;
  const target =
    draft.goal === 'count' || draft.goal === 'jewel_drops'
      ? Math.max(1, Math.min(maxTarget, draft.target))
      : 1;
  return {
    ...item,
    goal: draft.goal,
    target,
    cadence: draft.cadence,
    start_time: buildStartTimeValue(draft),
    end_time: draft.cadence === 'daily' ? draft.scheduleEndTime || '05:00' : '05:00',
  };
};

export default function SchedulePlanDialog({
  open,
  mode,
  settingName,
  usesRental,
  rentalSuccession,
  jewelQuotaLabel,
  busy,
  initialDraft,
  schedule,
  initialEditItemId,
  onClose,
  onConfirmSingle,
  onSaveScheduleItems,
}: SchedulePlanDialogProps) {
  const [singleDraft, setSingleDraft] = useState<ScheduleItemDraft>({
    goal: 'single',
    target: 1,
    cadence: 'once',
    scheduleTiming: 'now',
    scheduledStartAt: '',
    scheduleStartTime: '05:00',
    scheduleEndTime: '05:00',
  });
  const [countTarget, setCountTarget] = useState(5);
  const [jewelTarget, setJewelTarget] = useState(20);

  // Edit mode state: full queue draft so users can adjust any item, reorder, or remove.
  const [editItems, setEditItems] = useState<ScheduleItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState('');

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && schedule?.items.length) {
      const normalized = schedule.items.map((item) =>
        applyDraftToScheduleItem(item, draftFromScheduleItem(item, schedule)),
      );
      setEditItems(normalized);
      const targetItem =
        normalized.find((item) => item.id === initialEditItemId) ||
        normalized[0];
      setSelectedItemId(targetItem.id);
      const initialItemDraft = draftFromScheduleItem(targetItem, schedule);
      if (initialItemDraft.goal === 'count') {
        setCountTarget(initialItemDraft.target);
      } else {
        setCountTarget(5);
      }
      if (initialItemDraft.goal === 'jewel_drops') {
        setJewelTarget(initialItemDraft.target);
      } else {
        setJewelTarget(20);
      }
      return;
    }

    const goal = initialDraft?.goal || 'single';
    const nextCount =
      goal === 'count' ? Math.max(1, initialDraft?.target || 5) : 5;
    const nextJewel =
      goal === 'jewel_drops' ? Math.max(1, initialDraft?.target || 20) : 20;
    setCountTarget(nextCount);
    setJewelTarget(nextJewel);
    setSingleDraft({
      goal,
      target:
        goal === 'count'
          ? nextCount
          : goal === 'jewel_drops'
            ? nextJewel
            : 1,
      cadence: initialDraft?.cadence || 'once',
      scheduleTiming: initialDraft?.scheduleTiming || 'now',
      scheduledStartAt: initialDraft?.scheduledStartAt || '',
      scheduleStartTime: initialDraft?.scheduleStartTime || '05:00',
      scheduleEndTime: initialDraft?.scheduleEndTime || '05:00',
    });
  }, [initialDraft, initialEditItemId, mode, open, schedule]);

  const selectedEditIndex = useMemo(
    () =>
      mode === 'edit'
        ? Math.max(
            0,
            editItems.findIndex((item) => item.id === selectedItemId),
          )
        : 0,
    [editItems, mode, selectedItemId],
  );
  const selectedEditItem =
    mode === 'edit' ? editItems[selectedEditIndex] : undefined;

  const activeDraft: ScheduleItemDraft = useMemo(() => {
    if (mode === 'edit' && selectedEditItem) {
      return draftFromScheduleItem(selectedEditItem, schedule);
    }
    return singleDraft;
  }, [mode, schedule, selectedEditItem, singleDraft]);

  const updateActiveDraft = (updater: (prev: ScheduleItemDraft) => ScheduleItemDraft) => {
    if (mode === 'edit' && selectedEditItem) {
      setEditItems((current) =>
        current.map((item) =>
          item.id === selectedEditItem.id
            ? applyDraftToScheduleItem(
                item,
                updater(draftFromScheduleItem(item, schedule)),
              )
            : item,
        ),
      );
      return;
    }
    setSingleDraft((current) => updater(current));
  };

  const selectEditItem = (item: ScheduleItem) => {
    setSelectedItemId(item.id);
    if (item.goal === 'count') setCountTarget(Math.max(1, item.target || 1));
    if (item.goal === 'jewel_drops') {
      setJewelTarget(Math.max(1, Math.min(20, item.target || 20)));
    }
  };

  const moveSelectedItem = (delta: -1 | 1) => {
    const nextIndex = selectedEditIndex + delta;
    if (nextIndex < 0 || nextIndex >= editItems.length) return;
    setEditItems((current) => {
      const next = [...current];
      const [moved] = next.splice(selectedEditIndex, 1);
      next.splice(nextIndex, 0, moved);
      return next;
    });
  };

  const removeSelectedItem = () => {
    if (editItems.length <= 1 || !selectedEditItem) return;
    const next = editItems.filter((item) => item.id !== selectedEditItem.id);
    setEditItems(next);
    const fallback =
      next[Math.min(selectedEditIndex, next.length - 1)] || next[0];
    if (fallback) selectEditItem(fallback);
  };

  const currentUsesRental =
    mode === 'edit'
      ? selectedEditItem
        ? scheduleItemUsesRental(selectedEditItem)
        : undefined
      : usesRental;

  const rentalDisabled = currentUsesRental === false;
  const rentalQuotaHint = rentalSuccession?.known
    ? `今日剩余 ${rentalSuccession.remaining}/${rentalSuccession.max} 次`
    : '';

  // Validate all scheduled datetimes (for edit mode check any modified delayed items).
  const hasInvalidScheduledTime = useMemo(() => {
    if (mode === 'edit') {
      return editItems.some((item) => {
        const original = schedule?.items.find((orig) => orig.id === item.id);
        const cadence = effectiveItemCadence(item, schedule);
        if (cadence !== 'once') return false;
        const start = effectiveItemStartTime(item, schedule);
        if (!isScheduledDateTimeValue(start)) return false;
        // Preserve untouched existing scheduled timestamps, validate edited ones.
        if (original && effectiveItemStartTime(original, schedule) === start) {
          return false;
        }
        return !scheduledDateTimeIsFuture(toLocalDateTimeInput(start));
      });
    }
    return (
      activeDraft.cadence === 'once' &&
      activeDraft.scheduleTiming === 'scheduled' &&
      !scheduledDateTimeIsFuture(activeDraft.scheduledStartAt)
    );
  }, [activeDraft, editItems, mode, schedule]);

  if (!open) return null;

  const isQueueContext =
    mode === 'append' || (mode === 'edit' && editItems.length > 1);
  const repeatDaily = activeDraft.cadence === 'daily';

  const modeCards: Array<{
    id: ScheduleGoal;
    title: string;
    detail: string;
    icon: typeof Play;
    disabled?: boolean;
  }> = [
    {
      id: 'single',
      title: '单次',
      detail: isQueueContext ? '跑完 1 局切换下一项' : '跑完 1 局停止',
      icon: Play,
    },
    {
      id: 'continuous',
      title: '持续',
      detail: '循环运行，手动停止',
      icon: RefreshCw,
    },
    {
      id: 'count',
      title: '完成 X 次',
      detail: isQueueContext ? '达次后切换下一项' : '达次后停止',
      icon: ListChecks,
    },
    {
      id: 'jewel_drops',
      title: '获得 X 次',
      detail: `累计掉钻次数（${jewelQuotaLabel}）`,
      icon: Gem,
    },
    {
      id: 'rental_exhausted',
      title: '直到借马用完',
      detail: rentalDisabled
        ? '未借用好友种马'
        : rentalQuotaHint
          ? `用完即停（${rentalQuotaHint}）`
          : '用完后停止或切换下一项',
      icon: Users,
      disabled: rentalDisabled,
    },
    {
      id: 'jewel_full',
      title: '直到刷满钻石',
      detail: `当日 20 次掉钻（${jewelQuotaLabel}）`,
      icon: Sparkles,
    },
  ];

  const handleConfirm = async () => {
    if (busy || hasInvalidScheduledTime) return;
    if (mode === 'edit') {
      if (!editItems.length || !onSaveScheduleItems) return;
      await onSaveScheduleItems(editItems);
      return;
    }
    if (!onConfirmSingle) return;
    const target =
      activeDraft.goal === 'count'
        ? Math.max(1, countTarget)
        : activeDraft.goal === 'jewel_drops'
          ? Math.max(1, Math.min(20, jewelTarget))
          : 1;
    await onConfirmSingle({
      ...activeDraft,
      target,
    });
  };

  const titleText =
    mode === 'edit'
      ? '任务设置'
      : mode === 'append'
        ? '添加配置到队列'
        : '选择运行方式';

  const subtitleText =
    mode === 'edit'
      ? selectedEditItem?.career_setting_name || settingName || ''
      : settingName || '';

  const confirmLabel = busy
    ? mode === 'edit'
      ? '正在保存…'
      : mode === 'append'
        ? '正在加入…'
        : '正在启动…'
    : mode === 'edit'
      ? '保存设置'
      : mode === 'append'
        ? '加入队列'
        : !repeatDaily && activeDraft.scheduleTiming === 'scheduled'
          ? '预约启动'
          : '开始运行';

  return (
    <div className="successionPickerTheme successionPickerOverlay z-[60]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
        className="successionPickerDialog max-h-[90vh] w-full max-w-2xl overflow-y-auto"
      >
        <div className="plannerDialogHeaderBlock">
          <h3 className="text-lg font-bold text-slate-900">{titleText}</h3>
          {subtitleText ? (
            <p className="uma-prose mt-1 truncate text-data text-slate-500">
              {subtitleText}
            </p>
          ) : null}
        </div>

        <div className="p-4">
          {mode === 'edit' && editItems.length > 1 ? (
            <div className="mb-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2">
              <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                <span className="text-xs font-semibold text-slate-600">
                  队列配置（{selectedEditIndex + 1}/{editItems.length}）
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveSelectedItem(-1)}
                    disabled={selectedEditIndex <= 0}
                    title="上移"
                    aria-label="上移当前配置"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-35"
                  >
                    <ArrowUp size={13} />
                    上移
                  </button>
                  <button
                    type="button"
                    onClick={() => moveSelectedItem(1)}
                    disabled={selectedEditIndex >= editItems.length - 1}
                    title="下移"
                    aria-label="下移当前配置"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-35"
                  >
                    <ArrowDown size={13} />
                    下移
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {editItems.map((item, index) => {
                  const selected = item.id === selectedEditItem?.id;
                  const itemCadence = effectiveItemCadence(item, schedule);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectEditItem(item)}
                      className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        selected
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-800 shadow-sm'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <span className="tabular-nums text-slate-400">
                        {index + 1}.
                      </span>
                      <span className="max-w-[10rem] truncate">
                        {item.career_setting_name || '未命名详设'}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                          itemCadence === 'daily'
                            ? 'bg-violet-100 text-violet-700'
                            : 'bg-sky-100 text-sky-700'
                        }`}
                      >
                        {itemCadence === 'daily' ? '每日' : '单次'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            {modeCards.map((option) => {
              const IconComponent = option.icon;
              const selected = activeDraft.goal === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => {
                    updateActiveDraft((prev) => ({
                      ...prev,
                      goal: option.id,
                      target:
                        option.id === 'count'
                          ? Math.max(1, countTarget)
                          : option.id === 'jewel_drops'
                            ? Math.max(1, Math.min(20, jewelTarget))
                            : 1,
                    }));
                  }}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    selected
                      ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-100'
                      : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-indigo-50/30'
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 flex-none items-center justify-center rounded-lg shadow-sm ${
                      selected
                        ? 'bg-white text-indigo-600'
                        : 'bg-slate-50 text-slate-600'
                    }`}
                  >
                    <IconComponent size={18} />
                  </span>
                  <span className="min-w-0">
                    <strong className="block text-sm font-semibold text-slate-800">
                      {option.title}
                    </strong>
                    <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                      {option.detail}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <section className="mt-4 rounded-xl bg-slate-50/80 p-2.5">
            <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg bg-white/90 p-1 shadow-sm ring-1 ring-slate-200/70">
              {(
                [
                  { id: 'now', label: '立即启动', icon: Play },
                  { id: 'scheduled', label: '定时启动', icon: CalendarClock },
                  { id: 'daily', label: '每日重复', icon: CalendarCheck },
                ] as const
              ).map((timingOption) => {
                const TimingIcon = timingOption.icon;
                const selected =
                  timingOption.id === 'daily'
                    ? repeatDaily
                    : !repeatDaily &&
                      activeDraft.scheduleTiming === timingOption.id;
                return (
                  <button
                    key={timingOption.id}
                    type="button"
                    onClick={() => {
                      updateActiveDraft((prev) => {
                        if (timingOption.id === 'daily') {
                          if (prev.goal === 'jewel_drops') {
                            setJewelTarget(20);
                          }
                          return {
                            ...prev,
                            cadence: 'daily',
                            scheduleStartTime: prev.scheduleStartTime || '05:00',
                            scheduleEndTime: prev.scheduleEndTime || '05:00',
                            target:
                              prev.goal === 'jewel_drops' ? 20 : prev.target,
                          };
                        }
                        return {
                          ...prev,
                          cadence: 'once',
                          scheduleTiming: timingOption.id,
                          scheduledStartAt:
                            timingOption.id === 'scheduled'
                              ? prev.scheduledStartAt ||
                                defaultScheduledDateTime()
                              : '',
                        };
                      });
                    }}
                    className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition ${
                      selected
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                    }`}
                  >
                    <TimingIcon size={14} />
                    <span className="text-xs">{timingOption.label}</span>
                  </button>
                );
              })}
            </div>

            {!repeatDaily && activeDraft.scheduleTiming === 'scheduled' ? (
              <label className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-white/90 px-2.5 py-2 text-xs text-slate-600 shadow-sm ring-1 ring-slate-200/70">
                <span className="font-medium">启动日期和时间</span>
                <input
                  type="datetime-local"
                  value={activeDraft.scheduledStartAt}
                  onChange={(event) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      scheduledStartAt: event.target.value,
                    }))
                  }
                  className="h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
                <span className="text-slate-400">北京时间</span>
              </label>
            ) : null}

            {repeatDaily ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <label className="flex h-10 items-center gap-2 rounded-lg bg-white/90 px-2.5 shadow-sm ring-1 ring-slate-200/70">
                  <span className="whitespace-nowrap text-slate-500">
                    每日启动
                  </span>
                  <input
                    type="time"
                    value={activeDraft.scheduleStartTime}
                    onChange={(event) =>
                      updateActiveDraft((prev) => ({
                        ...prev,
                        scheduleStartTime: event.target.value,
                      }))
                    }
                    className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <label className="flex h-10 items-center gap-2 rounded-lg bg-white/90 px-2.5 shadow-sm ring-1 ring-slate-200/70">
                  <span className="whitespace-nowrap text-slate-500">
                    每日结束
                  </span>
                  <input
                    type="time"
                    value={activeDraft.scheduleEndTime}
                    onChange={(event) =>
                      updateActiveDraft((prev) => ({
                        ...prev,
                        scheduleEndTime: event.target.value,
                      }))
                    }
                    className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <p className="text-slate-400">
                  北京时间 · 同设为 05:00 即全天
                </p>
              </div>
            ) : isQueueContext ? (
              <p className="mt-2 px-1 text-xs text-slate-500">
                单次项完成后自动移出队列
              </p>
            ) : null}
          </section>

          {activeDraft.goal === 'count' ? (
            <RunTargetInput
              compact
              embedded
              className="mt-3 w-full"
              prefix={repeatDaily ? '每天完成' : '完成'}
              value={countTarget}
              max={100}
              suffix="次育成"
              onValueChange={(nextValue) => {
                setCountTarget(nextValue);
                updateActiveDraft((prev) => ({ ...prev, target: nextValue }));
              }}
            />
          ) : null}

          {activeDraft.goal === 'jewel_drops' ? (
            <RunTargetInput
              compact
              embedded
              className="mt-3 w-full"
              prefix={repeatDaily ? '每日达到' : '获得'}
              value={jewelTarget}
              max={20}
              suffix="次宝石掉落"
              hint={
                repeatDaily ? '当日已获掉钻计入目标' : jewelQuotaLabel
              }
              onValueChange={(nextValue) => {
                setJewelTarget(nextValue);
                updateActiveDraft((prev) => ({ ...prev, target: nextValue }));
              }}
            />
          ) : null}

          {mode === 'edit' &&
          selectedEditItem &&
          formatScheduleItemWindowSummary(selectedEditItem, schedule) !==
            '单次' ? (
            <p className="mt-3 px-1 text-xs text-slate-400">
              当前时段：
              {formatScheduleItemWindowSummary(selectedEditItem, schedule)}
            </p>
          ) : null}
        </div>

        <div className="successionPickerFooter flex items-center justify-between gap-2">
          <div>
            {mode === 'edit' && editItems.length > 1 ? (
              <button
                type="button"
                onClick={removeSelectedItem}
                disabled={busy}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 size={14} />
                移出队列
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <span className="text-xs">取消</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void handleConfirm();
              }}
              disabled={busy || hasInvalidScheduledTime}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play size={14} />
              <span className="text-xs">{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
