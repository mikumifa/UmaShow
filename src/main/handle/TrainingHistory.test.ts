import type { BrowserWindow, IpcMain } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { TrainingHistoryRecord } from 'types/gameTypes';

let mockDirectory: string;
jest.mock('main/paths', () => ({ TRAINING_HISTORY_DIR: mockDirectory }));
jest.mock('main/util', () => ({ jsonReplacer: undefined }));
jest.mock('electron', () => ({ shell: {} }));
jest.mock('electron-log', () => ({ error: jest.fn() }));
jest.mock('./trainingHistory/trainingEstimate', () => ({
  buildTrainingEstimate: jest.fn(),
}));

beforeEach(() => {
  mockDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'umashow-history-'));
});

afterEach(() => {
  fs.readdirSync(mockDirectory).forEach((file) =>
    fs.unlinkSync(path.join(mockDirectory, file)),
  );
  fs.rmdirSync(mockDirectory);
  jest.restoreAllMocks();
});

const presetSnapshot = { scenario_id: '7', uaf_fast: true, name: 'UAF' };

function packet(id: number, turn: number) {
  const common = {
    chara_info: {
      scenario_id: 7,
      single_mode_chara_id: id,
      card_id: 101201,
      turn,
    },
    unchecked_event_array: [{ story_id: 11 }],
  };
  return {
    sequence: turn - 1,
    receivedAt: turn,
    payload: {
      response_code: 1,
      data_headers: { viewer_id: 42 },
      data: turn === 1 ? { single_mode_start_common: common } : common,
    },
  };
}

async function openHistory() {
  jest.resetModules();
  const { handleTrainingHistoryInfo, handleTrainingHistoryList } = await import(
    './TrainingHistory'
  );
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  handleTrainingHistoryList({
    handle: (name: string, fn: (...args: any[]) => Promise<any>) =>
      handlers.set(name, fn),
  } as unknown as IpcMain);
  const invoke = (name: string, ...args: unknown[]) =>
    handlers.get(`training-history:${name}`)!(undefined, ...args);
  const win = { webContents: { send: jest.fn() } } as unknown as BrowserWindow;
  return {
    invoke,
    capture: (id: number, turn = 2) =>
      handleTrainingHistoryInfo(packet(id, turn).payload, win),
    ids: async () =>
      ((await invoke('list')) as TrainingHistoryRecord[])
        .map((record) => record.id)
        .sort(),
  };
}

test('downloading AI history preserves local runs and the preset across reload and recalculation', async () => {
  let clock = 100;
  jest.spyOn(Date, 'now').mockImplementation(() => {
    clock += 1;
    return clock;
  });
  const first = await openHistory();
  await first.invoke('config-set', { maxCachedRuns: 1 });
  first.capture(1);
  const downloaded = await first.invoke('import-remote', {
    id: '42_2',
    meta: { summary: { presetSnapshot }, status: 'finished' },
    packets: [packet(2, 1)],
  });
  expect(downloaded.summary).toMatchObject({
    viewerId: 42,
    cardId: 101201,
    presetSnapshot,
  });
  expect(downloaded.analysis.turns[0].entries[0].storyId).toBe(11);
  expect(await first.ids()).toEqual(['42_1', '42_2']);

  const restored = await openHistory();
  const [updated] = await restored.invoke('recalculate', ['42_2']);
  expect(updated.analysis.summary.presetSnapshot).toEqual(presetSnapshot);
  expect(updated.status).toBe('finished');
  await restored.invoke('config-set', { maxCachedRuns: 1 });
  expect(await restored.ids()).toEqual(['42_1', '42_2']);
  restored.capture(3);
  expect(await restored.ids()).toEqual(['42_2', '42_3']);
  expect((await restored.invoke('get', '42_2')).favorite).toBe(false);
  await restored.invoke('delete', ['42_2']);
  expect(await restored.ids()).toEqual(['42_3']);
  expect(fs.readdirSync(mockDirectory).some((f) => f.includes('42_2'))).toBe(
    false,
  );
});

test('downloading over a local history and toggling favorites preserves every packet', async () => {
  const history = await openHistory();
  history.capture(1);
  await history.invoke('import-remote', {
    id: '42_1',
    meta: { summary: { presetSnapshot } },
    packets: [packet(1, 1), packet(1, 2)],
  });
  await history.invoke('favorite', '42_1', true);
  await history.invoke('favorite', '42_1', false);
  const merged = await history.invoke('import-remote', {
    id: '42_1',
    meta: { summary: { presetSnapshot: {} } },
    packets: [packet(1, 3)],
  });
  expect(merged.summary).toMatchObject({ packetCount: 3, presetSnapshot });
  history.capture(1, 4);
  const restored = await openHistory();
  expect((await restored.invoke('get', '42_1')).summary).toMatchObject({
    packetCount: 4,
    presetSnapshot,
  });
});

test('an existing server metadata and packet pair survives ordinary cache trimming', async () => {
  const base = path.join(mockDirectory, 'training_history_42_1');
  fs.writeFileSync(
    `${base}.meta.json`,
    JSON.stringify({
      id: '42_1',
      updatedAt: 1,
      summary: { presetSnapshot, packetCount: 1 },
      analysis: { version: 7, turns: [] },
      packets: [],
    }),
    'utf8',
  );
  fs.writeFileSync(`${base}.jsonl`, JSON.stringify(packet(1, 1)), 'utf8');
  const history = await openHistory();
  await history.invoke('config-set', { maxCachedRuns: 1 });
  history.capture(2);
  expect(await history.ids()).toEqual(['42_1', '42_2']);
  const record = await history.invoke('get', '42_1');
  expect(record.summary.presetSnapshot).toEqual(presetSnapshot);
  expect(record.analysis.turns).toHaveLength(1);
});

test('a broken local log is kept intact when downloading the same id', async () => {
  const original = await openHistory();
  original.capture(1);
  const log = path.join(mockDirectory, 'training_history_42_1.jsonl');
  fs.appendFileSync(log, '{"broken":', 'utf8');
  const before = fs.readFileSync(log);
  const restarted = await openHistory();
  await expect(
    restarted.invoke('import-remote', { id: '42_1', packets: [packet(1, 2)] }),
  ).rejects.toThrow('已保留原文件');
  expect(fs.readFileSync(log)).toEqual(before);
});
