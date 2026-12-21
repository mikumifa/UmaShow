import { encode } from '@msgpack/msgpack';
import type { BrowserWindow } from 'electron';
import { receiveDisplayPacket } from './DisplayPacket';

jest.mock('electron-log', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));
jest.mock('main/paths', () => ({ RACE_DIR: 'race' }));
jest.mock('./LeaderboardRanking', () => ({
  persistLeaderboardSnapshotFromPacket: jest.fn(),
}));
jest.mock('./TrainingHistory', () => ({
  handleTrainingHistoryInfo: jest.fn(),
}));
jest.mock('./CoreInfo', () => ({ extractCoreInfo: async () => undefined }));
jest.mock('fs', () => ({
  existsSync: () => false,
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

test('the mobile display path saves direct and complete room results, and waits for matching history details', async () => {
  const send = jest.fn();
  const view = { webContents: { send } } as unknown as BrowserWindow;
  const push = (data: unknown) => receiveDisplayPacket(encode({ data }), view);
  const horse = { team_id: 1, team_member_id: 2, viewer_id: 42, speed: 1288 };
  const meta = { random_seed: 123, race_scenario: 'direct', room_id: 40 };
  await push({ ...meta, race_horse_data_array: [horse] });
  await push({
    room_info: { ...meta, race_scenario: 'room' },
    race_horse_data_array: [horse],
  });
  expect(send.mock.calls.map(([, record]) => record.scenario)).toEqual([
    'direct',
    'room',
  ]);
  await push({
    race_history_info_array: [1, 2].map((n) => ({
      race_num: n,
      room_info: { ...meta, race_scenario: 'history-' + n },
      race_history_chara_result_array: [
        { team_id: 1, team_member_id: 2, viewer_id: 42, final_grade: 88 },
      ],
    })),
  });
  expect(send).toHaveBeenCalledTimes(2);
  await push({
    room_user_array: [{ room_id: 40 }],
    room_id: 50,
    race_num: 1,
    race_horse_data_array: [horse],
  });
  await push({
    room_id: 40,
    race_num: 9,
    race_horse_data_array: [{ ...horse, viewer_id: 0 }],
  });
  expect(send.mock.calls.map(([, record]) => record.scenario)).toEqual([
    'direct',
    'room',
    'history-1',
    'history-2',
  ]);
  expect(send.mock.calls[3][1].horses[0]).toMatchObject({
    speed: 1288,
    final_grade: 88,
  });
});
