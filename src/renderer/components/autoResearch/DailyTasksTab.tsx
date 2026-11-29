import { memo, useLayoutEffect, useRef, useState } from 'react';
import {
  CalendarCheck,
  ChevronsUpDown,
  CheckCircle2,
  Play,
  RefreshCw,
  Save,
  ShoppingBag,
  Swords,
  Trophy,
  Upload,
} from 'lucide-react';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import DailyHorsePicker, {
  aptitudeLabel,
  distanceAptitude,
  groundAptitude,
} from './DailyHorsePicker';
import { horseIconPath } from './SelectionCards';
import Toggle from './Toggle';
import { formatAccountError, panelClass } from './shared';
import {
  DailyTaskResult,
  DailyTasksConfig,
  DailyTasksOptions,
  DailyTasksResponse,
} from './types';
import AutoResearchNotice from './AutoResearchNotice';

type Props = {
  overview: DailyTasksResponse | null;
  loading: boolean;
  loadError: string;
  busy: string;
  locked: boolean;
  onRetry: () => void;
  onSave: (config: DailyTasksConfig) => Promise<void>;
  onUpload: (config: DailyTasksConfig) => Promise<void>;
  onRun: (config: DailyTasksConfig) => Promise<void>;
};

const emptyConfig = (): DailyTasksConfig => ({
  schema_version: 3,
  run_with_career: false,
  daily_race: {
    enabled: false,
    daily_race_id: 0,
    trained_chara_id: 0,
    running_style: 0,
  },
  daily_legend_race: {
    enabled: false,
    daily_legend_race_id: 0,
    trained_chara_id: 0,
    running_style: 0,
  },
  team_stadium: { enabled: false, opponent_strength: 3 },
  limited_shop: { enabled: false, buy_all: true },
  race_mission: { enabled: false },
});

const editableConfigKey = (config: DailyTasksConfig) =>
  JSON.stringify({
    schema_version: config.schema_version,
    run_with_career: config.run_with_career,
    daily_race: config.daily_race,
    daily_legend_race: config.daily_legend_race,
    story_roulette: Boolean(config.story_roulette?.enabled),
    event_legend_race: Boolean(config.event_legend_race?.enabled),
    team_stadium: config.team_stadium,
    limited_shop: config.limited_shop,
    race_mission: { enabled: Boolean(config.race_mission?.enabled) },
  });


const fieldClass =
  'dailyTaskField min-w-0 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-data text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100 disabled:text-slate-400';

const taskNames: Record<string, string> = {
  story_roulette: '轮盘德比',
  event_legend_race: '活动传奇赛事',
  daily_race: '每日竞赛',
  daily_legend_race: '每日传奇赛事',
  team_stadium: '竞技场',
  limited_shop: '限时商店',
  race_mission: '自动完成比赛任务',
};

type DailyHorse = DailyTasksOptions['trained_charas'][number];
type DailyRace =
  | DailyTasksOptions['daily_races'][number]
  | DailyTasksOptions['daily_legend_races'][number];

function HorseSelectButton({
  horse,
  selectedId,
  race,
  disabled,
  onClick,
}: {
  horse?: DailyHorse;
  selectedId: number;
  race?: DailyRace;
  disabled: boolean;
  onClick: () => void;
}) {
  const iconPath = horse
    ? horseIconPath(horse.card_id, horse.rarity, horse.race_cloth_id)
    : undefined;
  const compactHorseName = horse
    ? horse.name.replace(/^\[[^\]]+\]\s*/, '').trim() || horse.name
    : undefined;
  let label = '请先选择赛事';
  if (race) label = selectedId ? '所选马娘已不存在，请重新选择' : '自动选马（按适应性和评分）';
  if (compactHorseName) label = compactHorseName;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={horse?.name}
      className={`${fieldClass} flex min-h-[42px] items-center gap-2 text-left disabled:cursor-not-allowed`}
    >
      {horse && iconPath ? (
        <span className="h-8 w-8 shrink-0">
          <AssetIcon
            path={iconPath}
            alt={horse.name}
            className="h-full w-full object-contain"
          />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {horse && race ? (
          <span className="block text-caption text-slate-500">
            评分 {horse.rank_score} · 距离{' '}
            {aptitudeLabel(distanceAptitude(horse, race))}
            {' · '}
            {race.ground_name} {aptitudeLabel(groundAptitude(horse, race))}
          </span>
        ) : null}
      </span>
      <ChevronsUpDown className="shrink-0 text-slate-400" size={16} />
    </button>
  );
}

const statusLabel: Record<string, string> = {
  disabled: '未启用',
  paused: '尚未本地执行',
  waiting: '本地配置已就绪',
  waiting_busy: '本地账号正忙',
  running: '执行中',
  completed: '已完成',
  completed_with_errors: '部分失败',
  skipped: '已跳过',
  error: '失败',
  interrupted: '已中断',
};

function AvailabilityNotice({
  available,
  canRunNow,
  reason,
  readyDetail,
}: {
  available?: boolean;
  canRunNow?: boolean;
  reason?: string;
  readyDetail?: string;
}) {
  if (available == null) return null;
  const ready = available && canRunNow;
  const message = ready ? readyDetail : reason;
  if (!message) return null;
  return (
    <AutoResearchNotice
      compact
      className={ready ? 'mt-3' : 'dailyTaskUnavailable mt-3'}
    >
      {message}
    </AutoResearchNotice>
  );
}

function ResultCard({
  name,
  result,
}: {
  name: string;
  result: DailyTaskResult;
}) {
  const bad = result.status === 'error';
  return (
    <div
      className={`rounded-lg border p-3 ${
        bad ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-data font-semibold text-slate-700">
          {taskNames[name] || name}
        </span>
        <span
          className={`text-caption font-medium ${bad ? 'text-red-600' : 'text-slate-500'}`}
        >
          {statusLabel[result.status] || result.status}
        </span>
      </div>
      <p className="mt-1 text-label leading-5 text-slate-500">
        {result.detail}
      </p>
    </div>
  );
}

function DailyTasksTab({
  overview,
  loading,
  loadError,
  busy,
  locked,
  onRetry,
  onSave,
  onUpload,
  onRun,
}: Props) {
  const [draft, setDraft] = useState<DailyTasksConfig>(() => overview?.daily_tasks ?? emptyConfig());
  const syncedConfigKey = useRef('');
  const [horsePicker, setHorsePicker] = useState<
    'daily_race' | 'daily_legend_race' | null
  >(null);

  useLayoutEffect(() => {
    if (!overview?.daily_tasks) {
      syncedConfigKey.current = '';
      return;
    }

    const nextConfigKey = editableConfigKey(overview.daily_tasks);
    const previousConfigKey = syncedConfigKey.current;
    if (previousConfigKey === nextConfigKey) return;

    syncedConfigKey.current = nextConfigKey;
    const source = overview.daily_tasks;
    setDraft((current) => {
      if (previousConfigKey && editableConfigKey(current) !== previousConfigKey)
        return current;
      return {
        ...source,
        race_mission: { enabled: Boolean(source.race_mission?.enabled) },
      };
    });
  }, [overview]);

  if (locked) {
    return (
      <section className="flex min-h-48 items-center justify-center p-10 text-center text-data text-slate-500">
        <div>
          <CalendarCheck className="mx-auto text-violet-300" size={30} />
          <p className="mt-3 font-medium text-slate-700">
            服务器托管进行中，本地日常暂不可用
          </p>
        </div>
      </section>
    );
  }

  let loadStatus = '读取中…';
  if (loading) loadStatus = '读取中…';
  if (loadError) loadStatus = '每日日常加载失败';

  if (!overview) {
    return (
      <section
        className={panelClass(
          'uma-task-card flex min-h-48 items-center justify-center p-8 text-center text-data text-slate-500 sm:p-10',
        )}
      >
        <div>
          {loading ? (
            <RefreshCw
              className="mx-auto animate-spin text-emerald-600"
              size={28}
            />
          ) : (
            <CalendarCheck className="mx-auto text-slate-300" size={28} />
          )}
          <p className="mt-3 font-medium text-slate-700">{loadStatus}</p>
          {loadError ? (
            <>
              <p className="mt-1 max-w-xl text-label leading-5 text-red-600">
                {formatAccountError(loadError)}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="uma-clay-button mt-4 inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-label font-semibold"
              >
                <RefreshCw size={14} />
                刷新
              </button>
            </>
          ) : null}
        </div>
      </section>
    );
  }

  const options = overview.options || {};
  const dailyRaces = options.daily_races || [];
  const legendRaces = options.daily_legend_races || [];
  const trainedCharas = options.trained_charas || [];
  const raceMissions = options.race_missions || [];
  const { availability } = options;
  const dailyRaceAvailability = availability?.daily_race;
  const legendRaceAvailability = availability?.daily_legend_race;
  const stadiumAvailability = availability?.team_stadium;
  const raceMissionAvailability = availability?.race_mission;
  let raceMissionNotice = '';
  if (raceMissions.length > 0) {
    raceMissionNotice = `当前待完成 ${raceMissions.length} 项：${Array.from(
      new Set(raceMissions.map((item) => item.race_name)),
    ).join('、')}`;
  } else if (raceMissionAvailability) {
    raceMissionNotice =
      raceMissionAvailability.reason || '当前无待完成的限定赛事任务';
  }
  const disabled =
    locked || ['daily-save', 'daily-upload', 'daily-run'].includes(busy);
  const taskResults = overview.daily_tasks.task_results || {};
  const selectedDailyRace = dailyRaces.find(
    (race) => race.id === draft.daily_race.daily_race_id,
  );
  const selectedLegendRace = legendRaces.find(
    (race) => race.id === draft.daily_legend_race.daily_legend_race_id,
  );
  const selectedDailyHorse = trainedCharas.find(
    (horse) => horse.trained_chara_id === draft.daily_race.trained_chara_id,
  );
  const selectedLegendHorse = trainedCharas.find(
    (horse) =>
      horse.trained_chara_id === draft.daily_legend_race.trained_chara_id,
  );
  let pickerRace: DailyRace | undefined;
  if (horsePicker === 'daily_race') pickerRace = selectedDailyRace;
  if (horsePicker === 'daily_legend_race') pickerRace = selectedLegendRace;
  const pickerSelectedId =
    horsePicker === 'daily_race'
      ? draft.daily_race.trained_chara_id
      : draft.daily_legend_race.trained_chara_id;
  const pickerRunningStyle =
    horsePicker === 'daily_race'
      ? draft.daily_race.running_style
      : draft.daily_legend_race.running_style;

  const setRace = (
    key: 'daily_race' | 'daily_legend_race',
    patch: Partial<DailyTasksConfig[typeof key]>,
  ) => {
    setDraft((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }));
  };

  return (
    <div className="autoResearchForm autoResearchDaily space-y-4">
      <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong className="text-data font-semibold text-slate-800">
            育成期间自动执行日常
          </strong>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={disabled || loading}
              onClick={onRetry}
              className="uma-clay-button dailyToolbarRefresh hidden min-h-9 items-center gap-1.5 px-3 text-label font-semibold disabled:opacity-50 sm:inline-flex"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              {loading ? '刷新中…' : '刷新'}
            </button>
            <Toggle
              checked={draft.run_with_career}
              label="养马同时完成日常"
              disabled={disabled}
              onChange={(runWithCareer) => {
                const next = { ...draft, run_with_career: runWithCareer };
                setDraft(next);
                onSave(next).catch(() => undefined);
              }}
            />
          </div>
        </div>
      </section>

      <div className="dailyTasksColumns">
        <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Swords className="shrink-0 text-slate-400" size={19} />
              <h3 className="text-section font-semibold text-slate-800">
                每日竞赛
              </h3>
            </div>
            <Toggle
              checked={draft.daily_race.enabled}
              label="启用每日竞赛"
              disabled={
                dailyRaceAvailability?.available === false &&
                !draft.daily_race.enabled
              }
              onChange={(enabled) => setRace('daily_race', { enabled })}
            />
          </div>
          <AvailabilityNotice
            available={dailyRaceAvailability?.available}
            canRunNow={dailyRaceAvailability?.can_run_now}
            reason={dailyRaceAvailability?.reason}
            readyDetail={`入场券 ${dailyRaceAvailability?.ticket_count || 0} 张`}
          />
          <div className="dailyTaskFields mt-4">
            <select
              className={fieldClass}
              value={draft.daily_race.daily_race_id}
              disabled={
                !draft.daily_race.enabled ||
                dailyRaceAvailability?.available === false
              }
              onChange={(event) =>
                setRace('daily_race', {
                  daily_race_id: Number(event.target.value),
                  trained_chara_id: 0,
                })
              }
            >
              <option value={0}>选择每日竞赛</option>
              {dailyRaces.map((race) => (
                <option key={race.id} value={race.id}>
                  {race.name} · 难度 {race.difficulty} · {race.ground_name}{' '}
                  {race.distance}m
                </option>
              ))}
            </select>
            <HorseSelectButton
              horse={selectedDailyHorse}
              selectedId={draft.daily_race.trained_chara_id}
              race={selectedDailyRace}
              disabled={
                !draft.daily_race.enabled ||
                !selectedDailyRace ||
                dailyRaceAvailability?.available === false
              }
              onClick={() => setHorsePicker('daily_race')}
            />
            <select
              className={fieldClass}
              value={draft.daily_race.running_style}
              disabled={
                !draft.daily_race.enabled ||
                dailyRaceAvailability?.available === false
              }
              onChange={(event) =>
                setRace('daily_race', {
                  running_style: Number(event.target.value),
                })
              }
            >
              <option value={0}>使用马娘默认跑法</option>
              <option value={1}>逃</option>
              <option value={2}>先行</option>
              <option value={3}>差</option>
              <option value={4}>追</option>
            </select>
          </div>
        </section>

        <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 className="shrink-0 text-slate-400" size={19} />
              <h3 className="text-section font-semibold text-slate-800">
                每日传奇赛事
              </h3>
            </div>
            <Toggle
              checked={draft.daily_legend_race.enabled}
              label="启用每日传奇赛事"
              disabled={
                legendRaceAvailability?.available === false &&
                !draft.daily_legend_race.enabled
              }
              onChange={(enabled) => setRace('daily_legend_race', { enabled })}
            />
          </div>
          <AvailabilityNotice
            available={legendRaceAvailability?.available}
            canRunNow={legendRaceAvailability?.can_run_now}
            reason={legendRaceAvailability?.reason}
            readyDetail={`入场券 ${legendRaceAvailability?.ticket_count || 0} 张`}
          />
          <div className="dailyTaskFields mt-4">
            <select
              className={fieldClass}
              value={draft.daily_legend_race.daily_legend_race_id}
              disabled={
                !draft.daily_legend_race.enabled ||
                legendRaceAvailability?.available === false
              }
              onChange={(event) =>
                setRace('daily_legend_race', {
                  daily_legend_race_id: Number(event.target.value),
                  trained_chara_id: 0,
                })
              }
            >
              <option value={0}>选择传奇赛事</option>
              {legendRaces.map((race) => (
                <option key={race.id} value={race.id}>
                  {race.name} · 碎片 {race.owned_piece_count} · 难度{' '}
                  {race.difficulty} · {race.ground_name} {race.distance}m
                </option>
              ))}
            </select>
            <HorseSelectButton
              horse={selectedLegendHorse}
              selectedId={draft.daily_legend_race.trained_chara_id}
              race={selectedLegendRace}
              disabled={
                !draft.daily_legend_race.enabled ||
                !selectedLegendRace ||
                legendRaceAvailability?.available === false
              }
              onClick={() => setHorsePicker('daily_legend_race')}
            />
            <select
              className={fieldClass}
              value={draft.daily_legend_race.running_style}
              disabled={
                !draft.daily_legend_race.enabled ||
                legendRaceAvailability?.available === false
              }
              onChange={(event) =>
                setRace('daily_legend_race', {
                  running_style: Number(event.target.value),
                })
              }
            >
              <option value={0}>使用马娘默认跑法</option>
              <option value={1}>逃</option>
              <option value={2}>先行</option>
              <option value={3}>差</option>
              <option value={4}>追</option>
            </select>
          </div>
        </section>
      </div>

      <div className="dailyTasksColumns">
        <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <Swords className="mt-1 shrink-0 text-slate-400" size={19} />
              <div>
                <h3 className="text-section font-semibold text-slate-800">
                  竞技场
                </h3>
                <p className="text-label text-slate-500">
                  自动消耗当前与每 2 小时恢复的 RP
                </p>
              </div>
            </div>
            <Toggle
              checked={draft.team_stadium.enabled}
              label="启用竞技场"
              disabled={
                stadiumAvailability?.available === false &&
                !draft.team_stadium.enabled
              }
              onChange={(enabled) =>
                setDraft((current) => ({
                  ...current,
                  team_stadium: { ...current.team_stadium, enabled },
                }))
              }
            />
          </div>
          <AvailabilityNotice
            available={stadiumAvailability?.available}
            canRunNow={stadiumAvailability?.can_run_now}
            reason={stadiumAvailability?.reason}
            readyDetail={`当前 RP：${stadiumAvailability?.current_rp || 0}`}
          />
        </section>

        <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <ShoppingBag className="mt-1 shrink-0 text-slate-400" size={19} />
              <div>
                <h3 className="text-section font-semibold text-slate-800">
                  限时商店
                </h3>
                <p className="text-label text-slate-500">
                  赛事与竞技场结束后检查，余额足够时一次性全买
                </p>
              </div>
            </div>
            <Toggle
              checked={draft.limited_shop.enabled}
              label="启用限时商店"
              onChange={(enabled) =>
                setDraft((current) => ({
                  ...current,
                  limited_shop: {
                    ...current.limited_shop,
                    enabled,
                    buy_all: true,
                  },
                }))
              }
            />
          </div>
        </section>
      </div>

      <div className="dailyTasksColumns">
        {(['story_roulette', 'event_legend_race'] as const).map((key) => (
          <section key={key} className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-section font-semibold text-slate-800">
                  {taskNames[key]}
                </h3>
                <p className="text-label text-slate-500">
                  {key === 'story_roulette'
                    ? '每日检查，使用轮盘币连续转至 8 行宾果'
                    : '每日检查，自动选马并使用现有活动入场券'}
                </p>
              </div>
              <Toggle
                label={`启用${taskNames[key]}`}
                checked={Boolean(draft[key]?.enabled)}
                disabled={disabled}
                onChange={(enabled) =>
                  setDraft((current) => ({ ...current, [key]: { enabled } }))
                }
              />
            </div>
          </section>
        ))}
      </div>
      <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <Trophy className="mt-1 shrink-0 text-slate-400" size={19} />
            <div>
              <h3 className="text-section font-semibold text-slate-800">
                自动完成比赛任务
              </h3>
              <p className="text-label text-slate-500">
                挂钻／刷粉丝育成时自动安排限定任务和追加碎片奖励的指定赛事（种马配置不触发）。若胜率低于
                80% 或与生涯目标冲突，自动临时切换不冲突马娘与自有种马完成
              </p>
            </div>
          </div>
          <Toggle
            checked={Boolean(draft.race_mission?.enabled)}
            label="启用自动完成比赛任务"
            disabled={disabled}
            onChange={(enabled) =>
              setDraft((current) => ({
                ...current,
                race_mission: { enabled },
              }))
            }
          />
        </div>
        {raceMissionNotice ? (
          <AutoResearchNotice compact className="mt-3">
            {raceMissionNotice}
          </AutoResearchNotice>
        ) : null}
      </section>

      <section className={panelClass('dailyTaskPanel p-4 sm:p-5')}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          {busy === 'daily-run' || overview.daily_tasks.last_finished_at ? (
          <div>
            <h3 className="text-section font-semibold text-slate-800">
              本地单次执行结果
            </h3>
            <p className="uma-prose mt-1 text-data text-slate-500">
              {statusLabel[overview.daily_tasks.status || ''] ||
                overview.daily_tasks.status ||
                '尚未执行'}
              {overview.daily_tasks.last_finished_at
                ? ` · 上次完成 ${overview.daily_tasks.last_finished_at}`
                : ''}
            </p>
            {overview.daily_tasks.last_error ? (
              <p className="uma-prose mt-1 text-data text-red-600">
                {formatAccountError(overview.daily_tasks.last_error)}
              </p>
            ) : null}
          </div>
          ) : null}
          <div className="dailyTaskActions ml-auto">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSave(draft)}
              className="uma-clay-button inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-data font-semibold disabled:opacity-50"
            >
              <Save size={15} />
              {busy === 'daily-save' ? '保存中…' : '保存本地配置'}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onUpload(draft)}
              className="uma-clay-button inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-data font-semibold disabled:opacity-50"
            >
              <Upload size={15} />
              {busy === 'daily-upload' ? '上传中…' : '上传配置到服务器'}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRun(draft)}
              className="uma-clay-button-primary dailyTaskPrimaryAction inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-data font-semibold disabled:opacity-50"
            >
              <Play size={15} />
              {busy === 'daily-run' ? '执行中…' : '单次完成日常'}
            </button>
          </div>
        </div>
        {Object.keys(taskResults).length ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {Object.entries(taskResults).map(([name, result]) => (
              <ResultCard key={name} name={name} result={result} />
            ))}
          </div>
        ) : null}
      </section>
      {horsePicker && pickerRace ? (
        <DailyHorsePicker
          title={
            horsePicker === 'daily_race'
              ? '选择每日竞赛马娘'
              : '选择每日传奇赛事马娘'
          }
          race={pickerRace}
          horses={trainedCharas}
          selectedId={pickerSelectedId}
          runningStyle={pickerRunningStyle}
          onClose={() => setHorsePicker(null)}
          onSelect={(horse) => {
            setRace(horsePicker, {
              trained_chara_id: horse?.trained_chara_id ?? 0,
            });
            setHorsePicker(null);
          }}
        />
      ) : null}
    </div>
  );
}

export default memo(DailyTasksTab);
