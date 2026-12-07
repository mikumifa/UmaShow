import { createHash, randomUUID } from 'crypto';

export const BILIBILI_UMA_APPKEY = 'd053991039404237a44023da011d3e08';
export const BILIBILI_UMA_SECRET =
  'Hs8yIaC/AtYoBEO6jsQuNfDM9nK6ecFaXi2CttwwKxQ=';

export const BILIBILI_UMA_API_BASE =
  'https://api.game.bilibili.com/game/player/tools/uma';
export const BILIBILI_PASSPORT_QR_GENERATE_URL =
  'https://passport.bilibili.com/x/passport-login/web/qrcode/generate';
export const BILIBILI_PASSPORT_QR_POLL_URL =
  'https://passport.bilibili.com/x/passport-login/web/qrcode/poll';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';

export type BilibiliHttpRequest = {
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};

export type BilibiliHttpResponse = {
  ok: boolean;
  status: number;
  text: string;
  headers?: Record<string, string | string[] | undefined>;
};

export type BilibiliHttpTransport = (
  url: string,
  request: BilibiliHttpRequest,
) => Promise<BilibiliHttpResponse>;

export type BilibiliUmaFactorFilter = {
  type: 1 | 2 | 3 | 4 | 5 | 6;
  values: Array<{
    num: number;
    rarity?: number;
    self_rarity?: number;
  }>;
};

export type BilibiliUmaSearchParams = {
  cardIds?: number[];
  filterFollowReachLimit?: 0 | 1;
  minWinRaceCount?: number | string;
  factorFilters?: BilibiliUmaFactorFilter[];
  pageNum?: number;
  pageSize?: number;
};

export type BilibiliUmaFactor = {
  factor_id: number;
  type: 1 | 2 | 3 | 4 | 5 | 6;
  num: number;
  name: string;
  rarity: number;
  total_rarity: number;
};

export type BilibiliUmaRecord = {
  role_id: string;
  hero_card: {
    card_id: number;
    icon_url?: string;
    icon_url_f?: string;
    icon_url_m?: string;
    win_race_count?: number;
    factors: BilibiliUmaFactor[];
  };
  support_card?: {
    icon_url?: string;
    limit_break_count?: number;
    level?: number;
    attr_icon_url?: string;
  };
};

export type BilibiliUmaSearchResult = {
  total: number;
  hasNextPage: boolean;
  pageNum: number;
  pageSize: number;
  records: BilibiliUmaRecord[];
};

export type BilibiliUmaAuthInfo = {
  loggedIn: boolean;
  dedeUserId: string;
  updatedAt: string;
};

export type BilibiliQrGenerateResult = {
  url: string;
  qrcodeKey: string;
};

export type BilibiliQrPollResult = {
  status: 'waiting' | 'scanned' | 'expired' | 'confirmed';
  message: string;
  cookie?: string;
  dedeUserId?: string;
};

export function signBilibiliUmaParams(
  params: Record<string, string | number>,
  now = Date.now(),
  nonce: string = randomUUID(),
): Record<string, string | number> {
  const signed: Record<string, string | number> = {
    ...params,
    ts: now,
    nonce,
    appkey: BILIBILI_UMA_APPKEY,
  };
  const paramStr = Object.keys(signed)
    .sort()
    .map((key) => `${key}=${signed[key]}`)
    .join('&');
  const signStr = `${paramStr}&secret=${BILIBILI_UMA_SECRET}`;
  signed.sign = createHash('md5').update(signStr, 'utf8').digest('hex');
  return signed;
}

export function normalizeBilibiliCookie(raw: string): {
  cookie: string;
  dedeUserId: string;
} {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^cookie\s*:\s*/i, '')
    .replace(/[\r\n]+/g, ' ');
  const map = new Map<string, string>();
  cleaned.split(';').forEach((segment) => {
    const idx = segment.indexOf('=');
    if (idx <= 0) return;
    const key = segment.slice(0, idx).trim();
    const val = segment.slice(idx + 1).trim();
    if (key && val) map.set(key, val);
  });
  const cookie = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const dedeUserId = map.get('DedeUserID') || '';
  return { cookie, dedeUserId };
}

export function extractBilibiliCookieFromPoll(
  pollDataUrl?: string,
  responseHeaders?: Record<string, string | string[] | undefined>,
): { cookie: string; dedeUserId: string } {
  const pairs = new Map<string, string>();
  if (pollDataUrl) {
    try {
      const parsed = new URL(pollDataUrl);
      ['DedeUserID', 'DedeUserID__ckMd5', 'SESSDATA', 'bili_jct', 'sid'].forEach(
        (name) => {
          const val = parsed.searchParams.get(name);
          if (val) pairs.set(name, val);
        },
      );
    } catch {
      // Ignore malformed redirect url
    }
  }
  if (responseHeaders) {
    Object.entries(responseHeaders).forEach(([headerKey, headerValue]) => {
      if (headerKey.toLowerCase() !== 'set-cookie' || !headerValue) return;
      const list = Array.isArray(headerValue)
        ? headerValue
        : headerValue.split(/,(?=\s*[A-Za-z0-9_-]+=)/);
      list.forEach((rawCookie) => {
        const firstPart = rawCookie.split(';')[0]?.trim() || '';
        const eq = firstPart.indexOf('=');
        if (eq <= 0) return;
        const name = firstPart.slice(0, eq).trim();
        const value = firstPart.slice(eq + 1).trim();
        if (name && value && !pairs.has(name)) {
          pairs.set(name, value);
        }
      });
    });
  }
  const cookie = [...pairs.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  return { cookie, dedeUserId: pairs.get('DedeUserID') || '' };
}

export function bilibiliUmaHeaders(cookie: string): Record<string, string> {
  return {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'content-type': 'application/json',
    origin: 'https://game.bilibili.com',
    referer: 'https://game.bilibili.com/',
    'user-agent': BROWSER_UA,
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

export function buildBilibiliSearchPayload(
  query: BilibiliUmaSearchParams,
): Record<string, string | number> {
  const payload: Record<string, string | number> = {
    filter_follow_reach_limit: query.filterFollowReachLimit ?? 1,
    page_size: Math.max(1, Math.min(50, Number(query.pageSize || 20))),
    page_num: Math.max(1, Number(query.pageNum || 1)),
  };
  if (query.cardIds && query.cardIds.length > 0) {
    payload.card_ids = query.cardIds.join(',');
  }
  if (
    query.minWinRaceCount !== undefined &&
    query.minWinRaceCount !== null &&
    String(query.minWinRaceCount).trim() !== ''
  ) {
    payload.min_win_race_count = String(query.minWinRaceCount).trim();
  }
  if (query.factorFilters && query.factorFilters.length > 0) {
    payload.factor_filters = JSON.stringify(query.factorFilters);
  }
  return signBilibiliUmaParams(payload);
}

export async function generateBilibiliQr(
  transport: BilibiliHttpTransport,
): Promise<BilibiliQrGenerateResult> {
  const response = await transport(BILIBILI_PASSPORT_QR_GENERATE_URL, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'user-agent': BROWSER_UA,
      referer: 'https://www.bilibili.com/',
    },
    timeoutMs: 12_000,
  });
  if (!response.ok) {
    throw new Error(`获取 B 站登录二维码失败：HTTP ${response.status}`);
  }
  const payload = JSON.parse(response.text) as {
    code?: number;
    message?: string;
    data?: { url?: string; qrcode_key?: string };
  };
  if (payload.code !== 0 || !payload.data?.url || !payload.data?.qrcode_key) {
    throw new Error(payload.message || '获取 B 站登录二维码失败');
  }
  return {
    url: payload.data.url,
    qrcodeKey: payload.data.qrcode_key,
  };
}

export async function pollBilibiliQr(
  transport: BilibiliHttpTransport,
  qrcodeKey: string,
): Promise<BilibiliQrPollResult> {
  const url = `${BILIBILI_PASSPORT_QR_POLL_URL}?qrcode_key=${encodeURIComponent(
    qrcodeKey,
  )}`;
  const response = await transport(url, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'user-agent': BROWSER_UA,
      referer: 'https://www.bilibili.com/',
    },
    timeoutMs: 12_000,
  });
  if (!response.ok) {
    throw new Error(`轮询 B 站登录状态失败：HTTP ${response.status}`);
  }
  const payload = JSON.parse(response.text) as {
    code?: number;
    message?: string;
    data?: { code?: number; message?: string; url?: string };
  };
  const stateCode = Number(payload.data?.code ?? -1);
  if (stateCode === 86101) {
    return { status: 'waiting', message: '等待在浏览器或 B 站确认登录' };
  }
  if (stateCode === 86090) {
    return { status: 'scanned', message: '已扫码，请在 B 站点击确认登录' };
  }
  if (stateCode === 86038) {
    return { status: 'expired', message: '登录链接已过期，请刷新重试' };
  }
  if (stateCode === 0) {
    const { cookie, dedeUserId } = extractBilibiliCookieFromPoll(
      payload.data?.url,
      response.headers,
    );
    if (!cookie || !cookie.includes('SESSDATA=')) {
      throw new Error('登录已确认但未拿到有效 Cookie，请重试或手动粘贴 Cookie');
    }
    return {
      status: 'confirmed',
      message: 'B 站登录成功',
      cookie,
      dedeUserId,
    };
  }
  throw new Error(
    payload.data?.message || payload.message || `B 站登录状态异常(${stateCode})`,
  );
}

export async function searchBilibiliUmaCards(
  transport: BilibiliHttpTransport,
  cookie: string,
  query: BilibiliUmaSearchParams,
): Promise<BilibiliUmaSearchResult> {
  if (!cookie || !cookie.includes('SESSDATA=')) {
    throw new Error('请先登录 B 站账号后再查询 B 站种马库');
  }
  const signed = buildBilibiliSearchPayload(query);
  const response = await transport(
    `${BILIBILI_UMA_API_BASE}/hero_card/search`,
    {
      method: 'POST',
      headers: bilibiliUmaHeaders(cookie),
      body: JSON.stringify(signed),
      timeoutMs: 15_000,
    },
  );
  if (!response.ok) {
    throw new Error(`查询 B 站种马库失败：HTTP ${response.status}`);
  }
  const payload = JSON.parse(response.text) as {
    code?: number;
    message?: string;
    data?: {
      total?: number;
      has_next_page?: boolean;
      records?: BilibiliUmaRecord[];
    };
  };
  if (payload.code === -101) {
    throw new Error('B 站登录已失效，请重新登录');
  }
  if (payload.code !== 0) {
    throw new Error(payload.message || `B 站种马库返回错误(${payload.code})`);
  }
  return {
    total: Number(payload.data?.total || 0),
    hasNextPage: Boolean(payload.data?.has_next_page),
    pageNum: Number(signed.page_num || 1),
    pageSize: Number(signed.page_size || 20),
    records: Array.isArray(payload.data?.records) ? payload.data.records : [],
  };
}

export async function fetchBilibiliUmaMeta(
  transport: BilibiliHttpTransport,
  cookie: string,
): Promise<{
  heroCards: Array<{ card_id: number; name: string; icon_url?: string }>;
  factors: unknown;
}> {
  if (!cookie || !cookie.includes('SESSDATA=')) {
    throw new Error('请先登录 B 站账号');
  }
  const cardParams = signBilibiliUmaParams({});
  const factorParams = signBilibiliUmaParams({});
  const toQs = (obj: Record<string, string | number>) =>
    Object.entries(obj)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
  const [cardsRes, factorsRes] = await Promise.all([
    transport(`${BILIBILI_UMA_API_BASE}/hero_cards?${toQs(cardParams)}`, {
      method: 'GET',
      headers: bilibiliUmaHeaders(cookie),
      timeoutMs: 15_000,
    }),
    transport(`${BILIBILI_UMA_API_BASE}/factors?${toQs(factorParams)}`, {
      method: 'GET',
      headers: bilibiliUmaHeaders(cookie),
      timeoutMs: 15_000,
    }),
  ]);
  const cardsJson = JSON.parse(cardsRes.text) as {
    code?: number;
    message?: string;
    data?: Array<{ card_id: number; name: string; icon_url?: string }>;
  };
  if (cardsJson.code === -101) {
    throw new Error('B 站登录已失效，请重新登录');
  }
  if (cardsJson.code !== 0) {
    throw new Error(cardsJson.message || '读取 B 站马娘目录失败');
  }
  let factorsData: unknown = null;
  try {
    const factorsJson = JSON.parse(factorsRes.text) as {
      code?: number;
      data?: unknown;
    };
    if (factorsJson.code === 0) factorsData = factorsJson.data;
  } catch {
    factorsData = null;
  }
  return {
    heroCards: Array.isArray(cardsJson.data) ? cardsJson.data : [],
    factors: factorsData,
  };
}
