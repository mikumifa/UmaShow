import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ElectronHandler } from 'main/preload';
import {
  buildLocalDashboard,
  buildLocalDashboardOptions,
} from 'main/handle/AutoResearchLocalDashboard';
import {
  overview as dailyTasksOverview,
  run as runDailyTasks,
} from 'main/handle/AutoResearchDailyTasks';
import {
  prepare as prepareIdleSingleMode,
  saveRaceDeck as saveIdleSingleModeRaceDeck,
} from 'main/handle/AutoResearchIdleSingleMode';
import {
  parseSuccessionPlayerIds,
  type SuccessionGameProgress,
} from 'main/handle/SuccessionGameClient';
import {
  type BilibiliHttpTransport,
  type BilibiliUmaAuthInfo,
  type BilibiliUmaSearchParams,
  fetchBilibiliUmaMeta,
  generateBilibiliQr,
  normalizeBilibiliCookie,
  pollBilibiliQr,
  searchBilibiliUmaCards,
} from 'main/handle/BilibiliUmaProtocol';
import {
  BilibiliSmsChallenge,
  BilibiliSmsTransport,
  loginBilibiliSms,
  sendBilibiliSmsCode,
} from '../bilibiliSms';
import {
  deleteMobileAccount,
  getMobileCredential,
  importMobileUsersDb,
  listMobileAccounts,
  renameMobileAccount,
  saveMobileAccounts,
} from './accounts';
import { initializeMobileMasterDatabase } from './database';
import {
  clearMobileGameClient,
  getMobileGameSession,
  loginMobileGameClient,
  withAutoResearchLocalGameClient,
  withMobileScraperClient,
} from './localGame';
import {
  deleteMobileTrainingHistory,
  getMobileTrainingHistory,
  getMobileTrainingHistoryConfig,
  importMobileTrainingHistory,
  listMobileTrainingHistory,
  onMobileTrainingHistoryNew,
  recalculateMobileTrainingHistory,
  setMobileTrainingHistoryConfig,
  setMobileTrainingHistoryFavorite,
} from './history';
import { loadMobileUmaDatabase } from './umdb';

type UnknownRecord = Record<string, any>;

const loginProgressListeners = new Set<
  (progress: { loginId: string } & SuccessionGameProgress) => void
>();
const scanProgressListeners = new Set<
  (progress: SuccessionGameProgress) => void
>();
const bilibiliSmsChallenges = new Map<string, BilibiliSmsChallenge>();

const MOBILE_SCANNED_PLAYERS_KEY = 'autouma.succession.scannedPlayers.v1';
const MOBILE_BILIBILI_AUTH_KEY = 'autouma.bilibiliUma.auth.v1';
let mobileScanRunning = false;
let mobileLastScanStartedAt = 0;

type MobileStoredSuccessionPlayer = {
  viewerId: string;
  name: string;
  fetchedAt: string;
  userInfo: Record<string, any>;
  practicePartner: Record<string, any>;
};

function readMobileScannedPlayers(): MobileStoredSuccessionPlayer[] {
  try {
    const raw = localStorage.getItem(MOBILE_SCANNED_PLAYERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as {
      players?: MobileStoredSuccessionPlayer[];
    };
    return Array.isArray(parsed?.players) ? parsed.players : [];
  } catch {
    return [];
  }
}

function writeMobileScannedPlayers(players: MobileStoredSuccessionPlayer[]) {
  localStorage.setItem(
    MOBILE_SCANNED_PLAYERS_KEY,
    JSON.stringify({ version: 1, players }),
  );
}

function mergeMobileScannedPlayers(
  current: MobileStoredSuccessionPlayer[],
  incoming: MobileStoredSuccessionPlayer[],
) {
  const byViewerId = new Map(current.map((item) => [item.viewerId, item]));
  incoming.forEach((item) => byViewerId.set(item.viewerId, item));
  return [...byViewerId.values()].sort((left, right) =>
    right.fetchedAt.localeCompare(left.fetchedAt),
  );
}

type StoredMobileBiliAuth = {
  cookie: string;
  dedeUserId: string;
  updatedAt: string;
};

function readMobileBiliAuth(): StoredMobileBiliAuth | null {
  try {
    const raw = localStorage.getItem(MOBILE_BILIBILI_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMobileBiliAuth>;
    if (parsed?.cookie && parsed.cookie.includes('SESSDATA=')) {
      return {
        cookie: parsed.cookie,
        dedeUserId: String(parsed.dedeUserId || ''),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeMobileBiliAuth(
  cookie: string,
  dedeUserId: string,
): StoredMobileBiliAuth {
  const next: StoredMobileBiliAuth = {
    cookie,
    dedeUserId,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(MOBILE_BILIBILI_AUTH_KEY, JSON.stringify(next));
  return next;
}

function toMobileBiliAuthInfo(
  auth: StoredMobileBiliAuth | null,
): BilibiliUmaAuthInfo {
  if (!auth?.cookie) {
    return { loggedIn: false, dedeUserId: '', updatedAt: '' };
  }
  return {
    loggedIn: true,
    dedeUserId: auth.dedeUserId,
    updatedAt: auth.updatedAt,
  };
}

const mobileBilibiliTransport: BilibiliHttpTransport = async (url, request) => {
  if (!Capacitor.isNativePlatform()) {
    throw new Error(
      '纯 Web 浏览器受跨域限制，请在桌面端或手机 App 中使用 B 站种马库登录与在线搜索',
    );
  }
  const response = await CapacitorHttp.request({
    url,
    method: request.method,
    headers: request.headers,
    data: request.body,
    responseType: 'text',
    connectTimeout: request.timeoutMs ?? 15_000,
    readTimeout: request.timeoutMs ?? 15_000,
  });
  const text =
    typeof response.data === 'string'
      ? response.data
      : JSON.stringify(response.data ?? {});
  return {
    ok: response.status >= 200 && response.status < 300,
    status: response.status,
    text,
    headers: response.headers as Record<string, string | string[] | undefined>,
  };
};

const bilibiliSmsTransport: BilibiliSmsTransport = async (url, body) => {
  const response = await CapacitorHttp.request({
    url,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 BSGameSDK',
    },
    data: body,
    connectTimeout: 10_000,
    readTimeout: 10_000,
  });
  return { status: response.status, data: response.data };
};

function smsChallengeId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

function requireNativeGameAccess() {
  if (!Capacitor.isNativePlatform()) {
    throw new Error(
      '纯 Web 版不执行本地游戏登录，请连接 UAR 服务器使用云端功能',
    );
  }
}

function responseData(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as UnknownRecord;
  return record.data && typeof record.data === 'object' ? record.data : record;
}

function mergeDashboardResponses(index: unknown, options: unknown) {
  const root =
    index && typeof index === 'object' && !Array.isArray(index)
      ? (index as UnknownRecord)
      : {};
  const indexData = responseData(index) as UnknownRecord;
  const optionsData = responseData(options) as UnknownRecord;
  const merged: UnknownRecord = {
    ...indexData,
    ...optionsData,
  };
  if (
    Array.isArray(indexData.trained_chara) &&
    indexData.trained_chara.length > 0 &&
    (!Array.isArray(optionsData.trained_chara) ||
      optionsData.trained_chara.length === 0)
  ) {
    merged.trained_chara = indexData.trained_chara;
  }
  if (
    Array.isArray(indexData.trained_chara_array) &&
    indexData.trained_chara_array.length > 0 &&
    (!Array.isArray(optionsData.trained_chara_array) ||
      optionsData.trained_chara_array.length === 0)
  ) {
    merged.trained_chara_array = indexData.trained_chara_array;
  }
  return {
    ...root,
    data: merged,
  };
}

function localRuntime(dashboard: ReturnType<typeof buildLocalDashboard>) {
  return {
    logged_in: true,
    session_owner: 'local' as const,
    last_error: '',
    last_refreshed_at: new Date().toISOString(),
    runner: { running: false },
    account: dashboard.account,
  };
}

async function ensureMasterDatabase() {
  if (__AUTOUMA_NATIVE__) {
    await initializeMobileMasterDatabase();
  }
}

async function localOverview(accountId: string) {
  requireNativeGameAccess();
  await ensureMasterDatabase();
  return withAutoResearchLocalGameClient(accountId, async (client) => {
    const index = await client.loadIndex();
    const options = await client.loadSingleModeOptions();
    const dashboard = buildLocalDashboard(
      mergeDashboardResponses(index, options),
      { source: 'AutoUma 本地 load/index + pre_single_mode/index' },
    );
    return { success: true, dashboard, runtime: localRuntime(dashboard) };
  });
}

async function localOptions(accountId: string) {
  requireNativeGameAccess();
  await ensureMasterDatabase();
  return withAutoResearchLocalGameClient(accountId, async (client) => {
    const index = await client.loadIndex();
    const options = await client.loadSingleModeOptions();
    return {
      success: true,
      options: buildLocalDashboardOptions(
        mergeDashboardResponses(index, options),
        { source: 'AutoUma 本地 load/index + pre_single_mode/index' },
      ),
    };
  });
}

async function loginSession(accountId: string, loginId: string) {
  requireNativeGameAccess();
  const [result] = await Promise.all([
    loginMobileGameClient(accountId, (progress) => {
      loginProgressListeners.forEach((listener) =>
        listener({ loginId, ...progress }),
      );
    }),
    ensureMasterDatabase(),
  ]);
  const dashboard = buildLocalDashboard(
    mergeDashboardResponses(result.loginIndex, result.optionIndex),
    { source: 'AutoUma 本地登录 load/index + pre_single_mode/index' },
  );
  return {
    success: true,
    dashboard,
    session: result.session,
    runtime: localRuntime(dashboard),
  };
}

async function getStoryDetail(storyId: number) {
  if (!Number.isInteger(storyId) || storyId <= 0) return null;
  try {
    const response = await CapacitorHttp.get({
      url: `https://le3-api.game.bilibili.com/x/api/umav1/story/detail?story_id=${storyId}`,
      headers: {
        'User-Agent':
          'Dalvik/2.1.0 (Linux; U; Android 12; 22041216C Build/688207e.0)',
      },
      connectTimeout: 10_000,
      readTimeout: 10_000,
    });
    const payload =
      typeof response.data === 'string'
        ? JSON.parse(response.data)
        : response.data;
    if (response.status !== 200 || !payload?.data) return null;
    return {
      storyId,
      optionList: (Array.isArray(payload.data.option_list)
        ? payload.data.option_list
        : []
      ).map((option: any) => ({
        option: String(option?.option ?? ''),
        gainList: Array.isArray(option?.gain_list)
          ? option.gain_list.map(String)
          : [],
      })),
    };
  } catch {
    return null;
  }
}

function installBridge() {
  const bridge = {
    ipcRenderer: {
      sendMessage: () => undefined,
      on: () => () => undefined,
      once: () => undefined,
    },
    utils: {
      getFile: async (path: string) =>
        new URL(path.replace(/^[./\\]+/, ''), document.baseURI).toString(),
      getUmaDatabase: () => loadMobileUmaDatabase(),
      getStoryDetail,
      navigation: { onNavigate: () => () => undefined },
    },
    appShell: {
      platform: Capacitor.getPlatform(),
      getInfo: async () => ({
        platform: Capacitor.getPlatform(),
        isPackaged: true,
        version: 'AutoUma',
        fullScreen: false,
      }),
      setServerPort: async () => false,
      toggleFullScreen: async () => false,
      minimize: async () => false,
      toggleMaximize: async () => false,
      close: async () => false,
      onMaximizedChanged: () => () => undefined,
      onFullScreenChanged: () => () => undefined,
      checkForUpdates: async () => null,
      openExternal: async (url: string) => {
        if (/^bilibili:/i.test(url)) {
          window.location.href = url;
          return true;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
        return true;
      },
    },
    trainingHistory: {
      list: listMobileTrainingHistory,
      get: getMobileTrainingHistory,
      importRemote: importMobileTrainingHistory,
      getConfig: getMobileTrainingHistoryConfig,
      setConfig: setMobileTrainingHistoryConfig,
      setFavorite: setMobileTrainingHistoryFavorite,
      recalculate: recalculateMobileTrainingHistory,
      openFolder: async () => false,
      delete: deleteMobileTrainingHistory,
      onNew: onMobileTrainingHistoryNew,
    },
    autoResearch: {
      getUiSetting: (key: string) => localStorage.getItem(`autouma.ui.${key}`),
      setUiSetting: (key: string, value: string) => {
        localStorage.setItem(`autouma.ui.${key}`, value);
        return true;
      },
      credentials: async () => [],
      accounts: async () => listMobileAccounts(),
      saveAccounts: async (credentials: any[]) =>
        saveMobileAccounts(credentials),
      renameAccount: async (id: string, label: string) =>
        renameMobileAccount(id, label),
      deleteAccount: async (id: string) => {
        await clearMobileGameClient(id);
        return deleteMobileAccount(id);
      },
      credential: async (id: string) => getMobileCredential(id),
      sendBilibiliSmsCode: async (phone: string) => {
        requireNativeGameAccess();
        const challenge = await sendBilibiliSmsCode(
          bilibiliSmsTransport,
          phone,
        );
        const challengeId = smsChallengeId();
        bilibiliSmsChallenges.set(challengeId, challenge);
        return { challengeId, expiresAt: challenge.expiresAt };
      },
      loginBilibiliSms: async (challengeId: string, otp: string) => {
        requireNativeGameAccess();
        const challenge = bilibiliSmsChallenges.get(challengeId);
        if (!challenge) throw new Error('验证码会话不存在，请重新发送验证码');
        const result = await loginBilibiliSms(
          bilibiliSmsTransport,
          challenge,
          otp,
        );
        bilibiliSmsChallenges.delete(challengeId);
        return result;
      },
      currentSession: async (id: string) =>
        Capacitor.isNativePlatform() ? getMobileGameSession(id) : null,
      loginSession,
      localOverview,
      localOptions,
      clearLocalSession: clearMobileGameClient,
      dailyTasksOverview: async (id: string, config: UnknownRecord) => {
        requireNativeGameAccess();
        await ensureMasterDatabase();
        return dailyTasksOverview(id, config as any);
      },
      runDailyTasks: async (id: string, config: UnknownRecord) => {
        requireNativeGameAccess();
        await ensureMasterDatabase();
        return runDailyTasks(id, config, {
          readValue: (key) => localStorage.getItem(key),
          writeValue: (key, value) => localStorage.setItem(key, value),
        });
      },
      prepareIdleSingleMode: async (id: string, request: UnknownRecord) => {
        requireNativeGameAccess();
        await ensureMasterDatabase();
        return prepareIdleSingleMode(id, request);
      },
      saveIdleSingleModeRaceDeck: async (
        id: string,
        request: UnknownRecord,
      ) => {
        requireNativeGameAccess();
        await ensureMasterDatabase();
        return saveIdleSingleModeRaceDeck(id, request);
      },
      abandonCareer: (id: string) => {
        requireNativeGameAccess();
        return withAutoResearchLocalGameClient(id, async (client) => {
          const result = await client.abandonCareer();
          return { ...result, session: client.session };
        });
      },
      abandonIdleSingleMode: async (id: string, currentTurn: number) => {
        requireNativeGameAccess();
        await ensureMasterDatabase();
        return withAutoResearchLocalGameClient(id, async (client) => {
          const result = await client.abandonIdleSingleMode(currentTurn);
          const options = await client.loadSingleModeOptions();
          const dashboard = buildLocalDashboard(
            mergeDashboardResponses(result.index, options),
            { source: 'AutoUma 本地放弃离线育成' },
          );
          return {
            success: true,
            dashboard,
            session: client.session,
            runtime: localRuntime(dashboard),
          };
        });
      },
      onLoginProgress: (callback: any) => {
        loginProgressListeners.add(callback);
        return () => loginProgressListeners.delete(callback);
      },
      importUsersDb: importMobileUsersDb,
      onCredentialCaptured: () => () => undefined,
    },
    successionPlayerScan: {
      list: async () => readMobileScannedPlayers(),
      clear: async () => {
        if (mobileScanRunning) throw new Error('请等待当前玩家扫描完成');
        writeMobileScannedPlayers([]);
        return [];
      },
      importPlayers: async (payload: unknown) => {
        if (mobileScanRunning) throw new Error('请等待当前玩家扫描完成');
        const source = Array.isArray(payload)
          ? payload
          : (payload as { players?: unknown } | null)?.players;
        if (!Array.isArray(source)) {
          throw new Error('导入文件不是有效的种马数据');
        }
        const imported: MobileStoredSuccessionPlayer[] = source.flatMap(
          (item) => {
            if (!item || typeof item !== 'object') return [];
            const record = item as Record<string, any>;
            const viewerId = String(
              record.viewerId ?? record.userInfo?.viewer_id ?? '',
            ).trim();
            if (
              !/^\d{6,16}$/.test(viewerId) ||
              !record.practicePartner ||
              typeof record.practicePartner !== 'object'
            ) {
              return [];
            }
            return [
              {
                viewerId,
                name: String(
                  record.name || record.userInfo?.name || `玩家 ${viewerId}`,
                ),
                fetchedAt: String(
                  record.fetchedAt || new Date().toISOString(),
                ),
                userInfo:
                  record.userInfo && typeof record.userInfo === 'object'
                    ? record.userInfo
                    : { viewer_id: Number(viewerId) },
                practicePartner: record.practicePartner,
              },
            ];
          },
        );
        const players = mergeMobileScannedPlayers(
          readMobileScannedPlayers(),
          imported,
        );
        writeMobileScannedPlayers(players);
        return { players, importedCount: imported.length };
      },
      scan: async (
        accountId: string,
        rawPlayerIds: string,
        updateExisting = true,
      ) => {
        requireNativeGameAccess();
        if (mobileScanRunning) throw new Error('已有玩家扫描任务正在运行');
        const playerIds = parseSuccessionPlayerIds(rawPlayerIds);
        if (!playerIds.length) throw new Error('请至少填写一个有效的玩家 ID');
        const currentPlayers = readMobileScannedPlayers();
        const existingSet = new Set(currentPlayers.map((item) => item.viewerId));
        const pending = updateExisting
          ? playerIds
          : playerIds.filter((id) => !existingSet.has(id));
        const skipped = updateExisting
          ? []
          : playerIds.filter((id) => existingSet.has(id));
        if (!pending.length) {
          return { players: currentPlayers, added: [], errors: [], skipped };
        }
        mobileScanRunning = true;
        const emitProgress = (progress: SuccessionGameProgress) => {
          scanProgressListeners.forEach((listener) => listener(progress));
        };
        const added: MobileStoredSuccessionPlayer[] = [];
        const errors: Array<{ viewerId: string; message: string }> = [];
        try {
          const result = await withMobileScraperClient(
            accountId,
            async (client) => {
              for (let index = 0; index < pending.length; index += 1) {
                const viewerId = pending[index];
                const waitMs = 500 - (Date.now() - mobileLastScanStartedAt);
                if (waitMs > 0) {
                  // eslint-disable-next-line no-await-in-loop
                  await new Promise((resolve) => {
                    window.setTimeout(resolve, waitMs);
                  });
                }
                mobileLastScanStartedAt = Date.now();
                emitProgress({
                  stage: 'scan',
                  detail: `正在扫描玩家 ${viewerId}`,
                  viewerId,
                  current: index + 1,
                  total: pending.length,
                });
                try {
                  // eslint-disable-next-line no-await-in-loop
                  const found = await client.searchPlayer(viewerId);
                  added.push({
                    viewerId,
                    name: String(found.userInfo?.name || `玩家 ${viewerId}`),
                    fetchedAt: new Date().toISOString(),
                    userInfo: found.userInfo,
                    practicePartner: found.practicePartner,
                  });
                } catch (caught) {
                  errors.push({
                    viewerId,
                    message: (caught as Error).message,
                  });
                }
              }
              const players = mergeMobileScannedPlayers(
                readMobileScannedPlayers(),
                added,
              );
              writeMobileScannedPlayers(players);
              return { players, added, errors, skipped };
            },
            emitProgress,
          );
          return result;
        } finally {
          mobileScanRunning = false;
        }
      },
      onProgress: (callback: (progress: SuccessionGameProgress) => void) => {
        scanProgressListeners.add(callback);
        return () => {
          scanProgressListeners.delete(callback);
        };
      },
    },
    bilibiliUma: {
      getAuth: async () => toMobileBiliAuthInfo(readMobileBiliAuth()),
      setCookie: async (rawCookie: string) => {
        const { cookie, dedeUserId } = normalizeBilibiliCookie(rawCookie);
        if (!cookie || !cookie.includes('SESSDATA=')) {
          throw new Error('Cookie 中缺少 SESSDATA，请粘贴完整的 B 站登录 Cookie');
        }
        return toMobileBiliAuthInfo(writeMobileBiliAuth(cookie, dedeUserId));
      },
      clearAuth: async () => {
        localStorage.removeItem(MOBILE_BILIBILI_AUTH_KEY);
        return toMobileBiliAuthInfo(null);
      },
      qrGenerate: async () => generateBilibiliQr(mobileBilibiliTransport),
      qrPoll: async (qrcodeKey: string) => {
        const result = await pollBilibiliQr(mobileBilibiliTransport, qrcodeKey);
        if (result.status === 'confirmed' && result.cookie) {
          const saved = writeMobileBiliAuth(
            result.cookie,
            result.dedeUserId || '',
          );
          return {
            status: result.status,
            message: result.message,
            auth: toMobileBiliAuthInfo(saved),
          };
        }
        return { status: result.status, message: result.message };
      },
      openLoginWindow: async () => {
        throw new Error('手机端请点击「跳转浏览器 / B 站确认登录」或扫码登录');
      },
      search: async (query: BilibiliUmaSearchParams) => {
        const auth = readMobileBiliAuth();
        return searchBilibiliUmaCards(
          mobileBilibiliTransport,
          auth?.cookie || '',
          query || {},
        );
      },
      meta: async () => {
        const auth = readMobileBiliAuth();
        return fetchBilibiliUmaMeta(
          mobileBilibiliTransport,
          auth?.cookie || '',
        );
      },
    },
    packetListener: {
      getPort: async () => 0,
      getSuccessionIndex: async () => null,
      onSuccessionIndex: () => () => undefined,
      onLog: () => () => undefined,
      onGameEvent: () => () => undefined,
      onCharInfo: () => () => undefined,
      onNew: () => () => undefined,
      openRaceFolder: () => undefined,
    },
  };
  window.electron = bridge as unknown as ElectronHandler;
}

export async function initializeAutoUmaBridge() {
  installBridge();
  if (__AUTOUMA_NATIVE__) {
    // Warm master.mdb in the background so React can paint immediately;
    // local game handlers await ensureMasterDatabase() before querying SQLite.
    const startWarmup = () => {
      void initializeMobileMasterDatabase().catch(() => undefined);
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(startWarmup, { timeout: 600 });
    } else {
      window.setTimeout(startWarmup, 80);
    }
  }
}
