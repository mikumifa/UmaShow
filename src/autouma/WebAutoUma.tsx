/* eslint-disable jsx-a11y/label-has-associated-control */
import {
  ComponentProps,
  DragEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Copy,
  Database,
  History,
  LayoutGrid,
  MessageSquare,
  PencilLine,
  Play,
  RefreshCw,
  Settings2,
  Users,
} from 'lucide-react';
import AppMenuPortal from 'renderer/components/AppMenuPortal';
import AutomationControlCard from 'renderer/components/autoResearch/AutomationControlCard';
import CareerTab from 'renderer/components/autoResearch/CareerTab';
import { uafSettingError } from 'renderer/components/autoResearch/uafCareer';
import {
  uafCareerPreset,
  upgradeUafSetting,
} from 'renderer/components/autoResearch/uafCareerSettings';
import {
  normalizeOfflineDesign,
  offlineRaceRequest,
  offlineScheduleError,
} from 'renderer/utils/offlineCareerDesign';
import {
  offlineFactorsFromSetting,
  offlineSkillRequest,
} from 'renderer/components/autoResearch/offlineCareerSkills';
import HistoryTab from 'renderer/components/autoResearch/HistoryTab';
import {
  ANDROID_BACK_PRIORITY,
  useAndroidBack,
} from 'renderer/utils/androidBack';
import ToolsHub, {
  type ToolMiniAppId,
} from 'renderer/components/autoResearch/ToolsHub';
import BreedingLibraryApp from 'renderer/components/autoResearch/BreedingLibraryApp';
import SuccessionPlannerPage from 'renderer/ui/SuccessionPlanner';
import {
  HistoryPage,
  TrackingPage,
} from 'renderer/components/autoResearch/useHistoryPages';
import ProgressTab from 'renderer/components/autoResearch/ProgressTab';
import SchedulePlanDialog, {
  ScheduleItemDraft,
} from 'renderer/components/autoResearch/SchedulePlanDialog';
import useJewelDropQuota from 'renderer/components/autoResearch/useJewelDropQuota';
import {
  characterIconPath,
  umaSkinIconPath,
} from 'renderer/components/autoResearch/SelectionCards';
import {
  careerSettingUsesRental,
  canSelectCareerSetting,
  cloudCareerSetting,
  createDefaultOfflineFactorSelection,
  effectiveItemCadence,
  effectiveItemEndTime,
  effectiveItemStartTime,
  fileToBase64,
  isScheduledDateTimeValue,
  isOnlineUaf,
  hasRestrictedCareer,
  normalizeOnlineScenarioId,
  normalizeServer,
  parentViewerIdFromSelection,
} from 'renderer/components/autoResearch/shared';
import {
  CareerSessionRecord,
  CareerSetting,
  CloudCareerConfig,
  CloudConfigurationResponse,
  Dashboard,
  HostedControlResponse,
  RunnerStats,
  ScheduleIntent,
  ScheduleItem,
  SessionResponse,
} from 'renderer/components/autoResearch/types';
import { localCatalog } from 'renderer/components/autoResearch/catalog';
import SmsLoginPanel from './SmsLoginPanel';
import { defaultUafTargets } from '../constant/uafTargets';
import { copyText } from './clipboard';

const SERVER_KEY = 'autouma.web.server';
const ACCOUNT_KEY = 'autouma.web.accountId';

type WebTab = 'tools' | 'career' | 'history';
type CareerHistoryResponse = {
  success: boolean;
  reports: CareerSessionRecord[];
};
type RunnableCloudConfig = CloudCareerConfig & {
  payload: CloudCareerConfig['payload'] & { setting: CareerSetting };
};
type ImportedAccount = {
  id: string;
  uid: string;
  viewerId?: string;
  label: string;
  source: string;
  accessKeyPreview: string;
  updatedAt: string;
};

const { races } = localCatalog;
const noop = () => undefined;
const noopAsync = async () => undefined;

const emptyDashboard: Dashboard = {
  account: {
    tp: { current: 0, max: 0 },
    carrots: { total: 0 },
    gold: 0,
    clocks: 0,
    energy_drinks: 0,
  },
  offline_scenarios: [],
  umas: [],
  supports: [],
  decks: [],
  parents: [],
  friends: [],
  friend_exclude_ids: [],
};

function draftStartTime(draft: ScheduleItemDraft) {
  if (draft.cadence === 'daily') return draft.scheduleStartTime || '05:00';
  if (draft.scheduleTiming === 'scheduled' && draft.scheduledStartAt) {
    return `${draft.scheduledStartAt}:00+08:00`;
  }
  return '05:00';
}

function summarizeScheduleItems(
  items: ScheduleItem[],
  fallback?: ScheduleIntent | null,
) {
  const firstDaily = items.find(
    (item) => effectiveItemCadence(item, fallback) === 'daily',
  );
  if (firstDaily) {
    return {
      cadence: 'daily' as const,
      start_time: effectiveItemStartTime(firstDaily, fallback),
      end_time: effectiveItemEndTime(firstDaily, fallback),
    };
  }
  const first = items[0];
  return {
    cadence: 'once' as const,
    start_time: effectiveItemStartTime(first, fallback),
    end_time: effectiveItemEndTime(first, fallback),
  };
}

function errorMessage(value: unknown) {
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  return String(
    record.detail || record.message || record.error || record.reason || '',
  );
}

function isMissingHostedTask(value: unknown) {
  const message = String((value as Error)?.message || value || '');
  return (
    message.includes('服务端没有该账号正在运行的托管任务') ||
    message.includes('服务端没有该账号正在运行的养马实例')
  );
}

async function serverRequest<T>(
  serverAddress: string,
  path: string,
  init?: RequestInit,
) {
  let response: Response;
  try {
    response = await fetch(`${serverAddress}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
  } catch (caught) {
    if (
      window.location.protocol === 'https:' &&
      serverAddress.startsWith('http:')
    ) {
      throw new Error(
        '当前网页是 HTTPS，但 UAR 地址是 HTTP，浏览器会阻止混合内容。请用 HTTP 打开本页面，或给 UAR 配置 HTTPS。',
      );
    }
    throw new Error(
      `无法连接 UAR：${String((caught as Error)?.message || caught)}`,
    );
  }
  const text = await response.text();
  let payload: unknown = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }
  if (!response.ok || (payload as { success?: boolean })?.success === false) {
    throw new Error(
      errorMessage(payload) || `UAR 返回 HTTP ${response.status}`,
    );
  }
  return payload as T;
}

function runnableConfigs(configs: CloudCareerConfig[], uafEnabled: boolean) {
  return configs.flatMap((config) => {
    const saved = cloudCareerSetting(config);
    if (!saved) return [];
    const bound = config.payload.preset;
    if (
      isOnlineUaf(saved, bound) &&
      !canSelectCareerSetting(saved, bound, uafEnabled)
    )
      return [];
    const setting = upgradeUafSetting(saved, bound);
    const preset =
      bound && setting.mode !== 'offline'
        ? uafCareerPreset(setting, bound)
        : bound;
    return [
      {
        ...config,
        payload: { ...config.payload, setting, preset },
      } satisfies RunnableCloudConfig,
    ];
  });
}

function buildScheduleItem(
  config: RunnableCloudConfig,
  draft: ScheduleItemDraft,
): ScheduleItem {
  const setting = config.payload.setting;
  const preset = config.payload.preset || {};
  const offline = setting.mode === 'offline';
  if (config.payload.preset && isOnlineUaf(setting, config.payload.preset)) {
    const problem = uafSettingError(setting, config.payload.preset);
    if (problem) throw new Error(problem);
  }
  if (!offline && !config.payload.preset) {
    throw new Error(`详设“${config.name}”没有包含绑定预设，无法启动`);
  }
  if (offline && offlineScheduleError(setting)) {
    throw new Error(
      `离线详设“${config.name}”：${offlineScheduleError(setting)}`,
    );
  }
  const factors = offline
    ? offlineFactorsFromSetting(setting)
    : setting.factor_selection ||
      setting.offline_factor_selection ||
      createDefaultOfflineFactorSelection();
  const goal = draft.goal;
  return {
    id: `web-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    career_setting_id: config.config_id,
    career_setting_name: config.name,
    career_mode: offline ? 'offline' : 'online',
    goal,
    target:
      goal === 'count' || goal === 'jewel_drops'
        ? Math.max(1, Math.min(goal === 'jewel_drops' ? 20 : 100, draft.target))
        : 1,
    cadence: draft.cadence,
    start_time: draftStartTime(draft),
    end_time: draft.cadence === 'daily' ? draft.scheduleEndTime || '05:00' : '05:00',
    max_steps: Math.max(1, Number(setting.max_steps || 2500)),
    burn_clocks: Boolean(setting.burn_clocks),
    clock_use_limit: Math.max(1, Number(setting.clock_use_limit || 1)),
    preset,
    request: {
      career_config: setting,
      card_id: Number(setting.card_id || 0),
      support_card_ids: setting.support_card_ids || [],
      friend_viewer_id: 0,
      friend_card_id: Number(setting.friend_card_id || 0),
      parent_id_1: Number(setting.parent_id_1 || 0),
      parent_id_2: Number(setting.parent_id_2 || 0),
      parent_1_viewer_id: parentViewerIdFromSelection(setting.parent_key_1),
      parent_2_viewer_id: parentViewerIdFromSelection(setting.parent_key_2),
      scenario_id: offline
        ? Number(setting.offline_scenario_id || setting.scenario_id || 0)
        : normalizeOnlineScenarioId(
            config.payload.preset?.scenario_id || setting.scenario_id,
          ),
      deck_id: Number(setting.deck_id || 1),
      use_tp: offline ? 15 : 30,
      recover_tp_with_item: Boolean(setting.recover_tp_with_item),
      recover_tp_with_jewels: Boolean(setting.recover_tp_with_jewels),
      preset_name: setting.preset_name || config.payload.preset?.name || '',
      running_style: offline ? Number(setting.running_style || 0) : 0,
      ...(offline ? offlineSkillRequest(factors) : {}),
      factor_selection: factors,
      race_deck_num: Number(setting.offline_race_deck_num || 0),
      ...(offline ? offlineRaceRequest(setting.offline_design) : {}),
    },
  };
}

export default function WebAutoUma() {
  const [activeTab, setActiveTab] = useState<WebTab>('career');
  const [activeToolApp, setActiveToolApp] = useState<ToolMiniAppId | null>(
    null,
  );
  const [serverAddress, setServerAddress] = useState(
    () => localStorage.getItem(SERVER_KEY) || 'http://127.0.0.1:18765',
  );
  const [accounts, setAccounts] = useState<ImportedAccount[]>([]);
  const [manualUid, setManualUid] = useState('');
  const [manualAccessKey, setManualAccessKey] = useState('');
  const [smsLoginOpen, setSmsLoginOpen] = useState(false);
  const [desktopRuntime, setDesktopRuntime] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState(
    () => localStorage.getItem(ACCOUNT_KEY) || '',
  );
  const [editingAccountId, setEditingAccountId] = useState('');
  const [accountAliasDraft, setAccountAliasDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [server, setServer] = useState('');
  const [connectedAccountId, setConnectedAccountId] = useState('');
  const [connectedUid, setConnectedUid] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loginSettingsOpen, setLoginSettingsOpen] = useState(true);
  const [cloudConfigs, setCloudConfigs] = useState<CloudCareerConfig[]>([]);
  const [uafEnabled, setUafEnabled] = useState(false);
  const cloudReadVersion = useRef(0);
  const [historyRefreshRevision, setHistoryRefreshRevision] = useState(0);
  const [selectedCareerRecords, setSelectedCareerRecords] = useState<
    CareerSessionRecord[] | null
  >(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [planDialog, setPlanDialog] = useState<
    | { mode: 'start' | 'append'; config: RunnableCloudConfig }
    | { mode: 'edit'; itemId?: string }
    | null
  >(null);
  const [appendPickerOpen, setAppendPickerOpen] = useState(false);

  const queryJewelQuota = useCallback(
    (path: string, init: RequestInit) =>
      serverRequest<{ business_day: string; remaining: number }>(
        server,
        path,
        init,
      ),
    [server],
  );
  const jewelQuotaLabel = useJewelDropQuota(
    Boolean(planDialog),
    server,
    connectedUid,
    queryJewelQuota,
  );

  useAndroidBack(
    Boolean(planDialog),
    () => setPlanDialog(null),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(appendPickerOpen),
    () => setAppendPickerOpen(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(editingAccountId),
    () => setEditingAccountId(''),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(loginSettingsOpen && sessionToken),
    () => setLoginSettingsOpen(false),
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useAndroidBack(
    Boolean(selectedCareerRecords?.length),
    () => setSelectedCareerRecords(null),
    ANDROID_BACK_PRIORITY.SUBPAGE,
  );
  useAndroidBack(
    activeTab !== 'career',
    () => setActiveTab('career'),
    ANDROID_BACK_PRIORITY.TAB,
  );

  useEffect(() => {
    window.electron.appShell
      .getInfo()
      .then((info: any) => setDesktopRuntime(info?.platform !== 'web'))
      .catch(() => setDesktopRuntime(false));
  }, []);

  useEffect(() => {
    window.electron.autoResearch
      .accounts()
      .then((value) => {
        const imported = (value || []) as ImportedAccount[];
        setAccounts(imported);
        setSelectedAccountId((current) =>
          imported.some((account) => account.id === current)
            ? current
            : imported[0]?.id || '',
        );
        return value;
      })
      .catch((caught) =>
        setError(String((caught as Error)?.message || caught)),
      );
  }, []);

  const configs = useMemo(
    () => runnableConfigs(cloudConfigs, uafEnabled),
    [cloudConfigs, uafEnabled],
  );
  const connectedAccount = accounts.find(
    (account) => account.id === connectedAccountId,
  );
  const editingAccount = useMemo(
    () => accounts.find((account) => account.id === editingAccountId),
    [accounts, editingAccountId],
  );
  const careerSettings = useMemo(
    () =>
      configs.map((config) => ({
        ...config.payload.setting,
        id: config.config_id,
        name: config.name,
        account_uid: connectedUid,
        updated_at:
          config.updated_at || config.payload.setting.updated_at || '',
      })),
    [configs, connectedUid],
  );
  const presets = useMemo(
    () =>
      configs.flatMap((config) =>
        config.payload.preset ? [config.payload.preset] : [],
      ),
    [configs],
  );
  const dashboard = useMemo<Dashboard>(() => {
    if (session?.dashboard) {
      return {
        ...emptyDashboard,
        ...session.dashboard,
        account: {
          ...emptyDashboard.account,
          ...(session.dashboard.account || {}),
        },
        offline_scenarios: session.dashboard.offline_scenarios || [],
        umas: session.dashboard.umas || [],
        supports: session.dashboard.supports || [],
        decks: session.dashboard.decks || [],
        parents: session.dashboard.parents || [],
        friends: session.dashboard.friends || [],
        friend_exclude_ids: session.dashboard.friend_exclude_ids || [],
      };
    }
    const account = session?.runtime?.account || session?.account;
    return account ? { ...emptyDashboard, account } : emptyDashboard;
  }, [session]);
  const automation = session?.runtime?.automation || session?.automation;
  const schedule = automation?.schedule;
  const restrictedSchedule = hasRestrictedCareer(schedule, uafEnabled);
  const observation = automation?.observation;
  const runner = observation?.runner;
  const automationActive = Boolean(schedule);
  const runnerStopping = Boolean(
    runner?.stopping || busy === 'pause' || busy === 'stop',
  );
  const runnerPaused = Boolean(schedule?.paused);
  const currentScheduleItem =
    schedule?.items[Math.max(0, observation?.current_index ?? 0)] ||
    schedule?.items[0];
  const activeAutomationSetting = careerSettings.find(
    (setting) => setting.id === currentScheduleItem?.career_setting_id,
  );
  const offlinePlanActive = currentScheduleItem?.career_mode === 'offline';
  const currentScheduleCardId = Number(
    currentScheduleItem?.request?.card_id ||
      activeAutomationSetting?.card_id ||
      runner?.card_id ||
      0,
  );
  const currentCareerUma = dashboard.umas.find(
    (uma) => uma.id === currentScheduleCardId,
  );
  const activeCareerIconPath = currentScheduleCardId
    ? umaSkinIconPath(
        currentScheduleCardId,
        currentCareerUma?.rarity || 0,
        currentCareerUma?.race_cloth_id || 0,
      )
    : undefined;
  const activeCareerFallbackIconPath = currentScheduleCardId
    ? characterIconPath(currentScheduleCardId)
    : undefined;
  const currentRunnerStats: RunnerStats =
    runner?.current_stats || runner?.action_history?.at(-1)?.stats || {};

  const loadCloudData = async (event?: FormEvent) => {
    event?.preventDefault();
    const normalizedServer = normalizeServer(serverAddress);
    if (!selectedAccountId) {
      setError('请先导入 users.db 并选择 UID');
      return;
    }
    const version = ++cloudReadVersion.current;
    setBusy('cloud-config-pull');
    setHistoryRefreshRevision((value) => value + 1);
    setError('');
    setSuccessMessage('');
    setUafEnabled(false);
    setCloudConfigs([]);
    setPlanDialog(null);
    setAppendPickerOpen(false);
    try {
      const credential = (await window.electron.autoResearch.credential(
        selectedAccountId,
      )) as { uid: string; accessKey: string };
      if (version !== cloudReadVersion.current) return;
      setSessionToken('');
      setSession(null);
      let attached: HostedControlResponse | null = null;
      try {
        attached = await serverRequest<HostedControlResponse>(
          normalizedServer,
          '/api/auth/attach',
          {
            method: 'POST',
            body: JSON.stringify({
              uid: credential.uid,
              access_key: credential.accessKey,
            }),
          },
        );
      } catch (caught) {
        if (!isMissingHostedTask(caught)) throw caught;
      }
      if (version !== cloudReadVersion.current) return;

      const enterAccount = () => {
        setSelectedCareerRecords(null);
        setServer(normalizedServer);
        setConnectedAccountId(selectedAccountId);
        setConnectedUid(credential.uid);
        setServerAddress(normalizedServer);
        setLoginSettingsOpen(false);
        localStorage.setItem(SERVER_KEY, normalizedServer);
        localStorage.setItem(ACCOUNT_KEY, selectedAccountId);
      };

      if (attached) {
        setSession(attached);
        setSessionToken(attached.token || '');
        enterAccount();
      }

      const viewerId = accounts.find((item) => item.id === selectedAccountId)?.viewerId;
      const [configurationResult] = await Promise.allSettled([
        serverRequest<CloudConfigurationResponse>(
          normalizedServer,
          '/api/account/configuration/query',
          {
            method: 'POST',
            body: JSON.stringify({
              uid: credential.uid,
              access_key: credential.accessKey,
              ...(/^[1-9]\d*$/.test(viewerId || '') ? { viewer_id: viewerId } : {}),
            }),
          },
        ),
      ]);

      if (version !== cloudReadVersion.current) return;
      if (configurationResult.status === 'fulfilled') {
        setUafEnabled(configurationResult.value.uaf_enabled === true);
        setCloudConfigs(configurationResult.value.career_configs || []);
      } else if (!attached) {
        throw configurationResult.reason;
      }
      setSelectedCareerRecords(null);
      if (!attached) enterAccount();
      if (attached && configurationResult.status === 'rejected') {
        setError('已进入正在运行的养马；云端详设暂时加载失败');
      }
    } catch (caught) {
      if (version !== cloudReadVersion.current) return;
      setError(String((caught as Error)?.message || caught));
    } finally {
      if (version === cloudReadVersion.current) setBusy('');
    }
  };

  const importUsersDb = async (file: File) => {
    setBusy('users-db');
    setError('');
    try {
      const content = await fileToBase64(file);
      const value = await window.electron.autoResearch.importUsersDb(content);
      const imported = (value || []) as ImportedAccount[];
      setAccounts(imported);
      const nextAccountId = imported[0]?.id || '';
      setSelectedAccountId(nextAccountId);
      if (nextAccountId) localStorage.setItem(ACCOUNT_KEY, nextAccountId);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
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

  const addManualAccount = async () => {
    const uid = manualUid.trim();
    const accessKey = manualAccessKey.trim();
    if (!uid || !accessKey) {
      setError('请填写 uid 和 access_key');
      return;
    }
    setBusy('manual-account');
    setError('');
    setSuccessMessage('');
    try {
      await window.electron.autoResearch.saveAccounts([
        {
          uid,
          accessKey,
          source: '手动填写',
          capturedAt: new Date().toISOString(),
        },
      ]);
      const updated = (await window.electron.autoResearch.accounts()) as
        | ImportedAccount[]
        | undefined;
      const nextAccounts = updated || [];
      const added = nextAccounts.find((account) => account.uid === uid);
      setAccounts(nextAccounts);
      if (added) {
        setSelectedAccountId(added.id);
        localStorage.setItem(ACCOUNT_KEY, added.id);
      }
      setManualUid('');
      setManualAccessKey('');
      setSuccessMessage(`已添加账号 ${uid}`);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const addSmsAccount = async (credential: {
    uid: string;
    accessKey: string;
  }) => {
    setBusy('sms-account');
    setError('');
    try {
      await window.electron.autoResearch.saveAccounts([
        {
          ...credential,
          source: '短信登录',
          capturedAt: new Date().toISOString(),
        },
      ]);
      const updated =
        (await window.electron.autoResearch.accounts()) as ImportedAccount[];
      setAccounts(updated || []);
      const added = (updated || []).find(
        (account) => account.uid === credential.uid,
      );
      if (added) {
        setSelectedAccountId(added.id);
        localStorage.setItem(ACCOUNT_KEY, added.id);
      }
      setSuccessMessage(`已添加 B 站账号 UID ${credential.uid}`);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const copyAccountAccessKey = async (account: ImportedAccount) => {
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

  const openAccountAliasEditor = (account: ImportedAccount) => {
    setEditingAccountId(account.id);
    setAccountAliasDraft(account.label || '');
    setError('');
  };

  const saveAccountAlias = async (label = accountAliasDraft) => {
    if (!editingAccount) return;
    const nextLabel = label.trim();
    if (nextLabel.length > 40) {
      setError('账号别名不能超过 40 个字符');
      return;
    }
    setBusy(`rename-${editingAccount.id}`);
    setError('');
    setSuccessMessage('');
    try {
      await window.electron.autoResearch.renameAccount(
        editingAccount.id,
        nextLabel,
      );
      const updated = (await window.electron.autoResearch.accounts()) as
        | ImportedAccount[]
        | undefined;
      setAccounts(updated || []);
      setEditingAccountId('');
      setAccountAliasDraft('');
      setSuccessMessage(
        nextLabel ? `账号别名已修改为“${nextLabel}”` : '账号别名已清除',
      );
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const refreshHistory = () => {
    if (!server || !connectedUid) {
      setLoginSettingsOpen(true);
      return;
    }
    setSelectedCareerRecords(null);
    setHistoryRefreshRevision((value) => value + 1);
  };

  const commitHostedSession = (next: SessionResponse) => {
    setSession((current) => {
      const nextRuntimeAutomation = next.runtime?.automation || next.automation;
      const nextRuntimeAccount =
        next.runtime?.account !== undefined
          ? next.runtime.account
          : next.account !== undefined
            ? next.account
            : current?.runtime?.account;
      return {
        ...(current || { success: true }),
        ...next,
        dashboard: next.dashboard || current?.dashboard,
        runtime: {
          ...(current?.runtime || {}),
          ...(next.runtime || {}),
          automation: nextRuntimeAutomation || current?.runtime?.automation,
          account: nextRuntimeAccount,
        },
      };
    });
  };

  const hostedRequest = async <T,>(path: string, init?: RequestInit) => {
    if (!server || !sessionToken) {
      throw new Error('当前账号尚未连接到 UAR 运行实例');
    }
    return serverRequest<T>(server, path, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${sessionToken}`,
      },
    });
  };

  const saveEditedScheduleItems = async (nextItems: ScheduleItem[]) => {
    if (!schedule?.revision) {
      setError('当前计划尚未同步完成，请稍后重试');
      return;
    }
    if (!nextItems.length) return;
    setBusy('update-schedule');
    setError('');
    try {
      const summary = summarizeScheduleItems(nextItems, schedule);
      const result = await hostedRequest<SessionResponse>(
        '/api/account/career/schedule',
        {
          method: 'PUT',
          body: JSON.stringify({
            ...summary,
            items: nextItems,
            expected_revision: schedule.revision,
          }),
        },
      );
      commitHostedSession(result);
      setPlanDialog(null);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const setCareerPlanPaused = async (paused: boolean) => {
    setBusy(paused ? 'pause' : 'resume');
    setError('');
    try {
      const result = await hostedRequest<SessionResponse>(
        '/api/account/career/schedule',
        {
          method: 'PATCH',
          body: JSON.stringify({ paused }),
        },
      );
      commitHostedSession(result);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const closeCareerPlan = async () => {
    if (!window.confirm('确定关闭当前计划吗？游戏中的当前育成不会被放弃。')) {
      return;
    }
    setBusy('stop');
    setError('');
    try {
      const result = await hostedRequest<SessionResponse>(
        '/api/account/career/schedule',
        { method: 'DELETE' },
      );
      commitHostedSession(result);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!automationActive || !server || !sessionToken) return undefined;
    let cancelled = false;
    let retryDelay = 1000;
    let controller: AbortController | null = null;
    const handleStreamLine = (line: string) => {
      if (cancelled || !line.trim()) return;
      try {
        const event = JSON.parse(line) as {
          automation?: SessionResponse['automation'];
          account?: SessionResponse['account'];
        };
        if (!event.automation) return;
        retryDelay = 1000;
        setSession((current) => ({
          ...(current || { success: true }),
          automation: event.automation,
          dashboard:
            event.account !== undefined && event.account
              ? {
                  ...(current?.dashboard || emptyDashboard),
                  account: event.account,
                }
              : current?.dashboard,
          runtime: {
            ...(current?.runtime || {}),
            automation: event.automation,
            account:
              event.account !== undefined
                ? event.account
                : current?.runtime?.account,
          },
        }));
      } catch {
        // Ignore incomplete stream records and continue with the next line.
      }
    };
    const connect = async () => {
      while (!cancelled) {
        controller = new AbortController();
        try {
          const response = await fetch(
            `${server}/api/account/career/schedule/stream`,
            {
              headers: { Authorization: `Bearer ${sessionToken}` },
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
          if ((caught as Error)?.name === 'AbortError' || cancelled) return;
        }
        if (!cancelled) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, retryDelay);
          });
          retryDelay = Math.min(retryDelay * 2, 8000);
        }
      }
    };
    connect().catch(() => undefined);
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [automationActive, server, sessionToken]);

  const openRunDialog = (settingId: string) => {
    const config = configs.find((item) => item.config_id === settingId);
    if (!config) return;
    setPlanDialog({ mode: 'start', config });
    setError('');
  };

  const openScheduleSettingsDialog = (itemId?: string) => {
    if (!schedule?.items.length) return;
    setPlanDialog({ mode: 'edit', itemId });
    setError('');
  };

  const confirmRunPlan = async (draft: ScheduleItemDraft) => {
    if (!planDialog || planDialog.mode === 'edit') return;
    const targetConfig = configs.find((item) => item === planDialog.config);
    if (!targetConfig) {
      setError('育成设置已变更，请重新选择');
      setPlanDialog(null);
      return;
    }
    if (
      draft.cadence === 'once' &&
      draft.scheduleTiming === 'scheduled' &&
      (!isScheduledDateTimeValue(draft.scheduledStartAt) ||
        new Date(draft.scheduledStartAt).getTime() <= Date.now())
    ) {
      setError('请选择晚于当前时间的定时启动日期和时间');
      return;
    }

    if (planDialog.mode === 'append') {
      if (!schedule?.revision) {
        setError('当前计划尚未同步完成，请稍后重试');
        return;
      }
      setBusy('queue-append');
      setError('');
      try {
        const item = buildScheduleItem(targetConfig, draft);
        const nextItems = [...schedule.items, item];
        const summary = summarizeScheduleItems(nextItems, schedule);
        const result = await hostedRequest<SessionResponse>(
          '/api/account/career/schedule',
          {
            method: 'PUT',
            body: JSON.stringify({
              ...summary,
              items: nextItems,
              expected_revision: schedule.revision,
            }),
          },
        );
        commitHostedSession(result);
        setPlanDialog(null);
      } catch (caught) {
        setError(String((caught as Error)?.message || caught));
      } finally {
        setBusy('');
      }
      return;
    }

    if (!server || !connectedUid || !connectedAccountId) return;
    setBusy(`run:${targetConfig.config_id}`);
    setError('');
    setSuccessMessage('');
    try {
      const credential = (await window.electron.autoResearch.credential(
        connectedAccountId,
      )) as { uid: string; accessKey: string };
      const item = buildScheduleItem(targetConfig, draft);
      const summary = summarizeScheduleItems([item]);
      const nextSchedule: ScheduleIntent = {
        ...summary,
        items: [item],
      };
      const submitted = await serverRequest<HostedControlResponse>(
        server,
        '/api/tasks/schedule',
        {
          method: 'POST',
          body: JSON.stringify({
            uid: credential.uid,
            access_key: credential.accessKey,
            schedule: nextSchedule,
          }),
        },
      );
      setSession(submitted);
      setSessionToken(submitted.token || '');
      setPlanDialog(null);
    } catch (caught) {
      setError(String((caught as Error)?.message || caught));
    } finally {
      setBusy('');
    }
  };

  const careerTabProps = {
    dashboard,
    uafEnabled,
    careerSaveOpen: false,
    accountCareerSettings: careerSettings.filter((setting) =>
      canSelectCareerSetting(
        setting,
        presets.find((preset) => preset.name === setting.preset_name),
        uafEnabled,
      ),
    ),
    applyCareerSetting: noop,
    copyCareerSetting: noopAsync,
    continueWithSetting: openRunDialog,
    deleteCareerSetting: noop,
    uploadCareerSetting: noopAsync,
    pullCloudConfiguration: loadCloudData,
    cloudCareerConfigIds: new Set(configs.map((config) => config.config_id)),
    newCareerSaveName: '',
    setNewCareerSaveName: noop,
    createCareerSave: noop,
    automationActive,
    busy,
    activeCareer: dashboard.account.career || undefined,
    activeCareerIconPath,
    abandonCareer: noopAsync,
    continuingCurrentCareer: false,
    canContinueCurrentCareer: false,
    saveCareerSetting: async () => false,
    saveAndApplyCareerSetting: noopAsync,
    saveAndRunCareer: noopAsync,
    editCareerPreset: noop,
    closeCareerEditor: noop,
    presets,
    selectedUma: undefined,
    cardId: 0,
    setCardId: noop,
    selectedParent1: undefined,
    selectedParent2: undefined,
    parent1: '',
    parent2: '',
    setParent1: noop,
    setParent2: noop,
    deckId: 0,
    setDeckId: noop,
    setSupportCardIds: noop,
    selectedDeckCharaIds: [],
    friendCardId: 0,
    setFriendCardId: noop,
    selectedFriendSupport: undefined,
    visibleFriendSupports: [],
    availableFriendSupportIds: new Set<number>(),
    burnClocks: false,
    setBurnClocks: noop,
    clockUseLimit: 1,
    setClockUseLimit: noop,
    recoverTpWithItem: false,
    setRecoverTpWithItem: noop,
    recoverTpWithJewels: false,
    setRecoverTpWithJewels: noop,
    selectionConflict: '',
    refreshOptionsIndex: noopAsync,
    renameCareerSetting: noop,
    selectedAccountId: connectedUid,
    careerMode: 'offline',
    offlineSetup: null,
    offlineScenarios: [],
    offlineScenarioId: 0,
    changeOfflineScenario: noop,
    careerRunningStyle: 0,
    setCareerRunningStyle: noop,
    offlineRaceDeckNum: 0,
    offlineDesign: normalizeOfflineDesign(),
    setOfflineDesign: noop,
    setOfflineRaceDeckNum: noop,
    resetOfflineCareer: noop,
    prepareOfflineCareer: async () => null,
    saveOfflineRaceDeck: async () => false,
    races,
    uafRaceCardId: 0,
    uafRaceIds: [],
    setUafRaceIds: noop,
    uafTargets: defaultUafTargets(),
    setUafTargets: noop,
    skills: [],
    offlineFactorSelection: createDefaultOfflineFactorSelection(),
    setOfflineFactorSelection: noop,
  } as ComponentProps<typeof CareerTab>;

  const tabs = [
    { id: 'tools' as const, label: '工具', icon: LayoutGrid },
    { id: 'career' as const, label: '育成', icon: Settings2 },
    { id: 'history' as const, label: '养马记录', icon: History },
  ];

  const selectTab = (tabId: WebTab) => {
    if (tabId === 'tools' && activeTab === 'tools') {
      setActiveToolApp(null);
    }
    setActiveTab(tabId);
  };

  return (
    <div
      className={`autoResearchPage h-full min-h-0 overflow-hidden bg-transparent text-gray-800 ${
        activeTab === 'career' ? 'autoResearchCareerPage' : ''
      } ${
        selectedCareerRecords || (activeTab === 'tools' && activeToolApp)
          ? 'autoResearchNestedView'
          : ''
      } ${
        !server && !selectedCareerRecords && activeTab !== 'tools'
          ? 'autoResearchStandaloneView'
          : ''
      } ${
        activeTab === 'tools' && !activeToolApp
          ? 'autoResearchHideMobileHeader'
          : ''
      }`}
    >
      <style>
        {`
          html:has(.autoResearchNestedView) .autoResearchDesktopTabs { display: none; }
          .autoResearchPage { --auto-research-gutter: max(1rem, calc((100% - 72rem) / 2 + 1rem)); }
          .autoResearchContentGrid { padding: 3.5rem var(--auto-research-gutter) 1.25rem; scrollbar-gutter: stable; }
          .autoResearchNestedView .autoResearchContentGrid { padding: 0 0 1.5rem; }
          .autoResearchNestedView .autoResearchHistoryDetail > section { margin-right: var(--auto-research-gutter); margin-left: var(--auto-research-gutter); }
          @media (min-width: 1280px) {
            .autoResearchPage { --auto-research-gutter: max(1.5rem, calc((100% - 72rem) / 2 + 1.5rem)); }
          }
          .autoResearchMobileTabs { display: none; }
          @media (max-width: 639px) {
            .autoResearchContentGrid { scrollbar-gutter: auto; }
            html[data-autouma]:has(.autoResearchNestedView) .app-drag-region { display: none; }
            html[data-autouma] .autoResearchNestedView .autoResearchMobileTabs { display: none; }
            html[data-autouma] .autoResearchPage { padding-right: 0; padding-left: 0; }
            html[data-autouma] .autoResearchDesktopTabs { display: none; }
            html[data-autouma] .autoResearchHeaderServer,
            html[data-autouma] .autoResearchHeaderActionLabel { display: none; }
            html[data-autouma] .autoResearchHeaderAccountPill {
              min-height: 2.25rem;
              max-width: 9.5rem;
              padding: .25rem .625rem;
              border: 1px solid rgba(148,163,184,.45);
              border-radius: 9999px;
              background: rgba(255,255,255,.85);
              color: #334155;
            }
            html[data-autouma] .autoResearchHeaderAction {
              width: 2.5rem; min-width: 2.5rem; height: 2.5rem;
              padding-right: 0; padding-left: 0; justify-content: center;
              border-radius: .75rem;
            }
            html[data-autouma] .autoResearchContentGrid {
              margin-top: 0;
              padding: .625rem calc(.75rem + var(--autouma-safe-right))
                1rem
                calc(.75rem + var(--autouma-safe-left));
            }
            html[data-autouma] .autoResearchNestedView .autoResearchContentGrid {
              padding: 0 0 calc(1.25rem + var(--autouma-safe-bottom));
            }
            .autoResearchNestedView .autoResearchHistoryDetail > section {
              margin-right: calc(.75rem + var(--autouma-safe-right, 0px));
              margin-left: calc(.75rem + var(--autouma-safe-left, 0px));
            }
            html[data-autouma] .autoResearchCareerPage,
            html[data-autouma] .autoResearchCareerPage .autoResearchContentGrid,
            html[data-autouma] .autoResearchCareerPage .autoResearchContentGrid > *,
            html[data-autouma] .autoResearchCareerPage article {
              width: 100%; min-width: 0; max-width: 100%;
            }
            html[data-autouma] .autoResearchCareerPage {
              overflow-x: hidden; touch-action: pan-y;
            }
            html[data-autouma] .autoResearchCareerPage .autoResearchContentGrid {
              overflow-x: hidden;
            }
            html[data-autouma] .autoResearchCareerPage article {
              overflow: hidden;
            }
            html[data-autouma] .autoResearchMobileTabs {
              position: relative; z-index: 30; flex-shrink: 0;
              display: grid; grid-template-columns: repeat(3,minmax(0,1fr));
              min-height: calc(4rem + var(--autouma-safe-bottom));
              padding: .375rem calc(.5rem + var(--autouma-safe-right))
                calc(.375rem + var(--autouma-safe-bottom))
                calc(.5rem + var(--autouma-safe-left));
              border-top: 1px solid rgba(226,232,240,.96);
              background: rgb(var(--uma-clay-surface-rgb) / .98);
              box-shadow: 0 -4px 16px rgba(15,23,42,.06);
            }
            html[data-autouma] .autoResearchNestedView .autoResearchMobileTabs { display: none; }
            html[data-autouma] .autoResearchMobileTab {
              display: flex; min-height: 3.25rem; flex-direction: column;
              align-items: center; justify-content: center; gap: .1875rem;
              border-radius: .75rem; color: #64748b; font-size: .6875rem; font-weight: 600;
            }
            html[data-autouma] .autoResearchMobileTab[aria-current='page'] {
              background: var(--uma-clay-accent-soft); color: var(--uma-clay-accent);
            }
          }
        `}
      </style>

      <AppMenuPortal targetId="app-page-title">
        <span>
          {activeTab === 'tools' && activeToolApp
            ? activeToolApp === 'succession'
              ? '种马设计'
              : activeToolApp === 'library'
                ? '种马库'
                : '工具'
            : tabs.find((tab) => tab.id === activeTab)?.label || '育成'}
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
          <button
            type="button"
            onClick={() => setLoginSettingsOpen(true)}
            aria-label="账号与服务器"
            className="autoResearchHeaderAccountPill flex h-7 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:bg-indigo-600 sm:text-white sm:hover:bg-indigo-700"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full sm:hidden ${
                server && connectedUid ? 'bg-sky-500' : 'bg-slate-400'
              }`}
            />
            <Users className="hidden shrink-0 sm:inline" size={15} />
            <span className="max-w-[7.5rem] truncate sm:max-w-32">
              {connectedUid
                ? connectedAccount?.label || `UID ${connectedUid}`
                : '账号与服务器'}
            </span>
          </button>
          {server ? (
            <button
              type="button"
              onClick={() =>
                activeTab === 'history' ? refreshHistory() : loadCloudData()
              }
              disabled={Boolean(busy)}
              aria-label={activeTab === 'history' ? '刷新记录' : '刷新配置'}
              className="autoResearchHeaderAction flex h-7 items-center gap-1 rounded-md px-2 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
              <span className="autoResearchHeaderActionLabel">刷新</span>
            </button>
          ) : null}
        </div>
      </AppMenuPortal>

      <AppMenuPortal targetId="app-page-tabs">
        <nav className="autoResearchDesktopTabs pointer-events-none px-3 pb-2.5 pt-1.5">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/90 p-1 shadow-sm backdrop-blur-xl">
            {tabs.map((tab) => {
              const IconComponent = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  aria-current={activeTab === tab.id ? 'page' : undefined}
                  className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-ui ${
                    activeTab === tab.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                  }`}
                >
                  <IconComponent size={15} /> {tab.label}
                </button>
              );
            })}
          </div>
        </nav>
      </AppMenuPortal>

      {error ? (
        <div className="fixed right-4 top-14 z-[2000] max-w-lg rounded-lg border border-red-200 bg-white px-4 py-3 text-sm text-red-700 shadow-xl">
          {error}
        </div>
      ) : null}
      {successMessage ? (
        <div className="fixed right-4 top-14 z-[2000] max-w-lg rounded-lg border border-emerald-200 bg-white px-4 py-3 text-sm text-emerald-700 shadow-xl">
          {successMessage}
        </div>
      ) : null}

      <div className="mx-auto flex h-full min-h-0 max-w-none flex-col">
        <div className="autoResearchContentGrid min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {activeTab === 'tools' ? (
            <ToolsHub
              activeApp={activeToolApp}
              onSelectApp={setActiveToolApp}
              showDaily={false}
              requiresLogin={false}
              loggedIn
              successionContent={
                <SuccessionPlannerPage
                  embedded
                  dashboardParents={dashboard.parents || []}
                  defaultAccountId={connectedUid}
                />
              }
              libraryContent={
                <BreedingLibraryApp
                  parents={dashboard.parents || []}
                  accountId={connectedUid}
                />
              }
            />
          ) : !server ? (
            <section className="flex min-h-full flex-col items-center justify-center p-8 text-center">
              <Users size={42} className="text-slate-300" />
              <h2 className="mt-4 font-bold text-slate-800">
                请选择账号与自动育成服务器
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                纯 Web 版只读取云端详设和养马记录，不执行本地游戏登录。
              </p>
              <button
                type="button"
                onClick={() => setLoginSettingsOpen(true)}
                className="mt-5 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                账号与服务器
              </button>
            </section>
          ) : activeTab === 'career' ? (
            automationActive ? (
              <div id="career-progress" className="scroll-mt-28 space-y-4">
                <AutomationControlCard
                  readOnly
                  restricted={restrictedSchedule}
                  automation={automation}
                  runnerStopping={runnerStopping}
                  runnerPaused={runnerPaused}
                  busy={busy}
                  runDailyTasksWithCareer={Boolean(schedule?.daily_tasks)}
                  openScheduleSettings={openScheduleSettingsDialog}
                  pauseCareer={() => setCareerPlanPaused(true)}
                  resumeCareer={() => setCareerPlanPaused(false)}
                  closeCareerPlan={closeCareerPlan}
                  activeSetting={activeAutomationSetting}
                  editPreset={noop}
                  canAppendCareerPlan={Boolean(configs.length)}
                  openAppendCareerPlan={() => {
                    setAppendPickerOpen(true);
                    setError('');
                  }}
                  currentCareerActive
                  activeCareerIconPath={activeCareerIconPath}
                  activeCareerFallbackIconPath={activeCareerFallbackIconPath}
                  activeCareer={dashboard.account.career || undefined}
                  currentCareerUma={currentCareerUma}
                  runner={runner}
                  currentRunnerStats={currentRunnerStats}
                  offlineMode={offlinePlanActive}
                  serverHostedMode
                  idleSingleMode={dashboard.account.idle_single_mode}
                  rentalSuccession={dashboard.account.rental_succession}
                  abandonCareer={noopAsync}
                />
                <ProgressTab
                  currentCareerActive={!restrictedSchedule}
                  runner={runner}
                  runnerStopping={runnerStopping}
                  runnerPaused={runnerPaused}
                  automationActive={automationActive}
                  automation={automation}
                  offlineMode={offlinePlanActive}
                  idleSingleMode={dashboard.account.idle_single_mode}
                />
              </div>
            ) : (
              <CareerTab {...careerTabProps} readOnly />
            )
          ) : (
            <HistoryTab
              readOnly
              selectedCareerRecords={selectedCareerRecords}
              setSelectedCareerRecords={setSelectedCareerRecords}
              busy={busy}
              key={`${server}:${connectedUid}`}
              refreshRevision={historyRefreshRevision}
              loadHistoryPage={(view, offset) =>
                serverRequest<HistoryPage>(
                  server,
                  '/api/account/career/history/page/query',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      uid: connectedUid, view, offset, limit: 10, days: 50,
                    }),
                  },
                )
              }
              loadTrackingPage={(metric, offset) =>
                serverRequest<TrackingPage>(
                  server,
                  '/api/account/career/history/tracking/query',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      uid: connectedUid, metric, offset, limit: 30, days: 50,
                    }),
                  },
                )
              }
              loadCareerHistoryDetail={async (reportId) => {
                const result = await serverRequest<CareerHistoryResponse>(
                  server,
                  '/api/account/career/history/detail/query',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      uid: connectedUid,
                      report_id: reportId,
                    }),
                  },
                );
                return result.reports || [];
              }}
              selectedAccountId={connectedUid}
              accountCareerSettings={careerSettings}
              downloadCareerSetting={noopAsync}
              downloadTrainingHistory={noopAsync}
              localTrainingHistoryIds={new Set()}
              openTrainingHistory={noop}
            />
          )}
        </div>

        <nav className="autoResearchMobileTabs" aria-label="自动育成设置">
          {tabs.map((tab) => {
            const IconComponent = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className="autoResearchMobileTab"
              >
                <IconComponent size={20} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {loginSettingsOpen ? (
        <div className="autoResearchAccountOverlay successionPickerCompactOverlay successionPickerTheme successionPickerOverlay z-[60]">
          <form
            className="successionPickerDialog w-full max-w-lg"
            onSubmit={loadCloudData}
          >
            <div className="plannerDialogHeaderBlock">
              <h3 className="text-lg font-bold text-slate-900">
                账号与自动育成服务器
              </h3>
            </div>
            <div className="space-y-4 p-5">
              <label className="block text-sm font-medium text-slate-700">
                UAR 地址
                <input
                  value={serverAddress}
                  onChange={(event) => setServerAddress(event.target.value)}
                  placeholder="http://127.0.0.1:18765"
                  className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </label>
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
                  dragging
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <Database className="mx-auto text-slate-400" size={24} />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  导入 users.db
                </p>
                <label className="relative mt-3 inline-flex cursor-pointer items-center overflow-hidden rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">
                  {busy === 'users-db' ? '正在导入…' : '选择 users.db'}
                  <input
                    type="file"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    disabled={busy === 'users-db'}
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
                    inputMode="numeric"
                    className="min-h-9 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                  />
                  <input
                    value={manualAccessKey}
                    onChange={(event) => setManualAccessKey(event.target.value)}
                    placeholder="access_key"
                    type="password"
                    className="min-h-9 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                  />
                  <button
                    type="button"
                    onClick={() => addManualAccount().catch(() => undefined)}
                    disabled={Boolean(busy)}
                    className="min-h-9 rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {busy === 'manual-account' ? '添加中…' : '添加账号'}
                  </button>
                </div>
              </details>
              {desktopRuntime ? (
                <button
                  type="button"
                  onClick={() => setSmsLoginOpen(true)}
                  disabled={Boolean(busy)}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <MessageSquare size={15} />
                  使用 B 站短信登录
                </button>
              ) : null}
              <section>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">
                    游戏账号
                  </span>
                  <span className="text-xs text-slate-400">
                    {accounts.length} 个
                  </span>
                </div>
                <div className="mt-2 grid max-h-52 grid-cols-1 gap-2 overflow-y-auto overscroll-contain pr-0.5 sm:grid-cols-2">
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
                        {desktopRuntime ? (
                          <button
                            type="button"
                            onClick={() =>
                              copyAccountAccessKey(account).catch(
                                () => undefined,
                              )
                            }
                            disabled={Boolean(busy)}
                            aria-label={`复制${account.label || `UID ${account.uid}`}的完整 access_key`}
                            title="复制完整 access_key"
                            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-caption text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                          >
                            <Copy size={12} />
                            复制 key
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setSelectedAccountId(account.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-slate-800">
                            {account.label || `UID ${account.uid}`}
                          </p>
                          <p className="mt-0.5 truncate text-caption text-slate-500">
                            {account.uid} · {account.accessKeyPreview}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => openAccountAliasEditor(account)}
                          disabled={Boolean(busy)}
                          aria-label={`修改${account.label || `UID ${account.uid}`}的别名`}
                          title="修改账号别名"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <PencilLine size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {!accounts.length ? (
                    <p className="col-span-full rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
                      请先在上方导入 users.db
                    </p>
                  ) : null}
                </div>
              </section>
            </div>
            <div className="successionPickerFooter flex justify-end gap-2">
              {server ? (
                <button
                  type="button"
                  onClick={() => setLoginSettingsOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600"
                >
                  取消
                </button>
              ) : null}
              <button
                type="submit"
                disabled={Boolean(busy) || !selectedAccountId}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
                连接并读取
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {smsLoginOpen ? (
        <SmsLoginPanel
          onClose={() => setSmsLoginOpen(false)}
          onComplete={addSmsAccount}
        />
      ) : null}

      {editingAccount ? (
        <div className="successionPickerTheme successionPickerOverlay z-[70]">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="web-autouma-account-alias-title"
            className="successionPickerDialog w-full max-w-md"
            onSubmit={(event) => {
              event.preventDefault();
              saveAccountAlias().catch(() => undefined);
            }}
          >
            <div className="p-5">
              <label
                id="web-autouma-account-alias-title"
                className="block text-sm font-semibold text-slate-700"
                htmlFor="web-autouma-account-alias"
              >
                账号别名
              </label>
              <input
                id="web-autouma-account-alias"
                autoFocus={
                  typeof window !== 'undefined' &&
                  !(window.matchMedia?.('(pointer: coarse)').matches ?? false) &&
                  !(window.matchMedia?.('(max-width: 639px)').matches ?? false)
                }
                value={accountAliasDraft}
                onChange={(event) => setAccountAliasDraft(event.target.value)}
                maxLength={40}
                placeholder={`UID ${editingAccount.uid}`}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-slate-400">
                <span className="truncate">UID {editingAccount.uid}</span>
                <span>{accountAliasDraft.length}/40</span>
              </div>
            </div>
            <footer className="successionPickerFooter flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => saveAccountAlias('').catch(() => undefined)}
                disabled={busy === `rename-${editingAccount.id}`}
                className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                清除别名
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAccountId('')}
                  disabled={busy === `rename-${editingAccount.id}`}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy === `rename-${editingAccount.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === `rename-${editingAccount.id}` ? (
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

      {appendPickerOpen && !restrictedSchedule ? (
        <div className="successionPickerTheme successionPickerOverlay z-[60]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择要添加的配置"
            className="successionPickerDialog max-h-[85vh] w-full max-w-xl"
          >
            <div className="plannerDialogHeaderBlock">
              <h3 className="text-lg font-bold text-slate-900">选择要添加的配置</h3>
              <p className="mt-1 text-xs text-slate-500">
                选择一个云端详设加入当前队列，支持单次与每日任务混排。
              </p>
            </div>
            <div className="grid gap-2 overflow-y-auto p-4 sm:grid-cols-2">
              {configs.map((config) => {
                const setting = config.payload.setting;
                const offline = setting.mode === 'offline';
                const invalid = offline
                  ? Boolean(offlineScheduleError(setting))
                  : !config.payload.preset;
                return (
                  <button
                    key={config.config_id}
                    type="button"
                    disabled={invalid}
                    onClick={() => {
                      setAppendPickerOpen(false);
                      setPlanDialog({ mode: 'append', config });
                      setError('');
                    }}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <div className="min-w-0">
                      <strong className="block truncate text-sm text-slate-900">
                        {config.name}
                      </strong>
                      <span className="mt-0.5 block truncate text-xs text-slate-500">
                        {offline
                          ? '游戏离线育成'
                          : `预设：${setting.preset_name || '未命名'}`}
                      </span>
                    </div>
                    <Play size={14} className="flex-none text-indigo-600" />
                  </button>
                );
              })}
            </div>
            <div className="successionPickerFooter flex justify-end">
              <button
                type="button"
                onClick={() => setAppendPickerOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <SchedulePlanDialog
        open={Boolean(planDialog) && !restrictedSchedule}
        mode={planDialog?.mode || 'start'}
        settingName={
          planDialog && planDialog.mode !== 'edit'
            ? planDialog.config.name
            : undefined
        }
        usesRental={
          planDialog && planDialog.mode !== 'edit'
            ? careerSettingUsesRental(planDialog.config.payload.setting)
            : false
        }
        rentalSuccession={dashboard.account.rental_succession}
        jewelQuotaLabel={jewelQuotaLabel}
        busy={Boolean(busy)}
        initialDraft={{
          goal: 'single',
          target: 1,
          cadence: 'once',
          scheduleTiming: 'now',
          scheduledStartAt: '',
          scheduleStartTime: schedule?.start_time || '05:00',
          scheduleEndTime: schedule?.end_time || '05:00',
        }}
        schedule={schedule}
        initialEditItemId={
          planDialog?.mode === 'edit' ? planDialog.itemId : undefined
        }
        onClose={() => setPlanDialog(null)}
        onConfirmSingle={confirmRunPlan}
        onSaveScheduleItems={saveEditedScheduleItems}
      />
    </div>
  );
}
