/* eslint-disable promise/always-return, promise/catch-or-return, jsx-a11y/label-has-associated-control, no-nested-ternary, no-await-in-loop */
import {
  DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { motionScrollBehavior } from 'renderer/utils/motion';
import {
  OfflineDesign,
  normalizeOfflineDesign,
  createOfflineDesign,
  defaultLocalScenario,
  offlineRaceRequest,
  offlineScheduleError,
} from 'renderer/utils/offlineCareerDesign';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Gem,
  History,
  LayoutGrid,
  ListChecks,
  LogIn,
  LogOut,
  MessageSquare,
  PencilLine,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import HistoryTab from 'renderer/components/autoResearch/HistoryTab';
import {
  HistoryPage,
  TrackingPage,
} from 'renderer/components/autoResearch/useHistoryPages';
import ProgressTab from 'renderer/components/autoResearch/ProgressTab';
import PresetsTab from 'renderer/components/autoResearch/PresetsTab';
import CareerTab from 'renderer/components/autoResearch/CareerTab';
import ErrorToast from 'renderer/components/autoResearch/ErrorToast';
import useFormDraft from 'renderer/components/autoResearch/useFormDraft';
import useJewelDropQuota from 'renderer/components/autoResearch/useJewelDropQuota';
import UnsavedChangesDialog from 'renderer/components/autoResearch/UnsavedChangesDialog';
import DailyTasksTab from 'renderer/components/autoResearch/DailyTasksTab';
import ToolsHub, {
  type ToolMiniAppId,
} from 'renderer/components/autoResearch/ToolsHub';
import BreedingLibraryApp from 'renderer/components/autoResearch/BreedingLibraryApp';
import SuccessionPlannerPage from 'renderer/ui/SuccessionPlanner';
import AutomationControlCard from 'renderer/components/autoResearch/AutomationControlCard';
import AutoResearchNotice from 'renderer/components/autoResearch/AutoResearchNotice';
import EditableNumberInput from 'renderer/components/autoResearch/EditableNumberInput';
import RunTargetInput from 'renderer/components/autoResearch/RunTargetInput';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import {
  ANDROID_BACK_PRIORITY,
  useAndroidBack,
} from 'renderer/utils/androidBack';
import AppMenuPortal from 'renderer/components/AppMenuPortal';
import SkillSelector, {
  AutoResearchSkill,
} from 'renderer/components/autoResearch/SkillSelector';
import {
  characterIconPath,
  horseIconPath,
  RentalParentBadge,
  supportIconPath,
  umaSkinIconPath,
} from 'renderer/components/autoResearch/SelectionCards';
import {
  AutoResearchRequestError,
  CAREER_SETTINGS_KEY,
  cloudCareerSetting,
  careerSettingModeBadgeClass,
  careerSettingMatchesCurrent,
  compareRaces,
  createDefaultOfflineFactorSelection,
  createDefaultPreset,
  createSkillSelectionId,
  DEFAULT_EXPECT_ATTRIBUTE,
  DEFAULT_PRESET_NAME,
  DEFAULT_SERVER,
  fileToBase64,
  formatAccountError,
  getSharedStorageItem,
  LAST_ACCOUNT_KEY,
  LOCAL_PRESETS_KEY,
  MONTH_OPTIONS,
  needsRelogin,
  normalizeBlueFactorMinimums,
  normalizeFixedEventChoices,
  normalizeOnlineScenarioId,
  normalizeRaceSelection,
  normalizeServer,
  normalizeSkillLearningSettings,
  normalizeSkillSelections,
  normalizeTargetAttributeStages,
  normalizeTurnList,
  numberArray,
  panelClass,
  parentViewerIdFromSelection,
  scrollToSection,
  setSharedStorageItem,
  skillPurchaseTurn,
  skillPurchaseTurnLabel,
  SKILL_PURCHASE_YEAR_OPTIONS,
} from 'renderer/components/autoResearch/shared';
import {
  Account,
  AccountAutomation,
  AccountOptionsResponse,
  AutoResearchTab,
  CapturedCredential,
  CloudCareerConfig,
  CloudConfigurationResponse,
  CareerSessionRecord,
  CareerRunQueueItem,
  CareerSetting,
  DailyTasksConfig,
  DailyTasksResponse,
  HostedControlResponse,
  LoginProgress,
  OfflineSingleModeSetup,
  OfflineFactorSelection,
  PendingRun,
  Preset,
  RunMode,
  ScheduleGoal,
  ScheduleIntent,
  ScheduleItem,
  ScheduleTiming,
  SessionAccount,
  SessionResponse,
  SkillLearningSetting,
  SkillSelectionEntry,
  SupportInfo,
  TargetAttributeStage,
} from 'renderer/components/autoResearch/types';

import { loadUMDB, UMDB } from 'renderer/utils/umdb';
import { obtainableSkillGroups } from 'renderer/components/autoResearch/obtainableSkills';
import {
  localCatalog,
  localAutoResearchSkills,
  localAutoResearchSkillById,
  localAutoResearchSkillByName,
} from 'renderer/components/autoResearch/catalog';
import {
  isInheritedSkillTarget,
  offlineFactorsFromSetting,
  offlineSkillRequest,
} from 'renderer/components/autoResearch/offlineCareerSkills';
import SmsLoginPanel from 'autouma/SmsLoginPanel';
import { copyText } from 'autouma/clipboard';

const autoResearchTabs = [
  { id: 'daily' as const, label: '工具', icon: LayoutGrid },
  { id: 'career' as const, label: '育成', icon: ListChecks },
  { id: 'history' as const, label: '记录', icon: History },
];

const isScheduledDateTime = (value?: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(value || ''));

const toDateTimeLocalValue = (value?: string) =>
  isScheduledDateTime(value) ? String(value).slice(0, 16) : '';

const defaultScheduledDateTime = () => {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

const scheduledDateTimeIsFuture = (value: string) => {
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp > Date.now();
};

const oneOffStartTime = (timing: ScheduleTiming, scheduledDateTime: string) =>
  timing === 'scheduled' ? `${scheduledDateTime}:00+08:00` : '05:00';

function skillNameFromPresetToken(value: unknown) {
  const token = String(value || '').trim();
  if (!token) return '';
  const skillId = Number(token);
  if (Number.isInteger(skillId) && skillId > 0) {
    return localAutoResearchSkillById.get(skillId)?.name || token;
  }
  return token;
}

function skillPresetTokenFromName(name: string) {
  return String(localAutoResearchSkillByName.get(name)?.id || name);
}

function stableSkillPresetToken(value: unknown) {
  const token = String(value || '').trim();
  if (!token) return '';
  const skillId = Number(token);
  if (Number.isInteger(skillId) && skillId > 0) return String(skillId);
  return skillPresetTokenFromName(token);
}

function migratePresetSkillIdentifiers(preset: Preset): Preset {
  const migrated = {
    ...preset,
    learn_skill_list: (preset.learn_skill_list || []).map((row) =>
      row.map(stableSkillPresetToken).filter(Boolean),
    ),
    learn_skill_settings: Object.fromEntries(
      Object.entries(preset.learn_skill_settings || {}).map(
        ([token, setting]) => [stableSkillPresetToken(token), setting],
      ),
    ),
  };
  delete (migrated as Preset & { learn_skill_threshold?: number })
    .learn_skill_threshold;
  return migrated;
}

function presetSkillRowsForEditor(rows: string[][] | undefined) {
  return (rows || []).map((row) => row.map(skillNameFromPresetToken));
}

function presetSkillSettingsForEditor(
  value: Record<string, Partial<SkillLearningSetting>> | undefined,
) {
  return Object.fromEntries(
    Object.entries(normalizeSkillLearningSettings(value)).map(
      ([token, setting]) => [skillNameFromPresetToken(token), setting],
    ),
  );
}

const emptyAccountOptions = (): AccountOptionsResponse['options'] => ({
  umas: [],
  supports: [],
  decks: [],
  parents: [],
  friends: [],
  friend_exclude_ids: [],
  offline_scenarios: [],
});

const LOCAL_DAILY_TASKS_KEY = 'autoResearch.dailyTasks.v1';
// iOS Files can grey out SQLite databases with unregistered file types.
const accountDatabaseAccept = Capacitor.getPlatform() === 'ios'
  ? undefined
  : '.db,.mdb,application/x-sqlite3';

// A local game session belongs to an account, not a tab.  Daily work and the
// career-detail editor deliberately share this state and the same main-process
// game client.
type LocalAccountSessionState = 'unknown' | 'checking' | 'ready' | 'missing';

type LocalOfflineSetupResponse = {
  success?: unknown;
  offline_setup?: unknown;
};

const isMissingLocalGameSession = (error: unknown) => {
  const message = String((error as Error)?.message || '');
  return (
    message.includes('请先登录') ||
    message.includes('本地游戏会话') ||
    needsRelogin(error)
  );
};

const hasUsableLocalGameSession = (value: unknown) => {
  if (!value || typeof value !== 'object') return false;
  const session = value as { sid?: unknown; viewer_id?: unknown };
  return Boolean(
    String(session.sid || '').trim() &&
      String(session.viewer_id || '').trim() !== '0',
  );
};

function isOfflineSingleModeSetup(
  value: unknown,
): value is OfflineSingleModeSetup {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const setup = value as Record<string, unknown>;
  return (
    Number.isFinite(Number(setup.scenario_id)) &&
    Number(setup.scenario_id) > 0 &&
    typeof setup.scenario_name === 'string' &&
    Array.isArray(setup.scenarios) &&
    Array.isArray(setup.required_race_array) &&
    Array.isArray(setup.race_decks)
  );
}

const defaultDailyTasksConfig = (): DailyTasksConfig => ({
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
  trophy_collection: { enabled: false },
});

const editableDailyTasksConfig = (
  config: DailyTasksConfig,
): DailyTasksConfig => ({
  schema_version: 3,
  run_with_career: Boolean(config.run_with_career),
  daily_race: { ...config.daily_race, trained_chara_id: 0, running_style: 0 },
  daily_legend_race: { ...config.daily_legend_race, trained_chara_id: 0, running_style: 0 },
  ...(config.story_roulette && {
    story_roulette: { enabled: Boolean(config.story_roulette.enabled) },
  }),
  ...(config.event_legend_race && {
    event_legend_race: { enabled: Boolean(config.event_legend_race.enabled) },
  }),
  team_stadium: { ...config.team_stadium },
  limited_shop: { ...config.limited_shop },
  race_mission: { enabled: Boolean(config.race_mission?.enabled) },
  ...(config.trophy_collection && {
    trophy_collection: { enabled: Boolean(config.trophy_collection.enabled) },
  }),
});

const readLocalDailyTasks = (
  uid: string,
  fallback: DailyTasksConfig,
): DailyTasksConfig => {
  try {
    const stored = JSON.parse(
      getSharedStorageItem(LOCAL_DAILY_TASKS_KEY) || '{}',
    ) as Record<string, DailyTasksConfig>;
    return editableDailyTasksConfig(stored[uid] || fallback);
  } catch {
    return editableDailyTasksConfig(fallback);
  }
};

const writeLocalDailyTasks = (
  uid: string,
  config: DailyTasksConfig,
  cloud?: { server: string; force?: boolean },
) => {
  type CachedConfig = DailyTasksConfig & { lastCloudSnapshot?: string };
  let stored: Record<string, CachedConfig> = {};
  try {
    stored = JSON.parse(
      getSharedStorageItem(LOCAL_DAILY_TASKS_KEY) || '{}',
    ) as Record<string, CachedConfig>;
  } catch {
    stored = {};
  }
  const saved = editableDailyTasksConfig(config);
  const lastCloudSnapshot = cloud
    ? JSON.stringify([cloud.server, saved])
    : stored[uid]?.lastCloudSnapshot;
  if (
    cloud &&
    !cloud.force &&
    stored[uid]?.lastCloudSnapshot === lastCloudSnapshot
  ) {
    return editableDailyTasksConfig(stored[uid]);
  }
  setSharedStorageItem(
    LOCAL_DAILY_TASKS_KEY,
    JSON.stringify({ ...stored, [uid]: { ...saved, lastCloudSnapshot } }),
  );
  return saved;
};

const readCareerDailyTasks = (uid: string): DailyTasksConfig | undefined => {
  try {
    const stored = JSON.parse(
      getSharedStorageItem(LOCAL_DAILY_TASKS_KEY) || '{}',
    ) as Record<string, DailyTasksConfig>;
    const config = stored[uid];
    return config?.run_with_career || config?.race_mission?.enabled || config?.trophy_collection?.enabled
      ? editableDailyTasksConfig(config)
      : undefined;
  } catch {
    return undefined;
  }
};

const emptyAutomation = (): AccountAutomation => ({
  schedule: null,
  observation: {
    phase: 'idle',
    reason: '',
    last_error: '',
    current_item_id: '',
    current_index: -1,
    completed_runs: 0,
    jewel_drops: 0,
    item_progress: [],
    wake_at: '',
    daily_completed_runs: 0,
    daily_jewel_drops: 0,
    runner: { running: false },
  },
});

const automationHasSchedule = (automation?: AccountAutomation) =>
  Boolean(automation?.schedule);

const runtimeRunner = (
  runtime?: Partial<Pick<Account['runtime'], 'automation'>>,
) => runtime?.automation?.observation.runner;

const runtimeSessionOwner = (
  runtime?: Partial<
    Pick<Account['runtime'], 'session_owner' | 'logged_in' | 'automation'>
  >,
) => {
  if (automationHasSchedule(runtime?.automation)) return 'server' as const;
  if (runtime?.session_owner === 'local') return 'local' as const;
  return 'none' as const;
};

const normalizeOfflineFactorSelection = (
  value?: Partial<OfflineFactorSelection>,
): OfflineFactorSelection => {
  const defaults = createDefaultOfflineFactorSelection();
  const aptitudeFactorGroupIds = new Set([
    11, 12, 21, 22, 23, 24, 31, 32, 33, 34,
  ]);
  const lineageRouteIds = new Set([
    'mile-middle-dirt',
    'short-mile-middle-dirt',
    'none',
  ]);
  const normalizeTreeSlot = (
    slot: keyof OfflineFactorSelection['lineage']['tree'],
    legacyCharaId = 0,
  ) => {
    const stored = value?.lineage?.tree?.[slot];
    const factorGroupId = Number(stored?.red_factor_group_id || 0);
    const routeId = String(stored?.route_id || 'none');
    return {
      ...defaults.lineage.tree[slot],
      ...(stored || {}),
      chara_id: Number(stored?.chara_id || legacyCharaId || 0),
      red_factor_group_id: aptitudeFactorGroupIds.has(factorGroupId)
        ? factorGroupId
        : 0,
      red_factor_stars: Math.max(
        0,
        Math.min(3, Math.round(Number(stored?.red_factor_stars || 0))),
      ),
      route_id: lineageRouteIds.has(routeId) ? routeId : 'none',
      min_factor_stars: Math.max(
        0,
        Number(
          stored?.min_factor_stars ??
            (slot === 'parent' ? value?.lineage?.min_parent_factor_stars : 0) ??
            0,
        ),
      ),
    };
  };
  return {
    ...defaults,
    ...(value || {}),
    transfer_mode: value?.transfer_mode === 'direct' ? 'direct' : 'keep',
    evaluation_mode:
      value?.evaluation_mode === 'ancestor' ? 'ancestor' : 'parent',
    use_skill_priority: true,
    blue_factor_minimums_version: 2,
    blue_factor_minimums: normalizeBlueFactorMinimums(value),
    targets: Array.isArray(value?.targets)
      ? value.targets.flatMap((target) => {
          const factorGroupId = Number(target?.factor_group_id || 0);
          if (!factorGroupId || isInheritedSkillTarget(target)) return [];
          const weight = Number(target?.weight ?? 1);
          return [
            {
              ...target,
              factor_group_id: factorGroupId,
              weight: Number.isFinite(weight) ? Math.max(0, weight) : 1,
            },
          ];
        })
      : [],
    lineage: {
      ...defaults.lineage,
      ...(value?.lineage || {}),
      tree: {
        parent: normalizeTreeSlot(
          'parent',
          value?.lineage?.chara_ids?.length === 1
            ? Number(value.lineage.chara_ids[0])
            : 0,
        ),
        ancestor_1: normalizeTreeSlot(
          'ancestor_1',
          Number(value?.lineage?.ancestor_chara_ids?.[0] || 0),
        ),
        ancestor_2: normalizeTreeSlot(
          'ancestor_2',
          Number(value?.lineage?.ancestor_chara_ids?.[1] || 0),
        ),
      },
      chara_ids: [],
      ancestor_chara_ids: [],
      min_parent_factor_stars: 0,
      min_ancestor_factor_stars: 0,
    },
  };
};

const factorSelectionFromSetting = (
  setting: Pick<CareerSetting, 'factor_selection' | 'offline_factor_selection'>,
) =>
  normalizeOfflineFactorSelection(
    setting.factor_selection || setting.offline_factor_selection,
  );

function SuccessToast({
  message,
  onClose,
}: {
  message: string;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(onClose, 5000);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="autoResearchToast fixed right-4 top-4 z-[1600] flex w-[min(420px,calc(100vw-2rem))] items-start gap-3 rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-white px-4 py-3 text-sm text-slate-700 shadow-2xl"
    >
      <CheckCircle2 className="mt-0.5 flex-none text-emerald-500" size={18} />
      <p className="min-w-0 flex-1 break-words leading-5">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭成功提示"
        className="flex-none rounded px-1 text-lg leading-5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        ×
      </button>
    </div>
  );
}

const accountDialogButtonClass =
  'autoResearchAccountDialogButton inline-flex min-h-7 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const accountDialogSecondaryButtonClass = `${accountDialogButtonClass} uma-clay-button`;
const accountDialogPrimaryButtonClass = `${accountDialogButtonClass} uma-clay-button-primary`;
const accountDialogDangerButtonClass = `${accountDialogButtonClass} !border-red-600 !bg-red-600 !text-white hover:!border-red-700 hover:!bg-red-700`;
const accountManualInputClass =
  'autoResearchAccountManualInput min-w-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption outline-none transition-colors focus:border-indigo-400 focus:ring-1 focus:ring-indigo-100';

function AccountManagementActions({
  accountName,
  onCopy,
  onRename,
  onDelete,
  deleteDisabledReason = '',
  busy = false,
  className = '',
}: {
  accountName: string;
  onCopy: () => void;
  onRename: () => void;
  onDelete: () => void;
  deleteDisabledReason?: string;
  busy?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1 ${className}`.trim()}>
      <button
        type="button"
        onClick={onCopy}
        disabled={busy}
        aria-label={`复制${accountName}的完整 access_key`}
        title="复制完整 access_key"
        className="autoResearchAccountMiniButton inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-medium text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Copy size={10} />
        复制 key
      </button>
      <button
        type="button"
        onClick={onRename}
        disabled={busy}
        aria-label={`修改${accountName}的别名`}
        title="修改账号别名"
        className="autoResearchAccountMiniButton inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <PencilLine size={10} />
        别名
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={busy || Boolean(deleteDisabledReason)}
        aria-label={`删除${accountName}`}
        title={deleteDisabledReason || '删除账号'}
        className="autoResearchAccountMiniButton inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Trash2 size={10} />
        删除
      </button>
    </div>
  );
}

export default function AutoResearch() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<AutoResearchTab>('career');
  const [activeToolApp, setActiveToolApp] = useState<ToolMiniAppId | null>(
    null,
  );
  const [serverAddress, setServerAddress] = useState(
    () => localStorage.getItem('autoResearch.server') || DEFAULT_SERVER,
  );
  const [server, setServer] = useState('');
  // `serverAddress` is only an editable value (and has a default).  Keep a
  // separate revision for a successful health check so a reconnect to the
  // same address still re-evaluates a pending login.
  const [serverConnectionRevision, setServerConnectionRevision] = useState(0);
  const [loginSettingsOpen, setLoginSettingsOpen] = useState(false);
  const [pendingLocalLogin, setPendingLocalLogin] = useState(false);
  const [pendingLocalLoginReady, setPendingLocalLoginReady] = useState(false);
  const [umaDatabase, setUmaDatabase] = useState(UMDB.data);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [captured, setCaptured] = useState<CapturedCredential[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [presets, setPresets] = useState<Preset[]>(() => [
    createDefaultPreset(),
  ]);
  const { races } = localCatalog;
  const skills = localAutoResearchSkills;
  const [busy, setBusy] = useState('');
  const [stoppingAccountId, setStoppingAccountId] = useState('');
  const [error, setError] = useState('');
  const dismissError = useCallback(() => setError(''), []);
  const [successMessage, setSuccessMessage] = useState('');
  const dismissSuccess = useCallback(() => setSuccessMessage(''), []);
  const [historyRefreshRevision, setHistoryRefreshRevision] = useState(0);
  const [localTrainingHistoryIds, setLocalTrainingHistoryIds] = useState<
    Set<string>
  >(new Set());
  const [manualUid, setManualUid] = useState('');
  const [manualAccessKey, setManualAccessKey] = useState('');
  const [smsLoginOpen, setSmsLoginOpen] = useState(false);
  const [editingAccountAliasId, setEditingAccountAliasId] = useState('');
  const [accountAliasDraft, setAccountAliasDraft] = useState('');
  const [deletingAccountId, setDeletingAccountId] = useState('');
  const [dragging, setDragging] = useState(false);
  const [loginProgress, setLoginProgress] = useState<LoginProgress | null>(
    null,
  );
  const [localLoginConfirmationAccountId, setLocalLoginConfirmationAccountId] =
    useState('');
  const [disconnectingAccountId, setDisconnectingAccountId] = useState('');
  const [
    checkingExistingRuntimeAccountId,
    setCheckingExistingRuntimeAccountId,
  ] = useState('');
  const [missingExistingRuntimeAccountId, setMissingExistingRuntimeAccountId] =
    useState('');
  const accountsRef = useRef(accounts);
  const sessionTokens = useRef(new Map<string, string>());
  const startupHostedRestore = useRef({
    accountId: localStorage.getItem(LAST_ACCOUNT_KEY) || '',
    server: localStorage.getItem('autoResearch.server') || '',
    attempted: false,
  });
  const existingRuntimeAttachAttempts = useRef(new Set<string>());
  const existingRuntimeAttachRequests = useRef(
    new Map<string, Promise<HostedControlResponse>>(),
  );
  const idleHostedContextReleaseRequests = useRef(
    new Map<string, Promise<boolean>>(),
  );
  const activeLoginOperation = useRef('');
  const activeConnectionAccountIdRef = useRef('');
  const disconnectingAccountIdRef = useRef('');
  const serverTaskHandoffAccountIdRef = useRef('');
  const pendingLocalLoginRef = useRef(false);
  const pendingLocalLoginAccountIdRef = useRef('');
  const localLoginConfirmationRef = useRef<{
    accountId: string;
    promise: Promise<boolean>;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const localLoginConfirmButtonRef = useRef<HTMLButtonElement>(null);
  const accountAliasInputRef = useRef<HTMLInputElement>(null);
  const deleteAccountConfirmButtonRef = useRef<HTMLButtonElement>(null);
  accountsRef.current = accounts;
  const selectedAccountIdRef = useRef(selectedAccountId);
  selectedAccountIdRef.current = selectedAccountId;
  const overviewRequestVersions = useRef(new Map<string, number>());
  const overviewResponseOrders = useRef(new Map<string, number>());
  const accountOptionsCache = useRef(
    new Map<string, AccountOptionsResponse['options']>(),
  );
  const accountOptionsRequests = useRef(new Map<string, Promise<void>>());
  const [cardId, setCardId] = useState(0);
  const [deckId, setDeckId] = useState(0);
  const [supportCardIds, setSupportCardIds] = useState<number[]>([]);
  const [friendCardId, setFriendCardId] = useState(0);
  const [parent1, setParent1] = useState('');
  const [parent2, setParent2] = useState('');
  const [scenarioId, setScenarioId] = useState(1);
  const [presetName, setPresetName] = useState(DEFAULT_PRESET_NAME);
  const [presetEditorOpen, setPresetEditorOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [presetLoadRevision, setPresetLoadRevision] = useState(0);
  const [loadedPresetKey, setLoadedPresetKey] = useState('');
  const presetDirtyRef = useRef(false);
  const [presetSyncError, setPresetSyncError] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{
    action: () => void;
    preset: boolean;
    career: boolean;
  } | null>(null);
  const [careerValidationVisible, setCareerValidationVisible] = useState(false);
  const [maxSteps, setMaxSteps] = useState(2500);
  const [burnClocks, setBurnClocks] = useState(false);
  const [clockUseLimit, setClockUseLimit] = useState(1);
  const [runningStyle, setRunningStyle] = useState(0);
  const [recoverTpWithItem, setRecoverTpWithItem] = useState(false);
  const [recoverTpWithJewels, setRecoverTpWithJewels] = useState(false);
  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [runMode, setRunMode] = useState<RunMode>('single');
  const [runCountTarget, setRunCountTarget] = useState(3);
  const [jewelDropTarget, setJewelDropTarget] = useState(20);
  const [repeatDaily, setRepeatDaily] = useState(false);
  const [scheduleStartTime, setScheduleStartTime] = useState('05:00');
  const [scheduleEndTime, setScheduleEndTime] = useState('05:00');
  const [scheduleTiming, setScheduleTiming] = useState<ScheduleTiming>('now');
  const [scheduledStartAt, setScheduledStartAt] = useState('');
  const [controlRunMode, setControlRunMode] = useState<RunMode>('single');
  const [controlRunCountTarget, setControlRunCountTarget] = useState(3);
  const [controlJewelDropTarget, setControlJewelDropTarget] = useState(20);
  const [controlRepeatDaily, setControlRepeatDaily] = useState(false);
  const [controlScheduleStartTime, setControlScheduleStartTime] =
    useState('05:00');
  const [controlScheduleEndTime, setControlScheduleEndTime] = useState('05:00');
  const [controlScheduleTiming, setControlScheduleTiming] =
    useState<ScheduleTiming>('now');
  const [controlScheduledStartAt, setControlScheduledStartAt] = useState('');
  const [pendingRun, setPendingRun] = useState<PendingRun | null>(null);
  const [appendPlanPickerOpen, setAppendPlanPickerOpen] = useState(false);
  const [skillSelections, setSkillSelections] = useState<SkillSelectionEntry[]>(
    [],
  );
  const [skillLearningSettings, setSkillLearningSettings] = useState<
    Record<string, SkillLearningSetting>
  >({});
  const [editingSkillSelectionId, setEditingSkillSelectionId] = useState('');
  const [skillSettingYearOffset, setSkillSettingYearOffset] = useState(0);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [draggedPrioritySkill, setDraggedPrioritySkill] = useState('');
  const [skipDoubleCircle, setSkipDoubleCircle] = useState(false);
  const [maximizeSkillScoreAtEnd, setMaximizeSkillScoreAtEnd] = useState(false);
  const [skillPurchaseTurns, setSkillPurchaseTurns] = useState<number[]>([]);
  const [fixedEventChoices, setFixedEventChoices] = useState<
    Record<string, number>
  >({});
  const [skillPurchaseYearOffset, setSkillPurchaseYearOffset] = useState(0);
  const [targetAttributes, setTargetAttributes] = useState(
    DEFAULT_EXPECT_ATTRIBUTE,
  );
  const [targetAttributeStages, setTargetAttributeStages] = useState<
    TargetAttributeStage[]
  >([]);
  const [targetAttributeStageYearOffset, setTargetAttributeStageYearOffset] =
    useState(0);
  const [selectedRaceIds, setSelectedRaceIds] = useState<number[]>([]);
  const [careerSettings, setCareerSettings] = useState<CareerSetting[]>([]);
  const [cloudCareerConfigIds, setCloudCareerConfigIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedCareerSettingId, setSelectedCareerSettingId] = useState('');
  const [careerSettingName, setCareerSettingName] = useState('');
  const [careerPresetName, setCareerPresetName] = useState('');
  const [careerSaveOpen, setCareerSaveOpen] = useState(false);
  const [newCareerSaveName, setNewCareerSaveName] = useState('');
  const [careerMode, setCareerMode] = useState<'online' | 'offline'>('offline');
  const [offlineSetup, setOfflineSetup] =
    useState<OfflineSingleModeSetup | null>(null);
  const [offlineSetupAccountId, setOfflineSetupAccountId] = useState('');
  const [offlineScenarioId, setOfflineScenarioId] = useState(0);
  const [offlineRunningStyle, setOfflineRunningStyle] = useState(0);
  const [offlineRaceDeckNum, setOfflineRaceDeckNum] = useState(0);
  const [offlineDesign, setOfflineDesign] = useState(() =>
    createOfflineDesign(),
  );
  const [offlineFactorSelection, setOfflineFactorSelection] =
    useState<OfflineFactorSelection>(() =>
      createDefaultOfflineFactorSelection(),
    );
  const [selectedCareerRecords, setSelectedCareerRecords] = useState<
    CareerSessionRecord[] | null
  >(null);
  const [dailyTasksOverview, setDailyTasksOverview] =
    useState<DailyTasksResponse | null>(null);
  const [dailyTasksLoading, setDailyTasksLoading] = useState(false);
  const dailyLoadVersion = useRef(0);
  const [dailyTasksLoadError, setDailyTasksLoadError] = useState('');
  const [localAccountSessionStates, setLocalAccountSessionStates] = useState<
    Record<string, LocalAccountSessionState>
  >({});

  const skillPriorityNames = useMemo(
    () => skillSelections.flatMap((entry) => entry.skill_names),
    [skillSelections],
  );
  const editingSkillSelection = skillSelections.find(
    (entry) => entry.id === editingSkillSelectionId,
  );

  const dashboard = session?.dashboard;
  const loginProgressComplete = Boolean(
    loginProgress?.done && !loginProgress.error,
  );
  const selectedAccount = accounts.find(
    (account) => account.id === selectedAccountId,
  );
  const selectedAccountName = selectedAccount
    ? selectedAccount.label.trim() || `UID ${selectedAccount.uid}`
    : '';
  const automation =
    session?.runtime?.automation || selectedAccount?.runtime.automation;
  const schedule = automation?.schedule;
  const observation = automation?.observation;
  const runner =
    runtimeRunner(session?.runtime) || runtimeRunner(selectedAccount?.runtime);
  const runnerStopping = Boolean(
    runner?.stopping || stoppingAccountId === selectedAccountId,
  );
  const runnerPaused = Boolean(schedule?.paused);
  const currentScheduleItem =
    schedule?.items[Math.max(0, observation?.current_index ?? 0)] ||
    schedule?.items[0];
  const queuedCareerPlan = Boolean(
    schedule &&
      !runner?.running &&
      (observation?.phase === 'recovering' || observation?.phase === 'waiting'),
  );
  const automationActive = Boolean(schedule);
  const serverCareerActive = automationActive;
  const localAccountSessionState = selectedAccountId
    ? localAccountSessionStates[selectedAccountId] || 'unknown'
    : 'unknown';
  const hasLocalSession = Boolean(
    session?.runtime?.session_owner === 'local' ||
      runtimeSessionOwner(selectedAccount?.runtime) === 'local' ||
      localAccountSessionState === 'ready',
  );
  const sessionOwner = serverCareerActive
    ? 'server'
    : hasLocalSession
      ? 'local'
      : 'none';
  const serverHostedMode = sessionOwner === 'server';
  const localSessionMode = sessionOwner === 'local';
  const currentIdleSingleMode = dashboard?.account?.idle_single_mode;
  const activeCareer = dashboard?.account?.career;
  const offlinePlanActive = Boolean(
    serverCareerActive &&
      (currentScheduleItem?.career_mode === 'offline' ||
        currentIdleSingleMode?.active),
  );
  const activeCareerUma = dashboard?.umas.find(
    (uma) => uma.id === Number(activeCareer?.card_id || 0),
  );
  const runnerCareerUma = dashboard?.umas.find(
    (uma) => uma.id === Number(runner?.card_id || 0),
  );
  const currentScheduleCardId = Number(
    currentScheduleItem?.request?.card_id ||
      careerSettings.find(
        (setting) => setting.id === currentScheduleItem?.career_setting_id,
      )?.card_id ||
      0,
  );
  const scheduledCareerUma = dashboard?.umas.find(
    (uma) => uma.id === currentScheduleCardId,
  );
  // The persisted schedule remains authoritative before its disposable
  // attempt has produced a live Runner snapshot.
  const currentCareerActive = Boolean(
    activeCareer?.active || runner?.running || automationActive,
  );
  const currentCareerUma =
    (offlinePlanActive ? runnerCareerUma : activeCareerUma) ||
    (runner?.running || queuedCareerPlan ? runnerCareerUma : undefined) ||
    scheduledCareerUma;
  const currentCareerCardId = Number(
    currentCareerUma?.id ||
      (offlinePlanActive ? 0 : activeCareer?.card_id) ||
      runner?.card_id ||
      currentScheduleCardId ||
      0,
  );
  const activeCareerIconPath = currentCareerCardId
    ? umaSkinIconPath(
        currentCareerCardId,
        currentCareerUma?.rarity || 0,
        currentCareerUma?.race_cloth_id || 0,
      )
    : undefined;
  const activeCareerFallbackIconPath = currentCareerCardId
    ? characterIconPath(currentCareerCardId)
    : undefined;
  const currentRunnerStats = offlinePlanActive
    ? {}
    : runner?.current_stats || runner?.action_history?.at(-1)?.stats || {};
  const selectedUma = dashboard?.umas.find((uma) => uma.id === cardId);
  const selectedParent1 = dashboard?.parents.find(
    (parent) => parent.selection_id === parent1,
  );
  const selectedParent2 = dashboard?.parents.find(
    (parent) => parent.selection_id === parent2,
  );
  const selectedDeck = dashboard?.decks.find((deck) => deck.id === deckId);
  const selectedFriendSupport = dashboard?.supports.find(
    (support) => support.id === friendCardId,
  );
  const selectedDeckCharaIds = useMemo(
    () => (selectedDeck?.cards || []).map((support) => support.chara_id),
    [selectedDeck],
  );
  const accountCareerSettings = useMemo(
    () =>
      careerSettings.filter(
        (setting) => setting.account_uid === selectedAccount?.uid,
      ),
    [careerSettings, selectedAccount?.uid],
  );
  const offlineAccountCareerSettings = useMemo(
    () =>
      accountCareerSettings.filter((setting) => setting.mode === 'offline'),
    [accountCareerSettings],
  );
  const matchingCareerSettings = useMemo(() => {
    if (!activeCareer?.active) return [];
    return accountCareerSettings.filter(
      (setting) =>
        setting.mode !== 'offline' &&
        careerSettingMatchesCurrent(setting, activeCareer) &&
        presets.some((preset) => preset.name === setting.preset_name),
    );
  }, [accountCareerSettings, activeCareer, presets]);
  const selectedCareerSetting = useMemo(
    () =>
      careerSettings.find((setting) => setting.id === selectedCareerSettingId),
    [careerSettings, selectedCareerSettingId],
  );
  const pendingRunSetting = useMemo(() => {
    if (!pendingRun) return undefined;
    if (pendingRun.type === 'saved' || pendingRun.type === 'append') {
      return careerSettings.find(
        (setting) => setting.id === pendingRun.settingId,
      );
    }
    return selectedCareerSetting;
  }, [careerSettings, pendingRun, selectedCareerSetting]);
  const appendingCareerPlan = pendingRun?.type === 'append';
  const activeScheduleItems = schedule?.items || [];
  const appendBlockedByContinuous =
    activeScheduleItems[activeScheduleItems.length - 1]?.goal === 'continuous';
  const activeAutomationSetting = useMemo(() => {
    const scheduleSetting = accountCareerSettings.find(
      (setting) => setting.id === currentScheduleItem?.career_setting_id,
    );
    const runnerSetting = accountCareerSettings.find(
      (setting) =>
        setting.card_id === Number(runner?.card_id || 0) &&
        (offlinePlanActive
          ? setting.mode === 'offline'
          : setting.mode !== 'offline' &&
            (!runner?.preset || setting.preset_name === runner.preset)),
    );
    return (
      scheduleSetting ||
      runnerSetting ||
      selectedCareerSetting ||
      matchingCareerSettings[0]
    );
  }, [
    accountCareerSettings,
    currentScheduleItem?.career_setting_id,
    matchingCareerSettings,
    offlinePlanActive,
    runner?.card_id,
    runner?.preset,
    selectedCareerSetting,
  ]);
  const continuingCurrentCareer = Boolean(activeCareer?.active);
  const effectiveCardId =
    cardId ||
    (continuingCurrentCareer ? Number(selectedCareerSetting?.card_id || 0) : 0);
  const effectiveDeckId =
    deckId ||
    (continuingCurrentCareer ? Number(selectedCareerSetting?.deck_id || 0) : 0);
  const effectiveSupportCardIds = useMemo(() => {
    if (
      continuingCurrentCareer &&
      activeCareer?.support_card_ids?.length === 5
    ) {
      return activeCareer.support_card_ids;
    }
    if (selectedDeck?.support_card_ids.length === 5) {
      return selectedDeck.support_card_ids;
    }
    if (supportCardIds.length === 5) return supportCardIds;
    return continuingCurrentCareer
      ? selectedCareerSetting?.support_card_ids || []
      : supportCardIds;
  }, [
    activeCareer,
    continuingCurrentCareer,
    selectedCareerSetting,
    selectedDeck,
    supportCardIds,
  ]);
  const effectiveFriendCardId =
    friendCardId ||
    (continuingCurrentCareer
      ? Number(selectedCareerSetting?.friend_card_id || 0)
      : 0);
  const effectiveParentKey1 =
    parent1 ||
    (continuingCurrentCareer ? selectedCareerSetting?.parent_key_1 : '') ||
    '';
  const effectiveParentKey2 =
    parent2 ||
    (continuingCurrentCareer ? selectedCareerSetting?.parent_key_2 : '') ||
    '';
  const effectiveParentId1 =
    selectedParent1?.instance_id ||
    (continuingCurrentCareer
      ? Number(selectedCareerSetting?.parent_id_1 || 0)
      : 0);
  const effectiveParentId2 =
    selectedParent2?.instance_id ||
    (continuingCurrentCareer
      ? Number(selectedCareerSetting?.parent_id_2 || 0)
      : 0);
  const skillScenarioId = offlineSetup?.scenario_id ?? offlineScenarioId;
  const careerSkillGroups = useMemo(() => {
    const parentFor = (key: string, id: number) =>
      dashboard?.parents.find((parent) =>
        key
          ? parent.selection_id === key
          : parent.source === 'own' && parent.instance_id === id,
      );
    return obtainableSkillGroups({
      uma: dashboard?.umas.find((uma) => uma.id === effectiveCardId),
      parents: [
        parentFor(effectiveParentKey1, effectiveParentId1),
        parentFor(effectiveParentKey2, effectiveParentId2),
      ],
      supportIds: [...effectiveSupportCardIds, effectiveFriendCardId],
      supports: dashboard?.supports,
      scenarioId: skillScenarioId,
      factorMeta: umaDatabase?.successionFactorMeta,
    });
  }, [
    dashboard?.parents,
    dashboard?.supports,
    dashboard?.umas,
    effectiveCardId,
    effectiveParentKey1,
    effectiveParentId1,
    effectiveParentKey2,
    effectiveParentId2,
    effectiveSupportCardIds,
    effectiveFriendCardId,
    skillScenarioId,
    umaDatabase,
  ]);
  const careerConfigDifferences = useMemo(() => {
    if (!activeCareer?.active) return [];
    if (!selectedCareerSetting) return ['尚未选择养马详设'];
    const differences: string[] = [];
    if (Number(activeCareer.card_id || 0) !== effectiveCardId) {
      differences.push('育成马娘');
    }
    return differences;
  }, [activeCareer, effectiveCardId, selectedCareerSetting]);
  const canContinueCurrentCareer =
    continuingCurrentCareer && careerConfigDifferences.length === 0;

  const syncedScheduleKeyRef = useRef('');
  useEffect(() => {
    if (!automationActive) {
      syncedScheduleKeyRef.current = '';
      return;
    }
    const item =
      schedule?.items[Math.max(0, observation?.current_index ?? 0)] ||
      schedule?.items[0];
    const syncKey = [
      schedule?.id || '',
      observation?.current_index ?? 0,
      item?.id || '',
      item?.goal || '',
      item?.target || 0,
      schedule?.cadence || '',
      schedule?.start_time || '',
      schedule?.end_time || '',
    ].join(':');
    if (syncedScheduleKeyRef.current === syncKey) return;
    syncedScheduleKeyRef.current = syncKey;
    if (item?.goal) {
      setControlRunMode(item.goal);
    }
    const scheduleIsDaily = schedule?.cadence === 'daily';
    setControlRepeatDaily(scheduleIsDaily);
    if (item?.goal === 'count') {
      setControlRunCountTarget(item.target);
    }
    if (item?.goal === 'jewel_drops') {
      setControlJewelDropTarget(item.target);
    }
    if (schedule?.cadence === 'daily') {
      setControlScheduleStartTime(schedule.start_time || '05:00');
      setControlScheduleEndTime(schedule.end_time || '05:00');
    }
  }, [
    automationActive,
    observation?.current_index,
    schedule?.cadence,
    schedule?.end_time,
    schedule?.id,
    schedule?.items,
    schedule?.start_time,
  ]);
  const syncedScheduleTimingKeyRef = useRef('');
  useEffect(() => {
    if (!automationActive) {
      syncedScheduleTimingKeyRef.current = '';
      return;
    }
    const waitingForScheduledStart = observation?.phase === 'waiting';
    const timingKey = [
      schedule?.id || '',
      waitingForScheduledStart ? 'waiting' : 'started',
      schedule?.start_time || '',
    ].join(':');
    if (syncedScheduleTimingKeyRef.current === timingKey) return;
    syncedScheduleTimingKeyRef.current = timingKey;
    const hasScheduledStart =
      schedule?.cadence !== 'daily' &&
      waitingForScheduledStart &&
      isScheduledDateTime(schedule?.start_time);
    setControlScheduleTiming(hasScheduledStart ? 'scheduled' : 'now');
    setControlScheduledStartAt(
      hasScheduledStart ? toDateTimeLocalValue(schedule?.start_time) : '',
    );
  }, [
    automationActive,
    observation?.phase,
    schedule?.cadence,
    schedule?.id,
    schedule?.start_time,
  ]);
  const skillByName = useMemo(
    () => new Map(skills.map((skill) => [skill.name, skill])),
    [skills],
  );
  const availableFriendSupportIds = useMemo(() => {
    const supports = new Map(
      (dashboard?.supports || []).map((support) => [support.id, support]),
    );
    return new Set(
      (dashboard?.friends || [])
        .filter((friend) => {
          if (
            friend.friend_state !== undefined &&
            ![1, 3].includes(friend.friend_state)
          ) {
            return false;
          }
          const support = supports.get(friend.support_card_id);
          return (
            friend.limit_break_count >= 4 &&
            (!support?.max_exp || friend.exp >= support.max_exp)
          );
        })
        .map((friend) => friend.support_card_id),
    );
  }, [dashboard?.friends, dashboard?.supports]);
  const visibleFriendSupports = useMemo(
    () =>
      (dashboard?.supports || [])
        .filter((support) => availableFriendSupportIds.has(support.id))
        .sort((left, right) => left.id - right.id),
    [availableFriendSupportIds, dashboard?.supports],
  );
  const selectionConflict = useMemo(() => {
    if (!selectedUma || !selectedFriendSupport) return '';
    if (effectiveSupportCardIds.length !== 5) {
      return '支援卡组必须正好包含 5 张卡';
    }
    const ownSupports = effectiveSupportCardIds
      .map((supportId) =>
        dashboard?.supports.find((support) => support.id === supportId),
      )
      .filter((support): support is SupportInfo => Boolean(support));
    if (ownSupports.length !== 5) return '支援卡组资料不完整，请重新登录账号';
    const ownCharaIds = ownSupports.map((support) => support.chara_id);
    if (new Set(ownCharaIds).size !== ownCharaIds.length) {
      return '支援卡组中有相同马娘';
    }
    if (ownCharaIds.includes(selectedUma.chara_id)) {
      return '育成马娘与支援卡组中的马娘重复';
    }
    if (
      selectedFriendSupport.chara_id === selectedUma.chara_id ||
      ownCharaIds.includes(selectedFriendSupport.chara_id)
    ) {
      return '好友支援与育成马娘或支援卡组中的马娘重复';
    }
    const parentCharaIds = [
      selectedParent1?.chara_id || 0,
      selectedParent2?.chara_id || 0,
    ].filter(Boolean);
    if (
      selectedParent1?.source === 'rental' &&
      selectedParent2?.source === 'rental'
    ) {
      return '每次育成最多只能借用一位继承马娘';
    }
    if (
      parentCharaIds.length === 2 &&
      parentCharaIds[0] === parentCharaIds[1]
    ) {
      return '两位继承马娘不能是同一马娘';
    }
    if (parentCharaIds.some((charaId) => charaId === selectedUma.chara_id)) {
      return '育成马娘和继承马娘不能是同一马娘';
    }
    return '';
  }, [
    dashboard?.supports,
    effectiveSupportCardIds,
    selectedFriendSupport,
    selectedParent1,
    selectedParent2,
    selectedUma,
  ]);
  const request = useCallback(
    async <T,>(
      path: string,
      init?: Parameters<typeof fetch>[1],
      address = server,
    ): Promise<T> => {
      const response = await fetch(`${address}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers || {}),
        },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new AutoResearchRequestError(
          body.detail || `HTTP ${response.status}`,
          response.status,
        );
      }
      return body as T;
    },
    [server],
  );

  const jewelQuotaLabel = useJewelDropQuota(
    runDialogOpen,
    server,
    selectedAccount?.uid,
    request,
  );

  const loadAccounts = useCallback(async () => {
    const localAccounts =
      (await window.electron.autoResearch.accounts()) as Array<
        Omit<Account, 'runtime'>
      >;
    setAccounts((current) =>
      localAccounts.map((account) => ({
        ...account,
        runtime: current.find((item) => item.id === account.id)?.runtime || {
          logged_in: false,
          session_owner: 'none',
          last_error: '',
          automation: emptyAutomation(),
          account: null,
        },
      })),
    );
    const lastAccountId = localStorage.getItem(LAST_ACCOUNT_KEY) || '';
    const currentAccountId = selectedAccountIdRef.current;
    const nextAccountId =
      currentAccountId &&
      localAccounts.some((account) => account.id === currentAccountId)
        ? currentAccountId
        : lastAccountId &&
            localAccounts.some((account) => account.id === lastAccountId)
          ? lastAccountId
          : '';
    setSelectedAccountId(nextAccountId);
  }, []);

  const updateRuntime = useCallback(
    (accountId: string, response: SessionResponse | null) => {
      setAccounts((current) =>
        current.map((account) =>
          account.id === accountId
            ? (() => {
                const nextSessionOwner = response
                  ? runtimeSessionOwner(response.runtime)
                  : 'none';
                const incomingAccount =
                  response?.dashboard?.account ?? response?.runtime?.account;
                const incomingAutomation =
                  response?.runtime?.automation || response?.automation;
                return {
                  ...account,
                  runtime: response
                    ? {
                        ...account.runtime,
                        ...(response.runtime || {}),
                        automation:
                          incomingAutomation || account.runtime.automation,
                        logged_in: nextSessionOwner !== 'none',
                        session_owner: nextSessionOwner,
                        account:
                          nextSessionOwner === 'none'
                            ? null
                            : nextSessionOwner === 'local'
                              ? incomingAccount || null
                              : (incomingAccount ?? account.runtime.account),
                      }
                    : {
                        logged_in: false,
                        session_owner: 'none',
                        last_error: '',
                        automation: emptyAutomation(),
                        account: null,
                      },
                };
              })()
            : account,
        ),
      );
    },
    [],
  );

  const invalidateOverviewResponses = useCallback((accountId: string) => {
    const nextOrder = (overviewResponseOrders.current.get(accountId) || 0) + 1;
    overviewResponseOrders.current.set(accountId, nextOrder);
    return nextOrder;
  }, []);

  const clearAccountOverviewSnapshot = useCallback(
    (accountId: string, clearOptions = true) => {
      overviewRequestVersions.current.set(
        accountId,
        (overviewRequestVersions.current.get(accountId) || 0) + 1,
      );
      invalidateOverviewResponses(accountId);
      if (clearOptions) accountOptionsCache.current.delete(accountId);
      setAccounts((current) =>
        current.map((account) =>
          account.id === accountId
            ? {
                ...account,
                runtime: {
                  logged_in: false,
                  session_owner: 'none',
                  last_error: '',
                  automation: emptyAutomation(),
                  account: null,
                },
              }
            : account,
        ),
      );
      if (selectedAccountIdRef.current !== accountId) return;
      setSession(null);
    },
    [invalidateOverviewResponses],
  );

  const commitOverviewResponse = useCallback(
    (accountId: string, response: SessionResponse, requestOrder?: number) => {
      if (requestOrder !== undefined) {
        if (overviewResponseOrders.current.get(accountId) !== requestOrder) {
          return false;
        }
      } else {
        invalidateOverviewResponses(accountId);
      }
      const hostedResponse = sessionTokens.current.has(accountId);
      const responseRuntime =
        response.runtime ||
        (response.automation ||
        response.account !== undefined ||
        response.logged_in !== undefined
          ? {
              logged_in: response.logged_in ?? response.success,
              session_owner: response.session_owner,
              last_error: response.last_error || '',
              last_refreshed_at: response.last_refreshed_at,
              automation: response.automation || emptyAutomation(),
              account: response.account ?? null,
            }
          : undefined);
      const responseAutomation =
        responseRuntime?.automation || response.automation;
      const responseOwner = hostedResponse
        ? automationHasSchedule(responseAutomation)
          ? ('server' as const)
          : ('none' as const)
        : runtimeSessionOwner({
            ...responseRuntime,
            automation: responseAutomation,
          });
      const normalizedRuntime = responseRuntime
        ? {
            ...responseRuntime,
            automation: responseAutomation || emptyAutomation(),
            session_owner: responseOwner,
          }
        : undefined;
      if (responseOwner === 'local') {
        // A local dashboard must never coexist with a hosted bearer. The
        // server address may remain configured, but authentication is acquired
        // again only during the final task handoff.
        sessionTokens.current.delete(accountId);
      }
      const responseDashboard =
        response.dashboard ||
        (normalizedRuntime?.account
          ? {
              ...emptyAccountOptions(),
              account: normalizedRuntime.account,
            }
          : undefined);
      const localDashboardOptions =
        responseOwner === 'local' && responseDashboard
          ? {
              umas: responseDashboard.umas,
              supports: responseDashboard.supports,
              decks: responseDashboard.decks,
              parents: responseDashboard.parents,
              friends: responseDashboard.friends,
              friend_exclude_ids: responseDashboard.friend_exclude_ids,
              offline_scenarios: responseDashboard.offline_scenarios,
            }
          : undefined;
      if (localDashboardOptions) {
        // Local login/local overview already merged load/index with
        // pre_single_mode/index. Reuse it for the detail selectors so entering
        // the Career tab does not issue more SID-advancing game requests.
        accountOptionsCache.current.set(accountId, localDashboardOptions);
      }
      const options =
        localDashboardOptions || accountOptionsCache.current.get(accountId);
      const mergedDashboard =
        responseOwner !== 'none' && responseDashboard
          ? {
              ...emptyAccountOptions(),
              ...(options || {}),
              ...responseDashboard,
              umas:
                responseDashboard.umas?.length || !options?.umas?.length
                  ? responseDashboard.umas || []
                  : options.umas,
              supports:
                responseDashboard.supports?.length || !options?.supports?.length
                  ? responseDashboard.supports || []
                  : options.supports,
              decks:
                responseDashboard.decks?.length || !options?.decks?.length
                  ? responseDashboard.decks || []
                  : options.decks,
              parents:
                responseDashboard.parents?.length || !options?.parents?.length
                  ? responseDashboard.parents || []
                  : options.parents,
              friends:
                responseDashboard.friends?.length || !options?.friends?.length
                  ? responseDashboard.friends || []
                  : options.friends,
            }
          : undefined;
      const normalized = {
        ...response,
        runtime: normalizedRuntime,
        automation: responseAutomation,
        dashboard: mergedDashboard,
      } as SessionResponse;
      setSession(normalized);
      updateRuntime(accountId, normalized);
      return true;
    },
    [invalidateOverviewResponses, updateRuntime],
  );

  const commitAutomationStream = useCallback(
    (
      accountId: string,
      nextAutomation: AccountAutomation,
      nextAccount?: SessionAccount | null,
      nextSessionOwner: Account['runtime']['session_owner'] = 'server',
    ) => {
      invalidateOverviewResponses(accountId);
      const streamedAccount =
        nextSessionOwner === 'server' ? nextAccount : null;
      setAccounts((current) =>
        current.map((account) =>
          account.id === accountId
            ? {
                ...account,
                runtime: {
                  ...account.runtime,
                  logged_in: nextSessionOwner !== 'none',
                  session_owner: nextSessionOwner,
                  automation: nextAutomation,
                  account:
                    streamedAccount !== undefined
                      ? streamedAccount
                      : account.runtime.account,
                },
              }
            : account,
        ),
      );
      if (selectedAccountIdRef.current !== accountId) return;
      setSession((current) =>
        current
          ? {
              ...current,
              dashboard:
                streamedAccount !== undefined
                  ? streamedAccount
                    ? {
                        ...(current.dashboard || emptyAccountOptions()),
                        account: streamedAccount,
                      }
                    : undefined
                  : current.dashboard,
              automation: nextAutomation,
              runtime: {
                ...(current.runtime || {}),
                logged_in: nextSessionOwner !== 'none',
                session_owner: nextSessionOwner,
                automation: nextAutomation,
                account:
                  streamedAccount !== undefined
                    ? streamedAccount
                    : current.runtime?.account,
              },
            }
          : current,
      );
    },
    [invalidateOverviewResponses],
  );

  const accountRequest = useCallback(
    async <T,>(
      accountId: string,
      path: string,
      init?: Parameters<typeof fetch>[1],
    ) => {
      const token = sessionTokens.current.get(accountId);
      if (!token) {
        throw new AutoResearchRequestError('账号尚未登录此服务器', 401);
      }
      const result = await request<T>(path, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
      return result;
    },
    [request],
  );

  const releaseIdleHostedContext = useCallback(
    (
      accountId: string,
      candidateAutomation?: AccountAutomation,
    ): Promise<boolean> => {
      if (automationHasSchedule(candidateAutomation)) {
        return Promise.resolve(false);
      }
      const token = sessionTokens.current.get(accountId);
      if (!token) return Promise.resolve(false);

      const pending = idleHostedContextReleaseRequests.current.get(accountId);
      if (pending) return pending;

      const releaseRequest = request<{ success: boolean; reset: boolean }>(
        '/api/account/reset',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: '{}',
        },
      )
        .catch((caught) => {
          // An expired bearer means the renderer no longer owns a usable
          // hosted context, which is equivalent to a completed release here.
          if (!needsRelogin(caught)) throw caught;
        })
        .then(() => {
          if (sessionTokens.current.get(accountId) !== token) return false;
          sessionTokens.current.delete(accountId);
          setLocalAccountSessionStates((current) => ({
            ...current,
            [accountId]: 'missing',
          }));
          setMissingExistingRuntimeAccountId(accountId);
          clearAccountOverviewSnapshot(accountId);
          return true;
        })
        .finally(() => {
          idleHostedContextReleaseRequests.current.delete(accountId);
        });
      idleHostedContextReleaseRequests.current.set(accountId, releaseRequest);
      return releaseRequest;
    },
    [clearAccountOverviewSnapshot, request],
  );

  const applyAccountOptions = useCallback(
    (accountId: string, options: AccountOptionsResponse['options']) => {
      accountOptionsCache.current.set(accountId, options);
      if (selectedAccountIdRef.current !== accountId) return;
      setSession((current) =>
        current?.dashboard
          ? {
              ...current,
              dashboard: { ...current.dashboard, ...options },
            }
          : current,
      );
    },
    [],
  );

  const loadAccountOptions = useCallback(
    (
      accountId: string,
      refresh = false,
      options?: { preferLocal?: boolean },
    ): Promise<void> => {
      if (!accountId) return Promise.resolve();
      const cached = accountOptionsCache.current.get(accountId);
      if (cached && !refresh) {
        applyAccountOptions(accountId, cached);
        return Promise.resolve();
      }
      const preferLocal = Boolean(options?.preferLocal);
      const requestKey = `${accountId}:${refresh ? 'refresh' : 'cached'}:${preferLocal ? 'local' : 'auto'}`;
      const existing = accountOptionsRequests.current.get(requestKey);
      if (existing) return existing;
      const requestVersion =
        overviewRequestVersions.current.get(accountId) || 0;
      const promise = (
        !preferLocal &&
        serverHostedMode &&
        sessionTokens.current.has(accountId)
          ? accountRequest<AccountOptionsResponse>(
              accountId,
              refresh ? '/api/account/options/refresh' : '/api/account/options',
              refresh ? { method: 'POST', body: '{}' } : undefined,
            )
          : refresh && cached
            ? window.electron.autoResearch
                .localOptions(accountId)
                .then((result) => {
                  const refreshed = result as AccountOptionsResponse;
                  return {
                    ...refreshed,
                    options: {
                      ...cached,
                      supports: refreshed.options.supports,
                      parents: refreshed.options.parents,
                      friends: refreshed.options.friends,
                      friend_exclude_ids: refreshed.options.friend_exclude_ids,
                    },
                  } as AccountOptionsResponse;
                })
            : window.electron.autoResearch
                .localOverview(accountId)
                .then((result) => {
                  const response = result as SessionResponse;
                  if (!response.success || !response.dashboard) {
                    throw new Error('本地游戏没有返回账号详设数据');
                  }
                  return {
                    success: true,
                    options: {
                      umas: response.dashboard.umas,
                      supports: response.dashboard.supports,
                      decks: response.dashboard.decks,
                      parents: response.dashboard.parents,
                      friends: response.dashboard.friends,
                      friend_exclude_ids: response.dashboard.friend_exclude_ids,
                      offline_scenarios: response.dashboard.offline_scenarios,
                    },
                  } as AccountOptionsResponse;
                })
      )
        .then((result) => {
          if (
            (overviewRequestVersions.current.get(accountId) || 0) !==
            requestVersion
          ) {
            return;
          }
          applyAccountOptions(accountId, result.options);
        })
        .finally(() => {
          accountOptionsRequests.current.delete(requestKey);
        });
      accountOptionsRequests.current.set(requestKey, promise);
      return promise;
    },
    [accountRequest, applyAccountOptions, serverHostedMode],
  );

  const loadOverview = useCallback(
    async (accountId: string) => {
      if (!accountId) return;
      if (
        disconnectingAccountIdRef.current === accountId ||
        activeConnectionAccountIdRef.current === accountId
      )
        return;
      const requestVersion =
        overviewRequestVersions.current.get(accountId) || 0;
      const requestOrder = invalidateOverviewResponses(accountId);
      let result: SessionResponse;
      try {
        result =
          serverHostedMode && sessionTokens.current.has(accountId)
            ? await accountRequest<SessionResponse>(
                accountId,
                '/api/account/overview',
              )
            : ((await window.electron.autoResearch.localOverview(
                accountId,
              )) as SessionResponse);
      } catch (caught) {
        if (!serverHostedMode && isMissingLocalGameSession(caught)) {
          setLocalAccountSessionStates((current) => ({
            ...current,
            [accountId]: 'missing',
          }));
          if (selectedAccountIdRef.current === accountId) {
            setSession(null);
            updateRuntime(accountId, null);
            setError(String((caught as Error)?.message || caught || ''));
          }
          return;
        }
        if (
          disconnectingAccountIdRef.current === accountId ||
          activeConnectionAccountIdRef.current === accountId ||
          selectedAccountIdRef.current !== accountId ||
          (overviewRequestVersions.current.get(accountId) || 0) !==
            requestVersion
        )
          return;
        throw caught;
      }
      if (
        disconnectingAccountIdRef.current === accountId ||
        activeConnectionAccountIdRef.current === accountId ||
        selectedAccountIdRef.current !== accountId ||
        (overviewRequestVersions.current.get(accountId) || 0) !== requestVersion
      )
        return;
      const resultAutomation = result.runtime?.automation || result.automation;
      if (
        sessionTokens.current.has(accountId) &&
        !automationHasSchedule(resultAutomation)
      ) {
        await releaseIdleHostedContext(accountId, resultAutomation);
        return;
      }
      commitOverviewResponse(accountId, result, requestOrder);
      if (!serverHostedMode) {
        setLocalAccountSessionStates((current) => ({
          ...current,
          [accountId]: 'ready',
        }));
      }
    },
    [
      accountRequest,
      commitOverviewResponse,
      invalidateOverviewResponses,
      releaseIdleHostedContext,
      serverHostedMode,
      updateRuntime,
    ],
  );

  const attachExistingRuntime = useCallback(
    async (accountId: string, retry = false) => {
      if (!server || !accountId || sessionTokens.current.has(accountId)) {
        return false;
      }
      const requestVersion =
        overviewRequestVersions.current.get(accountId) || 0;
      const isStale = () =>
        (overviewRequestVersions.current.get(accountId) || 0) !==
        requestVersion;
      const attemptKey = `${server}|${accountId}`;
      const pendingAttach =
        existingRuntimeAttachRequests.current.get(attemptKey);
      if (
        !retry &&
        existingRuntimeAttachAttempts.current.has(attemptKey) &&
        !pendingAttach
      ) {
        return false;
      }
      existingRuntimeAttachAttempts.current.add(attemptKey);
      setCheckingExistingRuntimeAccountId(accountId);
      setMissingExistingRuntimeAccountId((current) =>
        current === accountId ? '' : current,
      );
      const attachController = new AbortController();
      let attachTimeout = 0;
      const attachTimeoutPromise = new Promise<never>((_resolve, reject) => {
        attachTimeout = window.setTimeout(() => {
          attachController.abort();
          const timeoutError = new Error('读取服务端已有养马状态超时');
          timeoutError.name = 'AbortError';
          reject(timeoutError);
        }, 8000);
      });
      try {
        let attachRequest = pendingAttach;
        if (!attachRequest) {
          attachRequest = (async (): Promise<HostedControlResponse> => {
            const credential = (await window.electron.autoResearch.credential(
              accountId,
            )) as { uid: string; accessKey: string };
            return request<HostedControlResponse>('/api/auth/attach', {
              method: 'POST',
              signal: attachController.signal,
              body: JSON.stringify({
                uid: credential.uid,
                access_key: credential.accessKey,
              }),
            });
          })();
          existingRuntimeAttachRequests.current.set(attemptKey, attachRequest);
          const clearAttachRequest = () => {
            if (
              existingRuntimeAttachRequests.current.get(attemptKey) ===
              attachRequest
            ) {
              existingRuntimeAttachRequests.current.delete(attemptKey);
            }
          };
          attachRequest.then(clearAttachRequest, clearAttachRequest);
        }
        const attached = await Promise.race([
          attachRequest,
          attachTimeoutPromise,
        ]);
        if (isStale()) return false;
        const attachedAutomation =
          attached.runtime?.automation || attached.automation;
        if (!automationHasSchedule(attachedAutomation)) {
          // A 200 attach can still represent an idle in-memory AccountContext.
          // Release that backend game session before allowing UmaShow to enter
          // local mode; logging out only revokes the bearer token.
          await request('/api/account/reset', {
            method: 'POST',
            headers: { Authorization: `Bearer ${attached.token}` },
            body: '{}',
          });
          if (isStale()) return false;
          setMissingExistingRuntimeAccountId(accountId);
          return false;
        }
        // Attaching to a hosted account switches UmaShow out of local mode.
        // The main process owns only one local game client, regardless of
        // which saved account previously created it.
        await window.electron.autoResearch.clearLocalSession(accountId);
        if (isStale()) return false;
        setLocalAccountSessionStates((current) =>
          Object.fromEntries(
            Object.entries(current).map(([id, state]) => [
              id,
              state === 'ready' ? 'missing' : state,
            ]),
          ),
        );
        setAccounts((current) =>
          current.map((account) =>
            runtimeSessionOwner(account.runtime) === 'local'
              ? {
                  ...account,
                  runtime: {
                    logged_in: false,
                    session_owner: 'none',
                    last_error: '',
                    automation: emptyAutomation(),
                    account: null,
                  },
                }
              : account,
          ),
        );
        sessionTokens.current.set(accountId, attached.token);
        accountOptionsCache.current.delete(accountId);
        commitOverviewResponse(accountId, attached);
        setMissingExistingRuntimeAccountId('');
        localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
        setHistoryRefreshRevision((current) => current + 1);
        return attached;
      } catch (caught) {
        if (isStale()) return false;
        if ((caught as Error)?.name === 'AbortError') {
          existingRuntimeAttachAttempts.current.delete(attemptKey);
          throw new Error(
            '读取服务端已有养马状态超时；未执行游戏登录，请检查服务器连接后重试',
          );
        }
        if (
          String((caught as Error).message || '').includes(
            '服务端没有该账号正在运行的托管任务',
          ) ||
          String((caught as Error).message || '').includes(
            '服务端没有该账号正在运行的养马实例',
          )
        ) {
          setMissingExistingRuntimeAccountId(accountId);
          return false;
        }
        existingRuntimeAttachAttempts.current.delete(attemptKey);
        throw caught;
      } finally {
        window.clearTimeout(attachTimeout);
        setCheckingExistingRuntimeAccountId((current) =>
          current === accountId ? '' : current,
        );
      }
    },
    [commitOverviewResponse, request, server],
  );

  const loadCareerHistory = useCallback(async (accountId: string) => {
    if (!accountId) return;
    setSelectedCareerRecords(null);
    setHistoryRefreshRevision((value) => value + 1);
  }, []);

  const queryCloudConfiguration = useCallback(
    async (accountId: string, address: string, signal?: AbortSignal) => {
      const credential = (await window.electron.autoResearch.credential(
        accountId,
      )) as { uid: string; accessKey: string };
      return request<CloudConfigurationResponse>(
        '/api/account/configuration/query',
        {
          method: 'POST',
          signal,
          body: JSON.stringify({
            uid: credential.uid,
            access_key: credential.accessKey,
          }),
        },
        address,
      );
    },
    [request],
  );

  const loadCloudConfiguration = useCallback(
    async (accountId: string) => {
      if (!accountId || !server) return;
      const account = accounts.find((item) => item.id === accountId);
      if (!account) return;
      const result = await queryCloudConfiguration(accountId, server);
      if (selectedAccountIdRef.current !== accountId) return;
      const cloudSettings = (result.career_configs || []).flatMap((config) => {
        const setting = cloudCareerSetting(config, account.uid);
        return setting ? [setting] : [];
      });
      setCloudCareerConfigIds(
        new Set(
          (result.career_configs || []).map((config) => config.config_id),
        ),
      );
      setCareerSettings((current) => {
        const accountSettings = new Map(
          current
            .filter((setting) => setting.account_uid === account.uid)
            .map((setting) => [setting.id, setting]),
        );
        cloudSettings.forEach((setting) =>
          accountSettings.set(setting.id, setting),
        );
        const next = [
          ...current.filter((setting) => setting.account_uid !== account.uid),
          ...accountSettings.values(),
        ];
        setSharedStorageItem(CAREER_SETTINGS_KEY, JSON.stringify(next));
        return next;
      });

      const cloudPresets = (result.career_configs || []).flatMap((config) => {
        const preset = config.payload?.preset;
        if (!preset?.name) return [];
        return [
          migratePresetSkillIdentifiers({
            ...preset,
            scenario_id: normalizeOnlineScenarioId(preset.scenario_id),
            fixed_event_choices: normalizeFixedEventChoices(
              preset.fixed_event_choices,
            ),
          }),
        ];
      });
      if (cloudPresets.length) {
        setPresets((current) => {
          const presetMap = new Map(
            current.map((preset) => [preset.name, preset]),
          );
          cloudPresets.forEach((preset) => presetMap.set(preset.name, preset));
          const next = [...presetMap.values()];
          setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(next));
          return next;
        });
      }

      const dailyConfig = result.daily_config;
      if (dailyConfig?.payload.daily_tasks) {
        const saved = writeLocalDailyTasks(
          account.uid,
          dailyConfig.payload.daily_tasks,
          { server, force: true },
        );
        setDailyTasksOverview((current) =>
          current
            ? {
                ...current,
                daily_tasks: { ...current.daily_tasks, ...saved },
              }
            : current,
        );
      }
      return {
        careerConfigCount: cloudSettings.length,
        onlineConfigCount: cloudSettings.filter(
          (setting) => setting.mode !== 'offline',
        ).length,
        offlineConfigCount: cloudSettings.filter(
          (setting) => setting.mode === 'offline',
        ).length,
        hasDailyConfig: Boolean(dailyConfig?.payload.daily_tasks),
      };
    },
    [accounts, queryCloudConfiguration, server],
  );

  const pullCloudConfiguration = useCallback(async () => {
    if (!selectedAccountId || !server) {
      setError('拉取云端详设前，请先连接自动育成服务器');
      return;
    }
    setBusy('cloud-config-pull');
    setError('');
    setSuccessMessage('');
    try {
      const result = await loadCloudConfiguration(selectedAccountId);
      if (selectedAccountIdRef.current !== selectedAccountId) return;
      if (result?.careerConfigCount) {
        setSuccessMessage(
          `已拉取 ${result.careerConfigCount} 条云端详设（在线 ${result.onlineConfigCount}、离线 ${result.offlineConfigCount}）、绑定预设和每日配置`,
        );
      } else if (result?.hasDailyConfig) {
        setSuccessMessage('云端暂无详设，已拉取每日配置');
      } else {
        setSuccessMessage('云端暂无可拉取的详设或每日配置');
      }
    } catch (caught) {
      setError(`拉取云端详设失败：${(caught as Error).message}`);
    } finally {
      setBusy('');
    }
  }, [loadCloudConfiguration, selectedAccountId, server]);

  const downloadTrainingHistory = useCallback(
    async (recordId: string) => {
      if (!selectedAccountId || !recordId) return;
      setBusy(`history-download:${recordId}`);
      setError('');
      setSuccessMessage('');
      try {
        if (!server) throw new Error('下载记录前，请先连接自动育成服务器');
        const credential = (await window.electron.autoResearch.credential(
          selectedAccountId,
        )) as { uid: string; accessKey: string };
        const result = await request<{
          success: boolean;
          history: {
            id: string;
            meta?: Record<string, unknown>;
            packets?: Array<Record<string, unknown>>;
          };
        }>('/api/account/career/history/download-training-history', {
          method: 'POST',
          body: JSON.stringify({
            uid: credential.uid,
            access_key: credential.accessKey,
            record_id: recordId,
          }),
        });
        const imported = (await window.electron.trainingHistory.importRemote(
          result.history,
        )) as { summary?: { packetCount?: number } };
        setLocalTrainingHistoryIds((current) => {
          const next = new Set(current);
          next.add(recordId);
          return next;
        });
        setSuccessMessage(
          `Training History 已下载到本地，共 ${Number(
            imported?.summary?.packetCount ||
              result.history.packets?.length ||
              0,
          )} 个数据包`,
        );
      } catch (caught) {
        setError(`Training History 下载失败：${(caught as Error).message}`);
      } finally {
        setBusy('');
      }
    },
    [request, selectedAccountId, server],
  );

  const openTrainingHistory = useCallback(
    (recordId: string) => {
      navigate('/training-history', {
        state: { recordId, returnTo: '/auto-research' },
      });
    },
    [navigate],
  );

  const loadDailyTasks = useCallback(
    async (accountId: string): Promise<boolean> => {
      if (!accountId) return false;
      const version = ++dailyLoadVersion.current;
      const isCurrent = () =>
        selectedAccountIdRef.current === accountId &&
        version === dailyLoadVersion.current;
      const account = accountsRef.current.find((item) => item.id === accountId);
      if (!account) {
        setDailyTasksOverview(null);
        setDailyTasksLoading(false);
        setDailyTasksLoadError('');
        return false;
      }
      setDailyTasksLoading(true);
      setDailyTasksLoadError('');
      try {
        let localConfig = readLocalDailyTasks(
          account.uid,
          defaultDailyTasksConfig(),
        );
        const address = server || localStorage.getItem('autoResearch.server');
        if (address) {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 8000);
          try {
            const { daily_config } = await queryCloudConfiguration(
              accountId,
              address,
              controller.signal,
            );
            if (!isCurrent()) return false;
            if (daily_config?.payload.daily_tasks) {
              localConfig = writeLocalDailyTasks(
                account.uid,
                daily_config.payload.daily_tasks,
                { server: address },
              );
            }
          } catch (caught) {
            if (!isCurrent()) return false;
            setError(`下载日常配置失败，已使用本地配置：${(caught as Error).message}`);
          } finally {
            window.clearTimeout(timeout);
          }
        }
        const result = (await window.electron.autoResearch.dailyTasksOverview(
          accountId,
          localConfig,
        )) as DailyTasksResponse;
        if (!isCurrent()) return false;
        const latestConfig = readLocalDailyTasks(account.uid, localConfig);
        setDailyTasksOverview((current) => ({
          ...result,
          daily_tasks: {
            ...current?.daily_tasks,
            ...result.daily_tasks,
            ...latestConfig,
          },
        }));
        setLocalAccountSessionStates((current) => ({
          ...current,
          [accountId]: 'ready',
        }));
        return true;
      } catch (caught) {
        if (!isCurrent()) return false;
        const loginRequired =
          String((caught as Error).message || '').includes('请先登录') ||
          needsRelogin(caught);
        if (loginRequired) {
          setLocalAccountSessionStates((current) => ({
            ...current,
            [accountId]: 'missing',
          }));
        }
        const message = String((caught as Error)?.message || caught || '');
        setDailyTasksOverview(null);
        setDailyTasksLoadError(loginRequired ? '' : message);
        setError(message);
        return false;
      } finally {
        if (isCurrent()) {
          setDailyTasksLoading(false);
        }
      }
    },
    [queryCloudConfiguration, server],
  );

  const requestLocalLoginConfirmation = useCallback((accountId: string) => {
    const existing = localLoginConfirmationRef.current;
    if (existing) {
      return existing.accountId === accountId
        ? existing.promise
        : Promise.resolve(false);
    }

    let resolveConfirmation: (confirmed: boolean) => void = () => undefined;
    const promise = new Promise<boolean>((resolve) => {
      resolveConfirmation = resolve;
    });
    localLoginConfirmationRef.current = {
      accountId,
      promise,
      resolve: resolveConfirmation,
    };
    setLocalLoginConfirmationAccountId(accountId);
    return promise;
  }, []);

  const finishLocalLoginConfirmation = useCallback((confirmed: boolean) => {
    const pending = localLoginConfirmationRef.current;
    if (!pending) return;
    localLoginConfirmationRef.current = null;
    setLocalLoginConfirmationAccountId('');
    pending.resolve(confirmed);
  }, []);

  useEffect(() => {
    if (!localLoginConfirmationAccountId) return undefined;
    const focusFrame = window.requestAnimationFrame(() => {
      localLoginConfirmButtonRef.current?.focus();
    });
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      finishLocalLoginConfirmation(false);
    };
    document.addEventListener('keydown', cancelOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', cancelOnEscape);
    };
  }, [finishLocalLoginConfirmation, localLoginConfirmationAccountId]);

  useEffect(() => {
    if (!editingAccountAliasId) return undefined;
    const focusFrame = window.requestAnimationFrame(() => {
      accountAliasInputRef.current?.focus();
      accountAliasInputRef.current?.select();
    });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setEditingAccountAliasId('');
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [editingAccountAliasId]);

  useEffect(() => {
    if (!deletingAccountId) return undefined;
    const focusFrame = window.requestAnimationFrame(() => {
      deleteAccountConfirmButtonRef.current?.focus();
    });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setDeletingAccountId('');
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [deletingAccountId]);

  useEffect(
    () => () => {
      const pending = localLoginConfirmationRef.current;
      localLoginConfirmationRef.current = null;
      pending?.resolve(false);
    },
    [],
  );

  const loginLocalAccount = useCallback(
    async (accountId: string, options?: { allowDuringHosted?: boolean }) => {
      if (!accountId) return;
      const targetAccount = accountsRef.current.find(
        (account) => account.id === accountId,
      );
      const hostedTaskActive = automationHasSchedule(
        targetAccount?.runtime.automation,
      );
      if (hostedTaskActive && !options?.allowDuringHosted) {
        setError('当前账号处于服务器托管状态，请先停止托管');
        return;
      }
      const isHostedLogin = Boolean(
        hostedTaskActive && options?.allowDuringHosted,
      );
      if (serverTaskHandoffAccountIdRef.current) {
        setError('正在把本地会话移交给服务器，请等待任务提交完成');
        return;
      }
      if (activeLoginOperation.current || disconnectingAccountIdRef.current) {
        setError('另一个账号操作正在进行，请等待完成后再登录');
        return;
      }
      const confirmed = await requestLocalLoginConfirmation(accountId);
      if (!confirmed) return;

      const operationId = `local-login-${accountId}-${Date.now()}`;
      const loginId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const startedAt = Date.now();
      if (!isHostedLogin) {
        overviewRequestVersions.current.set(
          accountId,
          (overviewRequestVersions.current.get(accountId) || 0) + 1,
        );
        invalidateOverviewResponses(accountId);
      }
      activeLoginOperation.current = operationId;
      activeConnectionAccountIdRef.current = accountId;
      setSelectedAccountId(accountId);
      setBusy(`login-${accountId}`);
      setError('');
      if (!isHostedLogin) {
        setSession(null);
        setAccounts((current) =>
          current.map((account) =>
            runtimeSessionOwner(account.runtime) === 'local'
              ? {
                  ...account,
                  runtime: {
                    logged_in: false,
                    session_owner: 'none',
                    last_error: '',
                    automation: emptyAutomation(),
                    account: null,
                  },
                }
              : account,
          ),
        );
      }
      setLocalAccountSessionStates((current) => ({
        ...Object.fromEntries(
          Object.entries(current).map(([id, state]) => [
            id,
            state === 'ready' ? 'missing' : state,
          ]),
        ),
        [accountId]: 'checking',
      }));
      setLoginProgress({
        accountId,
        loginId,
        action: 'login',
        stage: 'local_login',
        endpoint: '',
        detail: '正在由 UmaShow 本地登录游戏账号',
        delay: 0,
        elapsed: 0,
        done: false,
        error: '',
      });
      const progressTimer = window.setInterval(() => {
        const elapsed = Math.max(
          0,
          Math.floor((Date.now() - startedAt) / 1000),
        );
        setLoginProgress((current) =>
          current?.loginId === loginId ? { ...current, elapsed } : current,
        );
      }, 1000);
      try {
        const loginResult = (await window.electron.autoResearch.loginSession(
          accountId,
          loginId,
        )) as SessionResponse;
        if (!loginResult.success || !loginResult.dashboard) {
          throw new Error('本地游戏登录没有返回账号数据');
        }
        // login() already fetched load/index. Commit that response directly
        // instead of issuing a second SID-advancing overview request.
        if (activeConnectionAccountIdRef.current === accountId) {
          activeConnectionAccountIdRef.current = '';
        }
        if (isHostedLogin) {
          const freshDashboard = loginResult.dashboard;
          const localOptions: AccountOptionsResponse['options'] = {
            umas: freshDashboard.umas,
            supports: freshDashboard.supports,
            decks: freshDashboard.decks,
            parents: freshDashboard.parents,
            friends: freshDashboard.friends,
            friend_exclude_ids: freshDashboard.friend_exclude_ids,
            offline_scenarios: freshDashboard.offline_scenarios,
          };
          accountOptionsCache.current.set(accountId, localOptions);
          if (selectedAccountIdRef.current === accountId) {
            setSession((current) =>
              current
                ? {
                    ...current,
                    dashboard: {
                      ...(current.dashboard || freshDashboard),
                      ...localOptions,
                    },
                  }
                : loginResult,
            );
          }
        } else {
          commitOverviewResponse(accountId, loginResult);
        }
        setLocalAccountSessionStates((current) => ({
          ...Object.fromEntries(
            Object.entries(current).map(([id, state]) => [
              id,
              id !== accountId && state === 'ready' ? 'missing' : state,
            ]),
          ),
          [accountId]: 'ready',
        }));
        localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
        setHistoryRefreshRevision((current) => current + 1);
      } catch (caught) {
        setLocalAccountSessionStates((current) => ({
          ...current,
          [accountId]: 'missing',
        }));
        setError((caught as Error).message);
      } finally {
        window.clearInterval(progressTimer);
        if (activeLoginOperation.current === operationId) {
          activeLoginOperation.current = '';
          activeConnectionAccountIdRef.current = '';
          setLoginProgress(null);
        }
        setBusy('');
      }
    },
    [
      commitOverviewResponse,
      invalidateOverviewResponses,
      requestLocalLoginConfirmation,
    ],
  );

  const clearPendingLocalLogin = useCallback(() => {
    pendingLocalLoginRef.current = false;
    pendingLocalLoginAccountIdRef.current = '';
    setPendingLocalLogin(false);
    setPendingLocalLoginReady(false);
  }, []);

  const openLoginSettings = useCallback(
    (continueLocalLogin = false, accountId = '') => {
      if (continueLocalLogin) {
        pendingLocalLoginRef.current = true;
        pendingLocalLoginAccountIdRef.current = accountId;
        setPendingLocalLogin(true);
        setPendingLocalLoginReady(false);
      } else {
        clearPendingLocalLogin();
      }
      if (accountId && accountId !== selectedAccountIdRef.current) {
        setSelectedAccountId(accountId);
        localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
      }
      setLoginSettingsOpen(true);
    },
    [clearPendingLocalLogin],
  );

  const closeLoginSettings = useCallback(() => {
    clearPendingLocalLogin();
    setLoginSettingsOpen(false);
  }, [clearPendingLocalLogin]);

  const selectLoginSettingsAccount = useCallback(
    (accountId: string) => {
      // If the login CTA was started for an already selected account, choosing
      // another account is an explicit change of intent.  Do not later log in
      // to it automatically.  With no initial account, the first choice in
      // the dialog becomes the intended account and can continue normally.
      if (pendingLocalLoginRef.current) {
        const intendedAccountId = pendingLocalLoginAccountIdRef.current;
        if (intendedAccountId && intendedAccountId !== accountId) {
          clearPendingLocalLogin();
        } else if (!intendedAccountId) {
          pendingLocalLoginAccountIdRef.current = accountId;
        }
      }
      setSelectedAccountId(accountId);
      localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
    },
    [clearPendingLocalLogin],
  );

  const loginAndReadLatest = useCallback(
    async (accountId?: string) => {
      const targetAccountId = accountId || selectedAccountIdRef.current;
      if (!targetAccountId) {
        openLoginSettings(true, targetAccountId);
        return;
      }

      const targetAccount = accountsRef.current.find(
        (account) => account.id === targetAccountId,
      );
      const targetAutomation = targetAccount?.runtime.automation;
      if (sessionTokens.current.has(targetAccountId)) {
        if (automationHasSchedule(targetAutomation)) {
          setSelectedAccountId(targetAccountId);
          localStorage.setItem(LAST_ACCOUNT_KEY, targetAccountId);
          return;
        }
        try {
          await releaseIdleHostedContext(targetAccountId, targetAutomation);
        } catch (caught) {
          setError(
            `释放已完成的托管会话失败，未执行本地登录：${(caught as Error).message}`,
          );
          return;
        }
      }
      const targetAlreadyLocal =
        runtimeSessionOwner(targetAccount?.runtime) === 'local' ||
        localAccountSessionStates[targetAccountId] === 'ready';
      if (targetAlreadyLocal) {
        // Re-login/refresh inside local mode stays entirely in Electron. The
        // hosted server is consulted again only when submitting a run.
        await loginLocalAccount(targetAccountId);
        return;
      }

      // A typed/default address does not prove that a server is usable.  A
      // server is required for the pre-login hosted-runtime probe, but never
      // for an already established local session.
      if (!server) {
        openLoginSettings(true, targetAccountId);
        return;
      }

      // The backend probe is authoritative for ownership. `/api/auth/attach`
      // returns the runtime overview. UmaShow enters hosted mode only when that
      // overview contains a ScheduleIntent; an idle backend context is reset
      // before local SID login is allowed.
      try {
        if (await attachExistingRuntime(targetAccountId)) return;
      } catch (caught) {
        setError(
          `无法确认 AutoResearch 后端运行状态，未执行本地登录：${(caught as Error).message}`,
        );
        return;
      }
      await loginLocalAccount(targetAccountId);
    },
    [
      attachExistingRuntime,
      localAccountSessionStates,
      loginLocalAccount,
      openLoginSettings,
      releaseIdleHostedContext,
      server,
    ],
  );

  const logoutLocalAccount = useCallback(
    async (accountId: string) => {
      if (!accountId) return;
      const targetAccount = accountsRef.current.find(
        (account) => account.id === accountId,
      );
      if (automationHasSchedule(targetAccount?.runtime.automation)) {
        setError('服务器托管任务运行中，不能清除本地游戏会话');
        return;
      }
      if (activeLoginOperation.current || disconnectingAccountIdRef.current) {
        setError('另一个账号操作正在进行，请等待完成');
        return;
      }
      setBusy(`logout-${accountId}`);
      setError('');
      try {
        await window.electron.autoResearch.clearLocalSession(accountId);
        setLocalAccountSessionStates((current) => ({
          ...current,
          [accountId]: 'missing',
        }));
        // Besides clearing the visible session, invalidate every overview or
        // options response that started before logout. Otherwise an old
        // localOverview response can arrive later and restore the dashboard.
        clearAccountOverviewSnapshot(accountId);
        if (localStorage.getItem(LAST_ACCOUNT_KEY) === accountId) {
          localStorage.removeItem(LAST_ACCOUNT_KEY);
        }
      } catch (caught) {
        setError((caught as Error).message);
      } finally {
        setBusy('');
      }
    },
    [clearAccountOverviewSnapshot],
  );

  const uploadDailyConfig = useCallback(
    async (config: DailyTasksConfig) => {
      if (!selectedAccountId || !server) return;
      const credential = (await window.electron.autoResearch.credential(
        selectedAccountId,
      )) as { uid: string; accessKey: string };
      const enabled = Boolean(
        config.run_with_career ||
          config.daily_race.enabled ||
          config.daily_legend_race.enabled ||
          config.story_roulette?.enabled ||
          config.event_legend_race?.enabled ||
          config.team_stadium.enabled ||
          config.limited_shop.enabled ||
          config.race_mission?.enabled ||
          config.trophy_collection?.enabled,
      );
      await request('/api/account/configuration/daily/upsert', {
        method: 'POST',
        body: JSON.stringify({
          uid: credential.uid,
          access_key: credential.accessKey,
          enabled,
          payload: {
            daily_tasks: editableDailyTasksConfig(config),
          },
        }),
      });
    },
    [request, selectedAccountId, server],
  );

  const saveDailyTasks = useCallback(
    async (config: DailyTasksConfig) => {
      if (!selectedAccountId || !selectedAccount) return;
      setBusy('daily-save');
      setError('');
      try {
        const saved = writeLocalDailyTasks(selectedAccount.uid, config);
        setDailyTasksOverview((current) =>
          current
            ? {
                ...current,
                daily_tasks: { ...current.daily_tasks, ...saved },
              }
            : current,
        );
      } catch (caught) {
        setError((caught as Error).message);
      } finally {
        setBusy('');
      }
    },
    [selectedAccount, selectedAccountId],
  );

  const uploadDailyTasks = useCallback(
    async (config: DailyTasksConfig) => {
      if (!selectedAccountId || !selectedAccount) return;
      if (!server) {
        setError('上传日常配置前，请先连接自动育成服务器');
        return;
      }
      setBusy('daily-upload');
      setError('');
      try {
        const saved = writeLocalDailyTasks(selectedAccount.uid, config);
        await uploadDailyConfig(saved);
        writeLocalDailyTasks(selectedAccount.uid, saved, { server, force: true });
        if (selectedAccountIdRef.current !== selectedAccountId) return;
        setDailyTasksOverview((current) =>
          current
            ? {
                ...current,
                daily_tasks: { ...current.daily_tasks, ...saved },
              }
            : current,
        );
        setSuccessMessage('日常配置已上传到服务器');
      } catch (caught) {
        setError((caught as Error).message);
      } finally {
        setBusy('');
      }
    },
    [selectedAccount, selectedAccountId, server, uploadDailyConfig],
  );

  const runDailyTasks = useCallback(
    async (config: DailyTasksConfig) => {
      if (!selectedAccountId || !selectedAccount) return;
      setBusy('daily-run');
      setError('');
      try {
        const saved = writeLocalDailyTasks(selectedAccount.uid, config);
        const result = (await window.electron.autoResearch.runDailyTasks(
          selectedAccountId,
          saved,
        )) as DailyTasksResponse;
        setDailyTasksOverview({
          ...result,
          daily_tasks: { ...result.daily_tasks, ...saved },
        });
      } catch (caught) {
        setError((caught as Error).message);
      } finally {
        setBusy('');
      }
    },
    [selectedAccount, selectedAccountId],
  );

  const connect = useCallback(
    async (address?: string) => {
      const nextServer = normalizeServer(address ?? serverAddress);
      setBusy('connect');
      setError('');
      try {
        const response = await fetch(`${nextServer}/api/health`);
        const body = await response.json();
        if (!response.ok || !body.success) {
          throw new Error(body.detail || '服务端未就绪');
        }
        localStorage.setItem('autoResearch.server', nextServer);
        sessionTokens.current.clear();
        existingRuntimeAttachAttempts.current.clear();
        setMissingExistingRuntimeAccountId('');
        setAccounts((current) =>
          current.map((account) =>
            runtimeSessionOwner(account.runtime) === 'local'
              ? account
              : {
                  ...account,
                  runtime: {
                    logged_in: false,
                    session_owner: 'none',
                    last_error: '',
                    automation: emptyAutomation(),
                    account: null,
                  },
                },
          ),
        );
        setSession((current) =>
          runtimeSessionOwner(current?.runtime) === 'local' ? current : null,
        );
        setServerAddress(nextServer);
        setServer(nextServer);
        setServerConnectionRevision((current) => current + 1);
        setSelectedCareerRecords(null);
        return true;
      } catch (caught) {
        setError(`无法连接后端：${(caught as Error).message}`);
        return false;
      } finally {
        setBusy('');
      }
    },
    [serverAddress],
  );

  useEffect(() => {
    loadUMDB()
      .then(setUmaDatabase)
      .catch(() => undefined);
    let localPresets: Preset[] = [];
    try {
      const storedPresets = JSON.parse(
        getSharedStorageItem(LOCAL_PRESETS_KEY) || '[]',
      );
      if (Array.isArray(storedPresets)) {
        localPresets = storedPresets.map((preset: Preset) =>
          migratePresetSkillIdentifiers({
            ...preset,
            scenario_id: normalizeOnlineScenarioId(preset.scenario_id),
            fixed_event_choices: normalizeFixedEventChoices(
              preset.fixed_event_choices,
            ),
          }),
        );
      }
      const stored = JSON.parse(
        getSharedStorageItem(CAREER_SETTINGS_KEY) || '[]',
      );
      if (Array.isArray(stored)) {
        setCareerSettings(stored as CareerSetting[]);
      }
    } catch {
      setCareerSettings([]);
    }
    const presetMap = new Map(
      localPresets
        .filter((preset) => preset?.name)
        .map((preset) => [preset.name, preset]),
    );
    if (!presetMap.has(DEFAULT_PRESET_NAME)) {
      presetMap.set(DEFAULT_PRESET_NAME, createDefaultPreset());
    }
    const nextPresets = [
      presetMap.get(DEFAULT_PRESET_NAME) as Preset,
      ...[...presetMap.values()].filter(
        (preset) => preset.name !== DEFAULT_PRESET_NAME,
      ),
    ];
    setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
    setPresets(nextPresets);
    setPresetName((current) =>
      nextPresets.some((preset) => preset.name === current)
        ? current
        : DEFAULT_PRESET_NAME,
    );
  }, []);

  useEffect(() => {
    window.electron.autoResearch.credentials().then(setCaptured);
    loadAccounts().catch((caught) => setError((caught as Error).message));
    const unsubscribeCredential =
      window.electron.autoResearch.onCredentialCaptured((credential) => {
        setCaptured((current) => [
          credential,
          ...current.filter((item) => item.uid !== credential.uid),
        ]);
        loadAccounts().catch((caught) => setError((caught as Error).message));
      });
    const unsubscribeLoginProgress =
      window.electron.autoResearch.onLoginProgress((progress) => {
        setLoginProgress((current) =>
          current?.loginId === progress.loginId
            ? {
                ...current,
                stage: `local_${progress.stage}`,
                endpoint: '',
                detail: progress.detail,
              }
            : current,
        );
      });
    return () => {
      unsubscribeCredential();
      unsubscribeLoginProgress();
    };
  }, [loadAccounts]);

  useEffect(() => {
    const preset = presets.find((item) => item.name === presetName);
    if (!preset) return;
    if (presetDirtyRef.current) return;
    setScenarioId(normalizeOnlineScenarioId(preset.scenario_id));
    setRunningStyle(Number(preset.running_style ?? 0));
    setSkillSelections(
      normalizeSkillSelections(
        presetSkillRowsForEditor(preset.learn_skill_list),
        preset.learn_skill_group_labels,
      ),
    );
    setSkillLearningSettings(
      presetSkillSettingsForEditor(preset.learn_skill_settings),
    );
    setSkipDoubleCircle(Boolean(preset.skip_double_circle_unless_high_hint));
    setMaximizeSkillScoreAtEnd(Boolean(preset.maximize_skill_score_at_end));
    setSkillPurchaseTurns(normalizeTurnList(preset.skill_purchase_turns));
    setFixedEventChoices(
      normalizeFixedEventChoices(preset.fixed_event_choices),
    );
    setTargetAttributes(
      numberArray(preset.expect_attribute, DEFAULT_EXPECT_ATTRIBUTE),
    );
    setTargetAttributeStages(
      normalizeTargetAttributeStages(preset.target_attribute_stages),
    );
    setSelectedRaceIds(
      normalizeRaceSelection((preset.extra_race_list || []).map(Number), races),
    );
    setLoadedPresetKey(`${presetName}:${presetLoadRevision}`);
  }, [presetName, presets, races, presetLoadRevision]);

  useEffect(() => {
    if (!selectedAccountId) {
      setSession(null);
      return undefined;
    }
    const accountId = selectedAccountId;
    const restoreVersion = overviewRequestVersions.current.get(accountId) || 0;
    let cancelled = false;
    const isRestoreStale = () =>
      cancelled ||
      selectedAccountIdRef.current !== accountId ||
      activeConnectionAccountIdRef.current === accountId ||
      disconnectingAccountIdRef.current === accountId ||
      serverTaskHandoffAccountIdRef.current === accountId ||
      (overviewRequestVersions.current.get(accountId) || 0) !== restoreVersion;
    (async () => {
      if (isRestoreStale()) return;
      // A bearer means this renderer is already attached to a hosted runtime.
      // Local mode deliberately keeps no bearer at all.
      if (sessionTokens.current.has(accountId)) {
        if (isRestoreStale()) return;
        await window.electron.autoResearch.clearLocalSession(accountId);
        if (isRestoreStale()) return;
        setLocalAccountSessionStates((current) =>
          Object.fromEntries(
            Object.entries(current).map(([id, state]) => [
              id,
              state === 'ready' ? 'missing' : state,
            ]),
          ),
        );
        setAccounts((current) =>
          current.map((account) =>
            runtimeSessionOwner(account.runtime) === 'local'
              ? {
                  ...account,
                  runtime: {
                    logged_in: false,
                    session_owner: 'none',
                    last_error: '',
                    automation: emptyAutomation(),
                    account: null,
                  },
                }
              : account,
          ),
        );
        return;
      }

      // Restore the main-process local SID owner first. Once local mode exists,
      // ordinary page loads and local actions must not contact the hosted
      // server merely to rediscover ownership.
      try {
        const localSession =
          await window.electron.autoResearch.currentSession(accountId);
        if (isRestoreStale()) return;
        if (hasUsableLocalGameSession(localSession)) {
          await loadOverview(accountId);
          return;
        }
      } catch (caught) {
        if (!isRestoreStale()) setError((caught as Error).message);
        return;
      }

      // Reconnect the last successfully used server once on startup so its
      // existing task can restore the last account without a login click.
      // An explicit local-login request still follows the manual flow.
      const startupRestore = startupHostedRestore.current;
      if (
        !server &&
        !startupRestore.attempted &&
        startupRestore.accountId === accountId &&
        startupRestore.server &&
        !pendingLocalLoginRef.current
      ) {
        startupRestore.attempted = true;
        await connect(startupRestore.server);
        return;
      }

      // With no local SID, ask the hosted service whether a persisted task
      // already owns the account.
      if (server && !sessionTokens.current.has(accountId)) {
        try {
          const attached = await attachExistingRuntime(accountId);
          if (isRestoreStale()) return;
          if (attached) {
            if (
              pendingLocalLoginRef.current &&
              pendingLocalLoginAccountIdRef.current === accountId
            ) {
              clearPendingLocalLogin();
            }
            return;
          }
        } catch (caught) {
          if (!isRestoreStale()) setError((caught as Error).message);
          return;
        }
      }
      if (isRestoreStale()) return;
      if (
        server &&
        pendingLocalLoginRef.current &&
        pendingLocalLoginReady &&
        (!pendingLocalLoginAccountIdRef.current ||
          pendingLocalLoginAccountIdRef.current === accountId)
      ) {
        // `connect()` may have reconnected to the same URL, so this branch is
        // reached through serverConnectionRevision only after the attach check
        // above has established that no hosted task owns the account.
        clearPendingLocalLogin();
        await loginLocalAccount(accountId);
        return;
      }
      if (pendingLocalLoginRef.current && !pendingLocalLoginReady) return;
      if (isRestoreStale()) return;
      setLocalAccountSessionStates((current) => ({
        ...current,
        [accountId]: 'missing',
      }));
      setSession(null);
      updateRuntime(accountId, null);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    attachExistingRuntime,
    clearPendingLocalLogin,
    connect,
    loadOverview,
    loginLocalAccount,
    pendingLocalLoginReady,
    selectedAccountId,
    server,
    serverConnectionRevision,
    updateRuntime,
  ]);

  useEffect(() => {
    const intendedAccountId = pendingLocalLoginAccountIdRef.current;
    if (
      !pendingLocalLoginRef.current ||
      !intendedAccountId ||
      !selectedAccountId ||
      intendedAccountId === selectedAccountId
    ) {
      return;
    }
    clearPendingLocalLogin();
  }, [clearPendingLocalLogin, selectedAccountId]);

  useEffect(() => {
    if (
      dashboard?.account.career?.active &&
      error === '已有进行中的育成，不能重复开始'
    ) {
      setError('');
    }
  }, [dashboard?.account.career?.active, error]);

  useEffect(() => {
    if (
      !selectedAccountId ||
      (!selectedAccount?.runtime.logged_in &&
        localAccountSessionState !== 'ready') ||
      !['career', 'history', 'daily'].includes(activeTab)
    ) {
      return;
    }
    if (accountOptionsCache.current.has(selectedAccountId)) return;
    loadAccountOptions(selectedAccountId, false, {
      preferLocal:
        activeTab === 'daily' && localAccountSessionState === 'ready',
    }).catch((caught) => setError((caught as Error).message));
  }, [
    activeTab,
    loadAccountOptions,
    localAccountSessionState,
    serverHostedMode,
    selectedAccount?.runtime.logged_in,
    selectedAccountId,
  ]);

  useEffect(() => {
    const selectedSetting = careerSettings.find(
      (setting) => setting.id === selectedCareerSettingId,
    );
    if (
      selectedSetting &&
      selectedSetting.account_uid !== selectedAccount?.uid
    ) {
      setSelectedCareerSettingId('');
      setCareerSettingName('');
      setCareerPresetName('');
      setCareerSaveOpen(false);
    }
  }, [careerSettings, selectedAccount?.uid, selectedCareerSettingId]);

  useEffect(() => {
    setSession(null);
    setBusy('');
    setActiveToolApp(null);
    setSelectedCareerSettingId('');
    setCareerSettingName('');
    setCareerPresetName('');
    setCareerSaveOpen(false);
    setNewCareerSaveName('');
    setCloudCareerConfigIds(new Set());
    setSelectedCareerRecords(null);
    setDailyTasksOverview(null);
    setDailyTasksLoading(false);
    setDailyTasksLoadError('');
    setOfflineSetup(null);
    setOfflineSetupAccountId('');
    setOfflineScenarioId(0);
    setOfflineRunningStyle(0);
    setOfflineRaceDeckNum(0);
    setOfflineDesign(createOfflineDesign());
  }, [selectedAccountId]);

  useEffect(() => {
    if (
      activeTab !== 'daily' ||
      activeToolApp !== 'daily' ||
      !selectedAccountId ||
      localAccountSessionState !== 'ready'
    ) {
      return undefined;
    }
    void loadDailyTasks(selectedAccountId);
    return () => {
      dailyLoadVersion.current += 1;
      setDailyTasksLoading(false);
    };
  }, [
    activeTab,
    activeToolApp,
    loadDailyTasks,
    localAccountSessionState,
    selectedAccountId,
    serverConnectionRevision,
  ]);

  useEffect(() => {
    if (!selectedAccountId || !automationActive) return undefined;
    const token = sessionTokens.current.get(selectedAccountId);
    if (!token || !server) return undefined;
    const accountId = selectedAccountId;
    let cancelled = false;
    let retryDelay = 1000;
    let controller: AbortController | null = null;
    const handleStreamLine = (line: string) => {
      if (cancelled || !line.trim()) return;
      try {
        const event = JSON.parse(line) as {
          success?: boolean;
          automation?: AccountAutomation;
          account?: SessionAccount | null;
        };
        if (!event.automation) return;
        retryDelay = 1000;
        if (!automationHasSchedule(event.automation)) {
          releaseIdleHostedContext(accountId, event.automation).catch(
            (caught) => {
              if (cancelled || selectedAccountIdRef.current !== accountId)
                return;
              setError(
                `释放已完成的托管会话失败：${(caught as Error).message}`,
              );
            },
          );
          return;
        }
        commitAutomationStream(
          accountId,
          event.automation,
          event.account,
          'server',
        );
      } catch {
        // Ignore an incomplete or malformed stream record and keep reading.
      }
    };
    const connectStream = async () => {
      while (!cancelled) {
        controller = new AbortController();
        try {
          const response = await fetch(
            `${server}/api/account/career/schedule/stream`,
            {
              headers: { Authorization: `Bearer ${token}` },
              signal: controller.signal,
            },
          );
          if (!response.ok || !response.body) {
            throw new Error(`schedule stream HTTP ${response.status}`);
          }
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!cancelled) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines =
              `${buffer}${decoder.decode(value, { stream: true })}`.split('\n');
            buffer = lines.pop() || '';
            lines.forEach(handleStreamLine);
          }
        } catch (caught) {
          if ((caught as Error).name === 'AbortError' || cancelled) return;
        }
        if (!cancelled) {
          const currentRetryDelay = retryDelay;
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, currentRetryDelay);
          });
          retryDelay = Math.min(retryDelay * 2, 8000);
        }
      }
    };
    connectStream().catch(() => undefined);
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [
    automationActive,
    commitAutomationStream,
    releaseIdleHostedContext,
    selectedAccountId,
    server,
  ]);

  useEffect(() => {
    if (
      !selectedAccountId ||
      !sessionTokens.current.has(selectedAccountId) ||
      automationHasSchedule(automation)
    ) {
      return undefined;
    }
    const accountId = selectedAccountId;
    let cancelled = false;
    releaseIdleHostedContext(accountId, automation).catch((caught) => {
      if (cancelled || selectedAccountIdRef.current !== accountId) return;
      setError(`释放已完成的托管会话失败：${(caught as Error).message}`);
    });
    return () => {
      cancelled = true;
    };
  }, [automation, releaseIdleHostedContext, selectedAccountId]);

  useEffect(() => {
    if (!stoppingAccountId) return;
    const account = accounts.find((item) => item.id === stoppingAccountId);
    const accountRuntime =
      stoppingAccountId === selectedAccountId
        ? session?.runtime || account?.runtime
        : account?.runtime;
    const accountAutomation = accountRuntime?.automation;
    const accountRunner = runtimeRunner(accountRuntime);
    if (
      !accountRunner?.stopping &&
      (accountAutomation?.schedule?.paused || !accountAutomation?.schedule)
    ) {
      setStoppingAccountId('');
    }
  }, [accounts, selectedAccountId, session, stoppingAccountId]);

  useEffect(() => {
    if (!dashboard || !accountOptionsCache.current.has(selectedAccountId))
      return;
    if (cardId && !dashboard.umas.some((uma) => uma.id === cardId))
      setCardId(0);
    if (
      parent1 &&
      !dashboard.parents.some((parent) => parent.selection_id === parent1)
    ) {
      setParent1('');
    }
    if (
      parent2 &&
      !dashboard.parents.some((parent) => parent.selection_id === parent2)
    ) {
      setParent2('');
    }
    if (
      friendCardId &&
      !dashboard.supports.some((support) => support.id === friendCardId)
    ) {
      setFriendCardId(0);
    }
    if (deckId && !dashboard.decks.some((deck) => deck.id === deckId)) {
      setDeckId(0);
      setSupportCardIds([]);
    }
  }, [
    cardId,
    dashboard,
    deckId,
    friendCardId,
    parent1,
    parent2,
    selectedAccountId,
  ]);

  const addCredentials = async (credentials: CapturedCredential[]) => {
    if (!credentials.length) return;
    setBusy('credentials');
    setError('');
    try {
      await window.electron.autoResearch.saveAccounts(credentials);
      await loadAccounts();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const addManual = async () => {
    if (!manualUid.trim() || !manualAccessKey.trim()) {
      setError('请填写 uid 和 access_key');
      return;
    }
    await addCredentials([
      {
        uid: manualUid.trim(),
        accessKey: manualAccessKey.trim(),
        source: '手动填写',
        capturedAt: new Date().toISOString(),
      },
    ]);
    setManualUid('');
    setManualAccessKey('');
  };

  const addSmsAccount = async (credential: {
    uid: string;
    accessKey: string;
  }) => {
    await addCredentials([
      {
        ...credential,
        source: '短信登录',
        capturedAt: new Date().toISOString(),
      },
    ]);
    const localAccounts =
      (await window.electron.autoResearch.accounts()) as Array<
        Omit<Account, 'runtime'>
      >;
    const added = localAccounts.find(
      (account) => account.uid === credential.uid,
    );
    if (added) {
      setSelectedAccountId(added.id);
      localStorage.setItem(LAST_ACCOUNT_KEY, added.id);
    }
    setSuccessMessage(`已添加 B 站账号 UID ${credential.uid}`);
  };

  const copyAccountAccessKey = async (account: Account) => {
    try {
      const credential = (await window.electron.autoResearch.credential(
        account.id,
      )) as {
        accessKey: string;
      };
      await copyText(credential.accessKey);
      setSuccessMessage('access_key 已复制到剪贴板');
    } catch (caught) {
      setError(`复制 access_key 失败：${(caught as Error).message}`);
    }
  };

  const prepareAccountBeforeServer = async (accountId: string) => {
    setBusy(`prepare-${accountId}`);
    setError('');
    try {
      await window.electron.autoResearch.credential(accountId);
      setSelectedAccountId(accountId);
      localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const connectFromLoginSettings = async () => {
    if (!selectedAccountId) {
      setError('请先选择要登录的账号');
      return;
    }
    if (!(await prepareAccountBeforeServer(selectedAccountId))) return;
    if (
      pendingLocalLoginRef.current &&
      !pendingLocalLoginAccountIdRef.current
    ) {
      pendingLocalLoginAccountIdRef.current = selectedAccountId;
    }
    if (await connect()) {
      if (pendingLocalLoginRef.current) {
        setPendingLocalLoginReady(true);
      }
      setLoginSettingsOpen(false);
    }
  };

  const importUsersDb = async (file: File) => {
    setBusy('users-db');
    setError('');
    try {
      const content = await fileToBase64(file);
      await window.electron.autoResearch.importUsersDb(content);
      await loadAccounts();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
      setDragging(false);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) importUsersDb(file);
  };

  const accountAction = async (
    accountId: string,
    action: 'logout' | 'refresh',
  ) => {
    const connectionOperationId =
      action === 'refresh'
        ? `${action}-${accountId}-${Date.now()}-${Math.random().toString(36).slice(2)}`
        : '';
    if (
      connectionOperationId &&
      (activeLoginOperation.current || disconnectingAccountIdRef.current)
    ) {
      setError('另一个账号正在登录、刷新或退出，请等待当前操作完成');
      return;
    }
    if (
      action === 'logout' &&
      (activeLoginOperation.current || disconnectingAccountIdRef.current)
    ) {
      setError('另一个账号操作正在进行，请等待完成后再退出');
      return;
    }
    if (connectionOperationId) {
      activeLoginOperation.current = connectionOperationId;
      activeConnectionAccountIdRef.current = accountId;
    }
    if (action === 'logout') {
      disconnectingAccountIdRef.current = accountId;
      setDisconnectingAccountId(accountId);
    }
    if (connectionOperationId || action === 'logout') {
      overviewRequestVersions.current.set(
        accountId,
        (overviewRequestVersions.current.get(accountId) || 0) + 1,
      );
    }
    setBusy(`${action}-${accountId}`);
    setError('');
    try {
      let result: SessionResponse | null = null;
      if (action === 'refresh') {
        if (!sessionTokens.current.has(accountId)) {
          const attached = await attachExistingRuntime(accountId, true);
          if (!attached) {
            throw new Error('服务端没有该账号正在运行的托管任务');
          }
        }
        result = await accountRequest<SessionResponse>(
          accountId,
          '/api/account/overview',
        );
      } else {
        if (sessionTokens.current.has(accountId)) {
          await accountRequest(accountId, '/api/auth/logout', {
            method: 'POST',
            body: '{}',
          });
        }
        sessionTokens.current.delete(accountId);
      }
      if (result) {
        commitOverviewResponse(accountId, result);
      } else {
        accountOptionsCache.current.delete(accountId);
        setSession(null);
        updateRuntime(accountId, null);
      }
      setSelectedAccountId(accountId);
      if (action === 'logout') {
        if (localStorage.getItem(LAST_ACCOUNT_KEY) === accountId) {
          localStorage.removeItem(LAST_ACCOUNT_KEY);
        }
      } else if (result?.success) {
        localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      if (activeLoginOperation.current === connectionOperationId) {
        activeLoginOperation.current = '';
        activeConnectionAccountIdRef.current = '';
      }
      if (
        action === 'logout' &&
        disconnectingAccountIdRef.current === accountId
      ) {
        disconnectingAccountIdRef.current = '';
        setDisconnectingAccountId('');
      }
      setBusy('');
    }
  };

  const prepareServerTaskSubmission = async (accountId: string) => {
    if (!server) {
      setError('启动后台任务前，请先连接自动育成服务器');
      return false;
    }
    if (serverTaskHandoffAccountIdRef.current) {
      setError('另一个服务器任务正在提交，请等待完成');
      return false;
    }

    // This is an explicit ownership handoff, not an unknown account state to
    // recover. Invalidate any currentSession/attach/overview restoration that
    // started before the user chose to submit the hosted task.
    serverTaskHandoffAccountIdRef.current = accountId;
    overviewRequestVersions.current.set(
      accountId,
      (overviewRequestVersions.current.get(accountId) || 0) + 1,
    );
    invalidateOverviewResponses(accountId);

    // Hand the account over only after dropping Electron's client/SID, so it
    // cannot be used again after the server establishes its own session. A
    // stale local SID must never remain available as a fallback owner.
    try {
      await window.electron.autoResearch.clearLocalSession(accountId);
      setLocalAccountSessionStates((current) =>
        Object.fromEntries(
          Object.entries(current).map(([id, state]) => [
            id,
            state === 'ready' ? 'missing' : state,
          ]),
        ),
      );
      setAccounts((current) =>
        current.map((account) =>
          runtimeSessionOwner(account.runtime) === 'local'
            ? {
                ...account,
                runtime: {
                  logged_in: false,
                  session_owner: 'none',
                  last_error: '',
                  automation: emptyAutomation(),
                  account: null,
                },
              }
            : account,
        ),
      );
      if (selectedAccountIdRef.current === accountId) {
        setSession((current) =>
          current
            ? {
                ...current,
                runtime: {
                  ...(current.runtime || {}),
                  logged_in: false,
                  session_owner: 'none',
                  automation: emptyAutomation(),
                  account: null,
                },
                automation: emptyAutomation(),
              }
            : current,
        );
      }
    } catch (caught) {
      if (serverTaskHandoffAccountIdRef.current === accountId) {
        serverTaskHandoffAccountIdRef.current = '';
      }
      setError(`无法移交本地游戏会话：${(caught as Error).message}`);
      return false;
    }

    // Submission is the only point where local mode contacts the hosted
    // server again. The server returns a control token after persisting the
    // task and then owns all subsequent account operations.
    sessionTokens.current.delete(accountId);
    return true;
  };

  const submitServerTask = async (
    accountId: string,
    taskType: 'career' | 'idle_single_mode',
    payload: Record<string, unknown>,
    goal: ScheduleGoal,
    target: number,
  ) => {
    try {
      const rawPreset = payload.preset;
      const careerRequest = { ...payload };
      [
        'preset',
        'career_setting_id',
        'career_setting_name',
        'max_steps',
        'burn_clocks',
        'clock_use_limit',
      ].forEach((key) => delete careerRequest[key]);
      const submittedSchedule: ScheduleIntent = {
        cadence: repeatDaily ? 'daily' : 'once',
        start_time: repeatDaily
          ? scheduleStartTime
          : oneOffStartTime(scheduleTiming, scheduledStartAt),
        end_time: scheduleEndTime,
        daily_tasks: readLocalDailyTasks(
          accounts.find((account) => account.id === accountId)?.uid || '',
          defaultDailyTasksConfig(),
        ),
        items: [
          {
            id: `schedule-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            career_setting_id: String(payload.career_setting_id || ''),
            career_setting_name: String(payload.career_setting_name || ''),
            career_mode: taskType === 'idle_single_mode' ? 'offline' : 'online',
            goal,
            target: Math.max(1, target),
            max_steps: Math.max(1, Number(payload.max_steps || 2500)),
            burn_clocks: Boolean(payload.burn_clocks),
            clock_use_limit: Math.max(1, Number(payload.clock_use_limit || 1)),
            request: careerRequest,
            preset:
              rawPreset && typeof rawPreset === 'object'
                ? (rawPreset as Record<string, unknown>)
                : {},
          },
        ],
      };
      if (sessionTokens.current.has(accountId)) {
        return await accountRequest<SessionResponse>(
          accountId,
          '/api/account/career/schedule',
          {
            method: 'POST',
            body: JSON.stringify(submittedSchedule),
          },
        );
      }
      const credential = (await window.electron.autoResearch.credential(
        accountId,
      )) as { uid: string; accessKey: string };
      const submitted = await request<HostedControlResponse>(
        '/api/tasks/schedule',
        {
          method: 'POST',
          body: JSON.stringify({
            uid: credential.uid,
            access_key: credential.accessKey,
            schedule: submittedSchedule,
          }),
        },
      );
      sessionTokens.current.set(accountId, submitted.token);
      return submitted;
    } catch (submitError) {
      try {
        const attached = await attachExistingRuntime(accountId, true);
        if (attached) {
          return attached;
        }
      } catch (recheckError) {
        throw new Error(
          `任务提交异常，且无法确认服务器是否已经开始执行：${
            (recheckError as Error).message
          }；原始错误：${(submitError as Error).message}`,
        );
      }
      throw submitError;
    } finally {
      if (serverTaskHandoffAccountIdRef.current === accountId) {
        serverTaskHandoffAccountIdRef.current = '';
      }
    }
  };

  const exitAutoResearchLogin = async () => {
    if (selectedAccountId && sessionTokens.current.has(selectedAccountId)) {
      await accountAction(selectedAccountId, 'logout');
    } else if (selectedAccountId) {
      await logoutLocalAccount(selectedAccountId);
    }
    setServer('');
    setSession(null);
    setSelectedCareerRecords(null);
  };

  const refreshOptionsIndex = async () => {
    if (!selectedAccountId) return;
    setBusy('options-index');
    setError('');
    try {
      await loadAccountOptions(selectedAccountId, true);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught || ''));
    } finally {
      setBusy('');
    }
  };

  const refreshCurrentAccount = () => {
    if (!selectedAccountId) return;
    if (serverHostedMode) {
      accountAction(selectedAccountId, 'refresh').catch(() => undefined);
      return;
    }
    loginAndReadLatest(selectedAccountId).catch(() => undefined);
  };

  const openAccountAliasEditor = (account: Account) => {
    if (
      busy ||
      activeLoginOperation.current ||
      disconnectingAccountIdRef.current ||
      loginProgress
    ) {
      setError('账号连接或其他操作正在进行，请等待完成');
      return;
    }
    setDeletingAccountId('');
    setEditingAccountAliasId(account.id);
    setAccountAliasDraft(account.label || '');
    setError('');
  };

  const saveAccountAlias = async (label = accountAliasDraft) => {
    const account = accountsRef.current.find(
      (item) => item.id === editingAccountAliasId,
    );
    if (!account) {
      setEditingAccountAliasId('');
      setError('本地账号不存在');
      return;
    }
    const nextLabel = label.trim();
    if (nextLabel.length > 40) {
      setError('账号别名不能超过 40 个字符');
      return;
    }
    setBusy(`rename-${account.id}`);
    setError('');
    try {
      await window.electron.autoResearch.renameAccount(account.id, nextLabel);
      await loadAccounts();
      setEditingAccountAliasId('');
      setAccountAliasDraft('');
      setSuccessMessage(
        nextLabel ? `账号别名已修改为“${nextLabel}”` : '账号别名已清除',
      );
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const accountDeleteBlockedReason = (account: Account) => {
    if (automationHasSchedule(account.runtime.automation)) {
      return '账号正在养马或仍有待执行计划，请先停止任务';
    }
    if (activeLoginOperation.current || loginProgress) {
      return '账号连接操作正在进行，请等待完成';
    }
    if (disconnectingAccountIdRef.current || disconnectingAccountId) {
      return '账号正在退出，请等待完成';
    }
    if (busy) return '请等待当前操作完成';
    return '';
  };

  const openDeleteAccountDialog = (account: Account) => {
    const blockedReason = accountDeleteBlockedReason(account);
    if (blockedReason) {
      setError(blockedReason);
      return;
    }
    setEditingAccountAliasId('');
    setDeletingAccountId(account.id);
    setError('');
  };

  const deleteAccount = async (accountId: string) => {
    const account = accountsRef.current.find((item) => item.id === accountId);
    if (!account) {
      setDeletingAccountId('');
      setError('本地账号不存在');
      return;
    }
    const blockedReason = accountDeleteBlockedReason(account);
    if (blockedReason) {
      setDeletingAccountId('');
      setError(blockedReason);
      return;
    }
    setBusy(`delete-${accountId}`);
    setError('');
    try {
      if (sessionTokens.current.has(accountId)) {
        await accountRequest(accountId, '/api/auth/logout', {
          method: 'POST',
          body: '{}',
        }).catch(() => undefined);
        sessionTokens.current.delete(accountId);
      }
      accountOptionsCache.current.delete(accountId);
      accountOptionsRequests.current.delete(accountId);
      existingRuntimeAttachAttempts.current.delete(accountId);
      existingRuntimeAttachRequests.current.delete(accountId);
      idleHostedContextReleaseRequests.current.delete(accountId);
      overviewRequestVersions.current.delete(accountId);
      overviewResponseOrders.current.delete(accountId);
      await window.electron.autoResearch.deleteAccount(accountId);
      setLocalAccountSessionStates((current) => {
        const next = { ...current };
        delete next[accountId];
        return next;
      });
      if (selectedAccountIdRef.current === accountId) {
        setSelectedAccountId('');
        setSession(null);
      }
      if (localStorage.getItem(LAST_ACCOUNT_KEY) === accountId) {
        localStorage.removeItem(LAST_ACCOUNT_KEY);
      }
      await loadAccounts();
      setDeletingAccountId('');
      setSuccessMessage(
        `已删除“${account.label || `UID ${account.uid}`}”的本地账号信息`,
      );
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const resetAccount = async (accountId: string) => {
    const targetAccount = accountsRef.current.find(
      (account) => account.id === accountId,
    );
    const resettingLocalSession =
      runtimeSessionOwner(targetAccount?.runtime) === 'local' ||
      localAccountSessionStates[accountId] === 'ready';
    if (
      !window.confirm(
        resettingLocalSession
          ? '确定清除当前账号的 UmaShow 本地会话吗？这不会连接或修改托管服务器。'
          : '确定强制重置当前账号吗？这会停止自动操作，清除等待、运行计划、每日计划和服务端登录，但不会向游戏发送放弃育成请求。',
      )
    )
      return;
    if (resettingLocalSession) {
      await logoutLocalAccount(accountId);
      return;
    }
    if (activeLoginOperation.current || disconnectingAccountIdRef.current) {
      setError('账号连接操作正在进行，请等待完成后再重置');
      return;
    }
    const resetOperationId = `reset-${accountId}-${Date.now()}`;
    activeLoginOperation.current = resetOperationId;
    activeConnectionAccountIdRef.current = accountId;
    overviewRequestVersions.current.set(
      accountId,
      (overviewRequestVersions.current.get(accountId) || 0) + 1,
    );
    setBusy(`reset-${accountId}`);
    setError('');
    try {
      await accountRequest<{ success: boolean; reset: boolean }>(
        accountId,
        '/api/account/reset',
        { method: 'POST', body: '{}' },
      );
      sessionTokens.current.delete(accountId);
      accountOptionsCache.current.delete(accountId);
      setSession(null);
      updateRuntime(accountId, null);
      if (localStorage.getItem(LAST_ACCOUNT_KEY) === accountId) {
        localStorage.removeItem(LAST_ACCOUNT_KEY);
      }
    } catch (caught) {
      if (needsRelogin(caught)) {
        sessionTokens.current.delete(accountId);
        setSession(null);
        updateRuntime(accountId, null);
      }
      setError((caught as Error).message);
    } finally {
      if (activeLoginOperation.current === resetOperationId) {
        activeLoginOperation.current = '';
        activeConnectionAccountIdRef.current = '';
      }
      setBusy('');
    }
  };

  const togglePrioritySkill = (skill: AutoResearchSkill) => {
    const removing = skillPriorityNames.includes(skill.name);
    setSkillSelections((current) => {
      if (!removing) {
        return [
          ...current,
          {
            id: createSkillSelectionId(),
            label: '',
            skill_names: [skill.name],
          },
        ];
      }
      return current
        .map((entry) => ({
          ...entry,
          skill_names: entry.skill_names.filter((name) => name !== skill.name),
        }))
        .filter((entry) => entry.skill_names.length);
    });
    if (removing) {
      setSkillLearningSettings((settings) => {
        const next = { ...settings };
        delete next[skill.name];
        return next;
      });
      if (editingSkillSelection?.skill_names.includes(skill.name)) {
        setEditingSkillSelectionId('');
      }
    }
  };

  const addSkillGroup = (groupSkills: AutoResearchSkill[], label: string) => {
    const selected = new Set(skillPriorityNames);
    const names = Array.from(
      new Set(
        groupSkills
          .map((skill) => skill.name.trim())
          .filter((name) => name && !selected.has(name)),
      ),
    );
    if (!names.length) return;
    setSkillSelections((current) => [
      ...current,
      {
        id: createSkillSelectionId(),
        label: label.trim() || `技能组 ${current.length + 1}`,
        skill_names: names,
      },
    ]);
  };

  const reorderPrioritySkill = (source: string, target: string) => {
    if (!source || !target || source === target) return;
    setSkillSelections((current) => {
      const next = [...current];
      const sourceIndex = next.findIndex((entry) => entry.id === source);
      const targetIndex = next.findIndex((entry) => entry.id === target);
      if (sourceIndex < 0 || targetIndex < 0) return current;
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const updateSkillLearningSetting = (
    names: string[],
    update: Partial<SkillLearningSetting>,
  ) => {
    setSkillLearningSettings((current) => {
      const next = { ...current };
      names.forEach((name) => {
        const existing = current[name] || {
          min_hint_level: 0,
          learn_when_affordable: false,
          purchase_turns: [],
        };
        next[name] = {
          ...existing,
          ...update,
        };
      });
      return next;
    });
  };

  const skillSelectionSetting = (entry: SkillSelectionEntry) => {
    const settings = entry.skill_names.map(
      (name) =>
        skillLearningSettings[name] || {
          min_hint_level: 0,
          learn_when_affordable: false,
          purchase_turns: [],
        },
    );
    const first = settings[0];
    const mixed = settings.some(
      (setting) => JSON.stringify(setting) !== JSON.stringify(first),
    );
    return { setting: first, mixed };
  };

  const skillLearningConditionLabel = (entry: SkillSelectionEntry) => {
    const { setting, mixed } = skillSelectionSetting(entry);
    if (mixed) return '组内技能使用了不同的学习条件';
    const normalizedSetting = setting || {
      min_hint_level: 0,
      learn_when_affordable: false,
      purchase_turns: [],
    };
    const parts = [`Hint ≥ ${normalizedSetting.min_hint_level}`];
    if (normalizedSetting.learn_when_affordable) parts.push('PT 足够立即学习');
    if (normalizedSetting.purchase_turns.length) {
      parts.push(
        `独立时间：${normalizedSetting.purchase_turns.map(skillPurchaseTurnLabel).join('、')}`,
      );
    }
    return parts.join(' · ');
  };

  const raceById = useMemo(
    () => new Map(races.map((race) => [race.id, race])),
    [races],
  );

  const draftPreset = () => {
    return {
      name: presetName.trim(),
      scenario_id: scenarioId,
      running_style: runningStyle,
      learn_skill_list: skillSelections.map((entry) =>
        entry.skill_names.map(skillPresetTokenFromName),
      ),
      learn_skill_group_labels: skillSelections.map((entry) => entry.label),
      learn_skill_settings: Object.fromEntries(
        skillPriorityNames
          .filter((name) => skillLearningSettings[name])
          .map((name) => [
            skillPresetTokenFromName(name),
            skillLearningSettings[name],
          ]),
      ),
      learn_skill_blacklist: [],
      learn_skill_only_user_provided: true,
      skip_double_circle_unless_high_hint: skipDoubleCircle,
      maximize_skill_score_at_end: maximizeSkillScoreAtEnd,
      skill_purchase_turns: normalizeTurnList(skillPurchaseTurns),
      fixed_event_choices: normalizeFixedEventChoices(fixedEventChoices),
      expect_attribute: targetAttributes.map((value) =>
        Math.max(0, Math.trunc(value)),
      ),
      target_attribute_stages: normalizeTargetAttributeStages(
        targetAttributeStages,
      ),
      extra_race_list: normalizeRaceSelection(selectedRaceIds, races).sort(
        (leftId, rightId) => {
          const left = raceById.get(leftId);
          const right = raceById.get(rightId);
          if (left && right) return compareRaces(left, right);
          if (left) return -1;
          if (right) return 1;
          return leftId - rightId;
        },
      ),
    };
  };

  const presetDraftScope =
    presetEditorOpen &&
    loadedPresetKey === `${presetName}:${presetLoadRevision}`
      ? loadedPresetKey
      : null;
  const presetDraft = useFormDraft(
    presetDraftScope,
    presetDraftScope ? draftPreset() : null,
  );
  presetDirtyRef.current = presetDraft.dirty;
  const careerDraftScope = careerSaveOpen
    ? `${selectedAccountId}:${selectedCareerSettingId || 'new'}`
    : null;
  const careerDraft = useFormDraft(
    careerDraftScope,
    careerDraftScope
      ? {
          careerSettingName,
          careerPresetName,
          careerMode,
          cardId,
          deckId,
          supportCardIds,
          friendCardId,
          parent1,
          parent2,
          maxSteps,
          burnClocks,
          clockUseLimit,
          recoverTpWithItem,
          recoverTpWithJewels,
          offlineScenarioId,
          offlineRunningStyle,
          offlineRaceDeckNum,
          offlineDesign,
          offlineFactorSelection,
        }
      : null,
  );
  const careerDirty =
    careerSaveOpen && (careerDraft.dirty || !selectedCareerSettingId);
  const careerValidationErrors: Record<string, string> = {};
  if (!effectiveCardId) careerValidationErrors['career-uma'] = '请选择育成马娘';
  if (!effectiveParentId1 || !effectiveParentId2) {
    careerValidationErrors['career-parents'] = `请选择${[
      !effectiveParentId1 ? '继承马娘 1' : '',
      !effectiveParentId2 ? '继承马娘 2' : '',
    ]
      .filter(Boolean)
      .join('、')}`;
  }
  if (!effectiveDeckId)
    careerValidationErrors['career-support'] = '请选择支援卡组';
  if (!effectiveFriendCardId)
    careerValidationErrors['career-friend-support'] = '请选择好友支援卡';
  if (!continuingCurrentCareer && selectionConflict) {
    careerValidationErrors['career-support'] = selectionConflict;
  }
  if (careerMode === 'offline') {
    const scheduleError = offlineScheduleError({
      card_id: effectiveCardId,
      offline_scenario_id: offlineScenarioId,
      offline_race_deck_num: offlineRaceDeckNum,
      offline_design: offlineDesign,
    });
    if (scheduleError)
      careerValidationErrors['offline-career-setup'] = scheduleError;
  }

  const requestEditorLeave = (
    action: () => void,
    scope: 'preset' | 'career' | 'all' = 'all',
  ) => {
    const preset = scope !== 'career' && presetEditorOpen && presetDraft.dirty;
    const career = scope !== 'preset' && careerDirty;
    if (preset || career) setPendingLeave({ action, preset, career });
    else action();
  };

  useEffect(() => {
    if (!presetDraft.dirty && !careerDirty) return undefined;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [presetDraft.dirty, careerDirty]);

  const runCareer = async (mode: RunMode, target: number) => {
    if (!selectedAccountId || !dashboard?.account) return false;
    const idleSingleMode = currentIdleSingleMode;
    if (idleSingleMode?.active) {
      const stateLabel =
        idleSingleMode.state === 'playing'
          ? '进行中'
          : idleSingleMode.state === 'finished'
            ? '已完成，等待查看结果'
            : '结果已查看，等待游戏清理';
      setError(
        `当前存在离线自动育成「${idleSingleMode.name || '未知马娘'}」（${stateLabel}），暂不能启动普通自动育成。请先在游戏中处理该离线育成后刷新。`,
      );
      return false;
    }
    const boundPreset = presets.find(
      (preset) => preset.name === careerPresetName,
    );
    if (!boundPreset) {
      setError('这个养马详设绑定的预设不存在，请返回后重新创建详设');
      return false;
    }
    const active = dashboard.account.career?.active;
    if (active && !canContinueCurrentCareer) {
      setError(
        `当前育成与所选养马详设不一致：${careerConfigDifferences.join('、')}。请选择匹配的详设后继续，或放弃本次育成。`,
      );
      return false;
    }
    if (
      !active &&
      (!cardId || !deckId || !parent1 || !parent2 || !friendCardId)
    ) {
      setError('开始新育成前，请完整选择角色、卡组、好友支援和两位继承马娘');
      return false;
    }
    if (!active && selectionConflict) {
      setError(selectionConflict);
      return false;
    }
    if (!(await prepareServerTaskSubmission(selectedAccountId))) return false;
    setBusy('run');
    setError('');
    try {
      const result = await submitServerTask(
        selectedAccountId,
        'career',
        {
          card_id: effectiveCardId,
          support_card_ids: effectiveSupportCardIds,
          friend_viewer_id: 0,
          friend_card_id: effectiveFriendCardId,
          parent_id_1: effectiveParentId1,
          parent_id_2: effectiveParentId2,
          parent_1_viewer_id:
            selectedParent1?.viewer_id ||
            parentViewerIdFromSelection(effectiveParentKey1),
          parent_2_viewer_id:
            selectedParent2?.viewer_id ||
            parentViewerIdFromSelection(effectiveParentKey2),
          scenario_id: normalizeOnlineScenarioId(boundPreset.scenario_id),
          deck_id: effectiveDeckId || 1,
          use_tp: 30,
          recover_tp_with_item: recoverTpWithItem,
          recover_tp_with_jewels: recoverTpWithJewels,
          career_setting_id: selectedCareerSetting?.id || '',
          career_setting_name: selectedCareerSetting?.name || careerSettingName,
          career_config: selectedCareerSetting || {},
          preset_name: careerPresetName,
          preset: boundPreset,
          max_steps: maxSteps,
          burn_clocks: burnClocks,
          clock_use_limit: clockUseLimit,
          factor_selection: normalizeOfflineFactorSelection(
            offlineFactorSelection,
          ),
        },
        mode === 'queue' ? 'single' : mode,
        target,
      );
      commitOverviewResponse(selectedAccountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const resumeCareerWithSetting = async (
    setting: CareerSetting,
    mode: RunMode,
    target: number,
  ) => {
    if (!selectedAccountId || !activeCareer?.active) return false;
    const preset = presets.find((item) => item.name === setting.preset_name);
    if (!preset) {
      setError(`养马详设使用的预设不存在：${setting.preset_name}`);
      return false;
    }
    if (!careerSettingMatchesCurrent(setting, activeCareer)) {
      setError('当前育成与这个养马详设不一致，请重新登录后再选择');
      return false;
    }
    const busyKey = `resume-${setting.id}`;
    const currentDeck = dashboard?.decks.find(
      (deck) => deck.id === setting.deck_id,
    );
    const resumeSupportCardIds =
      activeCareer.support_card_ids?.length === 5
        ? activeCareer.support_card_ids
        : currentDeck?.support_card_ids.length === 5
          ? currentDeck.support_card_ids
          : setting.support_card_ids || [];
    if (!(await prepareServerTaskSubmission(selectedAccountId))) return false;
    setBusy(busyKey);
    setError('');
    try {
      const result = await submitServerTask(
        selectedAccountId,
        'career',
        {
          card_id: setting.card_id,
          support_card_ids: resumeSupportCardIds,
          friend_viewer_id: 0,
          friend_card_id: setting.friend_card_id,
          parent_id_1: setting.parent_id_1,
          parent_id_2: setting.parent_id_2,
          parent_1_viewer_id: parentViewerIdFromSelection(setting.parent_key_1),
          parent_2_viewer_id: parentViewerIdFromSelection(setting.parent_key_2),
          scenario_id: normalizeOnlineScenarioId(preset.scenario_id),
          deck_id: setting.deck_id || 1,
          use_tp: 30,
          recover_tp_with_item: setting.recover_tp_with_item,
          recover_tp_with_jewels: setting.recover_tp_with_jewels,
          career_setting_id: setting.id,
          career_setting_name: setting.name,
          career_config: setting,
          preset_name: setting.preset_name,
          preset,
          max_steps: setting.max_steps || 2500,
          burn_clocks: setting.burn_clocks,
          clock_use_limit: setting.clock_use_limit || 1,
          factor_selection: factorSelectionFromSetting(setting),
        },
        mode === 'queue' ? 'single' : mode,
        target,
      );
      setSelectedCareerSettingId(setting.id);
      setCareerSettingName(setting.name);
      commitOverviewResponse(selectedAccountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const stopCareer = async () => {
    if (!selectedAccountId) return;
    const accountId = selectedAccountId;
    setStoppingAccountId(accountId);
    setBusy('stop');
    setError('');
    try {
      const result = await accountRequest<SessionResponse>(
        accountId,
        '/api/account/career/schedule',
        {
          method: 'DELETE',
        },
      );
      invalidateOverviewResponses(accountId);
      commitOverviewResponse(accountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      await releaseIdleHostedContext(
        accountId,
        result.runtime?.automation || result.automation,
      );
    } catch (caught) {
      setStoppingAccountId('');
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const pauseCareerPlan = async () => {
    if (!selectedAccountId || runnerPaused) return;
    const accountId = selectedAccountId;
    setStoppingAccountId(accountId);
    setBusy('pause');
    setError('');
    try {
      const result = await accountRequest<SessionResponse>(
        accountId,
        '/api/account/career/schedule',
        { method: 'PATCH', body: JSON.stringify({ paused: true }) },
      );
      invalidateOverviewResponses(accountId);
      commitOverviewResponse(accountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
    } catch (caught) {
      setStoppingAccountId('');
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const closeCareerPlan = async () => {
    if (!selectedAccountId) return;
    if (!window.confirm('确定关闭当前计划吗？游戏中的当前育成不会被放弃。')) {
      return;
    }
    await stopCareer();
  };

  const resumeCareerPlan = async () => {
    if (!selectedAccountId || !runnerPaused) return;
    const accountId = selectedAccountId;
    setBusy('resume');
    setError('');
    try {
      const result = await accountRequest<SessionResponse>(
        accountId,
        '/api/account/career/schedule',
        { method: 'PATCH', body: JSON.stringify({ paused: false }) },
      );
      invalidateOverviewResponses(accountId);
      commitOverviewResponse(accountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const updateRunnerConfiguration = async (
    preset: Preset | undefined,
    mode: RunMode,
    target: number,
    careerOptions?: Pick<
      CareerSetting,
      | 'max_steps'
      | 'burn_clocks'
      | 'clock_use_limit'
      | 'recover_tp_with_item'
      | 'recover_tp_with_jewels'
      | 'factor_selection'
    >,
  ) => {
    if (!selectedAccountId) return false;
    if (!schedule || !schedule.revision) {
      setError('当前计划尚未同步完成，请稍后重试');
      return false;
    }
    if (!['single', 'continuous', 'count', 'jewel_drops'].includes(mode)) {
      setError('运行中请先选择单次、持续、完成次数或宝石目标');
      return false;
    }
    setBusy('update-schedule');
    setError('');
    try {
      const currentIndex = Math.max(0, observation?.current_index ?? 0);
      const nextItems = schedule.items.map((item, index) => {
        if (index !== currentIndex) return item;
        const nextMaxSteps =
          careerOptions?.max_steps ||
          activeAutomationSetting?.max_steps ||
          maxSteps;
        const nextBurnClocks =
          careerOptions?.burn_clocks ??
          activeAutomationSetting?.burn_clocks ??
          burnClocks;
        const nextClockUseLimit =
          careerOptions?.clock_use_limit ??
          item.clock_use_limit ??
          activeAutomationSetting?.clock_use_limit ??
          clockUseLimit;
        const nextRequest: Record<string, unknown> = {
          ...item.request,
          recover_tp_with_item:
            careerOptions?.recover_tp_with_item ??
            activeAutomationSetting?.recover_tp_with_item ??
            recoverTpWithItem,
          recover_tp_with_jewels:
            careerOptions?.recover_tp_with_jewels ??
            activeAutomationSetting?.recover_tp_with_jewels ??
            recoverTpWithJewels,
          factor_selection: normalizeOfflineFactorSelection(
            careerOptions?.factor_selection ||
              activeAutomationSetting?.factor_selection ||
              activeAutomationSetting?.offline_factor_selection ||
              offlineFactorSelection,
          ),
        };
        [
          'career_mode',
          'run_mode',
          'run_target',
          'max_steps',
          'burn_clocks',
          'clock_use_limit',
        ].forEach((key) => delete nextRequest[key]);
        return {
          ...item,
          goal: mode as ScheduleGoal,
          target,
          max_steps: nextMaxSteps,
          burn_clocks: nextBurnClocks,
          clock_use_limit: nextClockUseLimit,
          request: nextRequest,
          preset: preset || item.preset,
        };
      });
      const result = await accountRequest<SessionResponse>(
        selectedAccountId,
        '/api/account/career/schedule',
        {
          method: 'PUT',
          body: JSON.stringify({
            cadence: controlRepeatDaily ? 'daily' : 'once',
            start_time: controlRepeatDaily
              ? controlScheduleStartTime
              : oneOffStartTime(controlScheduleTiming, controlScheduledStartAt),
            end_time: controlScheduleEndTime,
            daily_tasks: readLocalDailyTasks(
              selectedAccount?.uid || '',
              defaultDailyTasksConfig(),
            ),
            items: nextItems,
            expected_revision: schedule.revision,
          }),
        },
      );
      commitOverviewResponse(selectedAccountId, result);
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const updateRunningAutomation = async () => {
    if (
      !controlRepeatDaily &&
      controlScheduleTiming === 'scheduled' &&
      !scheduledDateTimeIsFuture(controlScheduledStartAt)
    ) {
      setError('请选择晚于当前时间的定时启动日期和时间');
      return;
    }
    const target =
      controlRunMode === 'count'
        ? Math.max(1, controlRunCountTarget)
        : controlRunMode === 'jewel_drops'
          ? Math.max(1, controlJewelDropTarget)
          : 1;
    if (offlinePlanActive) {
      await updateRunnerConfiguration(undefined, controlRunMode, target);
      return;
    }
    const presetNameForRunner =
      activeAutomationSetting?.preset_name ||
      String(runner?.preset || '') ||
      careerPresetName;
    const preset = presets.find((item) => item.name === presetNameForRunner);
    if (!preset) {
      setError('当前自动育成绑定的预设不存在');
      return;
    }
    await updateRunnerConfiguration(preset, controlRunMode, target);
  };

  const abandonCareer = async () => {
    if (!selectedAccountId || !dashboard?.account.career?.active) return;
    if (serverHostedMode) {
      setError('服务器托管期间不能使用本地 SID 放弃育成，请先暂停当前计划');
      return;
    }
    const accountId = selectedAccountId;
    if (
      !window.confirm('确定放弃当前育成吗？本次育成会立即结束，且无法恢复。')
    ) {
      return;
    }
    setBusy('abandon');
    setError('');
    try {
      const result =
        await window.electron.autoResearch.abandonCareer(accountId);
      if (!result?.careerDeleted) {
        throw new Error('本地放弃育成后未能确认游戏状态');
      }
      invalidateOverviewResponses(accountId);
      setSession((current) =>
        current?.dashboard
          ? {
              ...current,
              dashboard: {
                ...current.dashboard,
                account: { ...current.dashboard.account, career: null },
              },
            }
          : current,
      );
      setAccounts((current) =>
        current.map((account) =>
          account.id === accountId && account.runtime.account
            ? {
                ...account,
                runtime: {
                  ...account.runtime,
                  account: { ...account.runtime.account, career: null },
                },
              }
            : account,
        ),
      );
      setCareerSaveOpen(false);
      setSelectedCareerSettingId('');
      setCareerSettingName('');
      setCareerPresetName('');
      setOfflineSetup(null);
      setOfflineSetupAccountId('');
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const refreshIdleSingleMode = async () => {
    if (!selectedAccountId) return;
    if (!serverHostedMode) {
      await loadOverview(selectedAccountId).catch((caught) =>
        setError((caught as Error).message),
      );
      return;
    }
    setBusy('idle-single-mode-refresh');
    setError('');
    try {
      const result = await accountRequest<SessionResponse>(
        selectedAccountId,
        '/api/account/overview',
      );
      commitOverviewResponse(selectedAccountId, result);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const abandonLocalIdleSingleMode = async (
    accountId: string,
    currentTurn: number,
  ) =>
    (await window.electron.autoResearch.abandonIdleSingleMode(
      accountId,
      currentTurn,
    )) as SessionResponse;

  const abandonIdleSingleMode = async () => {
    if (!selectedAccountId || !currentIdleSingleMode?.active) {
      return;
    }
    if (!localSessionMode && localAccountSessionState !== 'ready') {
      setError('放弃离线自动育成仅支持 UmaShow 本地会话');
      return;
    }
    if (
      !window.confirm(
        '确定放弃离线自动育成吗？本次育成会立即结束，且无法恢复。',
      )
    ) {
      return;
    }
    setBusy('idle-single-mode-abandon');
    setError('');
    try {
      const result = await abandonLocalIdleSingleMode(
        selectedAccountId,
        Number(currentIdleSingleMode.current_turn || 0),
      );
      commitOverviewResponse(selectedAccountId, result);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  };

  const syncCareerSetting = async (
    setting: CareerSetting,
    availablePresets = presets,
  ) => {
    if (!selectedAccountId || !server) return false;
    const credential = (await window.electron.autoResearch.credential(
      selectedAccountId,
    )) as { uid: string; accessKey: string };
    const result = await request<{
      success: boolean;
      config: CloudCareerConfig;
    }>('/api/account/configuration/career/upsert', {
      method: 'POST',
      body: JSON.stringify({
        uid: credential.uid,
        access_key: credential.accessKey,
        config_id: setting.id,
        name: setting.name,
        payload: {
          setting: structuredClone(setting),
          preset:
            setting.mode === 'offline'
              ? undefined
              : availablePresets.find(
                  (preset) => preset.name === setting.preset_name,
                ),
        },
      }),
    });
    setCloudCareerConfigIds((current) => {
      const next = new Set(current);
      next.add(result.config.config_id);
      return next;
    });
    return true;
  };

  const savePreset = async () => {
    if (
      !presetEditorOpen ||
      !presets.some((preset) => preset.name === presetName)
    ) {
      setError('请先从预设槽位界面选择一个预设');
      return false;
    }
    setBusy('preset');
    try {
      const preset = draftPreset();
      const nextPresets = presets.map((item) =>
        item.name === preset.name ? preset : item,
      );
      setPresets(nextPresets);
      setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
      presetDraft.markSaved();
      presetDirtyRef.current = false;
      try {
        for (const setting of careerSettings.filter(
          (item) =>
            item.account_uid === selectedAccount?.uid &&
            item.mode !== 'offline' &&
            item.preset_name === preset.name,
        )) {
          await syncCareerSetting(setting, nextPresets);
        }
      } catch (caught) {
        setPresetSyncError(true);
        setError(
          `预设已保存到本地，但云端同步失败：${(caught as Error).message}`,
        );
        return false;
      }
      const runnerPresetName =
        activeAutomationSetting?.preset_name || String(runner?.preset || '');
      if (automationActive && runnerPresetName === preset.name) {
        const target =
          controlRunMode === 'count'
            ? Math.max(1, controlRunCountTarget)
            : controlRunMode === 'jewel_drops'
              ? Math.max(1, controlJewelDropTarget)
              : 1;
        if (
          !(await updateRunnerConfiguration(preset, controlRunMode, target))
        ) {
          setPresetSyncError(true);
          return false;
        }
      }
      setError('');
      setPresetSyncError(false);
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const exportPreset = (preset: Preset) => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            format: 'umashow-autoresearch-preset',
            version: 1,
            preset,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${preset.name.replace(/[<>:"/\\|?*]+/g, '_') || '预设'}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importPreset = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const raw = parsed?.preset ?? parsed;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('文件中没有可用的预设数据');
      }
      const requestedName = String(
        raw.name || file.name.replace(/\.json$/i, ''),
      ).trim();
      const baseName = requestedName || '导入预设';
      let name = baseName;
      let suffix = 2;
      const existingNames = new Set(presets.map((preset) => preset.name));
      while (existingNames.has(name)) {
        name = `${baseName} (${suffix})`;
        suffix += 1;
      }
      const importedPreset = migratePresetSkillIdentifiers({
        ...createDefaultPreset(name),
        ...(raw as Partial<Preset>),
        name,
        scenario_id: normalizeOnlineScenarioId(raw.scenario_id),
        fixed_event_choices: normalizeFixedEventChoices(
          raw.fixed_event_choices,
        ),
      });
      const nextPresets = [...presets, importedPreset];
      setPresets(nextPresets);
      setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
      setPresetName(name);
      setPresetEditorOpen(true);
      setPresetSyncError(false);
      setError('');
    } catch (caught) {
      setError(`预设导入失败：${(caught as Error).message}`);
    }
  };

  const navigateToTab = (tab: AutoResearchTab, target?: string) => {
    requestEditorLeave(() => {
      if (tab === 'presets') {
        if (target) {
          const selectedName = presets.some(
            (preset) => preset.name === presetName,
          )
            ? presetName
            : DEFAULT_PRESET_NAME;
          setPresetName(selectedName);
          setPresetEditorOpen(true);
        } else {
          setPresetEditorOpen(false);
        }
      }
      if (tab === 'daily' && activeTab === 'daily') {
        setActiveToolApp(null);
      }
      setActiveTab(tab);
      setPresetEditorOpen(false);
      if (target) {
        window.setTimeout(() => scrollToSection(target), 0);
      }
    }, 'all');
  };

  const openPresetEditor = (name: string) => {
    if (!presets.some((preset) => preset.name === name)) return;
    setPresetName(name);
    setPresetEditorOpen(true);
    setPresetSyncError(false);
    setError('');
  };

  const createPresetSlot = () => {
    const name = newPresetName.trim();
    if (!name) {
      setError('请先填写新预设名称');
      return;
    }
    if (presets.some((preset) => preset.name === name)) {
      setError(`预设“${name}”已经存在`);
      return;
    }
    const nextPresets = [...presets, createDefaultPreset(name)];
    setPresets(nextPresets);
    setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
    setPresetName(name);
    setPresetEditorOpen(true);
    setPresetSyncError(false);
    setNewPresetName('');
    setError('');
  };

  const renamePreset = (currentName: string, nextName: string) => {
    const name = nextName.trim();
    if (currentName === DEFAULT_PRESET_NAME) return true;
    if (!name) {
      setError('预设名称不能为空');
      return false;
    }
    if (name === currentName) return true;
    if (presets.some((preset) => preset.name === name)) {
      setError(`预设“${name}”已经存在`);
      return false;
    }
    const nextPresets = presets.map((preset) =>
      preset.name === currentName ? { ...preset, name } : preset,
    );
    setPresets(nextPresets);
    setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));

    const nextCareerSettings = careerSettings.map((setting) =>
      setting.preset_name === currentName
        ? { ...setting, preset_name: name }
        : setting,
    );
    setCareerSettings(nextCareerSettings);
    setSharedStorageItem(
      CAREER_SETTINGS_KEY,
      JSON.stringify(nextCareerSettings),
    );

    if (presetName === currentName) setPresetName(name);
    if (careerPresetName === currentName) setCareerPresetName(name);
    setError('');
    return true;
  };

  const deletePreset = (requestedName = presetName) => {
    const name = requestedName.trim();
    if (!name) return;
    if (name === DEFAULT_PRESET_NAME) {
      setError('默认预设用于兜底，不能删除');
      return;
    }
    const referencedSettings = careerSettings.filter(
      (setting) => setting.preset_name === name,
    );
    if (referencedSettings.length) {
      setError(
        `“${name}”仍被 ${referencedSettings.length} 个养马详设使用。请先到“自动育成”中删除这些详设。`,
      );
      return;
    }
    if (careerSaveOpen && careerPresetName === name) {
      setError('当前正在编辑的养马详设已绑定这个预设，请先返回详设选择界面');
      return;
    }
    if (!window.confirm(`确定删除预设“${name}”吗？`)) return;
    const nextPresets = presets.filter((preset) => preset.name !== name);
    setPresets(nextPresets);
    setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
    setPresetName(DEFAULT_PRESET_NAME);
    setPresetEditorOpen(false);
    setError('');
  };

  const persistCareerSettings = (nextSettings: CareerSetting[]) => {
    setCareerSettings(nextSettings);
    setSharedStorageItem(CAREER_SETTINGS_KEY, JSON.stringify(nextSettings));
  };

  const uploadCareerSetting = async (settingId: string) => {
    if (!selectedAccountId || !server) {
      setError('上传详设前，请先连接自动育成服务器');
      return;
    }
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting) return;
    const busyKey = `career-cloud-upload:${setting.id}`;
    setBusy(busyKey);
    setError('');
    setSuccessMessage('');
    try {
      await syncCareerSetting(setting);
      setSuccessMessage(`详设“${setting.name}”已上传到云端`);
    } catch (caught) {
      setError(`详设上传失败：${(caught as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const downloadCareerSetting = async (records: CareerSessionRecord[]) => {
    const record = records.find(
      (item) => item.career_setting_snapshot?.setting,
    );
    const snapshot = record?.career_setting_snapshot;
    const storedSetting = snapshot?.setting as CareerSetting | undefined;
    if (!record || !storedSetting || !selectedAccount) return;

    const settingId =
      String(storedSetting.id || record.career_setting_id || '').trim() ||
      `${selectedAccount.uid}-${Date.now()}`;
    if (careerSettings.some((setting) => setting.id === settingId)) {
      setSuccessMessage('UmaShow 中已经有这个详设');
      return;
    }

    const busyKey = `history-setting-download:${settingId}`;
    setBusy(busyKey);
    setError('');
    setSuccessMessage('');
    try {
      const mode = storedSetting.mode === 'offline' ? 'offline' : 'online';
      let importedPresetName = storedSetting.preset_name;
      const rawPreset = snapshot?.preset as Partial<Preset> | undefined;
      if (mode === 'online' && rawPreset?.name) {
        const existingPreset = presets.find(
          (preset) => preset.name === rawPreset.name,
        );
        const samePreset =
          existingPreset &&
          JSON.stringify(existingPreset) === JSON.stringify(rawPreset);
        let importedPreset = existingPreset;
        if (!samePreset) {
          let importedName = rawPreset.name;
          let suffix = 2;
          const existingNames = new Set(presets.map((preset) => preset.name));
          while (existingNames.has(importedName)) {
            importedName = `${rawPreset.name} (${suffix})`;
            suffix += 1;
          }
          importedPreset = migratePresetSkillIdentifiers({
            ...createDefaultPreset(importedName),
            ...rawPreset,
            name: importedName,
            scenario_id: normalizeOnlineScenarioId(rawPreset.scenario_id),
            fixed_event_choices: normalizeFixedEventChoices(
              rawPreset.fixed_event_choices,
            ),
          });
          const nextPresets = [...presets, importedPreset];
          setPresets(nextPresets);
          setSharedStorageItem(LOCAL_PRESETS_KEY, JSON.stringify(nextPresets));
        }
        importedPresetName = importedPreset?.name || rawPreset.name;
      }

      const setting: CareerSetting = {
        ...structuredClone(storedSetting),
        id: settingId,
        name:
          String(record.career_setting_name || storedSetting.name).trim() ||
          '记录详设',
        account_uid: selectedAccount.uid,
        mode,
        preset_name: mode === 'online' ? importedPresetName : '',
        updated_at: new Date().toISOString(),
      };
      persistCareerSettings([
        setting,
        ...careerSettings.filter((item) => item.id !== setting.id),
      ]);
      setCloudCareerConfigIds((current) => {
        const next = new Set(current);
        next.add(setting.id);
        return next;
      });
      setSuccessMessage(`已下载详设“${setting.name}”`);
    } catch (caught) {
      setError(`详设下载失败：${(caught as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const closeCareerEditor = () => {
    requestEditorLeave(() => {
      if (!selectedCareerSettingId) {
        setCareerSettingName('');
        setCareerPresetName('');
      }
      setCareerSaveOpen(false);
      setOfflineSetup(null);
      setOfflineSetupAccountId('');
      setError('');
    }, 'career');
  };

  useAndroidBack(
    loginSettingsOpen,
    closeLoginSettings,
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(localLoginConfirmationAccountId),
    () => finishLocalLoginConfirmation(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(editingAccountAliasId),
    () => {
      if (busy !== `rename-${editingAccountAliasId}`) {
        setEditingAccountAliasId('');
      }
    },
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(deletingAccountId),
    () => {
      if (busy !== `delete-${deletingAccountId}`) {
        setDeletingAccountId('');
      }
    },
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    appendPlanPickerOpen,
    () => setAppendPlanPickerOpen(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    runDialogOpen,
    () => {
      setRunDialogOpen(false);
      setPendingRun(null);
    },
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(editingSkillSelectionId),
    () => setEditingSkillSelectionId(''),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(selectedCareerRecords?.length),
    () => setSelectedCareerRecords(null),
    ANDROID_BACK_PRIORITY.SUBPAGE,
  );
  useAndroidBack(
    careerSaveOpen,
    closeCareerEditor,
    ANDROID_BACK_PRIORITY.SUBPAGE,
  );
  useAndroidBack(
    presetEditorOpen,
    () => requestEditorLeave(() => setPresetEditorOpen(false), 'preset'),
    ANDROID_BACK_PRIORITY.SUBPAGE,
  );
  useAndroidBack(
    activeTab !== 'career',
    () => setActiveTab('career'),
    ANDROID_BACK_PRIORITY.TAB,
  );

  const editCareerPreset = () => {
    if (careerMode === 'offline') {
      setError('离线详设不使用本地预设');
      return;
    }
    if (
      !careerPresetName ||
      !presets.some((preset) => preset.name === careerPresetName)
    ) {
      setError('这个养马详设绑定的预设不存在');
      return;
    }
    setPresetName(careerPresetName);
    setPresetEditorOpen(true);
    setActiveTab('career');
    window.setTimeout(() => scrollToSection('preset-basic'), 0);
    setError('');
  };

  const editPresetForCareerSetting = (settingId: string) => {
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting) {
      setError('所选养马详设不存在');
      return;
    }
    if (setting.mode === 'offline') {
      setError('离线详设不使用本地预设');
      return;
    }
    if (!presets.some((preset) => preset.name === setting.preset_name)) {
      setError(`养马详设绑定的预设不存在：${setting.preset_name}`);
      return;
    }
    applyCareerSetting(setting.id);
    setPresetName(setting.preset_name);
    setPresetEditorOpen(true);
    setActiveTab('career');
    window.setTimeout(() => scrollToSection('preset-basic'), 0);
    setError('');
  };

  const applyCareerSetting = (settingId: string) => {
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting) return;
    const mode = setting.mode === 'offline' ? 'offline' : 'online';
    if (
      mode === 'online' &&
      !presets.some((preset) => preset.name === setting.preset_name)
    ) {
      setError(`养马详设绑定的预设不存在：${setting.preset_name}`);
      return;
    }
    setSelectedCareerSettingId(settingId);
    setCareerMode(mode);
    setCareerSettingName(setting.name);
    setPresetName(setting.preset_name);
    setCareerPresetName(setting.preset_name);
    setCardId(setting.card_id);
    setDeckId(setting.deck_id);
    setSupportCardIds(setting.support_card_ids || []);
    setFriendCardId(
      setting.friend_card_id ||
        Number(setting.friend_key?.split(':').pop()) ||
        0,
    );
    setParent1(
      setting.parent_key_1 ||
        dashboard?.parents.find(
          (parent) =>
            parent.source === 'own' &&
            parent.instance_id === setting.parent_id_1,
        )?.selection_id ||
        '',
    );
    setParent2(
      setting.parent_key_2 ||
        dashboard?.parents.find(
          (parent) =>
            parent.source === 'own' &&
            parent.instance_id === setting.parent_id_2,
        )?.selection_id ||
        '',
    );
    setMaxSteps(setting.max_steps || 2500);
    setBurnClocks(Boolean(setting.burn_clocks));
    setClockUseLimit(Math.max(1, Number(setting.clock_use_limit || 1)));
    setRecoverTpWithItem(Boolean(setting.recover_tp_with_item));
    setRecoverTpWithJewels(Boolean(setting.recover_tp_with_jewels));
    setOfflineSetup(null);
    setOfflineSetupAccountId('');
    setOfflineScenarioId(Number(setting.offline_scenario_id || 0));
    setOfflineRunningStyle(Number(setting.running_style || 0));
    setOfflineRaceDeckNum(Number(setting.offline_race_deck_num || 0));
    setOfflineDesign(normalizeOfflineDesign(setting.offline_design));
    setOfflineFactorSelection(
      setting.mode === 'offline'
        ? normalizeOfflineFactorSelection(offlineFactorsFromSetting(setting))
        : factorSelectionFromSetting(setting),
    );
    setCareerSaveOpen(true);
  };

  const createCareerSave = (goal: OfflineDesign['goal'] = 'breeding') => {
    const name = newCareerSaveName.trim();
    if (!name) {
      setError('请先填写新详设名称');
      return;
    }
    setSelectedCareerSettingId('');
    setCareerMode('offline');
    setCareerSettingName(name);
    setCareerPresetName('');
    setCardId(0);
    setDeckId(0);
    setSupportCardIds([]);
    setFriendCardId(0);
    setParent1('');
    setParent2('');
    setMaxSteps(2500);
    setBurnClocks(false);
    setClockUseLimit(1);
    setRecoverTpWithItem(false);
    setRecoverTpWithJewels(false);
    setOfflineSetup(null);
    setOfflineSetupAccountId('');
    setOfflineScenarioId(
      goal === 'breeding'
        ? defaultLocalScenario(dashboard?.offline_scenarios)
        : 5,
    );
    setOfflineRunningStyle(0);
    setOfflineRaceDeckNum(0);
    setOfflineDesign(createOfflineDesign(goal));
    setOfflineFactorSelection(createDefaultOfflineFactorSelection());
    setCareerSaveOpen(true);
    setNewCareerSaveName('');
    setError('');
  };

  const renameCareerSetting = (settingId: string, nextName: string) => {
    const name = nextName.trim();
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting || !name || name === setting.name) return;
    persistCareerSettings(
      careerSettings.map((item) =>
        item.id === settingId ? { ...item, name } : item,
      ),
    );
    if (selectedCareerSettingId === settingId) setCareerSettingName(name);
    setError('');
  };

  const saveCareerSetting = async () => {
    if (!selectedAccount || !dashboard) return false;
    const name = careerSettingName.trim();
    if (!name) {
      setError('养马详设名称不能为空，请返回详设界面修改');
      return false;
    }
    if (
      careerMode === 'online' &&
      (!careerPresetName ||
        !presets.some((preset) => preset.name === careerPresetName))
    ) {
      setError('这个养马详设绑定的预设不存在，请返回后重新创建详设');
      return false;
    }
    const firstMissing = Object.entries(careerValidationErrors)[0];
    if (firstMissing) {
      setCareerValidationVisible(true);
      setError(firstMissing[1]);
      window.requestAnimationFrame(() => {
        const field = document.getElementById(firstMissing[0]);
        field?.scrollIntoView({
          behavior: motionScrollBehavior(),
          block: 'center',
        });
        field
          ?.querySelector<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
          )
          ?.focus({ preventScroll: true });
      });
      return false;
    }
    const existing = careerSettings.find(
      (setting) => setting.id === selectedCareerSettingId,
    );
    const boundPresetName =
      careerMode === 'offline' ? '' : existing?.preset_name || careerPresetName;
    const boundPreset = presets.find(
      (preset) => preset.name === boundPresetName,
    );
    const setting: CareerSetting = {
      id: existing?.id || `${selectedAccount.uid}-${Date.now()}`,
      name,
      account_uid: selectedAccount.uid,
      mode: careerMode,
      preset_name: boundPresetName,
      card_id: effectiveCardId,
      deck_id: effectiveDeckId,
      deck_name: selectedDeck?.name || existing?.deck_name,
      support_card_ids: [...effectiveSupportCardIds],
      friend_card_id: effectiveFriendCardId,
      friend_support_name:
        selectedFriendSupport?.name ||
        dashboard.friends.find(
          (friend) => friend.support_card_id === effectiveFriendCardId,
        )?.support_name ||
        existing?.friend_support_name,
      parent_id_1: effectiveParentId1,
      parent_id_2: effectiveParentId2,
      parent_key_1: effectiveParentKey1,
      parent_key_2: effectiveParentKey2,
      parent_1_snapshot: selectedParent1
        ? {
            card_id: selectedParent1.card_id,
            name: selectedParent1.name,
            rarity: selectedParent1.rarity,
            race_cloth_id: selectedParent1.race_cloth_id,
          }
        : existing?.parent_1_snapshot,
      parent_2_snapshot: selectedParent2
        ? {
            card_id: selectedParent2.card_id,
            name: selectedParent2.name,
            rarity: selectedParent2.rarity,
            race_cloth_id: selectedParent2.race_cloth_id,
          }
        : existing?.parent_2_snapshot,
      scenario_id:
        careerMode === 'online'
          ? normalizeOnlineScenarioId(boundPreset?.scenario_id)
          : undefined,
      offline_scenario_id:
        careerMode === 'offline' ? offlineScenarioId : undefined,
      running_style: careerMode === 'offline' ? offlineRunningStyle : undefined,
      max_steps: maxSteps,
      burn_clocks: burnClocks,
      clock_use_limit: clockUseLimit,
      recover_tp_with_item: recoverTpWithItem,
      recover_tp_with_jewels: recoverTpWithJewels,
      offline_race_deck_num:
        careerMode === 'offline' ? offlineRaceDeckNum : undefined,
      offline_design: careerMode === 'offline' ? offlineDesign : undefined,
      factor_selection: normalizeOfflineFactorSelection(offlineFactorSelection),
      updated_at: new Date().toISOString(),
    };
    const nextSettings = [
      setting,
      ...careerSettings.filter((item) => item.id !== setting.id),
    ];
    persistCareerSettings(nextSettings);
    careerDraft.markSaved();
    setCareerValidationVisible(false);
    setSelectedCareerSettingId(setting.id);
    setError('');
    setSuccessMessage('');
    setBusy('career-save');
    try {
      const uploaded = await syncCareerSetting(setting);
      setSuccessMessage(
        uploaded
          ? `详设“${setting.name}”及绑定预设已保存并同步到云端`
          : `详设“${setting.name}”已保存到本地，连接服务器后可上传`,
      );
    } catch (caught) {
      setError(
        `详设已保存到本地，但云端同步失败：${(caught as Error).message}`,
      );
      return false;
    } finally {
      setBusy('');
    }
    return true;
  };

  const saveAndApplyCareerSetting = async () => {
    if (!(await saveCareerSetting())) return;
    const preset = presets.find((item) => item.name === careerPresetName);
    if (!preset) {
      setError('这个养马详设绑定的预设不存在');
      return;
    }
    const target =
      controlRunMode === 'count'
        ? Math.max(1, controlRunCountTarget)
        : controlRunMode === 'jewel_drops'
          ? Math.max(1, controlJewelDropTarget)
          : 1;
    await updateRunnerConfiguration(preset, controlRunMode, target, {
      max_steps: maxSteps,
      burn_clocks: burnClocks,
      clock_use_limit: clockUseLimit,
      recover_tp_with_item: recoverTpWithItem,
      recover_tp_with_jewels: recoverTpWithJewels,
      factor_selection: normalizeOfflineFactorSelection(offlineFactorSelection),
    });
  };

  const offlineSelectionRequest = (scenarioOverride?: number) => ({
    card_id: effectiveCardId,
    support_card_ids: effectiveSupportCardIds,
    friend_viewer_id: 0,
    friend_card_id: effectiveFriendCardId,
    parent_id_1: effectiveParentId1,
    parent_id_2: effectiveParentId2,
    parent_1_viewer_id:
      selectedParent1?.viewer_id ||
      parentViewerIdFromSelection(effectiveParentKey1),
    parent_2_viewer_id:
      selectedParent2?.viewer_id ||
      parentViewerIdFromSelection(effectiveParentKey2),
    scenario_id:
      scenarioOverride ?? offlineSetup?.scenario_id ?? offlineScenarioId,
    deck_id: effectiveDeckId || 1,
    use_tp: 15,
    recover_tp_with_item: recoverTpWithItem,
    recover_tp_with_jewels: recoverTpWithJewels,
  });

  const offlineSetupRequestKey = JSON.stringify([
    offlineDesign.source,
    selectedAccountId,
    effectiveCardId,
    offlineScenarioId,
    selectedCareerSettingId,
  ]);
  const offlineSetupRequestKeyRef = useRef(offlineSetupRequestKey);
  offlineSetupRequestKeyRef.current = offlineSetupRequestKey;
  const autoPreparedOfflineSetupKey = useRef('');

  const prepareOfflineCareer =
    useCallback(async (): Promise<OfflineSingleModeSetup | null> => {
      if (!selectedAccountId) return null;
      const accountId = selectedAccountId;
      if (
        automationActive ||
        currentCareerActive ||
        currentIdleSingleMode?.active
      ) {
        setError('当前账号已有进行中的育成或后台任务，不能修改离线育成准备');
        return null;
      }
      if (!effectiveCardId) {
        setError('请先选择育成马娘');
        return null;
      }
      setBusy('idle-prepare');
      setError('');
      try {
        const result =
          (await window.electron.autoResearch.prepareIdleSingleMode(accountId, {
            card_id: effectiveCardId,
            scenario_id: offlineScenarioId,
          })) as LocalOfflineSetupResponse;
        if (!isOfflineSingleModeSetup(result?.offline_setup)) {
          throw new Error('游戏没有返回离线育成赛程信息');
        }
        if (selectedAccountIdRef.current !== accountId) return null;
        if (offlineSetupRequestKeyRef.current !== offlineSetupRequestKey) {
          return null;
        }
        const setup = result.offline_setup;
        setOfflineSetup(setup);
        setOfflineSetupAccountId(accountId);
        return setup;
      } catch (caught) {
        if (
          selectedAccountIdRef.current === accountId &&
          offlineSetupRequestKeyRef.current === offlineSetupRequestKey
        ) {
          setError((caught as Error).message);
        }
        return null;
      } finally {
        if (selectedAccountIdRef.current === accountId) setBusy('');
      }
    }, [
      selectedAccountId,
      automationActive,
      currentCareerActive,
      currentIdleSingleMode?.active,
      effectiveCardId,
      offlineScenarioId,
      offlineSetupRequestKey,
    ]);

  useEffect(() => {
    if (
      activeTab !== 'career' ||
      !careerSaveOpen ||
      careerMode !== 'offline' ||
      offlineDesign.source === 'custom'
    ) {
      autoPreparedOfflineSetupKey.current = '';
      return;
    }
    if (
      !selectedAccountId ||
      !effectiveCardId ||
      busy ||
      automationActive ||
      currentCareerActive ||
      currentIdleSingleMode?.active ||
      offlineSetup ||
      autoPreparedOfflineSetupKey.current === offlineSetupRequestKey
    ) {
      return;
    }
    // Attempt once per selection; a failed request can be retried via Edit.
    autoPreparedOfflineSetupKey.current = offlineSetupRequestKey;
    void prepareOfflineCareer();
  }, [
    activeTab,
    careerSaveOpen,
    careerMode,
    selectedAccountId,
    effectiveCardId,
    busy,
    automationActive,
    currentCareerActive,
    currentIdleSingleMode?.active,
    offlineSetup,
    offlineSetupRequestKey,
    prepareOfflineCareer,
    offlineDesign.source,
  ]);

  const saveOfflineRaceDeck = async (
    deckNum: number,
    deckName: string,
    raceIds: number[],
  ): Promise<boolean> => {
    if (!selectedAccountId || !offlineSetup || !deckNum) return false;
    const accountId = selectedAccountId;
    if (offlineSetupAccountId !== accountId) {
      setError('当前账号的离线赛程尚未读取，请重新读取后再保存');
      return false;
    }
    if (
      automationActive ||
      currentCareerActive ||
      currentIdleSingleMode?.active
    ) {
      setError('当前账号已有进行中的育成或后台任务，不能修改离线赛程');
      return false;
    }
    setBusy('idle-race-deck');
    setError('');
    try {
      const result =
        (await window.electron.autoResearch.saveIdleSingleModeRaceDeck(
          accountId,
          {
            card_id: effectiveCardId,
            scenario_id: offlineSetup.scenario_id,
            deck_num: deckNum,
            deck_name: deckName.trim() || `我的参赛计划${deckNum}`,
            race_array: raceIds.map((id) => ({
              year: Math.floor(id / 100000),
              program_id: id % 100000,
            })),
            is_default: offlineSetup.default_deck_num === deckNum,
          },
        )) as LocalOfflineSetupResponse;
      if (!isOfflineSingleModeSetup(result?.offline_setup)) {
        throw new Error('游戏没有返回有效的离线育成赛程信息');
      }
      if (selectedAccountIdRef.current !== accountId) return false;
      const setup = result.offline_setup;
      setOfflineSetup(setup);
      setOfflineSetupAccountId(accountId);
      return true;
    } catch (caught) {
      if (selectedAccountIdRef.current === accountId) {
        setError((caught as Error).message);
      }
      return false;
    } finally {
      if (selectedAccountIdRef.current === accountId) setBusy('');
    }
  };

  const startOfflineCareer = async (mode: RunMode, target: number) => {
    const scheduleError = offlineScheduleError({
      card_id: effectiveCardId,
      offline_scenario_id: offlineScenarioId,
      offline_race_deck_num: offlineRaceDeckNum,
      offline_design: offlineDesign,
    });
    if (!selectedAccountId || scheduleError) {
      setError(scheduleError || '请先选择账号');
      return false;
    }
    const accountId = selectedAccountId;
    const selectionRequest = offlineSelectionRequest();
    setBusy('idle-start');
    setError('');
    try {
      if (!(await prepareServerTaskSubmission(accountId))) return false;
      const result = await submitServerTask(
        accountId,
        'idle_single_mode',
        {
          ...selectionRequest,
          running_style: offlineRunningStyle,
          career_setting_id: selectedCareerSetting?.id || '',
          career_setting_name: selectedCareerSetting?.name || careerSettingName,
          career_config: selectedCareerSetting || {},
          ...offlineSkillRequest(offlineFactorSelection),
          factor_selection: normalizeOfflineFactorSelection(
            offlineFactorSelection,
          ),
          race_deck_num: offlineRaceDeckNum,
          ...offlineRaceRequest(offlineDesign),
        },
        mode === 'queue' ? 'single' : mode,
        target,
      );
      if (selectedAccountIdRef.current !== accountId) return false;
      commitOverviewResponse(accountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      setCareerSaveOpen(false);
      setOfflineSetup(null);
      setOfflineSetupAccountId('');
      return true;
    } catch (caught) {
      if (selectedAccountIdRef.current === accountId) {
        setError((caught as Error).message);
      }
      return false;
    } finally {
      if (selectedAccountIdRef.current === accountId) setBusy('');
    }
  };

  const startOfflineCareerWithSetting = async (
    setting: CareerSetting,
    mode: RunMode,
    target: number,
  ) => {
    const scheduleError = offlineScheduleError(setting);
    if (!selectedAccountId || scheduleError) {
      setError(scheduleError || '请先选择账号');
      return false;
    }
    const accountId = selectedAccountId;
    const parentOne = dashboard?.parents.find(
      (parent) => parent.selection_id === setting.parent_key_1,
    );
    const parentTwo = dashboard?.parents.find(
      (parent) => parent.selection_id === setting.parent_key_2,
    );
    const selectionRequest = {
      card_id: setting.card_id,
      support_card_ids: setting.support_card_ids,
      friend_viewer_id: 0,
      friend_card_id: setting.friend_card_id,
      parent_id_1: setting.parent_id_1,
      parent_id_2: setting.parent_id_2,
      parent_1_viewer_id:
        parentOne?.viewer_id ||
        parentViewerIdFromSelection(setting.parent_key_1),
      parent_2_viewer_id:
        parentTwo?.viewer_id ||
        parentViewerIdFromSelection(setting.parent_key_2),
      scenario_id: setting.offline_scenario_id || 0,
      deck_id: setting.deck_id || 1,
      use_tp: 15,
      recover_tp_with_item: setting.recover_tp_with_item,
      recover_tp_with_jewels: setting.recover_tp_with_jewels,
    };
    const factors = normalizeOfflineFactorSelection(
      offlineFactorsFromSetting(setting),
    );
    setBusy(`idle-start-${setting.id}`);
    setError('');
    try {
      if (!(await prepareServerTaskSubmission(accountId))) return false;
      const result = await submitServerTask(
        accountId,
        'idle_single_mode',
        {
          ...selectionRequest,
          running_style: Number(setting.running_style || 0),
          career_setting_id: setting.id,
          career_setting_name: setting.name,
          career_config: setting,
          ...offlineSkillRequest(factors),
          factor_selection: factors,
          race_deck_num: setting.offline_race_deck_num,
          ...offlineRaceRequest(setting.offline_design),
        },
        mode === 'queue' ? 'single' : mode,
        target,
      );
      if (selectedAccountIdRef.current !== accountId) return false;
      setSelectedCareerSettingId(setting.id);
      setCareerSettingName(setting.name);
      commitOverviewResponse(accountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      return true;
    } catch (caught) {
      if (selectedAccountIdRef.current === accountId) {
        setError((caught as Error).message);
      }
      return false;
    } finally {
      if (selectedAccountIdRef.current === accountId) setBusy('');
    }
  };

  const saveAndRunCareer = async () => {
    if (!(await saveCareerSetting())) return;
    setRepeatDaily(false);
    setScheduleTiming('now');
    setScheduledStartAt('');
    setScheduleStartTime(schedule?.start_time || '05:00');
    setScheduleEndTime(schedule?.end_time || '05:00');
    setPendingRun({ type: 'current' });
    setRunMode((current) => (current === 'queue' ? 'single' : current));
    setRunDialogOpen(true);
  };

  const openSavedRunDialog = (settingId: string) => {
    setRepeatDaily(false);
    setScheduleTiming('now');
    setScheduledStartAt('');
    setScheduleStartTime(schedule?.start_time || '05:00');
    setScheduleEndTime(schedule?.end_time || '05:00');
    setPendingRun({ type: 'saved', settingId });
    setRunMode((current) => (current === 'queue' ? 'single' : current));
    setRunDialogOpen(true);
    setError('');
  };

  const buildCareerQueuePayload = (
    queueItem: CareerRunQueueItem,
    resolved: CareerSetting,
  ): ScheduleItem => {
    if (!dashboard) throw new Error('账号数据尚未加载完成');
    const parentOne = dashboard.parents.find(
      (parent) => parent.selection_id === resolved.parent_key_1,
    );
    const parentTwo = dashboard.parents.find(
      (parent) => parent.selection_id === resolved.parent_key_2,
    );
    const offline = resolved.mode === 'offline';
    const preset = offline
      ? undefined
      : presets.find((item) => item.name === resolved.preset_name);
    if (!offline && !preset) {
      throw new Error(
        `详设“${resolved.name}”绑定的预设不存在：${resolved.preset_name}`,
      );
    }
    if (offline && offlineScheduleError(resolved)) {
      throw new Error(
        `离线详设“${resolved.name}”：${offlineScheduleError(resolved)}`,
      );
    }
    const factors = offline
      ? normalizeOfflineFactorSelection(offlineFactorsFromSetting(resolved))
      : factorSelectionFromSetting(resolved);
    return {
      id: queueItem.id,
      career_setting_id: resolved.id,
      career_setting_name: resolved.name,
      career_mode: offline ? 'offline' : 'online',
      goal: queueItem.goal,
      target: queueItem.target,
      max_steps: resolved.max_steps || 2500,
      burn_clocks: resolved.burn_clocks,
      clock_use_limit: resolved.clock_use_limit || 1,
      preset: preset || {},
      request: {
        career_config: resolved,
        card_id: resolved.card_id,
        support_card_ids: resolved.support_card_ids,
        friend_viewer_id: 0,
        friend_card_id: resolved.friend_card_id,
        parent_id_1: resolved.parent_id_1,
        parent_id_2: resolved.parent_id_2,
        parent_1_viewer_id: parentOne?.viewer_id || 0,
        parent_2_viewer_id: parentTwo?.viewer_id || 0,
        scenario_id: offline
          ? resolved.offline_scenario_id || 0
          : normalizeOnlineScenarioId(preset?.scenario_id),
        deck_id: resolved.deck_id || 1,
        use_tp: offline ? 15 : 30,
        recover_tp_with_item: resolved.recover_tp_with_item,
        recover_tp_with_jewels: resolved.recover_tp_with_jewels,
        preset_name: resolved.preset_name,
        max_steps: resolved.max_steps,
        burn_clocks: resolved.burn_clocks,
        clock_use_limit: resolved.clock_use_limit || 1,
        running_style: offline ? Number(resolved.running_style || 0) : 0,
        ...(offline ? offlineSkillRequest(factors) : {}),
        factor_selection: factors,
        race_deck_num: resolved.offline_race_deck_num || 0,
        ...(offline ? offlineRaceRequest(resolved.offline_design) : {}),
      },
    };
  };

  const appendRunningCareerPlan = async (
    settingId: string,
    goal: CareerRunQueueItem['goal'],
    target: number,
  ) => {
    if (!selectedAccountId) return false;
    if (!schedule || !schedule.revision) {
      setError('当前计划尚未同步完成，请稍后重试');
      return false;
    }
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting) {
      setError('要追加的养马详设不存在');
      return false;
    }
    setBusy('queue-append');
    setError('');
    try {
      const payload = buildCareerQueuePayload(
        {
          id: `queue-${Date.now()}-append`,
          career_setting_id: setting.id,
          goal,
          target: Math.max(
            1,
            Math.min(goal === 'jewel_drops' ? 20 : 100, target),
          ),
        },
        setting,
      );
      const result = await accountRequest<SessionResponse>(
        selectedAccountId,
        '/api/account/career/schedule',
        {
          method: 'PUT',
          body: JSON.stringify({
            cadence: schedule.cadence,
            start_time: schedule.start_time,
            end_time: schedule.end_time,
            daily_tasks: readLocalDailyTasks(
              selectedAccount?.uid || '',
              defaultDailyTasksConfig(),
            ),
            items: [...schedule.items, payload],
            expected_revision: schedule.revision,
          }),
        },
      );
      commitOverviewResponse(selectedAccountId, {
        ...result,
        dashboard: result.dashboard || dashboard,
      });
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const confirmRunPlan = async () => {
    if (!pendingRun) return;
    if (
      !appendingCareerPlan &&
      !repeatDaily &&
      scheduleTiming === 'scheduled' &&
      !scheduledDateTimeIsFuture(scheduledStartAt)
    ) {
      setError('请选择晚于当前时间的定时启动日期和时间');
      return;
    }
    const target =
      runMode === 'count'
        ? Math.max(1, runCountTarget)
        : runMode === 'jewel_drops'
          ? Math.max(1, jewelDropTarget)
          : 1;
    let started = false;
    if (pendingRun.type === 'append') {
      started = await appendRunningCareerPlan(
        pendingRun.settingId,
        runMode as CareerRunQueueItem['goal'],
        ['count', 'jewel_drops'].includes(runMode) ? target : 1,
      );
    } else if (pendingRun.type === 'saved') {
      const setting = careerSettings.find(
        (item) => item.id === pendingRun.settingId,
      );
      if (!setting) {
        setError('所选养马详设不存在');
        return;
      }
      if (setting.mode === 'offline') {
        started = await startOfflineCareerWithSetting(setting, runMode, target);
      } else {
        started = await resumeCareerWithSetting(setting, runMode, target);
      }
    } else if (careerMode === 'offline') {
      started = await startOfflineCareer(runMode, target);
    } else {
      started = await runCareer(runMode, target);
    }
    if (started) {
      const uploadedSettingId =
        pendingRun.type === 'saved' || pendingRun.type === 'append'
          ? pendingRun.settingId
          : selectedCareerSetting?.id;
      if (uploadedSettingId) {
        setCloudCareerConfigIds((current) => {
          const next = new Set(current);
          next.add(uploadedSettingId);
          return next;
        });
      }
      setRunDialogOpen(false);
      setPendingRun(null);
      setCareerSaveOpen(false);
      navigateToTab('career', 'career-progress');
    }
  };

  const deleteCareerSetting = async (settingId: string) => {
    const setting = careerSettings.find((item) => item.id === settingId);
    if (!setting) return;
    if (!window.confirm(`确定删除养马详设“${setting.name}”吗？`)) return;
    if (cloudCareerConfigIds.has(setting.id)) {
      if (!selectedAccountId || !server) {
        setError('删除云端详设前，请先连接自动育成服务器');
        return;
      }
      setBusy(`career-cloud-delete:${setting.id}`);
      setError('');
      try {
        const credential = (await window.electron.autoResearch.credential(
          selectedAccountId,
        )) as { uid: string; accessKey: string };
        await request('/api/account/configuration/career/delete', {
          method: 'POST',
          body: JSON.stringify({
            uid: credential.uid,
            access_key: credential.accessKey,
            config_id: setting.id,
          }),
        });
        setCloudCareerConfigIds((current) => {
          const next = new Set(current);
          next.delete(setting.id);
          return next;
        });
      } catch (caught) {
        setError(`云端详设删除失败：${(caught as Error).message}`);
        return;
      } finally {
        setBusy('');
      }
    }
    persistCareerSettings(
      careerSettings.filter((item) => item.id !== setting.id),
    );
    if (selectedCareerSettingId === setting.id) {
      setSelectedCareerSettingId('');
      setCareerSettingName('');
      setCareerPresetName('');
      setCareerSaveOpen(false);
    }
    setError('');
  };

  const localLoginConfirmationAccount = accounts.find(
    (account) => account.id === localLoginConfirmationAccountId,
  );
  const editingAccountAlias = accounts.find(
    (account) => account.id === editingAccountAliasId,
  );
  const deletingAccount = accounts.find(
    (account) => account.id === deletingAccountId,
  );

  const isNestedView = Boolean(
    selectedCareerRecords ||
      careerSaveOpen ||
      presetEditorOpen ||
      (activeTab === 'daily' && activeToolApp),
  );
  const isStandaloneView = Boolean(
    !isNestedView &&
      ((activeTab !== 'presets' && !selectedAccount) ||
        (!['presets', 'history'].includes(activeTab) &&
          selectedAccount &&
          (disconnectingAccountId === selectedAccount.id ||
            loginProgress?.accountId === selectedAccount.id))),
  );
  const mobileAccountReady = Boolean(
    serverHostedMode || localSessionMode || localAccountSessionState === 'ready',
  );
  const showMobileHeaderRefresh = Boolean(
    selectedAccount &&
      ((activeTab === 'history' && server && selectedAccountId) ||
        (activeTab === 'daily' &&
          localAccountSessionState === 'ready' &&
          (activeToolApp === 'daily' || activeToolApp === 'library')) ||
        (activeTab === 'career' && mobileAccountReady)),
  );
  const mobileHeaderRefreshing =
    activeTab === 'history'
      ? busy === 'history'
      : activeTab === 'daily'
        ? activeToolApp === 'library'
          ? busy === 'options-index'
          : dailyTasksLoading
        : busy === `refresh-${selectedAccountId}` ||
          busy === `login-${selectedAccountId}`;

  return (
    <div
      className={`autoResearchPage h-full min-h-0 overflow-hidden bg-transparent text-gray-800 ${
        isNestedView ? 'autoResearchNestedView' : ''
      } ${isStandaloneView ? 'autoResearchStandaloneView' : ''} ${
        activeTab === 'daily' && !activeToolApp
          ? 'autoResearchHideMobileHeader'
          : ''
      }`}
    >
      <style>
        {`
          html:has(.autoResearchNestedView) .autoResearchDesktopTabs {
            display: none;
          }
          .autoResearchPage {
            --auto-research-gutter: max(1rem, calc((100% - 72rem) / 2 + 1rem));
          }
          .autoResearchContentGrid:not(.overflow-hidden) {
            padding: 3.5rem var(--auto-research-gutter) 0;
            scrollbar-gutter: stable;
          }
          .autoResearchContentGrid:not(.overflow-hidden) > .autoResearchMain,
          .autoResearchContentGrid:not(.overflow-hidden) > aside {
            padding-bottom: 1.25rem;
          }
          .autoResearchMain.autoResearchTabScroll {
            padding: 3.5rem var(--auto-research-gutter) 1.25rem;
            scrollbar-gutter: stable;
          }
          .autoResearchNestedView .autoResearchContentGrid:not(.overflow-hidden) {
            padding: 0;
          }
          .autoResearchNestedView
            .autoResearchContentGrid:not(.overflow-hidden)
            > .autoResearchMain {
            padding-bottom: 1.5rem;
          }
          .autoResearchNestedView .autoResearchMain.autoResearchTabScroll {
            padding: 0 0 1.5rem;
          }
          .autoResearchNestedView .autoResearchForm > section {
            padding-right: var(--auto-research-gutter);
            padding-left: var(--auto-research-gutter);
          }
          .autoResearchNestedView .autoResearchForm > #career-task,
          .autoResearchNestedView .autoResearchForm > #preset-basic {
            padding-top: 1rem;
          }
          .autoResearchNestedView .autoResearchHistoryDetail > section {
            margin-right: var(--auto-research-gutter);
            margin-left: var(--auto-research-gutter);
          }
          @media (min-width: 1280px) {
            .autoResearchPage {
              --auto-research-gutter: max(1.5rem, calc((100% - 72rem) / 2 + 1.5rem));
            }
          }
          .successionPickerTheme .autoResearchAccountDialogButton {
            font-size: var(--uma-type-caption);
            line-height: 1.25;
          }
          .successionPickerTheme .autoResearchAccountMiniButton {
            font-size: var(--uma-type-caption);
            line-height: 1.2;
          }
          .successionPickerTheme .autoResearchAccountManualInput {
            height: 30px;
            font-size: var(--uma-type-caption);
            line-height: 1.25;
          }
          .autoResearchMobileTabs {
            display: none;
          }
          .autoResearchHeaderCompactLabel {
            display: none;
          }

          @media (max-width: 639px) {
            .autoResearchContentGrid:not(.overflow-hidden),
            .autoResearchMain.autoResearchTabScroll {
              scrollbar-gutter: auto;
            }
            html[data-autouma]:has(.autoResearchNestedView)
              .app-drag-region {
              display: none;
            }
            html[data-autouma] .autoResearchToast {
              top: calc(0.625rem + var(--autouma-safe-top));
              right: calc(0.75rem + var(--autouma-safe-right));
              left: calc(0.75rem + var(--autouma-safe-left));
              width: auto;
            }
            html[data-autouma] .autoResearchNestedView .autoResearchMobileTabs {
              display: none;
            }
            html[data-autouma] .autoResearchPage {
              padding-right: 0;
              padding-left: 0;
            }
            html[data-autouma] .autoResearchDesktopTabs {
              display: none;
            }
            html[data-autouma] .autoResearchContentGrid {
              margin-top: 0;
              gap: 0.75rem;
            }
            html[data-autouma] .autoResearchContentGrid:not(.overflow-hidden) {
              padding: 0.625rem calc(0.75rem + var(--autouma-safe-right)) 0
                calc(0.75rem + var(--autouma-safe-left));
            }
            html[data-autouma]
              .autoResearchContentGrid:not(.overflow-hidden)
              > .autoResearchMain {
              padding-bottom: 1rem;
            }
            html[data-autouma] .autoResearchContentGrid.overflow-hidden {
              padding: 0;
            }
            html[data-autouma]:has(#app-page-secondary-tabs > *)
              .autoResearchContentGrid,
            html[data-autouma]:has(#app-page-context-actions > *)
              .autoResearchContentGrid {
              margin-top: 2.75rem;
            }
            html[data-autouma] .autoResearchMain {
              margin-right: 0;
              gap: 0.75rem;
              padding-right: 0;
              scrollbar-gutter: auto;
            }
            html[data-autouma] .autoResearchMain.autoResearchTabScroll {
              padding: 0.625rem calc(0.75rem + var(--autouma-safe-right)) 0
                calc(0.75rem + var(--autouma-safe-left));
            }
            html[data-autouma] .autoResearchMain.autoResearchTabScroll::after {
              content: '';
              display: block;
              flex: 0 0 0.25rem;
            }
            html[data-autouma]
              .autoResearchNestedView
              .autoResearchContentGrid:not(.overflow-hidden) {
              padding: 0;
            }
            html[data-autouma]
              .autoResearchNestedView
              .autoResearchContentGrid:not(.overflow-hidden)
              > .autoResearchMain {
              padding-bottom: calc(1.25rem + var(--autouma-safe-bottom));
            }
            html[data-autouma]
              .autoResearchNestedView
              .autoResearchMain.autoResearchTabScroll {
              padding: 0;
            }
            html[data-autouma]
              .autoResearchNestedView
              .autoResearchMain.autoResearchTabScroll::after {
              flex-basis: calc(1rem + var(--autouma-safe-bottom));
            }
            .autoResearchNestedView .autoResearchForm > section {
              padding-right: calc(0.75rem + var(--autouma-safe-right, 0px));
              padding-left: calc(0.75rem + var(--autouma-safe-left, 0px));
            }
            .autoResearchNestedView .autoResearchForm > #career-task,
            .autoResearchNestedView .autoResearchForm > #preset-basic {
              padding-top: 0.75rem;
            }
            .autoResearchNestedView .autoResearchHistoryDetail > section {
              margin-right: calc(0.75rem + var(--autouma-safe-right, 0px));
              margin-left: calc(0.75rem + var(--autouma-safe-left, 0px));
            }
            html[data-autouma] .autoResearchHeaderActions {
              gap: 0.375rem;
            }
            html[data-autouma] .autoResearchHeaderServer,
            html[data-autouma] .autoResearchHeaderStatus,
            html[data-autouma] .autoResearchHeaderDesktopOnly,
            html[data-autouma] .autoResearchHeaderActionLabel,
            html[data-autouma] .autoResearchHeaderFullLabel {
              display: none;
            }
            html[data-autouma] .autoResearchHeaderCompactLabel {
              display: inline;
            }
            html[data-autouma] .autoResearchHeaderAccountPill {
              min-height: 2.25rem;
              max-width: 9.5rem;
              padding: 0.25rem 0.625rem;
              border: 1px solid rgba(148, 163, 184, 0.45);
              border-radius: 9999px;
              background: rgba(255, 255, 255, 0.85);
              touch-action: manipulation;
            }
            html[data-autouma] .autoResearchHeaderAction {
              width: 2.5rem;
              min-width: 2.5rem;
              height: 2.5rem;
              padding-right: 0;
              padding-left: 0;
              justify-content: center;
              border-radius: 0.75rem;
              touch-action: manipulation;
            }
            html[data-autouma] .autoResearchHeaderAction svg {
              margin-right: 0;
              width: 1.125rem;
              height: 1.125rem;
            }
            html[data-autouma] .autoResearchMobileTabs {
              position: relative;
              z-index: 30;
              display: grid;
              flex-shrink: 0;
              grid-template-columns: repeat(3, minmax(0, 1fr));
              min-height: calc(4rem + var(--autouma-safe-bottom));
              padding: 0.375rem calc(0.5rem + var(--autouma-safe-right))
                calc(0.375rem + var(--autouma-safe-bottom))
                calc(0.5rem + var(--autouma-safe-left));
              border-top: 1px solid rgba(226, 232, 240, 0.96);
              background: rgb(var(--uma-clay-surface-rgb) / 0.98);
              box-shadow: 0 -4px 16px rgba(15, 23, 42, 0.06);
            }
            html[data-autouma] .autoResearchNestedView .autoResearchMobileTabs {
              display: none;
            }
            html[data-autouma] .autoResearchMobileTab {
              display: flex;
              min-width: 0;
              min-height: 3.25rem;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              gap: 0.1875rem;
              border-radius: 0.75rem;
              color: #64748b;
              font-size: var(--uma-type-caption);
              font-weight: 600;
              transition: color 150ms ease, background-color 150ms ease,
                transform 150ms ease;
            }
            html[data-autouma] .autoResearchMobileTab[aria-current='page'] {
              background: #eef2ff;
              color: #4f46e5;
            }
            html[data-autouma] .autoResearchMobileTab:active {
              transform: scale(0.96);
            }
            html[data-autouma] .autoResearchAccountOverlay {
              align-items: center;
              padding: calc(0.75rem + var(--autouma-safe-top))
                calc(0.75rem + var(--autouma-safe-right))
                calc(0.75rem + var(--autouma-safe-bottom))
                calc(0.75rem + var(--autouma-safe-left));
            }
            html[data-autouma] .autoResearchAccountDialog {
              align-self: center;
              flex: 0 1 auto;
              height: auto !important;
              max-height: calc(
                100dvh - 1.5rem - var(--autouma-safe-top) - var(--autouma-safe-bottom)
              ) !important;
              border-radius: 1rem !important;
            }
            html[data-autouma] .autoResearchAccountDialogBody {
              padding: 1rem;
            }
            html[data-autouma]
              .autoResearchAccountDialog
              .successionPickerHeader {
              padding: 0.875rem 1rem;
            }
            html[data-autouma]
              .autoResearchAccountDialog
              .successionPickerHeader
              h3 {
              font-size: 0.9375rem;
            }
            html[data-autouma]
              .autoResearchAccountDialog
              .successionPickerHeader
              p {
              font-size: var(--uma-type-caption);
            }
            html[data-autouma]
              .autoResearchAccountDialog
              .successionPickerFooter {
              padding: 0.75rem 1rem;
            }
            html[data-autouma]
              .autoResearchAccountDialog
              .autoResearchAccountDialogButton {
              min-width: 4.5rem;
              min-height: 2.5rem;
              font-size: var(--uma-type-label);
            }
            html[data-autouma] .autoResearchAccountMiniButton {
              min-height: 2rem;
              padding: 0.25rem 0.5rem;
            }
            html[data-autouma] .autoResearchAccountManualInput {
              height: auto;
              min-height: 2.5rem;
              padding: 0.5rem 0.75rem;
              font-size: var(--uma-type-body);
              line-height: 1.4;
            }
            html[data-autouma] .autoResearchLoginPromptTitle {
              font-size: 0.9375rem;
              line-height: 1.4;
            }
            html[data-autouma] .autoResearchLoginPromptDescription {
              margin-top: 0.375rem;
              font-size: 0.75rem;
              line-height: 1.5;
            }
            html[data-autouma] .autoResearchLoginSettingsBody {
              flex: 1 1 0;
              max-height: none;
              overflow-y: auto;
            }
            html[data-autouma] .autoResearchLoginSettingsOverlay {
              align-items: stretch;
              padding: 0;
              background: rgb(var(--uma-clay-surface-rgb));
            }
            html[data-autouma] .autoResearchLoginSettingsDialog {
              align-self: stretch;
              width: 100%;
              max-width: none !important;
              height: 100dvh !important;
              max-height: 100dvh !important;
              border-radius: 0 !important;
              box-shadow: none;
            }
            html[data-autouma] .autoResearchLoginSettingsDialog .successionPickerHeader {
              padding-top: calc(0.875rem + var(--autouma-safe-top));
              padding-right: calc(1rem + var(--autouma-safe-right));
              padding-left: calc(1rem + var(--autouma-safe-left));
            }
            html[data-autouma] .autoResearchLoginSettingsDialog .successionPickerFooter {
              flex: 0 0 auto;
              width: 100%;
              margin-top: auto;
              padding-right: calc(1rem + var(--autouma-safe-right));
              padding-bottom: calc(0.75rem + var(--autouma-safe-bottom));
              padding-left: calc(1rem + var(--autouma-safe-left));
            }
            html[data-autouma] .autoResearchLoginSettingsDialog .successionPickerFooter .autoResearchAccountDialogButton {
              flex: 1 1 0;
              min-width: 0;
              min-height: 2.75rem;
            }
            html[data-autouma] .autoResearchLoginAccountList {
              flex: 1 1 0;
              max-height: none;
            }
            html[data-autouma] .autoResearchHistoryAction {
              min-height: 2.25rem;
              padding: 0.375rem 0.625rem;
              gap: 0.25rem;
              font-size: var(--uma-type-caption);
            }
            html[data-autouma] .successionPickerHeader {
              gap: 0.5rem;
              padding: 0.5rem 0.625rem;
            }
            html[data-autouma] .successionPickerHeader h3,
            html[data-autouma]
              .successionCapturedPickerDialog
              > .successionPickerHeader
              h3 {
              margin-top: 0;
              font-size: 0.875rem;
              line-height: 1.35;
            }
            html[data-autouma] .successionPickerHeader p,
            html[data-autouma]
              .successionCapturedPickerDialog
              > .successionPickerHeader
              p {
              margin-top: 0.125rem;
              font-size: var(--uma-type-caption);
              line-height: 1.4;
            }
            html[data-autouma] .successionPickerClose {
              width: 2.5rem;
              min-height: 2.5rem;
              font-size: 1.25rem;
            }
            html[data-autouma] .successionPickerToolbar {
              flex: 0 0 auto;
              gap: 0.375rem;
              padding: 0.375rem 0.625rem;
            }
            html[data-autouma] .successionPickerSearch input {
              min-height: 2.5rem;
              padding: 0.5rem 0.75rem;
              border-radius: 0.625rem;
              font-size: var(--uma-type-body);
            }
            html[data-autouma] .successionPickerMeta {
              min-height: 1.5rem;
            }
            html[data-autouma] .successionPickerMeta span {
              font-size: var(--uma-type-caption);
            }
            html[data-autouma] .plannerSkillFilters,
            html[data-autouma] .successionCapturedPickerFilters,
            html[data-autouma] .plannerDailyHorseFilters {
              flex: 0 0 auto;
              max-height: none;
              overflow: visible;
            }
            html[data-autouma] .successionPickerFooter {
              flex: 0 0 auto;
              margin-top: 0;
              padding: 0.5rem 0.625rem;
              box-shadow: 0 -0.5rem 1.375rem rgba(15, 23, 42, 0.08);
            }
            html[data-autouma]
              .successionPickerCompactOverlay
              .successionPickerFooter {
              position: static;
              margin-top: 0;
              box-shadow: none;
            }
            html[data-autouma] .plannerSkillDialog .successionPickerFooter > span {
              display: none;
            }
            html[data-autouma] .plannerSkillFooterActions {
              display: grid;
              width: 100%;
              grid-template-columns: minmax(0, 1fr) auto;
              gap: 0.375rem;
            }
            html[data-autouma] .plannerSkillFooterActions .plannerButton {
              min-height: 2.625rem;
              padding: 0.5rem 0.875rem;
              font-size: var(--uma-type-label);
            }
            html[data-autouma] .autoResearchCreateDialogOverlay {
              align-items: center !important;
              padding: calc(0.75rem + var(--autouma-safe-top))
                calc(0.75rem + var(--autouma-safe-right))
                calc(0.75rem + var(--autouma-safe-bottom))
                calc(0.75rem + var(--autouma-safe-left)) !important;
            }
            html[data-autouma]
              .autoResearchCreateDialogOverlay
              .autoResearchCreateDialog {
              width: 100%;
              height: auto !important;
              min-height: 0;
              max-height: calc(
                100dvh - 1.5rem - var(--autouma-safe-top) - var(--autouma-safe-bottom)
              ) !important;
              overflow: hidden;
              border-radius: 1rem !important;
            }
            html[data-autouma] .autoResearchPage,
            html[data-autouma] .autoResearchContentGrid,
            html[data-autouma] .autoResearchMain.autoResearchTabScroll {
              max-width: 100vw;
              overflow-x: hidden;
            }
            html[data-autouma] .autoResearchMain:not(.autoResearchTabScroll) {
              max-width: 100%;
              overflow-x: clip;
            }
            html[data-autouma] .autoResearchMain > *,
            html[data-autouma] .autoResearchMain section,
            html[data-autouma] .autoResearchMain form {
              min-width: 0;
              max-width: 100%;
            }
            html[data-autouma] .autoResearchMain input,
            html[data-autouma] .autoResearchMain select,
            html[data-autouma] .autoResearchMain textarea {
              max-width: 100%;
            }
          }
        `}
      </style>
      <ErrorToast message={formatAccountError(error)} onClose={dismissError} />
      {pendingLeave ? (
        <UnsavedChangesDialog
          label={[
            pendingLeave.preset ? '预设' : '',
            pendingLeave.career ? '详设' : '',
          ]
            .filter(Boolean)
            .join('和')}
          onCancel={() => setPendingLeave(null)}
          onDiscard={() => {
            if (pendingLeave.preset) {
              presetDirtyRef.current = false;
              setPresetLoadRevision((revision) => revision + 1);
              setPresetEditorOpen(false);
              setPresetSyncError(false);
            }
            if (pendingLeave.career) setCareerSaveOpen(false);
            setPendingLeave(null);
            pendingLeave.action();
          }}
          onSave={async () => {
            if (pendingLeave.preset && !(await savePreset())) return false;
            if (pendingLeave.career && !(await saveCareerSetting())) {
              return false;
            }
            setPendingLeave(null);
            pendingLeave.action();
            return true;
          }}
        />
      ) : null}
      <SuccessToast message={successMessage} onClose={dismissSuccess} />
      {editingAccountAlias ? (
        <div
          className="autoResearchAccountOverlay successionPickerCompactOverlay successionPickerTheme successionPickerOverlay"
          style={{ zIndex: 1800 }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="auto-research-account-alias-title"
            className="autoResearchAccountDialog successionPickerDialog w-full max-w-md"
            onSubmit={(event) => {
              event.preventDefault();
              saveAccountAlias().catch(() => undefined);
            }}
          >
            <div className="autoResearchAccountDialogBody p-5">
              <label
                className="block text-sm font-semibold text-slate-700"
                htmlFor="auto-research-account-alias"
              >
                账号别名
              </label>
              <input
                ref={accountAliasInputRef}
                id="auto-research-account-alias"
                value={accountAliasDraft}
                onChange={(event) => setAccountAliasDraft(event.target.value)}
                maxLength={40}
                placeholder={`UID ${editingAccountAlias.uid}`}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-slate-400">
                <span className="truncate">UID {editingAccountAlias.uid}</span>
                <span>{accountAliasDraft.length}/40</span>
              </div>
            </div>
            <footer className="successionPickerFooter flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => saveAccountAlias('').catch(() => undefined)}
                disabled={busy === `rename-${editingAccountAlias.id}`}
                className={`${accountDialogButtonClass} text-red-600 hover:bg-red-50`}
              >
                清除别名
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAccountAliasId('')}
                  disabled={busy === `rename-${editingAccountAlias.id}`}
                  className={accountDialogSecondaryButtonClass}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy === `rename-${editingAccountAlias.id}`}
                  className={accountDialogPrimaryButtonClass}
                >
                  {busy === `rename-${editingAccountAlias.id}` ? (
                    <RefreshCw className="animate-spin" size={13} />
                  ) : (
                    <PencilLine size={13} />
                  )}
                  保存
                </button>
              </div>
            </footer>
          </form>
        </div>
      ) : null}
      {deletingAccount ? (
        <div
          className="autoResearchAccountOverlay successionPickerCompactOverlay successionPickerTheme successionPickerOverlay"
          style={{ zIndex: 1800 }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="auto-research-delete-account-title"
            aria-describedby="auto-research-delete-account-description"
            className="autoResearchAccountDialog successionPickerDialog w-full max-w-md"
          >
            <header className="successionPickerHeader">
              <div>
                <h3 id="auto-research-delete-account-title">删除游戏账号</h3>
              </div>
            </header>
            <div className="autoResearchAccountDialogBody p-5">
              <div className="flex items-start gap-3 rounded-xl border border-red-100 bg-red-50/70 p-4">
                <div className="rounded-full bg-red-100 p-2 text-red-600">
                  <AlertTriangle size={20} />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {deletingAccount.label || `UID ${deletingAccount.uid}`}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    UID {deletingAccount.uid}
                  </p>
                  <p
                    id="auto-research-delete-account-description"
                    className="mt-2 text-sm leading-6 text-slate-600"
                  >
                    仅移除本地凭据、别名与缓存，后续可重新导入。
                  </p>
                </div>
              </div>
            </div>
            <footer className="successionPickerFooter flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingAccountId('')}
                disabled={busy === `delete-${deletingAccount.id}`}
                className={accountDialogSecondaryButtonClass}
              >
                取消
              </button>
              <button
                ref={deleteAccountConfirmButtonRef}
                type="button"
                onClick={() => deleteAccount(deletingAccount.id)}
                disabled={busy === `delete-${deletingAccount.id}`}
                className={accountDialogDangerButtonClass}
              >
                {busy === `delete-${deletingAccount.id}` ? (
                  <RefreshCw className="animate-spin" size={13} />
                ) : (
                  <Trash2 size={13} />
                )}
                确认删除
              </button>
            </footer>
          </div>
        </div>
      ) : null}
      {localLoginConfirmationAccountId ? (
        <div
          className="autoResearchAccountOverlay successionPickerCompactOverlay successionPickerTheme successionPickerOverlay"
          style={{ zIndex: 1600 }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="auto-research-local-login-title"
            aria-describedby="auto-research-local-login-description"
            className="autoResearchAccountDialog successionPickerDialog w-full max-w-md"
          >
            <div className="autoResearchAccountDialogBody p-5">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-amber-100 p-2 text-amber-700">
                  <AlertTriangle size={20} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="auto-research-local-login-title"
                    className="autoResearchLoginPromptTitle font-bold text-slate-900"
                  >
                    确定在 UmaShow 本地登录吗？
                  </h2>
                  <p
                    id="auto-research-local-login-description"
                    className="autoResearchLoginPromptDescription mt-2 text-sm leading-6 text-slate-600"
                  >
                    会使其他在线的设备掉线。
                  </p>
                </div>
              </div>
            </div>
            <div className="successionPickerFooter flex justify-end gap-2">
              <button
                type="button"
                onClick={() => finishLocalLoginConfirmation(false)}
                className={accountDialogSecondaryButtonClass}
              >
                取消
              </button>
              <button
                ref={localLoginConfirmButtonRef}
                type="button"
                onClick={() => finishLocalLoginConfirmation(true)}
                className={accountDialogPrimaryButtonClass}
              >
                <LogIn size={14} />
                确认登录
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {loginSettingsOpen ? (
        <div
          className="autoResearchAccountOverlay autoResearchLoginSettingsOverlay successionPickerCompactOverlay successionPickerTheme successionPickerOverlay"
          style={{ zIndex: 1200 }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="自动育成登录设置"
            className="autoResearchAccountDialog autoResearchLoginSettingsDialog successionPickerDialog w-full !max-w-3xl sm:!h-[92vh] sm:!max-h-[880px] sm:!rounded-xl"
          >
            <div className="successionPickerHeader flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">账号与登录</h3>
              </div>
              <button
                type="button"
                onClick={closeLoginSettings}
                aria-label="关闭账号与登录"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 sm:h-8 sm:w-8"
              >
                <X size={18} />
              </button>
            </div>
            <div className="autoResearchLoginSettingsBody flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 sm:gap-4 sm:p-5">
              <section className="shrink-0 space-y-2">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={`flex min-h-14 items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
                    dragging
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="rounded-lg bg-slate-100 p-2 text-slate-500">
                    <Database size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800">
                      导入账号数据库
                    </p>
                    <p className="truncate text-caption text-slate-500 sm:text-xs">
                      选择或拖入 .db 或 .mdb 文件
                    </p>
                  </div>
                  <label className="uma-clay-button-primary inline-flex min-h-9 shrink-0 cursor-pointer items-center px-3 text-xs font-semibold">
                    <Upload className="mr-1.5" size={13} />
                    {busy === 'users-db' ? '导入中…' : '导入'}
                    <input
                      type="file"
                      accept={accountDatabaseAccept}
                      className="hidden"
                      disabled={Boolean(busy)}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) importUsersDb(file);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <details className="group rounded-lg border border-slate-200 bg-white">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-medium text-slate-700 marker:content-none">
                    <span>手动添加账号</span>
                    <span className="text-caption font-normal text-slate-500 group-open:hidden">
                      UID + access_key
                    </span>
                    <span className="hidden text-caption font-normal text-slate-500 group-open:inline">
                      收起
                    </span>
                  </summary>
                  <div className="grid gap-1.5 border-t border-slate-100 p-2.5 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                      value={manualUid}
                      onChange={(event) => setManualUid(event.target.value)}
                      placeholder="uid"
                      className={accountManualInputClass}
                    />
                    <input
                      value={manualAccessKey}
                      onChange={(event) =>
                        setManualAccessKey(event.target.value)
                      }
                      placeholder="access_key"
                      type="password"
                      className={accountManualInputClass}
                    />
                    <button
                      type="button"
                      onClick={() => addManual().catch(() => undefined)}
                      disabled={Boolean(busy)}
                      className={accountDialogSecondaryButtonClass}
                    >
                      添加账号
                    </button>
                  </div>
                </details>
                <button
                  type="button"
                  onClick={() => setSmsLoginOpen(true)}
                  disabled={Boolean(busy || loginProgress)}
                  className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <MessageSquare size={14} />
                  使用 B 站短信登录
                </button>
                {captured.length ? (
                  <p className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600">
                    已捕获 {captured.length} 个登录凭据
                  </p>
                ) : null}
              </section>
              <section className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">
                    游戏账号
                  </span>
                  <span className="text-xs text-slate-400">
                    {accounts.length} 个
                  </span>
                </div>
                <div className="autoResearchLoginAccountList mt-2 grid min-h-0 flex-1 auto-rows-min grid-cols-1 content-start gap-2 overflow-y-auto overscroll-contain pr-0.5 sm:grid-cols-2">
                  {accounts.map((account) => (
                    <div
                      key={account.id}
                      className={`rounded-lg border px-2.5 py-2 transition-colors ${
                        selectedAccountId === account.id
                          ? 'border-indigo-400 bg-indigo-50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => selectLoginSettingsAccount(account.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-slate-800">
                            {account.label || `UID ${account.uid}`}
                          </p>
                          <p className="mt-0.5 truncate text-caption text-slate-500">
                            {account.uid} · {account.accessKeyPreview}
                          </p>
                        </button>
                        <AccountManagementActions
                          accountName={account.label || `UID ${account.uid}`}
                          onCopy={() =>
                            copyAccountAccessKey(account).catch(() => undefined)
                          }
                          onRename={() => openAccountAliasEditor(account)}
                          onDelete={() => openDeleteAccountDialog(account)}
                          deleteDisabledReason={accountDeleteBlockedReason(
                            account,
                          )}
                          busy={Boolean(
                            busy || loginProgress || disconnectingAccountId,
                          )}
                          className="shrink-0 justify-end"
                        />
                      </div>
                      {selectedAccountId === account.id &&
                      mobileAccountReady ? (
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-indigo-200/70 pt-2 sm:hidden">
                          <span className="text-caption font-medium text-indigo-700">
                            当前状态：
                            {serverHostedMode ? '服务器托管中' : '本地已登录'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              closeLoginSettings();
                              if (serverHostedMode) {
                                exitAutoResearchLogin().catch(() => undefined);
                                return;
                              }
                              logoutLocalAccount(account.id).catch(
                                () => undefined,
                              );
                            }}
                            disabled={Boolean(
                              loginProgress || disconnectingAccountId,
                            )}
                            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-semibold text-slate-600 disabled:opacity-50"
                          >
                            <LogOut size={12} />
                            退出当前会话
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                  {!accounts.length ? (
                    <p className="col-span-full rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-data text-slate-500">
                      请先导入账号或通过短信登录添加
                    </p>
                  ) : null}
                </div>
              </section>
              <label
                className="flex shrink-0 items-center gap-2 text-xs font-semibold text-slate-700 sm:text-sm"
                htmlFor="auto-research-login-server"
              >
                <span className="shrink-0">服务器</span>
                <input
                  id="auto-research-login-server"
                  value={serverAddress}
                  onChange={(event) => setServerAddress(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      connectFromLoginSettings().catch(() => undefined);
                    }
                  }}
                  placeholder={DEFAULT_SERVER}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal outline-none focus:border-indigo-400"
                />
              </label>
            </div>
            <div className="successionPickerFooter flex justify-end gap-2">
              <button
                type="button"
                onClick={closeLoginSettings}
                className={accountDialogSecondaryButtonClass}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() =>
                  connectFromLoginSettings().catch(() => undefined)
                }
                disabled={
                  Boolean(busy) || !accounts.length || !selectedAccountId
                }
                className={accountDialogPrimaryButtonClass}
              >
                <LogIn size={14} />
                {busy === 'connect'
                  ? '连接中…'
                  : pendingLocalLogin
                    ? '连接并登录'
                    : '连接并继续'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {smsLoginOpen ? (
        <SmsLoginPanel
          onClose={() => setSmsLoginOpen(false)}
          onComplete={addSmsAccount}
        />
      ) : null}
      {editingSkillSelection ? (
        <div className="successionPickerTheme successionPickerOverlay z-[65]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${editingSkillSelection.label || editingSkillSelection.skill_names[0]}的学习设置`}
            className="successionPickerDialog w-full max-w-2xl"
          >
            {(() => {
              const { setting } = skillSelectionSetting(editingSkillSelection);
              return (
                <div className="max-h-[75vh] overflow-y-auto p-4">
                  <div className="mb-4 rounded-lg bg-slate-100/80 px-3 py-2.5">
                    <strong className="block truncate text-sm text-slate-800">
                      {editingSkillSelection.label ||
                        editingSkillSelection.skill_names[0]}
                    </strong>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {editingSkillSelection.skill_names.length > 1
                        ? `这组设置会应用到其中 ${editingSkillSelection.skill_names.length} 个技能。`
                        : '单独设置这个技能的学习条件。'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                    <label className="flex items-center justify-between gap-4 px-3 py-3 text-sm text-slate-700">
                      <span>
                        <strong className="block font-medium text-slate-800">
                          最低学习 Hint 等级
                        </strong>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          当前 Hint 低于此等级时不会学习
                        </span>
                      </span>
                      <EditableNumberInput
                        min={0}
                        max={5}
                        step={1}
                        value={setting.min_hint_level}
                        onValueChange={(nextValue) =>
                          updateSkillLearningSetting(
                            editingSkillSelection.skill_names,
                            {
                              min_hint_level: Math.max(
                                0,
                                Math.min(5, Math.trunc(nextValue)),
                              ),
                            },
                          )
                        }
                        className="w-20 rounded-md border border-slate-200 px-3 py-2 text-center"
                      />
                    </label>
                    <label className="flex items-start gap-3 px-3 py-3 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={setting.learn_when_affordable}
                        onChange={(event) =>
                          updateSkillLearningSetting(
                            editingSkillSelection.skill_names,
                            {
                              learn_when_affordable: event.target.checked,
                            },
                          )
                        }
                        className="mt-1"
                      />
                      <span>
                        <strong className="block font-medium text-slate-800">
                          PT 足够就学
                        </strong>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          不等待购买时间，当前 PT 足够时立即检查学习
                        </span>
                      </span>
                    </label>
                  </div>

                  <section className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-800">
                          指定学习时间
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          未选择时使用预设中的统一购买技能时间
                        </p>
                      </div>
                      {setting.purchase_turns.length ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateSkillLearningSetting(
                              editingSkillSelection.skill_names,
                              { purchase_turns: [] },
                            )
                          }
                          className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
                        >
                          改用统一时间
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-3 flex gap-1 rounded-lg bg-slate-100 p-1">
                      {SKILL_PURCHASE_YEAR_OPTIONS.map((year) => (
                        <button
                          key={year.offset}
                          type="button"
                          onClick={() => setSkillSettingYearOffset(year.offset)}
                          className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                            skillSettingYearOffset === year.offset
                              ? 'bg-white text-indigo-700 shadow-sm'
                              : 'text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {year.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                      {MONTH_OPTIONS.map((month) => (
                        <div
                          key={month}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                        >
                          <p className="mb-1 text-center text-caption font-medium text-slate-500">
                            {month}月
                          </p>
                          <div className="grid grid-cols-2 gap-1">
                            {([1, 2] as const).map((half) => {
                              const turn = skillPurchaseTurn(
                                skillSettingYearOffset,
                                month,
                                half,
                              );
                              const selected =
                                setting.purchase_turns.includes(turn);
                              return (
                                <button
                                  key={half}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() =>
                                    updateSkillLearningSetting(
                                      editingSkillSelection.skill_names,
                                      {
                                        purchase_turns: selected
                                          ? setting.purchase_turns.filter(
                                              (value) => value !== turn,
                                            )
                                          : [
                                              ...setting.purchase_turns,
                                              turn,
                                            ].sort(
                                              (left, right) => left - right,
                                            ),
                                      },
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
                      {setting.purchase_turns.map((turn) => (
                        <button
                          key={turn}
                          type="button"
                          onClick={() =>
                            updateSkillLearningSetting(
                              editingSkillSelection.skill_names,
                              {
                                purchase_turns: setting.purchase_turns.filter(
                                  (value) => value !== turn,
                                ),
                              },
                            )
                          }
                          title="点击移除"
                          className="rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-1 text-caption text-indigo-700 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        >
                          {skillPurchaseTurnLabel(turn)} ×
                        </button>
                      ))}
                      {!setting.purchase_turns.length ? (
                        <span className="py-1 text-xs text-slate-400">
                          当前使用统一购买技能时间
                        </span>
                      ) : null}
                    </div>
                  </section>
                </div>
              );
            })()}
            <div className="successionPickerFooter flex justify-end">
              <button
                type="button"
                onClick={() => setEditingSkillSelectionId('')}
              >
                完成
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {appendPlanPickerOpen ? (
        <div className="successionPickerTheme successionPickerOverlay z-[60]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择后续养马详设"
            className="successionPickerDialog max-h-[85vh] w-full max-w-3xl"
          >
            <div className="plannerDialogHeaderBlock">
              <h3 className="text-lg font-bold text-slate-900">
                选择后续养马详设
              </h3>
              <p className="uma-prose mt-1 text-data text-slate-500">
                当前无法修改详设内容，如果想要修改，请关闭当前计划。
              </p>
            </div>
            <div className="overflow-y-auto p-4">
              {appendBlockedByContinuous ? (
                <p className="uma-prose mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-data text-amber-800">
                  当前计划没有自然结束点。请先在运行计划中改为“单次”或“完成 X
                  次”并应用，再添加后续计划。
                </p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                {offlineAccountCareerSettings.map((setting) => {
                  const offline = setting.mode === 'offline';
                  const charaId = Number(String(setting.card_id).slice(0, 4));
                  const umaName =
                    umaDatabase?.cards?.[setting.card_id]?.name ||
                    umaDatabase?.charas?.[charaId]?.name ||
                    '未知马娘';
                  const settingUma = dashboard?.umas.find(
                    (uma) => uma.id === setting.card_id,
                  );
                  const settingUmaIconPath = horseIconPath(
                    setting.card_id,
                    settingUma?.rarity || 0,
                    settingUma?.race_cloth_id || 0,
                  );
                  const deckSupportIds = (
                    setting.support_card_ids || []
                  ).filter(Boolean);
                  const settingFriendCardId =
                    setting.friend_card_id ||
                    Number(setting.friend_key?.split(':').pop()) ||
                    0;
                  const friendSupportName =
                    setting.friend_support_name ||
                    umaDatabase?.supportCards?.[settingFriendCardId]?.name ||
                    (settingFriendCardId ? '未知支援卡' : '未选择');
                  const settingParent1 = setting.parent_1_snapshot;
                  const settingParent2 = setting.parent_2_snapshot;
                  const invalid = offline
                    ? Boolean(offlineScheduleError(setting))
                    : !presets.some(
                        (preset) => preset.name === setting.preset_name,
                      );
                  return (
                    <article
                      key={setting.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <strong className="block truncate text-sm text-slate-900">
                            {setting.name}
                          </strong>
                          <span className="mt-1 block truncate text-xs text-slate-500">
                            {offline
                              ? '游戏离线育成'
                              : `预设：${setting.preset_name}`}
                          </span>
                        </div>
                        <span className={careerSettingModeBadgeClass(offline)}>
                          {offline ? '离线' : '在线'}
                        </span>
                      </div>
                      <div className="mt-3 space-y-2.5 text-xs text-slate-500">
                        <div>
                          <div className="flex flex-nowrap gap-1">
                            {deckSupportIds.map((supportCardId) => {
                              const supportName =
                                umaDatabase?.supportCards?.[supportCardId]
                                  ?.name || '未知支援卡';
                              return (
                                <span
                                  key={supportCardId}
                                  title={supportName}
                                  className="h-10 w-10 flex-none overflow-hidden rounded border border-slate-200 bg-slate-100"
                                >
                                  <AssetIcon
                                    path={supportIconPath(supportCardId)}
                                    alt={supportName}
                                    className="h-full w-full object-cover"
                                  />
                                </span>
                              );
                            })}
                            {settingFriendCardId ? (
                              <>
                                <span className="flex h-10 flex-none items-center text-sm font-bold text-violet-500">
                                  +
                                </span>
                                <span
                                  title={`借用支援：${friendSupportName}`}
                                  className="h-10 w-10 flex-none overflow-hidden rounded border border-violet-300 bg-slate-100"
                                >
                                  <AssetIcon
                                    path={supportIconPath(settingFriendCardId)}
                                    alt={friendSupportName}
                                    className="h-full w-full object-cover"
                                  />
                                </span>
                              </>
                            ) : null}
                            {!deckSupportIds.length && !settingFriendCardId ? (
                              <span className="text-slate-400">
                                未保存卡组信息
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          {[
                            {
                              label: '育成',
                              name: umaName,
                              iconPath: settingUmaIconPath,
                              rental: false,
                            },
                            {
                              label: '继承 1',
                              name: settingParent1?.name || '未选择',
                              iconPath: settingParent1
                                ? horseIconPath(
                                    settingParent1.card_id,
                                    settingParent1.rarity,
                                    settingParent1.race_cloth_id,
                                  )
                                : undefined,
                              rental:
                                parentViewerIdFromSelection(
                                  setting.parent_key_1,
                                ) > 0,
                            },
                            {
                              label: '继承 2',
                              name: settingParent2?.name || '未选择',
                              iconPath: settingParent2
                                ? horseIconPath(
                                    settingParent2.card_id,
                                    settingParent2.rarity,
                                    settingParent2.race_cloth_id,
                                  )
                                : undefined,
                              rental:
                                parentViewerIdFromSelection(
                                  setting.parent_key_2,
                                ) > 0,
                            },
                          ].map(({ label, name, iconPath, rental }) => {
                            return (
                              <div
                                key={label}
                                title={`${label}：${name}`}
                                className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2"
                              >
                                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-slate-50 text-caption text-slate-400">
                                  {iconPath ? (
                                    <AssetIcon
                                      path={iconPath}
                                      alt={name}
                                      className="h-full w-full object-contain"
                                    />
                                  ) : (
                                    '—'
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block whitespace-nowrap text-caption font-medium text-slate-600">
                                    {label}
                                  </span>
                                  {rental ? (
                                    <span className="mt-0.5 inline-flex">
                                      <RentalParentBadge />
                                    </span>
                                  ) : !iconPath ? (
                                    <span className="block whitespace-nowrap text-caption text-slate-400">
                                      未选
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      {invalid ? (
                        <p className="mt-3 text-xs text-red-600">
                          {offline
                            ? '该离线详设尚未选择游戏赛程槽位'
                            : '绑定的预设不存在'}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        disabled={invalid || appendBlockedByContinuous}
                        onClick={() => {
                          setAppendPlanPickerOpen(false);
                          setPendingRun({
                            type: 'append',
                            settingId: setting.id,
                          });
                          setRunMode('single');
                          setRunCountTarget(1);
                          setJewelDropTarget(20);
                          setRunDialogOpen(true);
                        }}
                        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Play size={15} />
                        选择并设置运行方式
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>
            <div className="successionPickerFooter flex justify-end">
              <button
                type="button"
                onClick={() => setAppendPlanPickerOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {runDialogOpen ? (
        <div className="successionPickerTheme successionPickerOverlay z-[60]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择自动育成运行方式"
            className="successionPickerDialog max-h-[90vh] w-full max-w-2xl overflow-y-auto"
          >
            <div className="plannerDialogHeaderBlock">
              <h3 className="text-lg font-bold text-slate-900">
                {appendingCareerPlan ? '添加后续计划' : '选择运行方式'}
              </h3>
              {appendingCareerPlan ? (
                <p className="uma-prose mt-1 text-data text-slate-500">
                  后续详设：{pendingRunSetting?.name || '未知详设'}
                </p>
              ) : null}
            </div>
            <div className="p-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {(appendingCareerPlan
                  ? [
                      {
                        id: 'single' as const,
                        title: '单次',
                        detail: '完成一次后进入下一项',
                        icon: Play,
                      },
                      {
                        id: 'continuous' as const,
                        title: '持续',
                        detail: '作为队列最后一项持续执行',
                        icon: RefreshCw,
                      },
                      {
                        id: 'count' as const,
                        title: '完成 X 次',
                        detail: '连续完成指定次数',
                        icon: ListChecks,
                      },
                      {
                        id: 'jewel_drops' as const,
                        title: '获得 X 次',
                        detail: '获得指定次数掉钻后进入下一项',
                        icon: Gem,
                      },
                    ]
                  : [
                      {
                        id: 'single' as const,
                        title: '单次',
                        detail: '完成一次育成后停止',
                        icon: Play,
                      },
                      {
                        id: 'continuous' as const,
                        title: '持续',
                        detail: '持续自动开始下一次，直至手动停止',
                        icon: RefreshCw,
                      },
                      {
                        id: 'count' as const,
                        title: '完成 X 次',
                        detail: '完成指定次数后停止',
                        icon: ListChecks,
                      },
                      {
                        id: 'jewel_drops' as const,
                        title: '获得 X 次',
                        detail: `累计指定次数掉钻（${jewelQuotaLabel}）`,
                        icon: Gem,
                      },
                    ]
                ).map((option) => {
                  const IconComponent = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        setRunMode(option.id);
                      }}
                      className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                        runMode === option.id
                          ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-indigo-50/30'
                      }`}
                    >
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-white text-indigo-600 shadow-sm">
                        <IconComponent size={18} />
                      </span>
                      <span>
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

              {appendingCareerPlan ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                  此项继承整个运行计划的设置：
                  <strong className="ml-1 text-slate-800">
                    {repeatDaily ? '每天重复' : '仅运行一次计划'}
                  </strong>
                </div>
              ) : (
                <section className="mt-4 rounded-xl bg-slate-50/80 p-2.5">
                  <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg bg-white/90 p-1 shadow-sm ring-1 ring-slate-200/70">
                    {[
                      {
                        id: 'now' as const,
                        label: '立即启动',
                        icon: Play,
                      },
                      {
                        id: 'scheduled' as const,
                        label: '定时启动',
                        icon: CalendarClock,
                      },
                      {
                        id: 'daily' as const,
                        label: '每日重复',
                        icon: CalendarCheck,
                      },
                    ].map((timingOption) => {
                      const TimingIcon = timingOption.icon;
                      const selected =
                        timingOption.id === 'daily'
                          ? repeatDaily
                          : !repeatDaily && scheduleTiming === timingOption.id;
                      return (
                        <button
                          key={timingOption.id}
                          type="button"
                          onClick={() => {
                            const nextDaily = timingOption.id === 'daily';
                            setRepeatDaily(nextDaily);
                            if (!nextDaily) {
                              setScheduleTiming(timingOption.id);
                            }
                            if (
                              timingOption.id === 'scheduled' &&
                              !scheduledStartAt
                            ) {
                              setScheduledStartAt(defaultScheduledDateTime());
                            }
                            if (nextDaily && runMode === 'jewel_drops') {
                              setJewelDropTarget(20);
                            }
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
                  {!repeatDaily && scheduleTiming === 'scheduled' ? (
                    <label className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-white/90 px-2.5 py-2 text-xs text-slate-600 shadow-sm ring-1 ring-slate-200/70">
                      <span className="font-medium">启动日期和时间</span>
                      <input
                        type="datetime-local"
                        value={scheduledStartAt}
                        onChange={(event) =>
                          setScheduledStartAt(event.target.value)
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
                          value={scheduleStartTime}
                          onChange={(event) =>
                            setScheduleStartTime(event.target.value)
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
                          value={scheduleEndTime}
                          onChange={(event) =>
                            setScheduleEndTime(event.target.value)
                          }
                          className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <p className="text-slate-400">
                        北京时间，支持跨日（同设为 05:00 即全天周期）
                      </p>
                    </div>
                  ) : null}
                </section>
              )}

              {runMode === 'count' ? (
                <RunTargetInput
                  compact
                  embedded
                  className="mt-3 w-full"
                  prefix={repeatDaily ? '每天完成' : '完成'}
                  value={runCountTarget}
                  max={100}
                  suffix="次育成"
                  onValueChange={setRunCountTarget}
                />
              ) : null}

              {runMode === 'jewel_drops' ? (
                <RunTargetInput
                  compact
                  embedded
                  className="mt-3 w-full"
                  prefix={repeatDaily ? '每日达到' : '获得'}
                  value={jewelDropTarget}
                  max={20}
                  suffix="次宝石掉落"
                  hint={
                    repeatDaily
                      ? '当日已获掉钻计入目标'
                      : jewelQuotaLabel
                  }
                  onValueChange={setJewelDropTarget}
                />
              ) : null}
            </div>
            <div className="successionPickerFooter flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRunDialogOpen(false);
                  setPendingRun(null);
                }}
                disabled={Boolean(busy)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <span className="text-xs">取消</span>
              </button>
              <button
                type="button"
                onClick={confirmRunPlan}
                disabled={
                  Boolean(busy) ||
                  (!appendingCareerPlan &&
                    !repeatDaily &&
                    scheduleTiming === 'scheduled' &&
                    !scheduledDateTimeIsFuture(scheduledStartAt))
                }
                className="flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
              >
                <Play size={14} />
                <span className="text-xs">
                  {busy
                    ? appendingCareerPlan
                      ? '正在添加…'
                      : '正在启动…'
                    : appendingCareerPlan
                      ? '添加到后续计划'
                      : !repeatDaily && scheduleTiming === 'scheduled'
                        ? '预约启动'
                        : '开始运行'}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <SkillSelector
        open={skillPickerOpen}
        title="选择育成中学习的技能"
        skills={skills}
        selectedNames={skillPriorityNames}
        blockedNames={[]}
        onToggle={togglePrioritySkill}
        onAddGroup={addSkillGroup}
        onClose={() => setSkillPickerOpen(false)}
      />
      <div className="flex h-full min-h-0 w-full flex-col">
        <AppMenuPortal targetId="app-page-title">
          <span>
            {activeTab === 'daily' && activeToolApp
              ? activeToolApp === 'daily'
                ? '日常'
                : activeToolApp === 'succession'
                  ? '种马设计'
                  : '种马库'
              : autoResearchTabs.find((tab) => tab.id === activeTab)?.label ||
                '自动育成'}
          </span>
        </AppMenuPortal>

        <AppMenuPortal>
          <div className="autoResearchHeaderActions flex min-w-0 items-center gap-1.5">
            <span
              className="autoResearchHeaderServer max-w-44 truncate text-caption text-slate-500"
              title={server || '未连接服务器'}
            >
              {server || '未选择服务器'}
            </span>
            {selectedAccount ? (
              <span
                className={`autoResearchHeaderStatus inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-semibold ${
                  serverHostedMode
                    ? 'bg-sky-100 text-sky-800'
                    : localSessionMode || localAccountSessionState === 'ready'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                <span className="autoResearchHeaderFullLabel">
                  {serverHostedMode
                    ? '服务器托管'
                    : localSessionMode || localAccountSessionState === 'ready'
                      ? '本地'
                      : '未登录'}
                </span>
                <span className="autoResearchHeaderCompactLabel">
                  {serverHostedMode
                    ? '托管'
                    : localSessionMode || localAccountSessionState === 'ready'
                      ? '本地'
                      : '离线'}
                </span>
              </span>
            ) : null}
            {selectedAccount ? (
              <>
                <button
                  type="button"
                  onClick={() => openLoginSettings()}
                  className="autoResearchHeaderAccountPill flex h-7 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  title={`账号：${selectedAccountName}`}
                  aria-label={`账号：${selectedAccountName}`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full sm:hidden ${
                      serverHostedMode
                        ? 'bg-sky-500'
                        : localSessionMode ||
                            localAccountSessionState === 'ready'
                          ? 'bg-emerald-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  <Users className="hidden shrink-0 sm:inline" size={15} />
                  <span className="autoResearchHeaderAccountName max-w-[7.5rem] truncate sm:max-w-32">
                    {selectedAccountName}
                  </span>
                </button>
                {showMobileHeaderRefresh ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedAccountId) return;
                      if (activeTab === 'history') {
                        loadCareerHistory(selectedAccountId).catch(
                          () => undefined,
                        );
                        return;
                      }
                      if (activeTab === 'daily') {
                        if (activeToolApp === 'library') {
                          setBusy('options-index');
                          loadAccountOptions(selectedAccountId, true, {
                            preferLocal: true,
                          })
                            .catch((caught) =>
                              setError((caught as Error).message),
                            )
                            .finally(() => setBusy(''));
                          return;
                        }
                        loadDailyTasks(selectedAccountId).catch(
                          () => undefined,
                        );
                        return;
                      }
                      if (!serverHostedMode) {
                        loginAndReadLatest(selectedAccountId).catch(
                          () => undefined,
                        );
                        return;
                      }
                      refreshCurrentAccount();
                    }}
                    disabled={
                      !selectedAccountId ||
                      Boolean(disconnectingAccountId) ||
                      Boolean(checkingExistingRuntimeAccountId) ||
                      mobileHeaderRefreshing
                    }
                    className="autoResearchHeaderAction flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 sm:hidden"
                    aria-label={
                      activeTab === 'history'
                        ? '刷新记录'
                        : activeTab === 'daily'
                          ? activeToolApp === 'library'
                            ? '刷新种马库'
                            : '刷新日常'
                          : serverHostedMode
                            ? '刷新账号'
                            : '重新登录账号'
                    }
                  >
                    <RefreshCw
                      className={mobileHeaderRefreshing ? 'animate-spin' : ''}
                      size={16}
                    />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (!serverHostedMode && selectedAccountId) {
                      loginAndReadLatest(selectedAccountId).catch(
                        () => undefined,
                      );
                      return;
                    }
                    refreshCurrentAccount();
                  }}
                  disabled={
                    !selectedAccountId ||
                    Boolean(disconnectingAccountId) ||
                    Boolean(checkingExistingRuntimeAccountId) ||
                    busy === `refresh-${selectedAccountId}` ||
                    busy === `login-${selectedAccountId}`
                  }
                  className="autoResearchHeaderDesktopOnly autoResearchHeaderAction flex h-7 items-center whitespace-nowrap rounded-md px-2 text-xs text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  aria-label={serverHostedMode ? '刷新账号' : '重新登录账号'}
                >
                  <RefreshCw
                    className={`mr-1 inline ${busy === `refresh-${selectedAccountId}` ? 'animate-spin' : ''}`}
                    size={15}
                  />
                  <span className="autoResearchHeaderActionLabel">
                    {busy === `refresh-${selectedAccountId}`
                      ? serverHostedMode
                        ? '刷新中…'
                        : '重新登录中…'
                      : busy === `login-${selectedAccountId}`
                        ? '登录中…'
                        : serverHostedMode
                          ? '刷新'
                          : localAccountSessionState === 'ready'
                            ? '重新登录'
                            : '登录'}
                  </span>
                </button>
                {serverHostedMode ||
                localSessionMode ||
                localAccountSessionState === 'ready' ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (serverHostedMode) {
                        exitAutoResearchLogin().catch(() => undefined);
                        return;
                      }
                      if (selectedAccountId) {
                        logoutLocalAccount(selectedAccountId).catch(
                          () => undefined,
                        );
                      }
                    }}
                    disabled={Boolean(loginProgress || disconnectingAccountId)}
                    className="autoResearchHeaderDesktopOnly autoResearchHeaderAction flex h-7 items-center whitespace-nowrap rounded-md px-2 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                    aria-label="退出登录"
                  >
                    <LogOut className="mr-1 inline" size={15} />
                    <span className="autoResearchHeaderActionLabel">
                      退出登录
                    </span>
                  </button>
                ) : null}
              </>
            ) : (
              <button
                type="button"
                onClick={() => openLoginSettings()}
                className="autoResearchHeaderAction flex h-7 items-center gap-1 whitespace-nowrap rounded-md bg-indigo-600 px-2 text-xs font-semibold text-white hover:bg-indigo-700"
                title="选择账号与服务器"
                aria-label="选择账号与服务器"
              >
                <Users size={15} />
                <span className="autoResearchHeaderActionLabel">
                  未选择账号
                </span>
              </button>
            )}
          </div>
        </AppMenuPortal>

        <AppMenuPortal targetId="app-page-tabs">
          <nav
            className="autoResearchDesktopTabs pointer-events-none px-3 pb-2.5 pt-1.5"
            aria-label="自动育成设置"
          >
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/90 p-1 shadow-sm backdrop-blur-xl">
              {autoResearchTabs.map((tab) => {
                const IconComponent = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigateToTab(tab.id)}
                    aria-current={activeTab === tab.id ? 'page' : undefined}
                    className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-ui duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-1 ${
                      activeTab === tab.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <IconComponent size={15} />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </nav>
        </AppMenuPortal>

        <div
          className={`autoResearchContentGrid grid min-h-0 flex-1 gap-4 bg-transparent ${
            activeTab === 'presets' || activeTab === 'career'
              ? 'overflow-hidden'
              : 'overflow-y-auto overscroll-contain'
          } ${
            activeTab === 'accounts'
              ? 'xl:grid-cols-[390px_minmax(0,1fr)]'
              : 'grid-cols-1'
          }`}
        >
          {disconnectingAccountId ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 xl:col-span-2">
              <div className="flex items-center gap-2 font-semibold">
                <RefreshCw className="animate-spin" size={15} />
                正在退出账号
              </div>
              <p className="mt-1 text-xs text-slate-500">
                正在断开当前前端会话，账号在后端的登录与养马状态会继续保留。
              </p>
            </div>
          ) : null}

          <aside className={activeTab === 'accounts' ? 'space-y-4' : 'hidden'}>
            <section className={panelClass('p-4')}>
              <h2 className="text-section flex items-center gap-2 font-bold">
                <Plus size={18} />
                添加账号
              </h2>
              {captured.length ? (
                <div className="mt-3 rounded-lg bg-slate-100 p-3 text-sm text-slate-600">
                  UmaShow 已捕获并持久化 {captured.length} 个登录凭据。
                </div>
              ) : null}

              <div className="mt-4">
                <p className="text-sm font-semibold text-slate-700">
                  方法一：导入账号数据库
                </p>
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={`mt-2 rounded-xl border-2 border-dashed p-4 text-center text-xs ${
                    dragging
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-200'
                  }`}
                >
                  <Database className="mx-auto mb-2 text-slate-400" size={24} />
                  <p>选择或拖入手机导出的账号数据库（.db 或 .mdb）</p>
                  <p className="mt-1 text-xs text-slate-400">
                    /data/user/0/com.bilibili.umamusu/databases/
                  </p>
                  <label className="mt-3 inline-flex min-h-7 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-caption font-medium text-slate-600 hover:bg-slate-50">
                    <Upload className="mr-1" size={12} />
                    选择文件
                    <input
                      type="file"
                      accept={accountDatabaseAccept}
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) importUsersDb(file);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-sm font-semibold text-slate-700">
                  方法二：手动填写
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  直接填写账号的 UID 和 access_key。
                </p>
                <div className="mt-2 grid gap-1.5">
                  <input
                    value={manualUid}
                    onChange={(event) => setManualUid(event.target.value)}
                    placeholder="uid"
                    className={accountManualInputClass}
                  />
                  <input
                    value={manualAccessKey}
                    onChange={(event) => setManualAccessKey(event.target.value)}
                    placeholder="access_key"
                    type="password"
                    className={accountManualInputClass}
                  />
                  <button
                    type="button"
                    onClick={addManual}
                    className="min-h-7 rounded-md border border-slate-200 px-2.5 py-1 text-caption font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    手动添加
                  </button>
                </div>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-sm font-semibold text-slate-700">
                  方法三：B 站短信登录
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  验证手机号后自动获取并保存 access_key。
                </p>
                <button
                  type="button"
                  onClick={() => setSmsLoginOpen(true)}
                  disabled={Boolean(busy || loginProgress)}
                  className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <MessageSquare size={14} />
                  打开短信登录
                </button>
              </div>
            </section>

            <section className={panelClass('p-4')}>
              <h2 className="text-section flex items-center gap-2 font-bold">
                <Users size={18} />
                账号列表
              </h2>
              <div className="mt-3 space-y-2">
                {accounts.map((account) => (
                  <div
                    key={account.id}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      selectedAccountId === account.id
                        ? 'border-indigo-400 bg-indigo-50'
                        : 'border-slate-100 hover:border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        requestEditorLeave(() => {
                          setCareerSaveOpen(false);
                          setPresetEditorOpen(false);
                          setSelectedAccountId(account.id);
                        })
                      }
                      disabled={Boolean(
                        loginProgress || disconnectingAccountId,
                      )}
                      className="flex w-full items-start justify-between gap-2 text-left disabled:cursor-wait"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {account.label || `UID ${account.uid}`}
                        </p>
                        <p className="text-xs text-slate-400">
                          {account.uid} · {account.accessKeyPreview}
                        </p>
                        {account.runtime.last_refreshed_at ? (
                          <p className="mt-0.5 text-xs text-slate-400">
                            上次完整刷新：
                            {new Date(
                              account.runtime.last_refreshed_at,
                            ).toLocaleString()}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-caption ${disconnectingAccountId === account.id ? 'bg-amber-100 text-amber-700' : runtimeSessionOwner(account.runtime) === 'server' ? 'bg-sky-100 text-sky-800' : runtimeSessionOwner(account.runtime) === 'local' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                      >
                        {disconnectingAccountId === account.id
                          ? '退出中…'
                          : loginProgress?.accountId === account.id
                            ? loginProgress.action === 'refresh'
                              ? '刷新中…'
                              : '登录中…'
                            : runtimeSessionOwner(account.runtime) === 'server'
                              ? '服务器托管'
                              : runtimeSessionOwner(account.runtime) === 'local'
                                ? '本地模式'
                                : '未登录'}
                      </span>
                    </button>
                    <div className="mt-3 flex flex-wrap gap-1">
                      {account.runtime.logged_in ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                runtimeSessionOwner(account.runtime) ===
                                'server'
                              ) {
                                accountAction(account.id, 'refresh').catch(
                                  () => undefined,
                                );
                                return;
                              }
                              loginAndReadLatest(account.id).catch(
                                () => undefined,
                              );
                            }}
                            disabled={
                              Boolean(loginProgress) ||
                              Boolean(disconnectingAccountId) ||
                              busy === `refresh-${account.id}`
                            }
                            className="rounded-md bg-white px-2 py-1 text-caption disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`mr-1 inline ${busy === `refresh-${account.id}` ? 'animate-spin' : ''}`}
                              size={12}
                            />
                            {busy === `refresh-${account.id}`
                              ? runtimeSessionOwner(account.runtime) ===
                                'server'
                                ? '刷新中…'
                                : '重新登录中…'
                              : runtimeSessionOwner(account.runtime) ===
                                  'server'
                                ? '刷新服务器'
                                : '重新登录'}
                          </button>
                          {runtimeSessionOwner(account.runtime) === 'server' ? (
                            <button
                              type="button"
                              onClick={() => resetAccount(account.id)}
                              disabled={Boolean(
                                busy || loginProgress || disconnectingAccountId,
                              )}
                              className="rounded-md bg-white px-2 py-1 text-caption text-amber-700 disabled:opacity-50"
                            >
                              {busy === `reset-${account.id}` ? (
                                <RefreshCw
                                  className="mr-1 inline animate-spin"
                                  size={12}
                                />
                              ) : (
                                <RotateCcw className="mr-1 inline" size={12} />
                              )}
                              {busy === `reset-${account.id}`
                                ? '重置中'
                                : '强制重置'}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                runtimeSessionOwner(account.runtime) ===
                                'server'
                              ) {
                                accountAction(account.id, 'logout').catch(
                                  () => undefined,
                                );
                                return;
                              }
                              logoutLocalAccount(account.id).catch(
                                () => undefined,
                              );
                            }}
                            disabled={Boolean(
                              busy || loginProgress || disconnectingAccountId,
                            )}
                            className="rounded-md bg-white px-2 py-1 text-caption disabled:opacity-50"
                          >
                            <LogOut className="mr-1 inline" size={12} />
                            {disconnectingAccountId === account.id
                              ? '退出中'
                              : '退出'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            loginAndReadLatest(account.id).catch(
                              () => undefined,
                            )
                          }
                          disabled={Boolean(
                            loginProgress || disconnectingAccountId,
                          )}
                          className="rounded-md bg-indigo-600 px-2 py-1 text-caption text-white disabled:opacity-50"
                        >
                          <LogIn className="mr-1 inline" size={12} />
                          {loginProgress?.accountId === account.id
                            ? `登录中 ${loginProgress.elapsed}s`
                            : loginProgress
                              ? '等待登录'
                              : '登录并读取'}
                        </button>
                      )}
                      <AccountManagementActions
                        accountName={account.label || `UID ${account.uid}`}
                        onCopy={() =>
                          copyAccountAccessKey(account).catch(() => undefined)
                        }
                        onRename={() => openAccountAliasEditor(account)}
                        onDelete={() => openDeleteAccountDialog(account)}
                        deleteDisabledReason={accountDeleteBlockedReason(
                          account,
                        )}
                        busy={Boolean(
                          busy || loginProgress || disconnectingAccountId,
                        )}
                        className="ml-auto"
                      />
                    </div>
                  </div>
                ))}
                {!accounts.length ? (
                  <p className="py-6 text-center text-data text-slate-600">
                    还没有账号
                  </p>
                ) : null}
              </div>
            </section>
          </aside>

          <main
            className={`autoResearchMain flex min-h-0 min-w-0 flex-col gap-4 ${
              activeTab === 'presets' || activeTab === 'career'
                ? 'autoResearchTabScroll overflow-y-auto overscroll-contain'
                : ''
            }`}
          >
            {activeTab !== 'presets' && !selectedAccount ? (
              <section className="flex min-h-full flex-col items-center justify-center p-8 text-center text-slate-500 sm:p-12">
                <Users className="mx-auto text-slate-300" size={40} />
                <p className="mt-3 text-data font-medium text-slate-700">
                  请先选择要使用的账号。
                </p>
                <button
                  type="button"
                  onClick={() => openLoginSettings()}
                  className="uma-clay-button-primary mt-4 inline-flex min-h-10 items-center gap-1.5 px-5 py-2.5 text-data font-semibold"
                >
                  <Users size={16} />
                  <span>账号与登录</span>
                </button>
              </section>
            ) : !['presets', 'history'].includes(activeTab) &&
              disconnectingAccountId === selectedAccount?.id ? (
              <section className="flex min-h-full items-center justify-center p-8 text-center">
                <div>
                  <RefreshCw
                    className="mx-auto animate-spin text-slate-400"
                    size={42}
                  />
                  <p className="mt-4 font-semibold text-slate-700">
                    正在退出账号
                  </p>
                  <p className="uma-prose mt-2 text-data text-slate-600">
                    仅断开当前前端连接，后端登录和养马状态不会被清除。
                  </p>
                </div>
              </section>
            ) : !['presets', 'history'].includes(activeTab) &&
              loginProgress?.accountId === selectedAccount?.id ? (
              <section className="flex min-h-full items-center justify-center p-8 text-center">
                <div>
                  {loginProgressComplete ? (
                    <Check className="mx-auto text-emerald-500" size={42} />
                  ) : (
                    <RefreshCw
                      className="mx-auto animate-spin text-indigo-600"
                      size={42}
                    />
                  )}
                  <p className="mt-4 font-semibold text-slate-700">
                    {loginProgressComplete
                      ? '登录完成，正在载入账号界面'
                      : loginProgress?.action === 'refresh'
                        ? '正在重新登录账号'
                        : '正在登录账号'}
                  </p>
                  <p className="uma-prose mt-2 text-data text-slate-600">
                    {loginProgress?.detail}
                  </p>
                </div>
              </section>
            ) : !['presets', 'history', 'daily'].includes(activeTab) &&
              !automationActive &&
              (!dashboard ||
                (!serverHostedMode && localAccountSessionState !== 'ready')) ? (
              <section className="flex min-h-full flex-col items-center justify-center p-12 text-center">
                {activeTab !== 'daily' &&
                checkingExistingRuntimeAccountId === selectedAccount?.id ? (
                  <RefreshCw
                    className="mx-auto animate-spin text-indigo-400"
                    size={42}
                  />
                ) : (
                  <LogIn className="mx-auto text-slate-300" size={42} />
                )}
                <h2 className="text-section mt-3 font-bold text-slate-800">
                  {checkingExistingRuntimeAccountId === selectedAccount?.id
                    ? '正在连接服务器上的托管任务'
                    : '未登录'}
                </h2>

                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectedAccount && loginAndReadLatest(selectedAccount.id)
                    }
                    disabled={Boolean(
                      loginProgress ||
                        disconnectingAccountId ||
                        checkingExistingRuntimeAccountId ===
                          selectedAccount?.id,
                    )}
                    className="uma-clay-button-primary px-5 py-2.5 font-semibold disabled:opacity-50"
                  >
                    {loginProgress?.accountId === selectedAccount?.id
                      ? `登录中 ${loginProgress?.elapsed || 0}s · ${loginProgress?.detail || '正在连接登录服务'}`
                      : loginProgress
                        ? '请等待其他账号登录完成'
                        : checkingExistingRuntimeAccountId ===
                            selectedAccount?.id
                          ? '正在连接账号'
                          : disconnectingAccountId
                            ? '请等待账号退出完成'
                            : '登录'}
                  </button>
                </div>
              </section>
            ) : (
              <>
                {dashboard?.account && activeTab === 'accounts' ? (
                  <>
                    <section
                      className={`${panelClass('p-4')} grid gap-3 sm:grid-cols-2 lg:grid-cols-8`}
                    >
                      {[
                        [
                          'TP',
                          `${dashboard.account.tp.current}/${dashboard.account.tp.max}`,
                        ],
                        ['萝卜', dashboard.account.carrots.total],
                        ['金币', dashboard.account.gold],
                        ['闹钟', dashboard.account.clocks],
                        ['能量饮料30', dashboard.account.energy_drinks || 0],
                        [
                          '好友借马',
                          dashboard.account.rental_succession?.known
                            ? `${dashboard.account.rental_succession.remaining} 次剩余（${dashboard.account.rental_succession.used}/${dashboard.account.rental_succession.max}）`
                            : '未读取',
                        ],
                        [
                          '育成',
                          dashboard.account.career?.active
                            ? `${dashboard.account.career.name} T${dashboard.account.career.turn}`
                            : '无',
                        ],
                        [
                          '离线自动育成',
                          currentIdleSingleMode?.active
                            ? `${currentIdleSingleMode.name || '未知马娘'} · ${
                                currentIdleSingleMode.state === 'playing'
                                  ? '进行中'
                                  : currentIdleSingleMode.state === 'finished'
                                    ? '待查看结果'
                                    : '待游戏清理'
                              }`
                            : '无',
                        ],
                      ].map(([label, value]) => (
                        <div
                          key={String(label)}
                          className="rounded-xl bg-slate-50 p-3"
                        >
                          <p className="text-xs text-slate-400">{label}</p>
                          <p className="mt-1 truncate font-bold">{value}</p>
                        </div>
                      ))}
                    </section>
                    <section
                      className={`${panelClass('p-4')} flex flex-wrap items-center justify-between gap-3`}
                    >
                      <div>
                        <h2 className="text-section font-bold">
                          账号已经准备好
                        </h2>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => navigateToTab('career', 'career-task')}
                          className="rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        >
                          进入育成设置
                        </button>
                        {!automationActive ? (
                          <button
                            type="button"
                            onClick={() =>
                              navigateToTab('career', 'career-task')
                            }
                            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                          >
                            前往养马详设
                          </button>
                        ) : null}
                      </div>
                    </section>
                  </>
                ) : null}

                {activeTab === 'career' &&
                !isNestedView &&
                currentIdleSingleMode?.active &&
                !offlinePlanActive ? (
                  <AutoResearchNotice
                    title="检测到离线自动育成"
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={refreshIdleSingleMode}
                          disabled={busy === 'idle-single-mode-refresh'}
                          className="flex items-center gap-2 rounded-md bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white disabled:opacity-50"
                        >
                          <RefreshCw
                            size={14}
                            className={
                              busy === 'idle-single-mode-refresh'
                                ? 'animate-spin'
                                : ''
                            }
                          />
                          {busy === 'idle-single-mode-refresh'
                            ? '刷新中…'
                            : '刷新状态'}
                        </button>
                        <button
                          type="button"
                          onClick={abandonIdleSingleMode}
                          disabled={busy === 'idle-single-mode-abandon'}
                          className="flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                        >
                          <Trash2 size={14} />
                          {busy === 'idle-single-mode-abandon'
                            ? '正在放弃…'
                            : '放弃离线育成'}
                        </button>
                      </>
                    }
                  >
                    <p>
                      当前离线育成角色为「
                      {currentIdleSingleMode.name || '未知马娘'}
                      」。
                      {currentIdleSingleMode.state === 'playing'
                        ? '任务正在游戏服务器上自动进行，普通自动育成已暂停。'
                        : currentIdleSingleMode.state === 'finished'
                          ? '任务已完成，需在游戏内查看结果后才能继续普通育成。'
                          : '结果已查看，等待游戏完成离线任务清理。'}
                    </p>
                    {currentIdleSingleMode.ends_at ? (
                      <p className="mt-1 text-xs text-slate-500">
                        预计结束：{currentIdleSingleMode.ends_at}
                      </p>
                    ) : null}
                  </AutoResearchNotice>
                ) : null}

                {activeTab === 'career' && presetEditorOpen ? (
                  <PresetsTab
                    presetEditorOpen={presetEditorOpen}
                    presets={presets}
                    newPresetName={newPresetName}
                    setNewPresetName={setNewPresetName}
                    createPresetSlot={createPresetSlot}
                    openPresetEditor={(name) =>
                      requestEditorLeave(() => openPresetEditor(name), 'preset')
                    }
                    renamePreset={renamePreset}
                    careerSettings={careerSettings}
                    exportPreset={exportPreset}
                    deletePreset={deletePreset}
                    importPreset={importPreset}
                    setPresetEditorOpen={(next) =>
                      requestEditorLeave(
                        () => setPresetEditorOpen(next),
                        'preset',
                      )
                    }
                    savePreset={savePreset}
                    busy={busy}
                    presetSaved={!presetDraft.dirty && !presetSyncError}
                    presetDirty={presetDraft.dirty}
                    presetSyncError={presetSyncError}
                    scenarioId={scenarioId}
                    setScenarioId={setScenarioId}
                    runningStyle={runningStyle}
                    setRunningStyle={setRunningStyle}
                    skillSelections={skillSelections}
                    draggedPrioritySkill={draggedPrioritySkill}
                    setDraggedPrioritySkill={setDraggedPrioritySkill}
                    reorderPrioritySkill={reorderPrioritySkill}
                    setEditingSkillSelectionId={setEditingSkillSelectionId}
                    setSkillSettingYearOffset={setSkillSettingYearOffset}
                    setSkillPickerOpen={setSkillPickerOpen}
                    skillByName={skillByName}
                    skillLearningConditionLabel={skillLearningConditionLabel}
                    setSkillSelections={setSkillSelections}
                    skipDoubleCircle={skipDoubleCircle}
                    setSkipDoubleCircle={setSkipDoubleCircle}
                    maximizeSkillScoreAtEnd={maximizeSkillScoreAtEnd}
                    setMaximizeSkillScoreAtEnd={setMaximizeSkillScoreAtEnd}
                    skillPurchaseYearOffset={skillPurchaseYearOffset}
                    setSkillPurchaseYearOffset={setSkillPurchaseYearOffset}
                    skillPurchaseTurns={skillPurchaseTurns}
                    setSkillPurchaseTurns={setSkillPurchaseTurns}
                    fixedEventChoices={fixedEventChoices}
                    setFixedEventChoices={setFixedEventChoices}
                    stories={umaDatabase?.stories || []}
                    editingSkillSelectionId={editingSkillSelectionId}
                    setSkillLearningSettings={setSkillLearningSettings}
                    targetAttributes={targetAttributes}
                    setTargetAttributes={setTargetAttributes}
                    targetAttributeStages={targetAttributeStages}
                    setTargetAttributeStages={setTargetAttributeStages}
                    targetAttributeStageYearOffset={
                      targetAttributeStageYearOffset
                    }
                    setTargetAttributeStageYearOffset={
                      setTargetAttributeStageYearOffset
                    }
                    races={races}
                    selectedRaceIds={selectedRaceIds}
                    setSelectedRaceIds={setSelectedRaceIds}
                  />
                ) : null}

                {dashboard?.account &&
                activeTab === 'career' &&
                !presetEditorOpen &&
                (!automationActive || careerSaveOpen) ? (
                  <CareerTab
                    dashboard={dashboard}
                    careerSaveOpen={careerSaveOpen}
                    accountCareerSettings={offlineAccountCareerSettings}
                    applyCareerSetting={(id) =>
                      requestEditorLeave(() => applyCareerSetting(id))
                    }
                    continueWithSetting={openSavedRunDialog}
                    deleteCareerSetting={deleteCareerSetting}
                    uploadCareerSetting={uploadCareerSetting}
                    pullCloudConfiguration={pullCloudConfiguration}
                    cloudCareerConfigIds={cloudCareerConfigIds}
                    newCareerSaveName={newCareerSaveName}
                    setNewCareerSaveName={setNewCareerSaveName}
                    createCareerSave={createCareerSave}
                    automationActive={automationActive}
                    busy={busy}
                    activeCareer={activeCareer}
                    activeCareerIconPath={activeCareerIconPath}
                    abandonCareer={abandonCareer}
                    continuingCurrentCareer={continuingCurrentCareer}
                    canContinueCurrentCareer={canContinueCurrentCareer}
                    saveCareerSetting={saveCareerSetting}
                    saveAndApplyCareerSetting={saveAndApplyCareerSetting}
                    saveAndRunCareer={saveAndRunCareer}
                    editCareerPreset={() =>
                      requestEditorLeave(editCareerPreset, 'preset')
                    }
                    closeCareerEditor={closeCareerEditor}
                    careerDirty={careerDirty}
                    validationErrors={
                      careerValidationVisible ? careerValidationErrors : {}
                    }
                    presets={presets}
                    selectedUma={selectedUma}
                    careerSkillGroups={careerSkillGroups}
                    cardId={cardId}
                    setCardId={setCardId}
                    selectedParent1={selectedParent1}
                    selectedParent2={selectedParent2}
                    parent1={parent1}
                    parent2={parent2}
                    setParent1={setParent1}
                    setParent2={setParent2}
                    deckId={deckId}
                    setDeckId={setDeckId}
                    setSupportCardIds={setSupportCardIds}
                    selectedDeckCharaIds={selectedDeckCharaIds}
                    friendCardId={friendCardId}
                    setFriendCardId={setFriendCardId}
                    selectedFriendSupport={selectedFriendSupport}
                    visibleFriendSupports={visibleFriendSupports}
                    availableFriendSupportIds={availableFriendSupportIds}
                    burnClocks={burnClocks}
                    setBurnClocks={setBurnClocks}
                    clockUseLimit={clockUseLimit}
                    setClockUseLimit={setClockUseLimit}
                    recoverTpWithItem={recoverTpWithItem}
                    setRecoverTpWithItem={setRecoverTpWithItem}
                    recoverTpWithJewels={recoverTpWithJewels}
                    setRecoverTpWithJewels={setRecoverTpWithJewels}
                    transferMode={
                      offlineFactorSelection.transfer_mode || 'keep'
                    }
                    setTransferMode={(mode) =>
                      setOfflineFactorSelection((current) => ({
                        ...current,
                        transfer_mode: mode,
                      }))
                    }
                    selectionConflict={selectionConflict}
                    refreshOptionsIndex={refreshOptionsIndex}
                    renameCareerSetting={renameCareerSetting}
                    selectedAccountId={selectedAccountId}
                    careerMode={careerMode}
                    offlineSetup={offlineSetup}
                    offlineScenarios={
                      dashboard.offline_scenarios?.length
                        ? dashboard.offline_scenarios
                        : offlineSetup?.scenarios || []
                    }
                    offlineScenarioId={offlineScenarioId}
                    changeOfflineScenario={(selectedScenarioId) => {
                      if (selectedScenarioId === offlineScenarioId) return;
                      setOfflineScenarioId(selectedScenarioId);
                      setOfflineSetup(null);
                      setOfflineSetupAccountId('');
                      setOfflineRaceDeckNum(0);
                    }}
                    offlineRunningStyle={offlineRunningStyle}
                    setOfflineRunningStyle={setOfflineRunningStyle}
                    offlineRaceDeckNum={offlineRaceDeckNum}
                    offlineDesign={offlineDesign}
                    setOfflineDesign={setOfflineDesign}
                    setOfflineRaceDeckNum={setOfflineRaceDeckNum}
                    resetOfflineCareer={() => {
                      setOfflineSetup(null);
                      setOfflineSetupAccountId('');
                      setOfflineRaceDeckNum(0);
                    }}
                    prepareOfflineCareer={prepareOfflineCareer}
                    saveOfflineRaceDeck={saveOfflineRaceDeck}
                    races={races}
                    skills={skills}
                    offlineFactorSelection={offlineFactorSelection}
                    setOfflineFactorSelection={setOfflineFactorSelection}
                  />
                ) : null}

                {activeTab === 'career' &&
                automationActive &&
                !presetEditorOpen &&
                !careerSaveOpen ? (
                  <AutomationControlCard
                    automation={automation}
                    runnerStopping={runnerStopping}
                    runnerPaused={runnerPaused}
                    busy={busy}
                    runMode={controlRunMode}
                    setRunMode={setControlRunMode}
                    runCountTarget={controlRunCountTarget}
                    setRunCountTarget={setControlRunCountTarget}
                    jewelDropTarget={controlJewelDropTarget}
                    setJewelDropTarget={setControlJewelDropTarget}
                    repeatDaily={controlRepeatDaily}
                    scheduleStartTime={controlScheduleStartTime}
                    setScheduleStartTime={setControlScheduleStartTime}
                    scheduleEndTime={controlScheduleEndTime}
                    setScheduleEndTime={setControlScheduleEndTime}
                    scheduleTiming={controlScheduleTiming}
                    setScheduleTiming={setControlScheduleTiming}
                    scheduledStartAt={controlScheduledStartAt}
                    setScheduledStartAt={setControlScheduledStartAt}
                    runDailyTasksWithCareer={Boolean(
                      readCareerDailyTasks(selectedAccount?.uid || '')
                        ?.run_with_career,
                    )}
                    updateRunningAutomation={updateRunningAutomation}
                    pauseCareer={pauseCareerPlan}
                    resumeCareer={resumeCareerPlan}
                    closeCareerPlan={closeCareerPlan}
                    activeSetting={activeAutomationSetting}
                    editPreset={editPresetForCareerSetting}
                    canAppendCareerPlan={
                      Boolean(offlineAccountCareerSettings.length) &&
                      !appendBlockedByContinuous
                    }
                    openAppendCareerPlan={() => {
                      setRepeatDaily(schedule?.cadence === 'daily');
                      setAppendPlanPickerOpen(true);
                      setError('');
                    }}
                  />
                ) : null}

                {activeTab === 'career' &&
                automationActive &&
                !presetEditorOpen &&
                !careerSaveOpen ? (
                  <div id="career-progress" className="scroll-mt-28">
                    <ProgressTab
                      currentCareerActive={currentCareerActive}
                      activeCareerIconPath={activeCareerIconPath}
                      activeCareerFallbackIconPath={
                        activeCareerFallbackIconPath
                      }
                      activeCareer={
                        offlinePlanActive ? undefined : activeCareer
                      }
                      currentCareerUma={currentCareerUma}
                      runner={runner}
                      runnerStopping={runnerStopping}
                      runnerPaused={runnerPaused}
                      automationActive={automationActive}
                      currentRunnerStats={currentRunnerStats}
                      busy={busy}
                      activeSetting={activeAutomationSetting}
                      automation={automation}
                      offlineMode={offlinePlanActive}
                      serverHostedMode={serverHostedMode}
                      idleSingleMode={currentIdleSingleMode}
                      abandonCareer={stopCareer}
                    />
                  </div>
                ) : null}

                {activeTab === 'daily' ? (
                  <ToolsHub
                    activeApp={activeToolApp}
                    onSelectApp={setActiveToolApp}
                    showDaily
                    requiresLogin
                    loggedIn={localAccountSessionState === 'ready'}
                    loginBusy={
                      localAccountSessionState === 'checking' ||
                      loginProgress?.accountId === selectedAccount?.id
                    }
                    loginDetail={loginProgress?.detail || ''}
                    onLogin={() => {
                      if (!selectedAccount) return;
                      loginLocalAccount(selectedAccount.id, {
                        allowDuringHosted: true,
                      }).catch(() => undefined);
                    }}
                    dailyContent={
                      <DailyTasksTab
                        key={selectedAccountId}
                        overview={dailyTasksOverview}
                        loading={
                          dailyTasksLoading ||
                          localAccountSessionState === 'unknown' ||
                          localAccountSessionState === 'checking'
                        }
                        loadError={dailyTasksLoadError}
                        busy={busy}
                        locked={false}
                        onRetry={() => {
                          if (!selectedAccountId) return;
                          loadDailyTasks(selectedAccountId).catch(
                            () => undefined,
                          );
                        }}
                        onSave={saveDailyTasks}
                        onUpload={uploadDailyTasks}
                        onRun={runDailyTasks}
                      />
                    }
                    successionContent={
                      <SuccessionPlannerPage
                        embedded
                        dashboardParents={dashboard?.parents || []}
                        defaultAccountId={selectedAccountId}
                      />
                    }
                    libraryContent={
                      <BreedingLibraryApp
                        parents={dashboard?.parents || []}
                        accountId={selectedAccountId}
                        onRefreshParents={() => {
                          if (!selectedAccountId) return;
                          setBusy('options-index');
                          loadAccountOptions(selectedAccountId, true, {
                            preferLocal: true,
                          })
                            .catch((caught) =>
                              setError((caught as Error).message),
                            )
                            .finally(() => setBusy(''));
                        }}
                        refreshingParents={busy === 'options-index'}
                      />
                    }
                  />
                ) : null}

                {activeTab === 'history' ? (
                  server ? (
                    <HistoryTab
                      selectedCareerRecords={selectedCareerRecords}
                      setSelectedCareerRecords={setSelectedCareerRecords}
                      busy={busy}
                      key={`${server}:${selectedAccountId}`}
                      refreshRevision={`${historyRefreshRevision}:${serverConnectionRevision}`}
                      loadHistoryPage={async (view, offset) => {
                        const account = accountsRef.current.find(
                          (item) => item.id === selectedAccountId,
                        );
                        if (!account) throw new Error('本地账号不存在');
                        return request<HistoryPage>(
                          '/api/account/career/history/page/query',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              uid: account.uid, view, offset, limit: 10, days: 50,
                            }),
                          },
                        );
                      }}
                      loadTrackingPage={async (metric, offset) => {
                        const account = accountsRef.current.find(
                          (item) => item.id === selectedAccountId,
                        );
                        if (!account) throw new Error('本地账号不存在');
                        return request<TrackingPage>(
                          '/api/account/career/history/tracking/query',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              uid: account.uid, metric, offset, limit: 30, days: 50,
                            }),
                          },
                        );
                      }}
                      loadCareerHistoryDetail={async (reportId) => {
                        const account = accountsRef.current.find(
                          (item) => item.id === selectedAccountId,
                        );
                        if (!account) throw new Error('本地账号不存在');
                        const result = await request<{
                          reports: CareerSessionRecord[];
                        }>('/api/account/career/history/detail/query', {
                          method: 'POST',
                          body: JSON.stringify({
                            uid: account.uid,
                            report_id: reportId,
                          }),
                        });
                        return result.reports || [];
                      }}
                      selectedAccountId={selectedAccountId}
                      accountCareerSettings={accountCareerSettings}
                      downloadCareerSetting={downloadCareerSetting}
                      downloadTrainingHistory={downloadTrainingHistory}
                      localTrainingHistoryIds={localTrainingHistoryIds}
                      openTrainingHistory={openTrainingHistory}
                    />
                  ) : (
                    <section className="flex min-h-full flex-1 flex-col items-center justify-center p-8 text-center">
                      <Database size={38} className="text-slate-300" />
                      <h2 className="text-section mt-4 font-bold text-slate-800">
                        请先指定自动育成服务器
                      </h2>
                      <p className="uma-prose mt-2 text-data text-slate-500">
                        养马记录保存在服务器中，连接成功后才会显示。
                      </p>
                      <button
                        type="button"
                        onClick={() => openLoginSettings()}
                        className="mt-5 inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                      >
                        <Users size={16} />
                        账号与服务器
                      </button>
                    </section>
                  )
                ) : null}
              </>
            )}
          </main>
        </div>
        <nav className="autoResearchMobileTabs" aria-label="自动育成设置">
          {autoResearchTabs.map((tab) => {
            const IconComponent = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateToTab(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className="autoResearchMobileTab"
              >
                <IconComponent size={20} strokeWidth={2} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
