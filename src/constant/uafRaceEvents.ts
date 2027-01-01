import type { GameEvent } from '../types/gameTypes';
import {
  bindUafEventChoices,
  uafRaceDefinition,
  uafLocalMenu,
  type UafEventBranch,
  type UafStoryChoices,
} from './uafEventData';

function effectKey(branch: UafEventBranch) {
  return JSON.stringify(
    Object.entries(branch)
      .filter(
        ([key, value]) =>
          !['probability', 'unknown', 'samples'].includes(key) &&
          (Array.isArray(value) ? value.some(Boolean) : Boolean(value)),
      )
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

function align(
  rows: UafStoryChoices,
  expected: UafStoryChoices,
  alternate?: UafStoryChoices,
): UafStoryChoices | null {
  const result: UafStoryChoices = {};
  for (let n = 1; n <= 2; n += 1) {
    const source = rows[n];
    if (
      !source?.length ||
      source.some((b) => b.unknown?.some((tag) => tag !== 'race_result'))
    )
      return null;
    const byEffect = new Map(
      expected[n].map((branch) => [effectKey(branch), branch]),
    );
    const valid = new Set(byEffect.keys());
    if (alternate) {
      // A catalog can contain no-cost and higher-cost variants for other
      // scenarios. They must never be treated as extra random branches.
      [...expected[n], ...alternate[n]].forEach((branch) => {
        valid.add(effectKey(branch));
        valid.add(effectKey({ ...branch, vital: 0 }));
      });
    }
    const order = Array.from(new Set(source.map(effectKey)));
    if (order.some((key) => !valid.has(key))) return null;
    result[n] = order.flatMap((key) => byEffect.get(key) ?? []);
    if (result[n].length !== expected[n].length) return null;
  }
  return result;
}

/** Use only the differences between choices. Race fans have already been
 * paid, and shared race stats and PT do not depend on the selected option. */
export function manualRaceOutcomes(
  event: GameEvent,
  rewards: UafStoryChoices,
): UafStoryChoices {
  const board = event.uafBoard;
  if (
    !board ||
    board.playing_state !== 5 ||
    (board.scenarioId != null && board.scenarioId !== 7) ||
    (event.uafPlayTiming != null && event.uafPlayTiming !== 3) ||
    event.uafSupportCardId ||
    event.options.length !== 2
  )
    return rewards;
  const race = uafRaceDefinition(event.eventId);
  const rank = Number(board.uaf_lastRaceRank);
  if (
    !race ||
    !Number.isInteger(rank) ||
    rank < 1 ||
    rank > 18 ||
    (race.owner &&
      board.umaId &&
      Math.floor(Number(board.umaId) / 100) !== race.owner) ||
    (race.kind === 'win' && rank !== 1) ||
    (race.kind === 'place' && (rank < 2 || rank > 5)) ||
    (race.kind === 'lose' && rank <= 5)
  )
    return rewards;
  const normal = bindUafEventChoices(event, race.template);
  if (!normal[1] || !normal[2]) return rewards;
  const heavy: UafStoryChoices = {};
  [1, 2].forEach((n) => {
    heavy[n] = normal[n].map((branch) => ({
      ...branch,
      vital: (branch.vital ?? 0) - 5,
    }));
  });
  const active = race.heavy ? heavy : normal;
  const count = Object.keys(rewards).length;
  if (!count) return active;
  if (count !== 2) return rewards;
  const match = align(rewards, active, race.heavy ? normal : heavy);
  if (match || race.heavy) return match ?? rewards;
  // A panel can instead explicitly identify a complete higher-cost menu.
  return align(rewards, heavy) ?? rewards;
}

/** One menu for both the renderer and the local recommendation worker. */
export function uafMenuOutcomes(event: GameEvent) {
  return manualRaceOutcomes(
    event,
    event.uafRewards ?? uafLocalMenu(event),
  );
}
