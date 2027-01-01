import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { localCatalog } from './catalog';
import { skillPurchaseTurnLabel } from './shared';
import { uafRaceCalendar, uafRaceError } from './uafCareer';
import UafRaceSchedule from './UafRaceSchedule';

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

function Schedule({
  initial = [],
  card = cardId,
}: {
  initial?: number[];
  card?: number;
}) {
  const [ids, setIds] = useState(initial);
  return (
    <>
      <UafRaceSchedule
        cardId={card}
        races={localCatalog.races}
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
  expect(screen.queryByRole('button')).toBeNull();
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
