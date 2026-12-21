import type { BrowserWindow } from 'electron';
import { decode } from '@msgpack/msgpack';
import { extractCoreInfo } from './CoreInfo';
import { handleRaceInfo } from './RaceInfo';
import { handleTrainingHistoryInfo } from './TrainingHistory';
import { persistLeaderboardSnapshotFromPacket } from './LeaderboardRanking';
import { captureSuccessionIndex } from './SuccessionIndex';

// Display-only packets never enter account/session or request processing.
export async function receiveDisplayPacket(
  bytes: Uint8Array,
  view: BrowserWindow,
  onDecoded?: (value: unknown) => void,
) {
  const decoded = decode(bytes, {
    mapKeyConverter: (key) => (key === null ? '__null__' : String(key)),
  });
  const core = extractCoreInfo(decoded, view);
  try {
    captureSuccessionIndex(decoded, view);
    handleRaceInfo(decoded, view);
    persistLeaderboardSnapshotFromPacket(decoded, view);
    handleTrainingHistoryInfo(decoded, view);
    onDecoded?.(decoded);
  } finally {
    await core;
  }
}
