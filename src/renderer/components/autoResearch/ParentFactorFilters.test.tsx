import { useState } from 'react';
import { fireEvent, render, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  matchesParentFactorFilters,
  ParentFactorFilter,
} from 'renderer/utils/parentFactorFilters';
import type { Dashboard } from './types';
import ParentFactorFilters from './ParentFactorFilters';

test('each selected factor has an independent self 1–3 / lineage 1–9 star condition', () => {
  function Filters() {
    const [filters, setFilters] = useState<ParentFactorFilter[]>([]);
    return <ParentFactorFilters filters={filters} setFilters={setFilters} />;
  }
  const { getByRole, queryByRole } = render(<Filters />);
  fireEvent.click(getByRole('button', { name: '中距离' }));
  fireEvent.click(getByRole('button', { name: '领跑' }));
  const middle = getByRole('combobox', { name: '中距离星级' });
  const front = getByRole('combobox', { name: '领跑星级' });
  expect(
    within(middle).getByRole('option', { name: '本体 ≥3★' }),
  ).toBeInTheDocument();
  expect(
    within(middle).queryByRole('option', { name: '本体 ≥4★' }),
  ).not.toBeInTheDocument();
  expect(
    within(middle).getByRole('option', { name: '≥9★' }),
  ).toBeInTheDocument();
  fireEvent.change(middle, { target: { value: 'lineage:6' } });
  fireEvent.change(front, { target: { value: 'self:2' } });
  expect(middle).toHaveValue('lineage:6');
  expect(front).toHaveValue('self:2');
  fireEvent.click(getByRole('button', { name: '中距离' }));
  expect(
    queryByRole('combobox', { name: '中距离星级' }),
  ).not.toBeInTheDocument();
  expect(front).toHaveValue('self:2');
});

test('all conditions must match; self excludes ancestors while lineage includes their stars', () => {
  const factor = (group: number, stars: number) => ({
    factor_group_id: group,
    stars,
  });
  const parent = {
    factors: [factor(33, 3), factor(21, 2)],
    ancestors: [{ factors: [factor(33, 3)] }, { factors: [factor(33, 3)] }],
  } as Dashboard['parents'][number];
  const conditions: ParentFactorFilter[] = [
    { groupId: 33, scope: 'lineage', minimumStars: 9 },
    { groupId: 21, scope: 'self', minimumStars: 2 },
  ];
  expect(matchesParentFactorFilters(parent, conditions)).toBe(true);
  expect(
    matchesParentFactorFilters(parent, [
      conditions[0],
      { ...conditions[1], minimumStars: 3 },
    ]),
  ).toBe(false);
  expect(
    matchesParentFactorFilters(parent, [
      { ...conditions[0], scope: 'self', minimumStars: 4 },
    ]),
  ).toBe(false);
  expect(
    matchesParentFactorFilters(parent, [
      { groupId: 12, scope: 'lineage', minimumStars: 0 },
    ]),
  ).toBe(false);
  expect(matchesParentFactorFilters(parent, [])).toBe(true);
});

test('disables additional factors and infeasible star options when 3 slots or Bilibili 3-item cap is reached', () => {
  function ConstrainedFilters() {
    const [filters, setFilters] = useState<ParentFactorFilter[]>([]);
    return (
      <ParentFactorFilters
        filters={filters}
        setFilters={setFilters}
        constraints={{
          redBase: {
            self: { groupId: 31, minStars: 1 },
            combined: { 31: 2, 12: 1 },
            parents: { 12: 1 },
          },
          maxApiEntriesPerColor: 3,
        }}
      />
    );
  }
  const { getByRole } = render(<ConstrainedFilters />);
  // Already 3 Bilibili red entries ({31 self_rarity:1}, {31 rarity:2}, {12 rarity:1})
  // so adding 草地 must be disabled instead of triggering a Bilibili API error.
  expect(getByRole('button', { name: '草地' })).toBeDisabled();
  expect(getByRole('button', { name: '长距离' })).toBeDisabled();
  // Factors already covered by base requirements remain clickable so users can tighten stars.
  expect(getByRole('button', { name: '短距离' })).not.toBeDisabled();
  expect(getByRole('button', { name: '泥地' })).not.toBeDisabled();

  // Blue factors remain selectable up to 3 slots.
  fireEvent.click(getByRole('button', { name: '速度' }));
  fireEvent.click(getByRole('button', { name: '耐力' }));
  fireEvent.click(getByRole('button', { name: '力量' }));
  expect(getByRole('button', { name: '毅力' })).toBeDisabled();
  expect(getByRole('button', { name: '智力' })).toBeDisabled();

  // Deselecting re-enables the remaining blue factors.
  fireEvent.click(getByRole('button', { name: '力量' }));
  expect(getByRole('button', { name: '毅力' })).not.toBeDisabled();

  // Selecting 速度 ≥7★ consumes all 3 blue slots? Wait: 耐力 is also selected so ≥7★ is disabled!
  const speedSelect = getByRole('combobox', { name: '速度星级' });
  expect(
    within(speedSelect).getByRole('option', { name: '≥7★' }),
  ).toBeDisabled();
  expect(
    within(speedSelect).getByRole('option', { name: '≥6★' }),
  ).not.toBeDisabled();
});
