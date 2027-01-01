import { UAF_SPORT_NAMES, uafColor, uafTarget } from '../../../constant/uaf';
import { UMDB } from 'renderer/utils/umdb';
import {
  AutomationObservation,
  CareerSetting,
  CloudCareerConfig,
  LoginProgress,
  OfflineFactorSelection,
  OfflineSkillSettings,
  Preset,
  RaceOption,
  RunMode,
  ScheduleGoal,
  ScheduleIntent,
  ScheduleItem,
  SessionAccount,
  SkillLearningSetting,
  SkillSelectionEntry,
  TargetAttributeStage,
} from './types';

export const DEFAULT_SERVER = 'http://127.0.0.1:18765';
export const DEFAULT_PRESET_NAME = 'URA 默认';
export const UAF_SCENARIO_ID = 7;
export const LOCAL_PRESETS_KEY = 'autoResearch.presets';
export const CAREER_SETTINGS_KEY = 'autoResearch.careerSettings';

export function cloudCareerSetting(
  config: CloudCareerConfig,
  accountUid = config.uid,
): CareerSetting | undefined {
  const setting = config.payload?.setting;
  if (!setting || !config.config_id || !(config.name || setting.name)) {
    return undefined;
  }
  const offline =
    setting.mode === 'offline' ||
    (setting.mode === undefined &&
      (Number(setting.offline_scenario_id || 0) > 0 ||
        setting.offline_design?.source === 'custom' ||
        Number(setting.offline_race_deck_num || 0) > 0));
  return {
    ...setting,
    id: config.config_id,
    name: config.name || setting.name,
    account_uid: accountUid,
    mode: offline ? 'offline' : 'online',
    updated_at: config.updated_at || setting.updated_at,
  };
}

export function normalizeOnlineScenarioId(value: unknown): number {
  if (Number(value) === UAF_SCENARIO_ID) return UAF_SCENARIO_ID;
  return Number(value) === 5 ? 5 : 1;
}

export function onlineScenarioLabel(value: unknown): string {
  if (Number(value) === UAF_SCENARIO_ID) return 'UAF';
  return normalizeOnlineScenarioId(value) === 5 ? '荣耀女神杯' : 'URA';
}

export function isOnlineUaf(
  setting?: { mode?: unknown; scenario_id?: unknown },
  preset?: { scenario_id?: unknown },
): boolean {
  return (
    setting?.mode !== 'offline' &&
    [setting?.scenario_id, preset?.scenario_id].some((id) => Number(id) === UAF_SCENARIO_ID)
  );
}

export function canSelectCareerSetting(
  setting: CareerSetting,
  preset: Preset | undefined,
  uafEnabled: boolean,
): boolean {
  if (setting.mode === 'offline') return true;
  return (
    uafEnabled &&
    Number(setting.scenario_id ?? preset?.scenario_id) === UAF_SCENARIO_ID &&
    Number(preset?.scenario_id) === UAF_SCENARIO_ID
  );
}

export function hasRestrictedCareer(
  schedule: ScheduleIntent | null | undefined,
  uafEnabled: boolean,
) {
  return (
    !uafEnabled &&
    Boolean(schedule?.items?.some((item) =>
      item.career_mode === 'online' &&
      isOnlineUaf({ scenario_id: item.request?.scenario_id }, item.preset),
    ))
  );
}

export const LAST_ACCOUNT_KEY = 'autoResearch.lastLoggedInAccount';

export function getSharedStorageItem(key: string) {
  const getUiSetting = window.electron?.autoResearch?.getUiSetting;
  if (!getUiSetting) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    const value = getUiSetting(key);
    if (value === null) {
      localStorage.removeItem(key);
    } else if (value !== localStorage.getItem(key)) {
      localStorage.setItem(key, value);
    }
    return value;
  } catch (error) {
    console.error('Failed to read shared auto research setting:', error);
    return null;
  }
}

export function setSharedStorageItem(key: string, value: string) {
  localStorage.setItem(key, value);
  const setUiSetting = window.electron?.autoResearch?.setUiSetting;
  if (!setUiSetting) return;
  try {
    if (!setUiSetting(key, value)) {
      console.error('Failed to save shared auto research setting');
    }
  } catch (error) {
    console.error('Failed to save shared auto research setting:', error);
  }
}

export const STAT_LABELS = ['速度', '耐力', '力量', '毅力', '智力'];
export const SKILL_PURCHASE_YEAR_OPTIONS = [
  { offset: 0, label: '初级年' },
  { offset: 24, label: '经典年' },
  { offset: 48, label: '高级年' },
];
export const MONTH_OPTIONS = Array.from(
  { length: 12 },
  (_, index) => index + 1,
);
export const DEFAULT_EXPECT_ATTRIBUTE = [1200, 800, 1000, 600, 1000];

export function normalizeBlueFactorMinimums(selection?: Partial<OfflineFactorSelection>) {
  const stored = selection?.blue_factor_minimums;
  const minimums: OfflineFactorSelection['blue_factor_minimums'] = {};
  if (!stored) return minimums;
  const keys = ['speed', 'stamina', 'power', 'guts', 'wit'] as const;
  // Older editors filled every untouched attribute with one star.
  const prefilled = !selection.blue_factor_minimums_version &&
    keys.every((key) => stored[key] != null);
  for (const key of keys) {
    const value = stored[key];
    if (value == null || !Number.isFinite(Number(value))) continue;
    const stars = Math.max(0, Math.min(3, Math.round(Number(value))));
    if (prefilled && stars === 1) continue;
    if (!selection.evaluation_mode && stars === 0) continue;
    minimums[key] = stars;
  }
  return minimums;
}

export function createDefaultOfflineFactorSelection(): OfflineFactorSelection {
  return {
    transfer_mode: 'keep',
    enabled: true,
    evaluation_mode: 'parent',
    use_skill_priority: true,
    blue_factor_minimums_version: 2,
    blue_factor_minimums: {},
    targets: [],
    lineage: {
      mode: 'none',
      selection_id: '',
      tree: {
        parent: {
          chara_id: 0,
          red_factor_group_id: 0,
          red_factor_stars: 0,
          route_id: 'none',
        },
        ancestor_1: {
          chara_id: 0,
          red_factor_group_id: 0,
          red_factor_stars: 0,
          route_id: 'none',
        },
        ancestor_2: {
          chara_id: 0,
          red_factor_group_id: 0,
          red_factor_stars: 0,
          route_id: 'none',
        },
      },
      chara_ids: [],
      ancestor_chara_ids: [],
      min_parent_factor_stars: 0,
      min_ancestor_factor_stars: 0,
    },
  };
}

export function createDefaultOfflineSkillSettings(): OfflineSkillSettings {
  return {
    enabled: true,
    learn_skill_list: [],
    learn_skill_group_labels: [],
    learn_skill_settings: {},
    learn_skill_only_user_provided: false,
    skip_double_circle_unless_high_hint: false,
    maximize_skill_score_at_end: true,
  };
}

export function normalizeOfflinePrioritySkillIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  return value
    .map((item) => Math.trunc(Number(item) || 0))
    .filter((skillId) => {
      if (skillId <= 0 || seen.has(skillId)) return false;
      seen.add(skillId);
      return true;
    });
}

export function buildOfflinePrioritySkillArray(skillIds: readonly number[]) {
  return normalizeOfflinePrioritySkillIds(skillIds).map((skillId, index) => ({
    priority: index + 1,
    skill_id: skillId,
  }));
}

export function createDefaultPreset(name = DEFAULT_PRESET_NAME): Preset {
  return {
    name,
    scenario_id: 1,
    running_style: 0,
    learn_skill_list: [],
    learn_skill_group_labels: [],
    learn_skill_settings: {},
    learn_skill_blacklist: [],
    learn_skill_only_user_provided: true,
    skip_double_circle_unless_high_hint: false,
    maximize_skill_score_at_end: false,
    skill_purchase_turns: [],
    fixed_event_choices: {},
    extra_race_list: [],
    expect_attribute: [...DEFAULT_EXPECT_ATTRIBUTE],
    target_attribute_stages: [],
  };
}

export class AutoResearchRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'AutoResearchRequestError';
    this.status = status;
  }
}

export function formatAccountError(message: unknown) {
  return String((message as Error)?.message || message || '');
}

export const CREDENTIAL_REFRESH_GUIDANCE =
  '账号凭证已失效。请重新登录游戏，获取新的 secret key/access_key，在 UmaShow 中更新或重新添加该账号，然后恢复任务。';

export function isCredentialExpiredError(message: unknown) {
  const detail = formatAccountError(message).toLowerCase();
  return (
    detail.includes('user_no_login') ||
    /(?:错误(?:码|代码)|oauth|\bcode)[^\d-]*-101\b/i.test(detail) ||
    ((detail.includes('access_key') || detail.includes('secret key')) &&
      detail.includes('失效'))
  );
}

export function needsRelogin(error: unknown) {
  if (error instanceof AutoResearchRequestError && error.status === 401) {
    return true;
  }
  const detail = String((error as Error)?.message || error || '').toLowerCase();
  if (
    /^\s*(?:102|201|217|218|1503)\s*$/.test(detail) ||
    /(?:错误(?:码|代码)|api\s*error|result[_ ]?code|response[_ ]?code|\bcode)[^\d]*(?:102|201|217|218|1503)\b/i.test(
      detail,
    )
  ) {
    return true;
  }
  if (detail.includes('刷新当前账号')) {
    return false;
  }
  return [
    '登录会话',
    '登录失效',
    '重新登录',
    'session',
    'sid',
    '401',
    '403',
    '网络请求失败',
  ].some((marker) => detail.includes(marker));
}

export function accountProgressPercent(progress: LoginProgress) {
  if (progress.action === 'login') {
    const stages: Record<string, number> = {
      queued: 5,
      validate: 10,
      oauth: 20,
      prepare: 30,
      delay: 45,
      request: 55,
      options: 72,
      career: 86,
      dashboard: 95,
      complete: 100,
    };
    return stages[progress.stage] ?? 35;
  }
  if (progress.stage === 'complete') return 100;
  if (progress.stage === 'dashboard') return 95;
  if (progress.stage.startsWith('career')) return 86;
  if (
    progress.stage.startsWith('options') ||
    progress.endpoint.includes('pre_single_mode')
  ) {
    return progress.stage === 'options_done' ? 78 : 62;
  }
  if (
    progress.stage.startsWith('account') ||
    progress.endpoint.includes('load/index') ||
    progress.endpoint === 'load_index'
  ) {
    return progress.stage === 'account_done' ? 45 : 25;
  }
  return 10;
}

export function parentViewerIdFromSelection(value?: string) {
  const [source, viewerId] = String(value || '').split(':');
  return source === 'rental' ? Number(viewerId || 0) : 0;
}

export function careerSettingMatchesCurrent(
  setting: CareerSetting,
  career: NonNullable<SessionAccount['career']>,
) {
  return (
    setting.mode !== 'offline' &&
    Number(setting.card_id) === Number(career.card_id) &&
    Number(setting.scenario_id) === Number(career.scenario_id)
  );
}

export function normalizeServer(value: string) {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SERVER;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

export function panelClass(extra = '') {
  return `uma-clay-panel ${extra}`;
}

export function statusBadgeClass(
  tone: 'slate' | 'emerald' | 'amber' | 'sky' | 'violet',
) {
  const toneClass = {
    slate: 'bg-slate-100 text-slate-600',
    emerald: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
    sky: 'bg-sky-100 text-sky-700',
    violet: 'bg-violet-100 text-violet-700',
  }[tone];
  return `inline-flex flex-none items-center rounded-full px-2.5 py-1 text-xs font-bold tracking-wide ${toneClass}`;
}

export function careerSettingModeBadgeClass(offline: boolean) {
  return statusBadgeClass(offline ? 'sky' : 'violet');
}

export function scrollToSection(target: string) {
  const element = document.getElementById(target);
  if (!element) return;
  if (element instanceof HTMLDetailsElement) element.open = true;
  element.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function numberArray(
  value: number[] | undefined,
  fallback: number[],
): number[] {
  return fallback.map((defaultValue, index) => {
    const candidate = Number(value?.[index]);
    return Number.isFinite(candidate) ? candidate : defaultValue;
  });
}

export function normalizeTargetAttributeStages(
  value: TargetAttributeStage[] | undefined,
): TargetAttributeStage[] {
  const stagesByTurn = new Map<number, TargetAttributeStage>();
  (Array.isArray(value) ? value : []).forEach((rawStage) => {
    const turn = Math.trunc(Number(rawStage?.turn));
    if (!Number.isFinite(turn) || turn < 1 || turn > 76) return;
    if (!Array.isArray(rawStage?.target_attributes)) return;
    stagesByTurn.set(turn, {
      turn,
      target_attributes: numberArray(
        rawStage.target_attributes,
        [0, 0, 0, 0, 0],
      ).map((attribute) => Math.max(0, Math.trunc(attribute))),
    });
  });
  return [...stagesByTurn.values()].sort(
    (left, right) => left.turn - right.turn,
  );
}

export function normalizeTurnList(value: string | number[] | undefined) {
  const rows = Array.isArray(value)
    ? value
    : String(value || '').split(/[,，\s]+/);
  return Array.from(
    new Set(
      rows
        .map(Number)
        .filter((turn) => Number.isInteger(turn) && turn >= 1 && turn <= 76),
    ),
  ).sort((left, right) => left - right);
}

export function normalizeFixedEventChoices(
  value: Record<string, unknown> | undefined,
) {
  const result: Record<string, number> = {};
  Object.entries(value || {}).forEach(([rawStoryId, rawChoiceNumber]) => {
    const storyId = Math.trunc(Number(rawStoryId));
    const choiceNumber = Math.trunc(Number(rawChoiceNumber));
    if (storyId > 0 && choiceNumber > 0) {
      result[String(storyId)] = choiceNumber;
    }
  });
  return result;
}

export function normalizeSkillLearningSettings(
  value: Record<string, Partial<SkillLearningSetting>> | undefined,
) {
  const result: Record<string, SkillLearningSetting> = {};
  Object.entries(value || {}).forEach(([rawName, rawSetting]) => {
    const name = String(rawName || '').trim();
    if (!name || !rawSetting || typeof rawSetting !== 'object') return;
    result[name] = {
      min_hint_level: Math.max(
        0,
        Math.min(5, Math.trunc(Number(rawSetting.min_hint_level) || 0)),
      ),
      learn_when_affordable: Boolean(rawSetting.learn_when_affordable),
      purchase_turns: normalizeTurnList(rawSetting.purchase_turns),
    };
  });
  return result;
}

let skillSelectionSequence = 0;

export function createSkillSelectionId() {
  skillSelectionSequence += 1;
  return `skill-selection-${Date.now()}-${skillSelectionSequence}`;
}

export function normalizeSkillSelections(
  rows: string[][] | undefined,
  labels: string[] | undefined,
) {
  const selected = new Set<string>();
  const result: SkillSelectionEntry[] = [];
  (rows || []).forEach((row, index) => {
    const names = Array.from(
      new Set(
        row
          .map((name) => String(name || '').trim())
          .filter((name) => name && !selected.has(name)),
      ),
    );
    names.forEach((name) => selected.add(name));
    if (!names.length) return;
    result.push({
      id: createSkillSelectionId(),
      label:
        names.length > 1
          ? String(labels?.[index] || '').trim() ||
            `技能组 ${result.length + 1}`
          : '',
      skill_names: names,
    });
  });
  return result;
}

export function skillPurchaseTurn(
  yearOffset: number,
  month: number,
  half: 1 | 2,
) {
  return yearOffset + (month - 1) * 2 + half;
}

export function skillPurchaseTurnLabel(turn: number) {
  const year = SKILL_PURCHASE_YEAR_OPTIONS.find(
    (option) => turn > option.offset && turn <= option.offset + 24,
  );
  if (!year) return `URA 决赛阶段 · 第 ${turn} 回合`;
  const yearTurn = turn - year.offset;
  const month = Math.ceil(yearTurn / 2);
  const half = yearTurn % 2 === 1 ? '上半' : '下半';
  return `${year.label} ${month}月${half}`;
}

export function turnDateLabel(value: number | string | undefined) {
  const turn = Number(value);
  if (!Number.isInteger(turn) || turn <= 0) return '-';
  // The debut period in single_mode_turn has two turns per half-month.
  if (turn <= 12) return skillPurchaseTurnLabel(6 + Math.ceil(turn / 2));
  return skillPurchaseTurnLabel(turn);
}

export const RACE_GRADE_ORDER: Record<string, number> = {
  G1: 1,
  G2: 2,
  G3: 3,
  OP: 4,
  'PRE-OP': 5,
};

export function compareRaces(left: RaceOption, right: RaceOption) {
  return (
    Number(left.turn || 0) - Number(right.turn || 0) ||
    (RACE_GRADE_ORDER[left.type] || 99) -
      (RACE_GRADE_ORDER[right.type] || 99) ||
    left.name.localeCompare(right.name, 'zh-CN') ||
    left.id - right.id
  );
}

export function normalizeRaceSelection(raceIds: number[], races: RaceOption[]) {
  const raceById = new Map(races.map((race) => [race.id, race]));
  const seenIds = new Set<number>();
  const seenTurns = new Set<number>();

  return raceIds.map(Number).filter((raceId) => {
    if (!Number.isFinite(raceId) || seenIds.has(raceId)) return false;
    seenIds.add(raceId);
    const race = raceById.get(raceId);
    if (!race) return true;
    if (seenTurns.has(race.turn)) return false;
    seenTurns.add(race.turn);
    return true;
  });
}

const uafActivity: Record<string, string> = {
  load: '正在读取育成进度',
  start: '正在开始 UAF 育成',
  check_event: '正在处理育成事件',
  exec_command: '正在执行本回合行动',
  use_item: '正在进行 UAF 咨询',
  competition: '正在参加 UAF 大会',
  competition_live: '正在观看 UAF 决赛演出',
  change_running_style: '正在调整跑法',
  change_short_cut: '正在调整跳过设置',
  get_choice_reward: '正在查看事件选项收益',
  finish_claw_crane: '正在结算抓娃娃游戏',
  gain_skills: '正在学习技能',
  race_entry: '正在报名比赛',
  race_analyze: '正在查看比赛分析',
  race_start: '正在参加比赛',
  race_end: '正在结算比赛',
  race_out: '正在返回育成',
  multi_race_reserve: '正在预约比赛',
  continue: '正在重新挑战比赛',
  factor_order_load: '正在读取因子',
  factor_select: '正在选择因子',
  factor_lottery: '正在抽选因子',
  factor_reload: '正在更新因子',
  factor_relottery_end: '正在确认因子',
  finish: '正在结算本次育成',
};

export function describeRunnerAction(value?: string) {
  const action = String(value || '').trim();
  const sport = action.match(/^single_mode_sport\/([a-z_]+)$/);
  if (sport && Object.hasOwn(uafActivity, sport[1])) {
    return uafActivity[sport[1]];
  }
  if (!action) return '等待开始';
  if (action === 'started') return '正在准备养马';
  if (action === 'command') return '正在选择训练、休息或外出';
  if (action === 'uaf-onnx') return '正在计算 UAF 行动';
  if (action.startsWith('sport_')) return describeLogAction(action);
  if (action === 'event') return '正在处理育成事件';
  if (action === 'race') return '正在参加比赛';
  if (action === 'race_progress') return '正在完成比赛流程';
  if (action === 'finish') return '正在完成本次养马';
  if (action === 'idle') return '正在等待游戏进入下一状态';
  if (action === 'settings_updated') return '详设已更新';
  if (action.startsWith('skills:')) {
    return `刚刚学习了：${action.slice('skills:'.length)}`;
  }
  if (action.startsWith('skills ')) {
    return `刚刚学习了 ${action.slice('skills '.length)} 个技能`;
  }
  if (action.startsWith('blocked state')) return '游戏状态异常，正在尝试恢复';
  if (action.startsWith('items')) return '正在整理和使用道具';
  return action;
}

export const DAILY_JEWEL_DROP_LIMIT = 20;

export function runModeLabel(mode?: RunMode) {
  const labels: Record<RunMode, string> = {
    single: '单次运行',
    continuous: '持续运行',
    count: '运行指定次数',
    jewel_drops: '宝石掉落目标',
    rental_exhausted: '直到借马用完',
    jewel_full: '直到刷满钻石',
    queue: '详设队列',
  };
  return labels[mode || 'single'];
}

export function isScheduledDateTimeValue(value?: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(value || '').trim());
}

export function effectiveItemCadence(
  item?: Pick<ScheduleItem, 'cadence'>,
  schedule?: Pick<ScheduleIntent, 'cadence'> | null,
): 'once' | 'daily' {
  if (item?.cadence === 'daily' || item?.cadence === 'once') {
    return item.cadence;
  }
  return schedule?.cadence === 'daily' ? 'daily' : 'once';
}

export function effectiveItemStartTime(
  item?: Pick<ScheduleItem, 'cadence' | 'start_time'>,
  schedule?: Pick<ScheduleIntent, 'cadence' | 'start_time'> | null,
): string {
  if (item?.start_time) return item.start_time;
  const itemCadence = effectiveItemCadence(item, schedule);
  if (schedule && itemCadence === schedule.cadence && schedule.start_time) {
    return schedule.start_time;
  }
  return '05:00';
}

export function effectiveItemEndTime(
  item?: Pick<ScheduleItem, 'cadence' | 'end_time'>,
  schedule?: Pick<ScheduleIntent, 'cadence' | 'end_time'> | null,
): string {
  if (item?.end_time) return item.end_time;
  const itemCadence = effectiveItemCadence(item, schedule);
  if (schedule && itemCadence === schedule.cadence && schedule.end_time) {
    return schedule.end_time;
  }
  return '05:00';
}

export function careerSettingUsesRental(setting?: CareerSetting | null) {
  if (!setting) return false;
  return (
    parentViewerIdFromSelection(setting.parent_key_1) > 0 ||
    parentViewerIdFromSelection(setting.parent_key_2) > 0
  );
}

export function scheduleItemUsesRental(item?: ScheduleItem | null) {
  if (!item?.request) return false;
  if (
    Number(item.request.parent_1_viewer_id || 0) > 0 ||
    Number(item.request.parent_2_viewer_id || 0) > 0
  ) {
    return true;
  }
  const config = item.request.career_config as CareerSetting | undefined;
  return careerSettingUsesRental(config);
}

export function formatScheduledDateTimeLabel(value?: string) {
  if (!isScheduledDateTimeValue(value)) return '';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value || '');
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatEndsAtLabel(value?: string) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatScheduleItemGoalProgress(
  item: Pick<ScheduleItem, 'goal' | 'target'>,
  progress?: AutomationObservation['item_progress'][number],
  cadence: 'once' | 'daily' = 'once',
  rental?: SessionAccount['rental_succession'],
) {
  const daily = cadence === 'daily';
  switch (item.goal) {
    case 'single':
      return '单次';
    case 'continuous':
      return '持续';
    case 'count':
      return `${daily ? '今日' : '累计'} ${progress?.completed_runs || 0}/${item.target} 次`;
    case 'jewel_drops':
      return `${progress?.jewel_drops || 0}/${item.target} 钻`;
    case 'jewel_full':
      return `刷满 ${progress?.jewel_drops || 0}/${DAILY_JEWEL_DROP_LIMIT} 钻`;
    case 'rental_exhausted':
      if (progress?.rental_exhausted) return '借马已用完';
      if (rental?.known) {
        return `借马剩 ${rental.remaining}/${rental.max}`;
      }
      return '直到借马用完';
    default:
      return runModeLabel(item.goal as ScheduleGoal);
  }
}

export function formatScheduleItemWindowSummary(
  item: Pick<ScheduleItem, 'cadence' | 'start_time' | 'end_time'>,
  schedule?: Pick<ScheduleIntent, 'cadence' | 'start_time' | 'end_time'> | null,
) {
  const cadence = effectiveItemCadence(item, schedule);
  const startTime = effectiveItemStartTime(item, schedule);
  const endTime = effectiveItemEndTime(item, schedule);
  if (cadence === 'daily') {
    return `每日 ${formatDailyJewelScheduleWindow(startTime, endTime)}`;
  }
  if (isScheduledDateTimeValue(startTime)) {
    return `定时 ${formatScheduledDateTimeLabel(startTime)}`;
  }
  return '单次';
}

export function formatDailyJewelScheduleWindow(start?: string, end?: string) {
  const normalizedStart = String(start || '05:00');
  const normalizedEnd = String(end || '05:00');
  if (normalizedStart === normalizedEnd) {
    const [hour, minute] = normalizedEnd.split(':').map(Number);
    const endMinutes = (hour * 60 + minute + 24 * 60 - 1) % (24 * 60);
    const inclusiveEnd = `${String(Math.floor(endMinutes / 60)).padStart(
      2,
      '0',
    )}:${String(endMinutes % 60).padStart(2, '0')}`;
    return `${normalizedStart}–次日${inclusiveEnd}`;
  }
  return normalizedStart > normalizedEnd
    ? `${normalizedStart}–次日${normalizedEnd}`
    : `${normalizedStart}–${normalizedEnd}`;
}

export function careerReportStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    finished: '已完成',
    stopped: '已停止',
    error: '异常结束',
    running: '运行中',
  };
  return labels[String(status || '')] || '状态未知';
}

export function formatReportTime(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function describeLogAction(value: string) {
  const labels: Record<string, string> = {
    started: '开始养马',
    command: '选择行动',
    event: '育成事件',
    event_choice: '事件选择',
    race_entry: '报名比赛',
    race_end: '比赛结束',
    race_out: '离开比赛',
    race_rank: '比赛结果',
    race_rank_retry: '再次比赛',
    g123_eight_length_win: '比赛大差',
    比赛大差: '比赛大差',
    race_clock: '使用闹钟',
    race_clock_failed: '闹钟使用失败',
    race_reject: '无法报名比赛',
    race_skip: '跳过比赛流程',
    race_end_skip: '比赛已经结束',
    race_end_reconciled: '比赛状态已恢复',
    race_out_reconciled: '比赛状态已恢复',
    venus_spirit_use: '发动女神知识',
    venus_race_progress: '女神杯比赛',
    sport_use_item: 'UAF 咨询',
    sport_plan: '赛程推演',
    sport_competition: 'UAF 大会',
    sport_competition_live: 'UAF 决赛演出',
    daily_jewel_limit: '达到本周期上限',
    finish_reconciled: '结束状态已恢复',
    skills: '学习技能',
    skill_purchase_time: '按计划学习技能',
    items_buy: '购买道具',
    items_use: '使用道具',
    update_setting: '更新设置',
    settings_updated: '详设已更新',
    recover: '恢复养马状态',
    finish: '完成养马',
    stop: '停止养马',
    error: '需要处理',
    session_recovery: '恢复登录',
    session_recovered: '登录已恢复',
    relogin: '重新登录',
    relogin_ok: '登录成功',
  };
  return labels[value] || value;
}

export function describeLogDetail(value: string) {
  const detail = String(value || '');
  const sport = detail.match(/^UAF command 1:(\d+)$/);
  if (sport) {
    const id = Number(sport[1]);
    if (UAF_SPORT_NAMES[id]) {
      const attribute = ['', '速度', '耐力', '力量', '毅力', '智力'][uafTarget(id)];
      const color = ['', '蓝', '红', '黄'][uafColor(id)];
      return `${attribute}训练 · ${color}色 · ${UAF_SPORT_NAMES[id]}`;
    }
  }
  if (detail === 'UAF recreation 390') return '与支援伙伴外出';
  if (detail === 'UAF recreation 304') return '夏季合宿外出';
  if (detail === 'UAF medic 801') return '前往保健室';
  if (/^UAF (training|rest|recreation) /.test(detail)) {
    return describeLogDetail(detail.slice(4));
  }
  const largeMarginMatch = detail.match(
    /race_id (\d+), margin_lengths ([\d.]+)/,
  );
  if (largeMarginMatch) {
    return `大差获胜 · ${largeMarginMatch[2]} 马身`;
  }
  const trainingMatch = detail.match(
    /^training (Speed|Stamina|Power|Guts|Wit)/,
  );
  if (trainingMatch) {
    const labels: Record<string, string> = {
      Speed: '速度训练',
      Stamina: '耐力训练',
      Power: '力量训练',
      Guts: '毅力训练',
      Wit: '智力训练',
    };
    return labels[trainingMatch[1]];
  }
  if (detail.startsWith('rest ')) return '休息恢复体力';
  if (detail.startsWith('recreation ')) return '外出调整状态';
  if (/^rank \d+/.test(detail)) {
    const rank = detail.match(/^rank (\d+)/)?.[1];
    const margin = detail.match(/margin_lengths ([\d.]+)/)?.[1];
    if (rank === '1' && margin) {
      return `第一名 ${margin} 马身`;
    }
    return rank ? `第 ${rank} 名` : '比赛结果已确认';
  }
  const eventChoiceMatch = detail.match(/^(\d+) -> (\d+)$/);
  if (eventChoiceMatch) {
    const storyId = Number(eventChoiceMatch[1]);
    const story = UMDB.stories.find((item: any) => item.id === storyId);
    const eventName = story?.name || `事件 ${storyId}`;
    return `${eventName} · 选择第 ${eventChoiceMatch[2]} 项`;
  }
  const singleEventMatch = detail.match(/^event (\d+)$/);
  if (singleEventMatch) {
    const storyId = Number(singleEventMatch[1]);
    const story = UMDB.stories.find((item: any) => item.id === storyId);
    return story?.name || `事件 ${storyId}`;
  }
  if (detail === 'short 1') return '正在快速完成比赛';
  if (detail === 'resume') return '继续处理尚未结束的比赛';
  if (/^\d+$/.test(detail)) return `${detail} 个`;
  if (detail === 'event') return '选择育成事件选项';
  if (detail === 'finished' || detail === 'ready to finish') {
    return '本次养马已到结束阶段';
  }
  if (detail.startsWith('preset ')) return '已加载养马预设';
  return detail || '-';
}

// Older servers emitted a redundant planning row before every free entry.
export function isRedundantRacePlan(action: string, detail: string) {
  return action === 'sport_plan' && detail.startsWith('当前无补赛缺口');
}

export const HIDDEN_RUNNER_LOG_ACTIONS = new Set([
  'command_exec',
  'race',
  'race_start',
  'race_end',
  'race_end_skip',
  'race_end_reconciled',
]);
