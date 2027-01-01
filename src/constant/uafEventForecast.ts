import {
  applyUafEventBonus,
  isUafOutingCard,
  uafCardStories,
  uafStoryChoices,
  type UafEventBranch,
} from './uafEventData';
import bonusTable from './uafEventBonuses.json';

type BonusTable = {
  cards: Record<number, [number, [number, number][]]>;
  caps: Record<number, number[]>;
  exp: Record<number, number[]>;
};

export const uafEventBonus = (
  cardId: number,
  limitBreak: number,
  exp: number,
  explicitLevel?: number,
): [number, number] => {
  const table = bonusTable as unknown as BonusTable;
  const row = table.cards[cardId];
  if (!row) return [0, 0];
  const [rarity, values] = row;
  const cap = table.caps[rarity]?.[limitBreak];
  if (!cap) return [0, 0];
  const level =
    explicitLevel && Number.isInteger(explicitLevel) && explicitLevel > 0
      ? explicitLevel
      : table.exp[rarity].filter((threshold) => exp >= threshold).length;
  return values[Math.min(cap, Math.max(1, level)) - 1] ?? [0, 0];
};

// Use the remaining story stage instead of a flat 20 PT for every simulated
// support event. Skills and choices are evaluated from the live board when
// the actual event arrives. These generic forecasts omit unknown hint values.
export function uafDeckEvents(
  card: number,
  slot: number,
  status = 0,
  recovery = 0,
) {
  if (isUafOutingCard(card)) return [];
  const stages = [];
  const stories = uafCardStories(card);
  for (let stage = stories.length - 1; stage >= 0; stage -= 1) {
    const sid = stories[stage];
    const rows = Object.values(uafStoryChoices(sid)).find(
      (group) =>
        group.length &&
        group.every((b) => !b.breaks_chain && !b.early_gold?.length),
    );
    if (
      !rows ||
      rows.some(
        (b) =>
          b.unknown?.length ||
          b.random_stats?.length ||
          b.last_training ||
          b.lowest_bond,
      )
    )
      break;
    const effect = (branch: UafEventBranch) => {
      const b = applyUafEventBonus(branch, status, recovery);
      return {
        stats: b.stats ?? [0, 0, 0, 0, 0, 0],
        vital: b.vital ?? 0,
        mood: b.motivation ?? 0,
        cap: b.max_vital ?? 0,
        hint: 0,
        skill: 0,
        fans: b.fans ?? 0,
        rank: b.sport_rank ?? 0,
        bonds: Array.from({ length: 9 }, (_, i) =>
          i === slot ? (b.bond ?? 0) : 0,
        ),
        add: b.effects_add ?? [],
        remove: b.effects_remove ?? [],
        probability: b.probability ?? 1,
      };
    };
    if (rows.every((b) => b.probability != null))
      stages.unshift(rows.map(effect));
    else {
      const min = (read: (b: UafEventBranch) => number) =>
        Math.min(...rows.map(read));
      stages.unshift([
        effect({
          stats: Array.from({ length: 6 }, (_, i) =>
            min((b) => b.stats?.[i] ?? 0),
          ),
          vital: min((b) => b.vital ?? 0),
          max_vital: min((b) => b.max_vital ?? 0),
          motivation: min((b) => b.motivation ?? 0),
          bond: min((b) => b.bond ?? 0),
          sport_rank: min((b) => b.sport_rank ?? 0),
          fans: min((b) => b.fans ?? 0),
        }),
      ]);
    }
  }
  return stages;
}
