import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadSuccessionRelations, UMDB as master } from 'main/handle/Data';
import { UMDB } from 'renderer/utils/umdb';
import { UMDatabase, WinsSaddle_WinSaddleType } from 'umdb/data_pb';
import type { Dashboard } from './types';
import uafParentTotal from './uafParents';

jest.mock('main/paths', () => ({}));
jest.mock('electron-log', () => ({}));

type Parent = Dashboard['parents'][number];
function parent(
  id: number,
  chara: number,
  score = 0,
  wins: number[] = [],
): Parent {
  return {
    selection_id: `own:0:${id}`,
    instance_id: id,
    source: 'own',
    viewer_id: 0,
    owner_name: '',
    name: String(chara),
    card_id: chara * 100 + 1,
    chara_id: chara,
    rank: 10,
    rank_score: score,
    rarity: 3,
    talent_level: 5,
    race_cloth_id: chara * 100 + 1,
    scenario_id: 7,
    running_style: 2,
    stats: { speed: 0, stamina: 0, power: 0, guts: 0, wiz: 0 },
    factors: [],
    factor_summary: {
      stat: null,
      distance: null,
      unique: null,
      white_count: 0,
    },
    win_saddle_ids: wins,
    ancestors: [],
  };
}

function ancestor(position: number, chara: number, wins: number[]) {
  return {
    ...parent(position, chara, 0, wins),
    position_id: position,
  };
}

beforeEach(() => {
  jest.spyOn(UMDB, 'successionRelations', 'get').mockReturnValue({
    relationPoints: { 1: 4, 2: 7, 3: 11 },
    typesByChara: {
      1024: [1, 2],
      1001: [1, 3],
      1002: [2, 3],
      1003: [1, 2],
    },
  });
});
afterEach(() => jest.restoreAllMocks());

test('the total counts cross-parent compatibility only once in the selected order', () => {
  const a = parent(1, 1001, 0, [1, 144]);
  a.ancestors = [10, 20, 11].map((pos) => ancestor(pos, 1003, [154, 154]));
  const b = parent(99, 1002, 0, [154]);
  expect(uafParentTotal(1024, a, b, [1, 144])).toBe(48);
  expect(uafParentTotal(1024, b, a, [1, 144])).toBe(42);
});

test('matches backend totals for selected parents on the bundled master, including newer characters', () => {
  const db = UMDatabase.fromBinary(
    gunzipSync(readFileSync('assets/data/umdb.binarypb.gz')),
  );
  loadSuccessionRelations(db.successionRelation);
  jest
    .spyOn(UMDB, 'successionRelations', 'get')
    .mockReturnValue(master.successionRelations);
  const g1 = db.winsSaddle
    .filter((s) => s.type === WinsSaddle_WinSaddleType.G1)
    .map((s) => s.id!);
  const parents = [
    1001, 1003, 1054, 1091, 1102, 1108, 1116, 1120, 1119, 1080, 1094, 1063,
  ].map((chara, index) => {
    const id = index + 1;
    const horse = parent(
      id,
      chara,
      id * 100,
      [10, 11, 12, 13].slice(0, id % 5),
    );
    horse.ancestors = [10, 20].map((pos) =>
      ancestor(pos, 1000 + pos / 10 + id, [10, 11, 12, 13, 14]),
    );
    return horse;
  });
  // Offline reference from best_own_parents and _succession_rank_point.
  [
    [1024, 9, 4, 168],
    [1086, 7, 4, 197],
    [1120, 4, 3, 147],
    [1119, 12, 4, 172],
    [1063, 9, 4, 189],
    [1094, 12, 4, 186],
  ].forEach(([target, a, b, total]) => {
    expect(uafParentTotal(target, parents[a - 1], parents[b - 1], g1)).toBe(total);
  });
  loadSuccessionRelations([]);
  expect(master.successionRelations).toEqual({
    relationPoints: {},
    typesByChara: {},
  });
  expect(master.successionRelationMemberCharaIds).toEqual({});
});
