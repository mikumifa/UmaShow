import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { localCatalog } from './catalog';
import { skillPurchaseTurnLabel } from './shared';
import { uafRaceCalendar, uafRaceError } from './uafCareer';
import UafRaceSchedule from './UafRaceSchedule';
import type { Dashboard } from './types';

jest.mock('renderer/utils/umdb', () => ({
  UMDB: { cards: {}, cardRarityData: {} },
}));
jest.mock('renderer/components/trainingHistory/AssetIcon', () => () => null);

const cardId = 100101;
const calendar = uafRaceCalendar(cardId);
const debut = calendar.races.find(({ id, turn }) =>
  calendar.lockedRaces[turn]?.includes(id),
)!;
const available = localCatalog.races.filter(({ id }) =>
  calendar.allowed.has(id),
);
const date = available.find(
  ({ turn }) => available.filter((r) => r.turn === turn).length > 1,
)!.turn;
const [first, second] = available.filter(({ turn }) => turn === date);
const other = available.find(({ turn }) => turn !== date)!;

type Parent = Dashboard['parents'][number];

function mockParent(
  id: string,
  name: string,
  winSaddleIds: number[],
): Parent {
  return {
    selection_id: id,
    source: 'own',
    viewer_id: 0,
    owner_name: '',
    instance_id: Number(id.replace(/\D/g, '')) || 1,
    card_id: 100101,
    chara_id: 1001,
    name,
    rank: 10,
    rank_score: 12000,
    rarity: 3,
    talent_level: 5,
    race_cloth_id: 100101,
    scenario_id: 5,
    running_style: 2,
    stats: { speed: 1200, stamina: 800, power: 1000, guts: 600, wiz: 900 },
    win_saddle_ids: winSaddleIds,
    factors: [],
    factor_summary: {
      stat: null,
      distance: null,
      unique: null,
      white_count: 0,
    },
    ancestors: [],
  };
}

function Schedule({
  initial = [],
  card = cardId,
  parents = [],
  selected = [],
}: {
  initial?: number[];
  card?: number;
  parents?: Parent[];
  selected?: Parent[];
}) {
  const [ids, setIds] = useState(initial);
  return (
    <>
      <UafRaceSchedule
        cardId={card}
        races={localCatalog.races}
        parents={parents}
        selectedParents={selected}
        selectedRaceIds={ids}
        setSelectedRaceIds={setIds}
        error={uafRaceError(card, ids)}
      />
      <output aria-label="育成配置">{JSON.stringify(ids)}</output>
    </>
  );
}

const readSelection = () =>
  JSON.parse(screen.getByLabelText('育成配置').textContent || '[]');

test('the outer UAF schedule locks career goals and replaces the selected race for a date', () => {
  render(<Schedule initial={[other.id]} />);
  expect(
    screen.getByRole('heading', { name: '赛程设置' }).closest('section'),
  ).toHaveAttribute('id', 'career-uaf-races');
  expect(
    screen.getByRole('button', {
      name: new RegExp(
        `^${skillPurchaseTurnLabel(debut.turn)}，生涯目标，${debut.name}`,
      ),
    }),
  ).toBeDisabled();
  const label = skillPurchaseTurnLabel(date);
  fireEvent.click(screen.getByRole('button', { name: `${label}，未选择比赛` }));
  const dialog = within(
    screen.getByRole('dialog', { name: `${label}比赛选择` }),
  );
  fireEvent.click(dialog.getByText(first.name));
  expect(readSelection()).toEqual([other.id, first.id]);
  fireEvent.click(dialog.getByText(second.name));
  expect(readSelection()).toEqual([other.id, second.id]);
  expect(screen.getByText('已选 2 场额外比赛')).toBeInTheDocument();
  fireEvent.click(dialog.getByText('取消该日选择'));
  expect(readSelection()).toEqual([other.id]);
});

test('loading a saved schedule keeps the selection until the user removes conflicts', () => {
  const imported = [first.id, debut.id, 2801, second.id, other.id, other.id];
  const { rerender } = render(<Schedule initial={imported} card={0} />);
  expect(screen.getByText(/请先选择育成马娘/)).toBeVisible();
  expect(screen.getByRole('button', { name: '一键设置种马赛程' })).toBeDisabled();
  rerender(<Schedule initial={imported} />);
  expect(screen.getByRole('alert')).toHaveTextContent('请检查赛程设置');
  expect(readSelection()).toEqual(imported);
  fireEvent.click(screen.getByRole('button', { name: '移除冲突比赛' }));
  expect(readSelection()).toEqual([first.id, other.id]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('移除冲突比赛')).toBeNull();
});

test('changing character closes the old picker and locks the new goal before any further edits', () => {
  const nextCardId = 100201;
  const next = uafRaceCalendar(nextCardId);
  const newlyLocked = available.find(({ turn }) => next.lockedRaces[turn])!;
  const retained = available.find(({ id }) => next.allowed.has(id))!;
  const existing = [newlyLocked.id, retained.id];
  const { rerender } = render(<Schedule initial={existing} />);
  const label = skillPurchaseTurnLabel(newlyLocked.turn);
  fireEvent.click(
    screen.getByRole('button', { name: `${label}，已选择${newlyLocked.name}` }),
  );
  expect(screen.getByRole('dialog')).toBeVisible();
  rerender(<Schedule card={nextCardId} initial={existing} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    screen.getByRole('button', { name: new RegExp(`^${label}，生涯目标`) }),
  ).toBeDisabled();
  expect(readSelection()).toEqual(existing);
  fireEvent.click(screen.getByRole('button', { name: '移除冲突比赛' }));
  expect(readSelection()).toEqual([retained.id]);
});

test('saved UAF schedules reject conflicting dates, goal races and scenario-only programs', () => {
  expect(uafRaceError(cardId, [])).toBe('');
  expect(uafRaceError(cardId, [first.id, other.id])).toBe('');
  expect(uafRaceError(cardId, [first.id, second.id])).toContain('同一天');
  expect(uafRaceError(cardId, [other.id, other.id])).toContain('同一天');
  expect(uafRaceError(cardId, [debut.id])).toContain('目标冲突');
  expect(uafRaceError(cardId, [2801])).toContain('不适用');
});

const referenceRaces = calendar.races.filter(
  (race) =>
    race.saddleId &&
    calendar.allowed.has(race.id) &&
    available.some((r) => r.id === race.id) &&
    !calendar.races.some(
      (goal) => goal.saddleId === race.saddleId && calendar.lockedRaces[goal.turn],
    ),
);
const parentRace = referenceRaces[0];
const ancestorRace = referenceRaces.find(
  (r) => r.saddleId !== parentRace.saddleId && r.turn > parentRace.turn + 2,
)!;
const reference = mockParent('own:0:4', '参考种马', [parentRace.saddleId!]);
reference.ancestors = [
  { ...mockParent('own:0:6', '祖辈', [ancestorRace.saddleId!]), position_id: 10 },
  { ...mockParent('own:0:7', '更早世代', [parentRace.saddleId!]), position_id: 11 },
];
const openReference = () =>
  fireEvent.click(screen.getByRole('button', { name: '一键设置种马赛程' }));

test.each([
  ['依据父辈', [parentRace.saddleId]],
  ['依据祖辈', [ancestorRace.saddleId]],
  ['父辈＋祖辈', [parentRace.saddleId, ancestorRace.saddleId]],
] as const)('UAF %s fills only legal extra races from the chosen generation', (mode, expected) => {
  render(<Schedule initial={[other.id]} parents={[reference]} selected={[reference]} />);
  openReference();
  fireEvent.click(screen.getByRole('button', { name: new RegExp(mode) }));
  expect(screen.queryByRole('dialog')).toBeNull();
  const ids: number[] = readSelection();
  expect(uafRaceError(cardId, ids)).toBe('');
  const matched = calendar.races.filter((r) => ids.includes(r.id));
  expect(new Set(matched.map((r) => r.saddleId))).toEqual(new Set(expected));
});

test('a specific horse can set the online schedule without selecting either parent', () => {
  render(<Schedule parents={[reference]} />);
  openReference();
  expect(screen.getByRole('button', { name: /依据父辈/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: '依据祖辈' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /指定马娘/ }));
  fireEvent.click(screen.getByRole('button', { name: '参考种马' }));
  expect(readSelection()).toContain(parentRace.id);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('no matching reference leaves the saved races intact', () => {
  const empty = mockParent('own:0:1', '无胜鞍', []);
  render(<Schedule initial={[other.id]} selected={[empty]} />);
  openReference();
  expect(screen.getByRole('button', { name: /依据父辈/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(readSelection()).toEqual([other.id]);
});
