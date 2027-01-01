import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import AutoResearch from './AutoResearch';
import {
  CAREER_SETTINGS_KEY,
  skillPurchaseTurnLabel,
} from 'renderer/components/autoResearch/shared';
import { localCatalog } from 'renderer/components/autoResearch/catalog';
import { uafRaceCalendar } from 'renderer/components/autoResearch/uafCareer';
import type { DailyTasksConfig } from 'renderer/components/autoResearch/types';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));

jest.mock('renderer/utils/umdb', () => ({
  UMDB: { data: { cards: {}, charas: {} }, cardRarityData: {} },
  loadUMDB: jest.fn().mockResolvedValue({
    cards: {}, charas: {}, supportCardLevels: { 3: { 1: 0, 15: 150, 16: 160, 50: 1000 } },
  }),
}));
jest.mock('renderer/components/AppMenuPortal', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));
jest.mock(
  'renderer/components/autoResearch/AutomationControlCard',
  () => () => null,
);
jest.mock('renderer/components/autoResearch/ProgressTab', () => () => null);

const savedServer = 'http://hosted.test:18765';
const account = {
  id: 'last-account',
  uid: '123',
  label: '上次账号',
  source: 'manual',
  accessKeyPreview: '',
  updatedAt: '',
};
const options = {
  umas: [],
  supports: [],
  decks: [],
  parents: [],
  friends: [],
  friend_exclude_ids: [],
  offline_scenarios: [],
};

function setup(
  hosted: boolean,
  health = true,
  rememberAccount = true,
  idleCareer = false,
  storedCareerSettings?: unknown[],
) {
  localStorage.clear();
  localStorage.setItem('autoResearch.server', savedServer);
  if (rememberAccount)
    localStorage.setItem('autoResearch.lastLoggedInAccount', account.id);
  const api = {
    accounts: jest
      .fn()
      .mockResolvedValue([
        account,
        { ...account, id: 'other-account', uid: '456' },
      ]),
    credentials: jest.fn().mockResolvedValue([]),
    currentSession: jest.fn().mockResolvedValue(null),
    dailyTasksOverview: jest.fn(async (_id: string, config: DailyTasksConfig) => ({
      success: true, daily_tasks: config, options: {},
    })),
    runDailyTasks: jest.fn(),
    localOverview: jest.fn().mockResolvedValue({
      success: true,
      runtime: { logged_in: true, session_owner: 'local' },
      dashboard: {
        ...options,
        account: {
          idle_single_mode: idleCareer ? { active: true, state: 'playing', name: '北部玄驹' } : null,
          tp: { current: 0, max: 100 },
          carrots: { total: 0 },
          gold: 0,
          clocks: 0,
          energy_drinks: 0,
        },
      },
    }),
    credential: jest
      .fn()
      .mockResolvedValue({ uid: '123', accessKey: 'test-key' }),
    clearLocalSession: jest.fn().mockResolvedValue(undefined),
    loginSession: jest.fn(),
    onCredentialCaptured: jest.fn(() => () => {}),
    onLoginProgress: jest.fn(() => () => {}),
    getUiSetting: jest.fn((key: string) => {
      if (key === CAREER_SETTINGS_KEY && storedCareerSettings) {
        return JSON.stringify(storedCareerSettings);
      }
      return idleCareer && key === CAREER_SETTINGS_KEY
        ? JSON.stringify([{ id: 'offline-save', account_uid: account.uid, name: '离线育成', mode: 'offline',
            preset_name: '', card_id: 0, deck_id: 0, offline_design: { source: 'custom', raceIds: [] } }])
        : null;
    }),
    setUiSetting: jest.fn().mockReturnValue(true),
  };
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: { autoResearch: api },
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: jest.fn().mockReturnValue({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
  const fetchMock = jest.fn(
    async (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ): Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }> => {
      const url = String(input);
      if (url.endsWith('/api/account/configuration/query')) {
        const settings = storedCareerSettings ?? (idleCareer ? [{
          id: 'offline-save', name: '离线育成', mode: 'offline', card_id: 0, deck_id: 0,
          offline_design: { source: 'custom', raceIds: [] },
        }] : []);
        return { ok: health, json: async () => health ? ({
          success: true, career_configs: settings.map((raw) => {
            const setting = raw as { id: string; name: string };
            return { config_id: setting.id, name: setting.name, payload: { setting } };
          }), presets: [],
        }) : { detail: '服务器不可达' } };
      }
      if (url.endsWith('/api/health'))
        return {
          ok: health,
          json: async () => ({ success: health, detail: '服务器不可达' }),
        };
      if (url.endsWith('/api/auth/attach'))
        return {
          ok: hosted,
          status: hosted ? 200 : 404,
          json: async () =>
            hosted
              ? {
                  success: true,
                  token: 'hosted-token',
                  runtime: {
                    logged_in: true,
                    session_owner: 'server',
                    account: null,
                    automation: {
                      schedule: {
                        id: 'existing-task',
                        items: [],
                        cadence: 'once',
                      },
                      observation: {
                        phase: 'waiting',
                        current_index: -1,
                        completed_runs: 0,
                        daily_jewel_drops: 0,
                        runner: { running: false },
                      },
                    },
                  },
                }
              : { detail: '服务端没有该账号正在运行的托管任务' },
        };
      if (url.endsWith('/api/account/options'))
        return { ok: true, json: async () => ({ success: true, options }) };
      if (url.endsWith('/api/account/career/schedule/stream'))
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        });
      throw new Error(`Unexpected request: ${url}`);
    },
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  render(<AutoResearch />);
  return { api, fetchMock };
}

test.each([true, false])(
  'restores the last hosted account on startup without a game login (hosted=%s)',
  async (hosted) => {
    const { api, fetchMock } = setup(hosted);
    await waitFor(() =>
      expect(api.credential).toHaveBeenCalledWith(account.id),
    );
    await waitFor(() =>
      expect(
        screen.queryByText('正在连接服务器上的托管任务'),
      ).not.toBeInTheDocument(),
    );
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith('/api/health'),
      ),
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith('/api/auth/attach'),
      ),
    ).toHaveLength(1);
    expect(api.credential).toHaveBeenCalledWith(account.id);
    expect(api.loginSession).not.toHaveBeenCalled();
    expect(screen.queryAllByText('服务器托管').length > 0).toBe(hosted);
  },
);

test('a failed startup reconnect does not retry or perform a game login', async () => {
  const { api, fetchMock } = setup(false, false);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('服务器不可达'),
  );
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/health'))).toHaveLength(1);
  expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/auth/attach'))).toBe(false);
  expect(api.loginSession).not.toHaveBeenCalled();
});

test('does not automatically pick another account when there is no saved last account', async () => {
  const { api, fetchMock } = setup(false, true, false);
  await waitFor(() =>
    expect(screen.getByText('请先选择要使用的账号。')).toBeInTheDocument(),
  );
  expect(api.currentSession).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(api.loginSession).not.toHaveBeenCalled();
});

test('restores an existing local session without reconnecting the hosted server', async () => {
  const { api, fetchMock } = setup(false);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '123' });
  await waitFor(() =>
    expect(api.localOverview).toHaveBeenCalledWith(account.id),
  );
  await waitFor(() =>
    expect(screen.queryAllByText('本地').length > 0).toBe(true),
  );
  expect(fetchMock.mock.calls.every(([url]) => String(url).endsWith('/api/account/configuration/query'))).toBe(true);
  expect(api.loginSession).not.toHaveBeenCalled();
});

test('a stale local SID attaches to the hosted queue without logging in to the game again', async () => {
  const { api, fetchMock } = setup(true);
  api.currentSession.mockResolvedValueOnce({ sid: 'old-session', viewer_id: account.uid });
  api.localOverview.mockRejectedValueOnce(new Error(
    "Error invoking remote method 'autoresearch:account-local-overview': Error: load/index 请求失败：错误码 218",
  ));
  await waitFor(() => expect(screen.queryAllByText('服务器托管').length).toBeGreaterThan(0));
  expect(api.clearLocalSession).toHaveBeenCalledWith(account.id);
  expect(api.localOverview).toHaveBeenCalledTimes(1);
  expect(api.loginSession).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/auth/attach'))).toHaveLength(1);
  expect(screen.queryByText(/错误码 218/)).toBeNull();
});

test('shows the active offline career on the overview and hides it while editing a setting', async () => {
  const { api } = setup(false, true, true, true);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '123' });
  expect(await screen.findByText('检测到离线自动育成')).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: '进入详设' }));
  expect(await screen.findByText('离线育成设置')).toBeVisible();
  expect(screen.queryByText('检测到离线自动育成')).toBeNull();
  expect(screen.queryByRole('button', { name: '放弃离线育成' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '返回' }));
  expect(await screen.findByText('检测到离线自动育成')).toBeVisible();
});

const dailyConfig: DailyTasksConfig = {
  schema_version: 3,
  run_with_career: true,
  daily_race: { enabled: true, daily_race_id: 11, trained_chara_id: 12, running_style: 1 },
  daily_legend_race: { enabled: false, daily_legend_race_id: 0, trained_chara_id: 34, running_style: 4 },
  team_stadium: { enabled: false, opponent_strength: 3 },
  limited_shop: { enabled: false, buy_all: true },
  race_mission: { enabled: false },
};

const automaticConfig = {
  ...dailyConfig,
  ...Object.fromEntries(['auto_story', 'story_roulette', 'event_legend_race', 'trophy_collection', 'claim_mail', 'claim_pass', 'claim_missions'].map(key => [key, {enabled: false}])),
  daily_race: { ...dailyConfig.daily_race, trained_chara_id: 0, running_style: 0 },
  daily_legend_race: { ...dailyConfig.daily_legend_race, trained_chara_id: 0, running_style: 0 },
};

async function openDaily(config: DailyTasksConfig | null, online = true) {
  const { api, fetchMock } = setup(false);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: account.uid });
  api.getUiSetting.mockImplementation((key) => localStorage.getItem(key));
  localStorage.setItem('autoResearch.dailyTasks.v1', JSON.stringify({
    [account.uid]: { ...dailyConfig, run_with_career: false },
  }));
  await waitFor(() => expect(api.localOverview).toHaveBeenCalledWith(account.id));
  let remote = config;
  fetchMock.mockClear();
  fetchMock.mockImplementation(async (url, init) => {
    if (!online) throw new Error('offline');
    if (String(url).endsWith('/configuration/daily/upsert')) {
      remote = JSON.parse(String(init?.body)).payload.daily_tasks;
      return { ok: true, json: async () => ({ success: true }) };
    }
    if (String(url) !== savedServer + '/api/account/configuration/query') throw new Error('unexpected URL');
    return { ok: true, json: async () => ({
      success: true, daily_config: remote && { payload: { daily_tasks: remote } },
    }) };
  });
  fireEvent.click((await screen.findAllByRole('button', { name: '工具' }))[0]);
  fireEvent.click(await screen.findByRole('button', { name: /日常/ }));
  const toggle = online ? await screen.findByRole('switch', { name: '启用每日竞赛' }) : await screen.findByText('每日日常加载失败');
  return { api, fetchMock, toggle, changeRemote: (next: DailyTasksConfig) => { remote = next; } };
}

test('downloads daily settings on entry and preserves local edits until the server settings change', async () => {
  const { api, fetchMock, toggle, changeRemote } = await openDaily(dailyConfig);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(savedServer + '/api/account/configuration/query',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ uid: account.uid, access_key: 'test-key', viewer_id: account.uid }) }));
  expect(api.dailyTasksOverview).toHaveBeenCalledWith(account.id, automaticConfig);
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByRole('switch', {name: '养马同时完成日常'})).toBeNull();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', {name: '保存到云端'}));
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/daily/upsert'))).toBe(true));
  const refresh = screen.getAllByRole('button', { name: '刷新' }).at(-1)!;
  fireEvent.click(refresh);
  await waitFor(() => expect(api.dailyTasksOverview).toHaveBeenCalledTimes(2));
  expect(api.dailyTasksOverview).toHaveBeenLastCalledWith(account.id, { ...automaticConfig, daily_race: { ...automaticConfig.daily_race, enabled: false } });
  const updated = { ...automaticConfig, race_mission: { enabled: true } };
  changeRemote(updated);
  fireEvent.click(refresh);
  await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  expect(api.dailyTasksOverview).toHaveBeenLastCalledWith(account.id, updated);
  expect(api.loginSession).not.toHaveBeenCalled();
});

test('uses disabled defaults when the cloud has no daily configuration', async () => {
  const { api, toggle } = await openDaily(null);
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(api.dailyTasksOverview).toHaveBeenCalledWith(account.id, expect.objectContaining({
    daily_race: expect.objectContaining({ enabled: false }),
  }));
});

test('stops before using a stale local configuration when the cloud is unreachable', async () => {
  const { api } = await openDaily(null, false);
  expect(api.dailyTasksOverview).not.toHaveBeenCalled();
  expect(screen.queryByRole('switch', { name: '启用每日竞赛' })).toBeNull();
});

test('round trips the two event switches through cloud storage only', async () => {
  const { api, fetchMock } = await openDaily(dailyConfig);
  expect(screen.queryByRole('button', {name: '保存本地配置'})).toBeNull();
  for (const label of ['启用轮盘德比', '启用活动传奇赛事']) {
    fireEvent.click(screen.getByRole('switch', { name: label }));
  }
  fireEvent.click(screen.getByRole('button', { name: '保存到云端' }));
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/daily/upsert'))).toBe(true));
  fireEvent.click(screen.getAllByRole('button', { name: '刷新' }).at(-1)!);
  await waitFor(() => expect(api.dailyTasksOverview).toHaveBeenCalledTimes(2));
  expect(api.dailyTasksOverview).toHaveBeenLastCalledWith(account.id, expect.objectContaining({
    story_roulette: { enabled: true }, event_legend_race: { enabled: true },
  }));
  expect(api.setUiSetting).not.toHaveBeenCalled();
});

test('a failed cloud save keeps the draft and does not run the game with it', async () => {
  const { api, fetchMock } = await openDaily(dailyConfig);
  const toggle = screen.getByRole('switch', { name: '启用轮盘德比' });
  fireEvent.click(toggle);
  fetchMock.mockRejectedValueOnce(new Error('云端写入失败'));
  fireEvent.click(screen.getByRole('button', { name: '保存到云端并执行' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('云端写入失败'));
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(api.runDailyTasks).not.toHaveBeenCalled();
  expect(api.setUiSetting).not.toHaveBeenCalled();
});

test('hides saved online settings and creates offline career settings directly without mode selection', async () => {
  const { api } = setup(false, true, true, false, [
    {
      id: 'online-save',
      account_uid: account.uid,
      name: '旧在线配置',
      mode: 'online',
      preset_name: '默认',
      card_id: 0,
      deck_id: 0,
    },
    {
      id: 'offline-save',
      account_uid: account.uid,
      name: '离线配置',
      mode: 'offline',
      preset_name: '',
      card_id: 0,
      deck_id: 0,
      offline_design: { source: 'custom', raceIds: [] },
    },
  ]);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: account.uid });
  expect(await screen.findByDisplayValue('离线配置')).toBeVisible();
  expect(screen.queryByDisplayValue('旧在线配置')).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: '新建育成设置' })[0]);
  expect(screen.queryByRole('button', { name: '在线自动育成' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'UAF 在线' })).toBeNull();
  expect(screen.queryByRole('button', { name: '游戏离线育成' })).toBeNull();
  expect(screen.getByRole('button', { name: '种马' })).toBeVisible();
  expect(screen.getByRole('button', { name: '挂钻' })).toBeVisible();
  expect(screen.getByRole('button', { name: '刷粉丝' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('育成设置名称'), {
    target: { value: '新离线种马' },
  });
  fireEvent.click(screen.getByRole('button', { name: '新建并进入' }));
  expect(await screen.findByText('离线育成设置')).toBeVisible();
});

const uafSetting = {
  id: 'uaf-save',
  name: '中距离 AI',
  mode: 'online',
  scenario_id: 7,
  preset_name: 'UAF · 中距离',
  card_id: 100101,
  deck_id: 1,
  support_card_ids: [1, 2, 3, 4, 5],
  friend_card_id: 6,
  parent_id_1: 11,
  parent_id_2: 12,
};

function setupUaf(preset = {}) {
  const { api, fetchMock } = setup(false);
  const baseFetch = fetchMock.getMockImplementation()!;
  let enabled = true;
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body || '{}'));
    if (url.endsWith('/configuration/query')) {
      return {
        ok: true,
        json: async () => ({
          success: true,
          uaf_enabled: enabled && body.viewer_id === '987654',
          career_configs: [
            {
              config_id: uafSetting.id,
              name: uafSetting.name,
              payload: {
                setting: uafSetting,
                preset: {
                  name: uafSetting.preset_name,
                  scenario_id: 7,
                  ...preset,
                },
              },
            },
          ],
        }),
      };
    }
    if (url.endsWith('/configuration/career/upsert')) {
      return { ok: true, json: async () => ({ success: true, config: body }) };
    }
    if (
      url.endsWith('/configuration/preset') ||
      url.endsWith('/tasks/schedule')
    ) {
      return {
        ok: true,
        json: async () => ({ success: true, token: 'hosted-token' }),
      };
    }
    return baseFetch(input, init);
  });
  return {
    api,
    fetchMock,
    revoke: () => {
      enabled = false;
    },
  };
}

test('creates an online UAF setting with a scenario 7 preset only after viewer lookup', async () => {
  HTMLElement.prototype.scrollIntoView = jest.fn();
  const { api, fetchMock } = setupUaf();
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '987654' });
  expect(await screen.findByDisplayValue(uafSetting.name)).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: '新建育成设置' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'UAF 在线' }));
  fireEvent.change(screen.getByLabelText('育成设置名称'), { target: { value: '新配置' } });
  fireEvent.click(screen.getByRole('button', { name: '新建并进入' }));
  expect(await screen.findByText('UAF 在线育成设置')).toBeVisible();
  expect(screen.queryByText('离线育成设置')).toBeNull();
  expect(screen.getByRole('heading', { name: '赛程设置' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '一键设置种马' })).toBeNull();
  expect(screen.getByRole('button', { name: '一键设置种马赛程' })).toBeDisabled();
  expect(screen.getByLabelText('耐力软上限')).toHaveValue('0');
  expect(screen.getByLabelText('毅力软上限')).toHaveValue('1300');
  fireEvent.change(screen.getByLabelText('耐力软上限'), { target: { value: '800' } });
  expect(screen.getByLabelText('跑法')).toHaveValue('0');
  fireEvent.change(screen.getByLabelText('跑法'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('switch', { name: '免费重抽与筛选' }));
  fireEvent.click(screen.getByRole('button', { name: '新建优先级组' }));
  fireEvent.click(screen.getByRole('button', { name: '添加技能' }));
  const picker = within(
    screen.getByRole('dialog', { name: '优先级 1 · 添加技能' }),
  );
  expect(picker.getByRole('tab', { name: '可获得技能' })).toBeVisible();
  fireEvent.click(picker.getByRole('tab', { name: '全部技能' }));
  fireEvent.change(picker.getByRole('textbox', { name: '搜索技能名称' }), {
    target: { value: '顺时针' },
  });
  fireEvent.click(picker.getByRole('button', { name: /^顺时针○/ }));
  fireEvent.click(picker.getByRole('button', { name: '完成' }));
  fireEvent.click(screen.getByRole('button', { name: /详细育成设置/ }));
  expect(await screen.findByLabelText('育成剧本')).toHaveValue('7');
  expect(screen.getByLabelText('育成剧本')).toBeDisabled();
  expect(screen.queryByLabelText('跑法')).toBeNull();
  expect(screen.queryByText('预设比赛')).toBeNull();
  expect(screen.queryByText('育成中技能选择')).toBeNull();
  expect(screen.getByText('顺时针○')).toBeVisible();
  fireEvent.click(screen.getByTitle('设置学习条件'));
  expect(
    screen.getByRole('dialog', { name: '顺时针○的学习设置' }),
  ).toBeVisible();
  fireEvent.click(screen.getByLabelText(/PT 足够就学/));
  fireEvent.click(screen.getByRole('button', { name: '完成' }));
  fireEvent.click(screen.getByLabelText(/结束时用剩余技能点最大化评价分/));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/configuration/preset'),
    );
    expect(JSON.parse(String(call?.[1]?.body || '{}'))).toMatchObject({
      viewer_id: '987654',
      preset: {
        name: 'UAF · 新配置',
        scenario_id: 7,
        running_style: 2,
        uaf_targets: [0, 800, 0, 1300, 0],
        learn_skill_list: [['200012']],
        extra_race_list: [],
        learn_skill_settings: { '200012': { learn_when_affordable: true } },
        maximize_skill_score_at_end: true,
      },
    });
  });
});

test('a UAF copy retains the original choices in an independent preset', async () => {
  const { api, fetchMock } = setupUaf({
    running_style: 4,
    learn_skill_list: [['200012']],
    fixed_event_choices: { '1001': 2 },
  });
  api.currentSession.mockResolvedValue({
    sid: 'local-sid',
    viewer_id: '987654',
  });
  fireEvent.click(
    await screen.findByRole('button', { name: '复制详设中距离 AI' }),
  );
  expect(await screen.findByRole('combobox', { name: '跑法' })).toHaveValue(
    '4',
  );
  expect(screen.getByRole('button', { name: '移除顺时针○' })).toBeVisible();
  const [call] = fetchMock.mock.calls.filter(([url]) =>
    String(url).endsWith('/configuration/career/upsert'),
  );
  const { setting, preset } = JSON.parse(String(call[1]?.body)).payload;
  expect(setting.preset_name).not.toBe(uafSetting.preset_name);
  expect(preset).toMatchObject({
    name: setting.preset_name,
    running_style: 4,
    learn_skill_list: [['200012']],
    fixed_event_choices: { '1001': 2 },
  });
});

test('a configuration refresh removes UAF creation and saved settings on revocation', async () => {
  const { api, revoke } = setupUaf();
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '987654' });
  expect(await screen.findByDisplayValue(uafSetting.name)).toBeVisible();
  revoke();
  fireEvent.click(screen.getAllByRole('button', { name: '拉取云端' })[0]);
  await waitFor(() => expect(screen.queryByDisplayValue(uafSetting.name)).toBeNull());
  fireEvent.click(screen.getAllByRole('button', { name: '新建育成设置' })[0]);
  expect(screen.queryByRole('button', { name: 'UAF 在线' })).toBeNull();
});

test('UAF displays the recommended lender’s actual level and allows a partially uncapped card', async () => {
  HTMLElement.prototype.scrollIntoView = jest.fn();
  const { api } = setupUaf();
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '987654' });
  api.localOverview.mockResolvedValue({
    success: true,
    runtime: { logged_in: true, session_owner: 'local' },
    dashboard: {
      ...options,
      account: { tp: { current: 40, max: 100 }, carrots: { total: 0 } },
      supports: [{
        id: 6, chara_id: 1002, name: '推荐支援', rarity: 'SSR', type: 'Speed',
        owned: true, max_exp: 1000, max_level: 50, limit_break_count: 4, exp: 1000,
      }],
      friends: [
        { viewer_id: 111, support_card_id: 6, friend_state: 1, limit_break_count: 1, exp: 160 },
        { viewer_id: 222, support_card_id: 6, friend_state: 0, limit_break_count: 2, exp: 150 },
      ],
    },
  });
  expect(await screen.findByDisplayValue(uafSetting.name)).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: '新建育成设置' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'UAF 在线' }));
  fireEvent.change(screen.getByLabelText('育成设置名称'), { target: { value: '借卡' } });
  fireEvent.click(screen.getByRole('button', { name: '新建并进入' }));
  const card = await screen.findByRole('button', { name: /推荐支援 · Lv\.15 · 突破 2\/4 · 经验 150/ });
  expect(card).toHaveTextContent('Lv.15');
  expect(card).toHaveTextContent('2破');
  fireEvent.click(card);
  expect(card).toHaveAttribute('aria-pressed', 'true');
});

test('edits migrated UAF races, skills and default style on the outer page and submits the saved values', async () => {
  HTMLElement.prototype.scrollIntoView = jest.fn();
  const { allowed } = uafRaceCalendar(uafSetting.card_id);
  const race = localCatalog.races.find((row) => allowed.has(row.id))!;
  const { api, fetchMock } = setupUaf({
    running_style: 2,
    extra_race_list: [race.id],
    learn_skill_list: [['200012', '201192']],
  });
  const supports = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    chara_id: 1001 + id,
    name: `支援${id}`,
    type: 'Speed',
    owned: true,
    rarity: 'SSR',
    max_level: 50,
    max_exp: 1000,
    exp: 1000,
    limit_break_count: 4,
  }));
  const dashboard = {
    ...options,
    account: {
      tp: { current: 40, max: 100 },
      carrots: { total: 0 },
      factor_order_pass_end_time: Math.floor(Date.now() / 1000) + 3600,
    },
    umas: [
      {
        id: 100101,
        chara_id: 1001,
        name: '特别周',
        rarity: 3,
        talent_level: 1,
        race_cloth_id: 100101,
      },
    ],
    decks: [
      {
        id: 1,
        name: '卡组',
        support_card_ids: [1, 2, 3, 4, 5],
        cards: supports.slice(0, 5),
      },
    ],
    supports,
    friends: [
      {
        viewer_id: 111,
        support_card_id: 6,
        friend_state: 1,
        limit_break_count: 4,
        exp: 1000,
      },
    ],
    parents: [11, 12].map((id) => ({
      instance_id: id,
      chara_id: 1000 + id,
      card_id: (1000 + id) * 100 + 1,
      name: `双亲${id}`,
      source: 'own',
      viewer_id: 0,
      selection_id: `own:0:${id}`,
      factors: [],
      ancestors: [],
      win_saddle_ids: [],
      factor_summary: {},
      stats: {},
      rank_score: 20000,
      rarity: 3,
      rank: 10,
      talent_level: 5,
    })),
  };
  api.loginSession.mockImplementation(async () => {
    api.currentSession.mockResolvedValue({
      sid: 'local-sid',
      viewer_id: '987654',
    });
    return {
      success: true,
      runtime: { logged_in: true, session_owner: 'local' },
      dashboard,
    };
  });
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith('/api/auth/attach'),
      ),
    ).toBe(true),
  );
  fireEvent.click(await screen.findByRole('button', { name: '重新登录账号' }));
  fireEvent.click(
    await screen.findByRole('button', { name: /确认登录|继续登录/ }),
  );
  fireEvent.click(await screen.findByRole('button', { name: '进入详设' }));
  const style = await screen.findByRole('combobox', { name: '跑法' });
  expect(style).toHaveValue('2');
  expect(within(style).getByRole('option', { name: '默认（差）' })).toHaveValue(
    '0',
  );
  fireEvent.change(style, { target: { value: '0' } });
  const order = screen.getByRole('combobox', { name: '指定因子' });
  expect(order).toHaveAccessibleDescription(/通行证至/);
  fireEvent.change(order, { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: '移除顺时针○' }));
  const label = skillPurchaseTurnLabel(race.turn);
  fireEvent.click(
    screen.getByRole('button', { name: `${label}，已选择${race.name}` }),
  );
  fireEvent.click(screen.getByText('取消该日选择'));
  fireEvent.click(screen.getByRole('button', { name: '保存并开始' }));
  fireEvent.click(await screen.findByRole('button', { name: '开始运行' }));
  const expected = {
    running_style: 0,
    learn_skill_list: [['201192']],
    extra_race_list: [],
  };
  const request = (path: string) =>
    JSON.parse(
      String(
        fetchMock.mock.calls.find(([url]) => String(url).endsWith(path))?.[1]
          ?.body || '{}',
      ),
    );
  await waitFor(() =>
    expect(request('/tasks/schedule')).toMatchObject({
      schedule: {
        items: [
          {
            preset: expected,
            request: {
              factor_selection: {
                factor_order_group_id: 3,
                targets: [{ name: '保持领先' }],
              },
            },
          },
        ],
      },
    }),
  );
  expect(request('/configuration/career/upsert')).toMatchObject({
    payload: {
      setting: {
        running_style: 0,
        uaf_race_ids: [],
        factor_selection: { factor_order_group_id: 3 },
      },
      preset: expected,
    },
  });
});

test('fresh local login rechecks the viewer and resumes a matching online UAF career', async () => {
  const { api, fetchMock } = setupUaf({
    running_style: 2,
    learn_skill_list: [['顺时针○', '201192']],
  });
  api.loginSession.mockImplementation(async () => {
    api.currentSession.mockResolvedValue({
      sid: 'local-sid',
      viewer_id: '987654',
    });
    return {
      success: true,
      runtime: { logged_in: true, session_owner: 'local' },
      dashboard: {
        ...options,
        account: {
          tp: { current: 40, max: 100 }, carrots: { total: 0 },
          career: { active: true, scenario_id: 7, card_id: 100101, turn: 24, name: '测试' },
        },
      },
    };
  });
  fireEvent.click(await screen.findByRole('button', { name: '重新登录账号' }));
  fireEvent.click(
    await screen.findByRole('button', { name: /确认登录|继续登录/ }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: '继续 UAF · 中距离 AI' }),
  );
  fireEvent.click(await screen.findByRole('button', { name: '开始运行' }));
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/tasks/schedule'),
    );
    expect(JSON.parse(String(call?.[1]?.body || '{}'))).toMatchObject({
      schedule: {
        items: [
          {
            career_mode: 'online',
            career_setting_id: 'uaf-save',
            request: { scenario_id: 7, card_id: 100101 },
            preset: {
              scenario_id: 7,
              running_style: 2,
              learn_skill_list: [['200012', '201192']],
            },
          },
        ],
      },
    });
  });
  expect(api.clearLocalSession).toHaveBeenCalledWith(account.id);
});

test('refreshing the cloud configuration keeps unsaved daily edits on screen', async () => {
  const { api, changeRemote } = await openDaily(dailyConfig);
  const race = screen.getByRole('switch', { name: '启用每日竞赛' });
  fireEvent.click(race);
  changeRemote({ ...dailyConfig, claim_mail: { enabled: true } });
  fireEvent.click(screen.getAllByRole('button', { name: '刷新' }).at(-1)!);
  await waitFor(() => expect(api.dailyTasksOverview).toHaveBeenCalledTimes(2));
  expect(race).toHaveAttribute('aria-checked', 'false');
});

test('allows local login into Tools hub and Daily tasks even during active server hosting', async () => {
  const { api } = setup(true);
  api.loginSession.mockResolvedValue({
    success: true,
    runtime: { logged_in: true, session_owner: 'local' },
    dashboard: {
      ...options,
      account: {
        tp: { current: 50, max: 100 },
        carrots: { total: 1000 },
        gold: 5000,
        clocks: 10,
        energy_drinks: 2,
      },
    },
  });

  await waitFor(() =>
    expect(screen.queryAllByText('服务器托管').length).toBeGreaterThan(0),
  );

  fireEvent.click((await screen.findAllByRole('button', { name: '工具' }))[0]);
  expect(await screen.findByText('进入工具前请先登录')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '登录本地账号' }));

  const confirmButton = await screen.findByRole('button', {
    name: /确认登录|继续登录/,
  });
  fireEvent.click(confirmButton);

  await waitFor(() => expect(api.loginSession).toHaveBeenCalledTimes(1));
  expect(await screen.findByRole('button', { name: /日常/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /种马设计/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /种马库/ })).toBeInTheDocument();
  expect(screen.queryAllByText('服务器托管').length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole('button', { name: /日常/ }));
  const toggle = await screen.findByRole('switch', { name: '启用每日竞赛' });
  expect(toggle).not.toBeDisabled();
  expect(api.dailyTasksOverview).toHaveBeenCalled();
});

test('allows local login into Tools hub even when server is offline', async () => {
  const { api } = setup(false, false);
  api.loginSession.mockResolvedValue({
    success: true,
    runtime: { logged_in: true, session_owner: 'local' },
    dashboard: {
      ...options,
      account: {
        tp: { current: 50, max: 100 },
        carrots: { total: 1000 },
        gold: 5000,
        clocks: 10,
        energy_drinks: 2,
      },
    },
  });
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('服务器不可达'),
  );

  fireEvent.click((await screen.findAllByRole('button', { name: '工具' }))[0]);
  fireEvent.click(await screen.findByRole('button', { name: '登录本地账号' }));
  const confirmButton = await screen.findByRole('button', {
    name: /确认登录|继续登录/,
  });
  fireEvent.click(confirmButton);

  await waitFor(() => expect(api.loginSession).toHaveBeenCalledTimes(1));
  expect(await screen.findByRole('button', { name: /种马库/ })).toBeInTheDocument();
});

beforeAll(() => {
  if (typeof globalThis.structuredClone !== 'function') {
    globalThis.structuredClone = <T,>(value: T): T =>
      JSON.parse(JSON.stringify(value));
  }
});

test('copies a career setting to an independent cloud ID and opens that copy', async () => {
  const source = {
    id: 'original',
    account_uid: account.uid,
    name: '挂钻',
    mode: 'offline',
    card_id: 100101,
    deck_id: 2,
    support_card_ids: [11, 12, 13, 14, 15],
    offline_scenario_id: 1,
    parent_key_1: 'own:123',
    offline_design: { source: 'custom', goal: 'jewels', raceIds: [101, 202] },
    factor_selection: {
      targets: [],
      mode: 'transfer',
      factor_order_group_id: 34,
    },
  };
  const { api, fetchMock } = setup(false, true, true, false, [
    source,
    { ...source, id: 'previous-copy', name: '挂钻（副本）' },
  ]);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '123' });
  const baseFetch = fetchMock.getMockImplementation()!;
  const writes: Record<string, any>[] = [];
  fetchMock.mockImplementation(async (url, init) => {
    if (!String(url).endsWith('/configuration/career/upsert')) {
      return baseFetch(url, init);
    }
    const body = JSON.parse(String(init?.body));
    writes.push(body);
    return {
      ok: true,
      json: async () => ({ success: true, config: body }),
    };
  });
  fireEvent.click(await screen.findByRole('button', { name: '复制详设挂钻' }));
  expect(await screen.findByText('离线育成设置')).toBeVisible();
  expect(screen.getByRole('combobox', { name: '指定因子' })).toHaveValue('34');
  expect(writes).toHaveLength(1);
  const copy = writes[0];
  expect(copy.config_id).toBeTruthy();
  expect(['original', 'previous-copy']).not.toContain(copy.config_id);
  expect(copy.uid).toBe(account.uid);
  expect(copy.name).toBe('挂钻（副本 2）');
  expect(copy.payload.setting).toMatchObject({
    ...source,
    id: copy.config_id,
    name: copy.name,
    updated_at: expect.any(String),
  });
  fireEvent.click(screen.getByRole('button', { name: '返回' }));
  expect(await screen.findByDisplayValue('挂钻')).toBeVisible();
  const name = screen.getByDisplayValue(copy.name);
  fireEvent.change(name, { target: { value: '新赛程' } });
  fireEvent.blur(name);
  expect(await screen.findByRole('button', { name: '复制详设新赛程' })).toBeVisible();
  expect(writes[1].config_id).toBe(copy.config_id);
  expect(screen.getByDisplayValue('挂钻')).toBeVisible();
});

test('a failed cloud copy keeps the original and does not open a phantom setting', async () => {
  const { api, fetchMock } = setup(false, true, true, true);
  api.currentSession.mockResolvedValue({ sid: 'local-sid', viewer_id: '123' });
  const baseFetch = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url, init) => {
    if (!String(url).endsWith('/configuration/career/upsert')) {
      return baseFetch(url, init);
    }
    return { ok: false, json: async () => ({ detail: '写入失败' }) };
  });
  const button = await screen.findByRole('button', { name: '复制详设离线育成' });
  fireEvent.click(button);
  expect(await screen.findByText(/复制育成设置失败：.*写入失败/)).toBeVisible();
  expect(button).toBeEnabled();
  expect(screen.getAllByLabelText('详设名称')).toHaveLength(1);
  expect(screen.queryByText('离线育成设置')).toBeNull();
});

test('does not display a cloud sync success toast when uploading a career setting', async () => {
  const { api, fetchMock } = setup(false, true, true, false, [
    {
      id: 'offline-sync-test',
      account_uid: account.uid,
      name: '祖辈西野花',
      mode: 'offline',
      preset_name: '',
      card_id: 0,
      deck_id: 1,
      offline_scenario_id: 1,
      offline_race_deck_num: 1,
      offline_design: { source: 'slot', raceIds: [] },
    },
  ]);
  api.loginSession.mockResolvedValue({
    success: true,
    runtime: { logged_in: true, session_owner: 'local' },
    dashboard: {
      ...options,
      account: {
        tp: { current: 50, max: 100 },
        carrots: { total: 1000 },
        gold: 5000,
        clocks: 10,
        energy_drinks: 2,
      },
    },
  });
  const baseFetch = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/account/configuration/career/upsert')) {
      return { ok: true, json: async () => ({ success: true, config: { config_id: 'offline-sync-test' } }) };
    }
    return baseFetch ? baseFetch(input, init) : { ok: true, json: async () => ({ success: true }) };
  });

  fireEvent.click(await screen.findByRole('button', { name: '重新登录账号' }));
  fireEvent.click(
    await screen.findByRole('button', { name: /确认登录|继续登录/ }),
  );
  expect(await screen.findByDisplayValue('祖辈西野花')).toBeVisible();
  const uploadButton = screen.getByTitle('更新云端详设');
  fireEvent.click(uploadButton);
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith('/api/account/configuration/career/upsert'),
      ),
    ).toBe(true),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByText(/同步到云端|已上传到云端|已保存并同步/),
  ).not.toBeInTheDocument();
});
