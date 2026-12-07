import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, IpcMain, session } from 'electron';
import {
  BilibiliHttpTransport,
  BilibiliUmaAuthInfo,
  BilibiliUmaSearchParams,
  fetchBilibiliUmaMeta,
  generateBilibiliQr,
  normalizeBilibiliCookie,
  pollBilibiliQr,
  searchBilibiliUmaCards,
} from './BilibiliUmaProtocol';

type StoredBilibiliAuth = {
  version: 1;
  cookie: string;
  dedeUserId: string;
  updatedAt: string;
};

const BILIBILI_LOGIN_PARTITION = 'persist:bilibili-uma';

function authFilePath() {
  return path.join(app.getPath('userData'), 'bilibili-uma-auth.json');
}

function readStoredAuth(): StoredBilibiliAuth | null {
  try {
    const raw = fs.readFileSync(authFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredBilibiliAuth>;
    if (parsed?.cookie && parsed.cookie.includes('SESSDATA=')) {
      return {
        version: 1,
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

function writeStoredAuth(cookie: string, dedeUserId: string): StoredBilibiliAuth {
  const next: StoredBilibiliAuth = {
    version: 1,
    cookie,
    dedeUserId,
    updatedAt: new Date().toISOString(),
  };
  const destination = authFilePath();
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function clearStoredAuth() {
  try {
    fs.unlinkSync(authFilePath());
  } catch {
    // Ignore missing file
  }
}

function toAuthInfo(auth: StoredBilibiliAuth | null): BilibiliUmaAuthInfo {
  if (!auth?.cookie) {
    return { loggedIn: false, dedeUserId: '', updatedAt: '' };
  }
  return {
    loggedIn: true,
    dedeUserId: auth.dedeUserId,
    updatedAt: auth.updatedAt,
  };
}

const electronBilibiliTransport: BilibiliHttpTransport = async (
  url,
  request,
) => {
  const timeoutMs = request.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
    });
    const text = await response.text();
    const headers: Record<string, string | string[] | undefined> = {};
    const getSetCookie = (
      response.headers as Headers & { getSetCookie?: () => string[] }
    ).getSetCookie;
    if (typeof getSetCookie === 'function') {
      const cookies = getSetCookie.call(response.headers);
      if (cookies.length) headers['set-cookie'] = cookies;
    } else {
      const rawSetCookie = response.headers.get('set-cookie');
      if (rawSetCookie) headers['set-cookie'] = rawSetCookie;
    }
    return {
      ok: response.ok,
      status: response.status,
      text,
      headers,
    };
  } finally {
    clearTimeout(timer);
  }
};

async function openBilibiliLoginWindow(): Promise<BilibiliUmaAuthInfo> {
  const partitionSession = session.fromPartition(BILIBILI_LOGIN_PARTITION);

  const readPartitionCookie = async () => {
    const cookies = await partitionSession.cookies.get({
      domain: 'bilibili.com',
    });
    const sess = cookies.find((item) => item.name === 'SESSDATA' && item.value);
    if (!sess) return null;
    const dede = cookies.find((item) => item.name === 'DedeUserID')?.value || '';
    const cookieStr = cookies
      .filter((item) => item.name && item.value)
      .map((item) => `${item.name}=${item.value}`)
      .join('; ');
    return { cookie: cookieStr, dedeUserId: dede };
  };

  return new Promise<BilibiliUmaAuthInfo>((resolve, reject) => {
    let settled = false;
    const win = new BrowserWindow({
      width: 520,
      height: 760,
      title: '登录 B 站种马库',
      autoHideMenuBar: true,
      webPreferences: {
        partition: BILIBILI_LOGIN_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const finish = (auth: BilibiliUmaAuthInfo) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!win.isDestroyed()) win.close();
      resolve(auth);
    };

    const checkLoggedIn = async () => {
      if (settled) return;
      try {
        const found = await readPartitionCookie();
        if (found) {
          const saved = writeStoredAuth(found.cookie, found.dedeUserId);
          finish(toAuthInfo(saved));
        }
      } catch {
        // Retry on next tick
      }
    };

    pollTimer = setInterval(() => {
      void checkLoggedIn();
    }, 1000);

    win.webContents.on('did-navigate', () => {
      void checkLoggedIn();
    });
    win.webContents.on('did-finish-load', () => {
      void checkLoggedIn();
    });

    win.on('closed', () => {
      cleanup();
      if (!settled) {
        settled = true;
        resolve(toAuthInfo(readStoredAuth()));
      }
    });

    win
      .loadURL('https://passport.bilibili.com/login?gourl=https%3A%2F%2Fgame.bilibili.com%2Ftool%2Fpd%2F')
      .catch((error) => {
        if (!settled) {
          settled = true;
          cleanup();
          if (!win.isDestroyed()) win.close();
          reject(error);
        }
      });
  });
}

let cachedMeta: {
  fetchedAt: number;
  heroCards: Array<{ card_id: number; name: string; icon_url?: string }>;
  factors: unknown;
} | null = null;

export function handleBilibiliUmaLibrary(ipcMain: IpcMain) {
  ipcMain.handle('bilibili-uma:get-auth', () => toAuthInfo(readStoredAuth()));

  ipcMain.handle('bilibili-uma:set-cookie', (_event, rawCookie: string) => {
    const { cookie, dedeUserId } = normalizeBilibiliCookie(rawCookie);
    if (!cookie || !cookie.includes('SESSDATA=')) {
      throw new Error('Cookie 中缺少 SESSDATA，请粘贴完整的 B 站登录 Cookie');
    }
    const saved = writeStoredAuth(cookie, dedeUserId);
    cachedMeta = null;
    return toAuthInfo(saved);
  });

  ipcMain.handle('bilibili-uma:clear-auth', async () => {
    clearStoredAuth();
    cachedMeta = null;
    try {
      await session
        .fromPartition(BILIBILI_LOGIN_PARTITION)
        .clearStorageData({ storages: ['cookies'] });
    } catch {
      // Ignore partition cleanup errors
    }
    return toAuthInfo(null);
  });

  ipcMain.handle('bilibili-uma:qr-generate', () =>
    generateBilibiliQr(electronBilibiliTransport),
  );

  ipcMain.handle('bilibili-uma:qr-poll', async (_event, qrcodeKey: string) => {
    const result = await pollBilibiliQr(electronBilibiliTransport, qrcodeKey);
    if (result.status === 'confirmed' && result.cookie) {
      const saved = writeStoredAuth(result.cookie, result.dedeUserId || '');
      cachedMeta = null;
      return {
        status: result.status,
        message: result.message,
        auth: toAuthInfo(saved),
      };
    }
    return {
      status: result.status,
      message: result.message,
    };
  });

  ipcMain.handle('bilibili-uma:open-login-window', () =>
    openBilibiliLoginWindow(),
  );

  ipcMain.handle(
    'bilibili-uma:search',
    async (_event, query: BilibiliUmaSearchParams) => {
      const auth = readStoredAuth();
      return searchBilibiliUmaCards(
        electronBilibiliTransport,
        auth?.cookie || '',
        query || {},
      );
    },
  );

  ipcMain.handle('bilibili-uma:meta', async () => {
    if (cachedMeta && Date.now() - cachedMeta.fetchedAt < 6 * 60 * 60 * 1000) {
      return {
        heroCards: cachedMeta.heroCards,
        factors: cachedMeta.factors,
      };
    }
    const auth = readStoredAuth();
    const meta = await fetchBilibiliUmaMeta(
      electronBilibiliTransport,
      auth?.cookie || '',
    );
    cachedMeta = { ...meta, fetchedAt: Date.now() };
    return meta;
  });
}
