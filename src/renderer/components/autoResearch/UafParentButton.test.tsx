/* eslint-disable react/jsx-props-no-spreading */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fireEvent, render } from '@testing-library/react';
import { loadSuccessionRelations, UMDB as master } from 'main/handle/Data';
import { UMDB } from 'renderer/utils/umdb';
import { UMDatabase, WinsSaddle_WinSaddleType } from 'umdb/data_pb';
import type { Dashboard } from './types';
import { bestOwnUafParents } from './uafParents';
import UafParentButton from './UafParentButton';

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

test('rejects rental markers, duplicate instances and outfits of the same character', () => {
  const invalid: Parent[] = [
    { ...parent(2, 1001), source: 'rental' },
    { ...parent(3, 1002), viewer_id: 345 },
    { ...parent(4, 1001), selection_id: 'rental:0:4' },
    { ...parent(5, 1024), card_id: 102402 },
    parent(0, 1001),
    parent(6, 0),
  ];
  const a = parent(1, 1004, 50);
  const b = parent(2, 1005);
  expect(
    bestOwnUafParents(
      1024,
      [...invalid, a, parent(8, 1004), parent(1, 1002)],
      [1],
    ),
  ).toBeUndefined();
  expect(bestOwnUafParents(1024, [...invalid, a, b], [1])).toEqual({
    first: b,
    second: a,
    total: 0,
  });
});

test('breaks ties by total rating, then by both instance ids, independent of list order', () => {
  const first = parent(15, 1004, 6);
  const second = parent(12, 1005, 7);
  const choices = [
    parent(90, 1004, 1),
    first,
    second,
    parent(6, 1004, 6),
    parent(7, 1005, 7),
  ];
  [choices, [...choices].reverse()].forEach((list) => {
    expect(bestOwnUafParents(1024, list, [1])).toEqual({
      first,
      second,
      total: 0,
    });
  });
});

test('fills only the form on click and tracks later manual changes without reapplying', () => {
  // Wins 1, 144 and 154 map to one group, only 1 and 144 count on side one.
  const a = parent(1, 1001, 0, [1, 144]);
  a.ancestors = [10, 20, 11].map((pos) => ancestor(pos, 1003, [154, 154]));
  const b = parent(99, 1002, 0, [154]);
  const onSelect = jest.fn();
  const props = {
    target: 1024,
    parents: [b, a],
    g1Ids: [1, 144],
    busy: false,
    onSelect,
  };
  const { getByRole, rerender } = render(<UafParentButton {...props} />);
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(getByRole('button', { name: '一键设置种马' }));
  expect(onSelect).toHaveBeenCalledWith(a.selection_id, b.selection_id);
  rerender(<UafParentButton {...props} first={a} second={b} />);
  // 4 + 7 for trainee/parents, 8 for ancestors, 11 between parents,
  // 12 for shared ancestor wins and 6 for the ordered pair of parents.
  expect(getByRole('status').textContent).toBe('总相性 48');
  rerender(<UafParentButton {...props} first={b} second={a} />);
  expect(getByRole('status').textContent).toBe('总相性 42');
  expect(onSelect).toHaveBeenCalledTimes(1);
});

test('leaves existing choices untouched if unavailable or not ready', () => {
  const first = parent(1, 1001);
  const second: Parent = { ...parent(2, 1002), source: 'rental' };
  const onSelect = jest.fn();
  const props = {
    target: 1024,
    parents: [first, second],
    first,
    second,
    g1Ids: [1],
    busy: false,
    onSelect,
  };
  const { getByRole, rerender } = render(<UafParentButton {...props} />);
  fireEvent.click(getByRole('button'));
  expect(getByRole('alert').textContent).toContain('已保留当前选择');
  rerender(<UafParentButton {...props} g1Ids={[]} />);
  fireEvent.click(getByRole('button'));
  expect(getByRole('alert').textContent).toContain('未就绪');
  rerender(<UafParentButton {...props} busy />);
  expect((getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  rerender(<UafParentButton {...props} target={0} />);
  expect((getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  expect(onSelect).not.toHaveBeenCalled();
});

test('matches backend ordered selection on the bundled master, including newer characters', () => {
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
    expect(bestOwnUafParents(target, parents, g1)).toEqual({
      first: parents[a - 1],
      second: parents[b - 1],
      total,
    });
  });
  loadSuccessionRelations([]);
  expect(master.successionRelations).toEqual({
    relationPoints: {},
    typesByChara: {},
  });
  expect(master.successionRelationMemberCharaIds).toEqual({});
});
