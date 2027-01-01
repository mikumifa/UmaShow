import type { BrowserWindow, IpcMain } from 'electron';
import { registerPlugin } from '@capacitor/core';
import { loadMobileUmaDatabase } from 'autouma/mobile/umdb';
import { fetchStoryDetail } from 'autouma/mobile/story';
import { loadUMDB } from 'renderer/utils/umdb';
import { receiveDisplayPacket } from 'main/handle/DisplayPacket';
import {
  captureMonteCarloState,
  getLatestMonteCarloState,
} from 'main/handle/MonteCarloState';
import type { MonteCarloOptions, MonteCarloResult } from 'types/monteCarlo';
import { handleRaceList } from 'main/handle/RaceInfo';
import { handleTrainingHistoryList } from 'main/handle/TrainingHistory';
import { handleLeaderboardRanking } from 'main/handle/LeaderboardRanking';
import { handleSuccessionIndex } from 'main/handle/SuccessionIndex';
import { openArchives } from './storage';
import type { Profile, ProfileStatus } from './localify';

export type Status = {
  listening?: boolean;
  game?: boolean;
  share?: boolean;
  address?: string;
  peer?: string;
  code?: string;
  pairedCode?: string;
  connected?: boolean;
  paired?: boolean;
  status?: string;
  error?: string;
};
export const monitor = registerPlugin<{
  localify(params: { profile?: Profile }): Promise<ProfileStatus>;
  pickResource(params: {
    folder?: boolean;
    config?: boolean;
  }): Promise<{ path?: string; json?: string } | undefined>;
  exportPacket(params: { name: string; json: boolean }): Promise<void>;
  poll(): Promise<Status & { packet?: string }>;
  fullscreen(params: { enabled: boolean }): Promise<void>;
  analyze(params: {
    state: Record<string, unknown>;
    options: MonteCarloOptions;
  }): Promise<MonteCarloResult>;
  cancel(): Promise<void>;
  saveJson(params: { name: string; json: string }): Promise<void>;
  configure(params: {
    share: boolean;
    accept?: string;
    forget?: boolean;
  }): Promise<void>;
}>('UmaMonitor');

type Callback = (...args: any[]) => any;
const handlers = new Map<string, Callback>();
const events = new EventTarget();
const ipc = {
  handle: (name: string, fn: Callback) => handlers.set(name, fn),
} as unknown as IpcMain;
const call =
  (name: string) =>
  async (...args: any[]) =>
    handlers.get(name)!(null, ...args);
const subscribe = (name: string) => (callback: Callback) => {
  const listener = (event: Event) => callback((event as CustomEvent).detail);
  events.addEventListener(name, listener);
  return () => events.removeEventListener(name, listener);
};
const view = {
  isDestroyed: () => false,
  webContents: {
    isDestroyed: () => false,
    send(name: string, detail: unknown) {
      events.dispatchEvent(new CustomEvent(name, { detail }));
    },
  },
} as unknown as BrowserWindow;

export function receive(packet: string) {
  return receiveDisplayPacket(Buffer.from(packet, 'base64'), view, (data) =>
    captureMonteCarloState(data, view),
  );
}

export async function initialize() {
  await openArchives();
  handleRaceList(ipc);
  handleTrainingHistoryList(ipc);
  handleLeaderboardRanking(ipc);
  handleSuccessionIndex(ipc);
  window.electron = {
    saveJson: (params: { name: string; json: string }) =>
      monitor.saveJson(params),
    utils: {
      getUmaDatabase: loadMobileUmaDatabase,
      getStoryDetail: fetchStoryDetail,
      getFile: async (file: string) =>
        new URL(file.replace(/^[./\\]+/, ''), document.baseURI).href,
    },
    packetListener: {
      onNew: subscribe('race:new'),
      onCharInfo: subscribe('core-info-update'),
      getSuccessionIndex: call('succession-index:get'),
      onSuccessionIndex: subscribe('succession-index:update'),
    },
    race: {
      list: call('race:list'),
      delete: call('race:delete'),
      archives: call('race:archives'),
      createArchive: call('race:archive-create'),
      deleteArchive: call('race:archive-delete'),
      getStatsCache: call('race:stats-cache-get'),
      setStatsCache: call('race:stats-cache-set'),
      assignArchive: call('race:archive-assign'),
      onArchivesChanged: subscribe('race:archives-changed'),
      onRepeatSimulationStatus: subscribe('race:repeat-simulation:status'),
      getRepeatSimulationStatus: async () => ({
        running: false,
        stopping: false,
      }),
    },
    trainingHistory: {
      list: call('training-history:list'),
      get: call('training-history:get'),
      getConfig: call('training-history:config-get'),
      setConfig: call('training-history:config-set'),
      delete: call('training-history:delete'),
      setFavorite: call('training-history:favorite'),
      recalculate: call('training-history:recalculate'),
      onNew: subscribe('training-history:new'),
    },
    leaderboardRanking: {
      latest: call('leaderboard-ranking:latest'),
      clear: call('leaderboard-ranking:clear'),
      onNew: subscribe('leaderboard-ranking:new'),
    },
    monteCarlo: {
      status: async () => ({ available: true, engines: { 6: true, 7: true } }),
      stop: () => monitor.cancel(),
      analyze: (state: Record<string, unknown>, options: MonteCarloOptions) =>
        monitor.analyze({
          state,
          options: {
            ...options,
            modelPath: '',
            threadNum: 2,
            searchSingleMax: Math.min(1024, options.searchSingleMax || 256),
          },
        }),
      loadLatestState: async () => getLatestMonteCarloState(),
      onStateCaptured: subscribe('monte-carlo:state-captured'),
    },
  } as unknown as typeof window.electron;
  await loadUMDB();
}
