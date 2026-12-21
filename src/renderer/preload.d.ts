import { ElectronHandler } from 'main/preload';

declare global {
  // eslint-disable-next-line no-unused-vars
  interface Window {
    electron: ElectronHandler & {
      saveJson?: (params: { name: string; json: string }) => Promise<void>;
    };
  }
}

export {};
