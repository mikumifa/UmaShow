import type { BrowserWindow } from 'electron';
import {
  bindUafEventChoices,
  uafBondCharacter,
  uafEventResults,
  uafLocalMenu,
  uafStoryDetail,
  type UafEventBranch,
  type UafStoryChoices,
} from 'constant/uafEventData';
import { uafMenuOutcomes } from 'constant/uafRaceEvents';
import type { CharInfo, GameEvent } from 'types/gameTypes';

// The CN panel uses single_mode_event_choice_reward and text_data category 394.
// Keep operand checks in sync with umaautoresearch.mappers.uaf_reward.
const width3 = new Set([27, 32, 38, 39]);
const width2 = new Set([
  1, 2, 4, 5, 6, 14, 23, 28, 29, 31, 33, 34, 35, 36, 40, 41,
]);
const width0 = new Set([8, 12, 15, 21, 22]);
const operandCount = (id: number) => {
  if (width3.has(id)) return 3;
  if (width2.has(id)) return 2;
  return width0.has(id) ? 0 : 1;
};
const params: Record<number, 'vital' | 'max_vital' | 'motivation'> = {
  10: 'vital',
  11: 'max_vital',
  20: 'motivation',
};

function readBranch(gains: unknown, eventId?: number): UafEventBranch | null {
  if (!Array.isArray(gains) || !gains.length) return null;
  const branch: UafEventBranch = {};
  const stats = [0, 0, 0, 0, 0, 0];
  const missing = new Set<string>();
  for (let i = 0; i < gains.length; i += 1) {
    const gain = gains[i];
    const id: number = gain?.display_id;
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const width = operandCount(id);
    const values = [0, 1, 2].map(
      (index): number =>
        gain[`effect_value_${index}`] ?? (index < width ? NaN : 0),
    );
    if (!values.every(Number.isSafeInteger)) return null;
    const [a, b, c] = values;
    if (id === 1 || id === 2) {
      const delta = id === 1 ? b : -Math.abs(b);
      if (a >= 1 && a <= 5) stats[a - 1] += delta;
      else if (a === 30) stats[5] += delta;
      else if (params[a]) branch[params[a]] = (branch[params[a]] ?? 0) + delta;
      else missing.add('parameter');
    } else if (id === 3) {
      branch.fans = (branch.fans ?? 0) + a;
    } else if ([4, 5, 35, 36].includes(id)) {
      const target = uafBondCharacter(a);
      if (
        !target ||
        (branch.bond_chara_id && branch.bond_chara_id !== target)
      ) {
        missing.add('bond_target');
      } else {
        branch.bond_chara_id = target;
        branch.bond = (branch.bond ?? 0) + (id < 35 ? b : -Math.abs(b));
        if (id === 5 || id === 36) missing.add('deck_conditional');
      }
    } else if (id === 6) {
      if (a <= 0 || b <= 0) return null;
      (branch.hints ??= []).push([a, b]);
    } else if (id === 7) {
      if (a <= 0) return null;
      (branch.granted_skill_ids ??= []).push(a);
    } else if ([9, 10, 37].includes(id)) {
      if (a <= 0) return null;
      (branch[id === 10 ? 'effects_remove' : 'effects_add'] ??= []).push(a);
    } else if (id === 11) branch.outing = true;
    else if (id === 12) branch.breaks_chain = true;
    else if ([13, 14, 34].includes(id)) {
      const count = id === 13 ? 5 : a;
      if (count < 1 || count > 5) return null;
      let value = id === 13 ? a : b;
      if (id === 34) value = -Math.abs(b);
      if (count === 5) {
        for (let j = 0; j < count; j += 1) stats[j] += value;
      } else (branch.random_stats ??= []).push([count, value]);
    } else if (id === 15) branch.cure_all = true;
    else if (id === 16 && eventId === 7017 && a === 1)
      branch.random_cure = [1, 2, 4, 5, 6];
    else if (id === 19 || id === 20)
      branch.last_training = id === 19 ? a : -Math.abs(a);
    else if (id === 21 || id === 22) missing.add('race_result');
    else if (id === 26) branch.sport_rank = a;
    else if (id >= 27 && id <= 30) {
      const excluding = id === 27 || id === 29;
      const except = excluding ? uafBondCharacter(a) : 0;
      if (excluding && !except) missing.add('bond_target');
      else {
        const count = id === 28 ? a : 1;
        const amount = id === 30 ? a : b;
        branch.lowest_bond =
          id === 27 ? [b, c, except] : [count, amount, except];
      }
    } else if (id === 31 || id === 32) {
      if (b <= 0 || (id === 32 && c <= 0)) return null;
      (branch.future_hints ??= []).push([b, 0]);
      if (id === 32) branch.future_hints.push([c, 0]);
    } else if (id >= 38 && id <= 43) missing.add('prevented');
    else missing.add('other');
  }
  if (stats.some(Boolean)) branch.stats = stats;
  if (missing.size) branch.unknown = Array.from(missing).sort();
  return branch;
}

function signature(branch: UafEventBranch) {
  return JSON.stringify(
    Object.keys(branch)
      .filter((key) => !['samples', 'probability', 'early_gold'].includes(key))
      .sort()
      .map((key) => [key, branch[key as keyof UafEventBranch]]),
  );
}

function matchRates(rows: UafEventBranch[], local?: UafEventBranch[]) {
  if (!local?.length) return rows;
  const outcomes = local.every((b) => b.breaks_chain)
    ? rows.map((branch) => ({ ...branch, breaks_chain: true }))
    : rows;
  if (local.length !== rows.length || !local.every((b) => b.samples))
    return outcomes;
  const indexed = new Map(local.map((b) => [signature(b), b]));
  const matched = outcomes.map((b) => indexed.get(signature(b)));
  if (matched.includes(undefined) || new Set(matched).size !== local.length)
    return outcomes;
  return outcomes.map((b, i) => ({
    ...b,
    probability: matched[i]?.probability,
    samples: matched[i]?.samples,
  }));
}

export function parseUafRewards(
  rows: unknown,
  event: GameEvent,
): UafStoryChoices | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const groups: UafStoryChoices = {};
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const index: number = row?.select_index;
    const branch = readBranch(row?.gain_param_array, event.uafEventId);
    if (!Number.isSafeInteger(index) || index <= 0 || !branch) return null;
    (groups[index] ??= []).push(branch);
  }
  const aligned = bindUafEventChoices(event, groups);
  if (!Object.keys(aligned).length) return null;
  const local = uafLocalMenu(event);
  return Object.fromEntries(
    Object.entries(aligned).map(([n, branches]) => [
      n,
      uafEventResults(
        event.eventId,
        matchRates(branches, local[Number(n)]),
        event.uafSupportCardId,
      ),
    ]),
  );
}

type EventView = {
  info: CharInfo;
  viewerId?: number;
  runId?: number;
  pending?: { event: GameEvent; until: number };
  ambiguousUntil?: number;
};
const views = new WeakMap<BrowserWindow, EventView>();
const maxWait = 10000;

export function rememberUafEvents(
  view: BrowserWindow,
  info: CharInfo,
  viewerId?: number,
  runId?: number,
) {
  const old = views.get(view);
  const sameRun =
    old &&
    old.info.gameStats.turn === info.gameStats.turn &&
    old.info.gameStats.startTime === info.gameStats.startTime &&
    old.info.cardId === info.cardId &&
    (!info.uafDeckKey ||
      !old.info.uafDeckKey ||
      info.uafDeckKey === old.info.uafDeckKey) &&
    old.viewerId === viewerId &&
    old.runId === runId;
  if (info.scenarioType !== 'uaf' || info.eventStateIncluded || !sameRun) {
    views.delete(view);
    if (
      info.scenarioType === 'uaf' &&
      info.gameEvents.some(
        (event) => event.uafEventId && event.options.length > 1,
      )
    ) {
      views.set(view, { info, viewerId, runId });
    }
    return;
  }
  // Later partial packets can update stamina etc. while the event remains visible.
  old.info = {
    ...info,
    uafDeckKey: info.uafDeckKey ?? old.info.uafDeckKey,
    gameEvents: old.info.gameEvents,
    eventDetails: old.info.eventDetails,
    eventStateIncluded: true,
  };
}

/** Observe only the game's own panel request. Never initiate an API call. */
export function observeUafPanel(
  view: BrowserWindow,
  packet: unknown,
  direction?: 'request' | 'response',
  baseUrl?: string,
  viewerHeader?: string,
) {
  const current = views.get(view);
  if (!current || !packet || typeof packet !== 'object') return;
  const raw = packet as Record<string, any>;
  const { pending } = current;
  const now = Date.now();
  const viewerId = Number(
    raw.data_headers?.viewer_id ?? raw.viewer_id ?? viewerHeader,
  );
  const runId = raw.single_mode_chara_id ?? raw.data?.single_mode_chara_id;
  if (
    (viewerId && current.viewerId && viewerId !== current.viewerId) ||
    (runId && current.runId && runId !== current.runId)
  ) {
    views.delete(view);
    return;
  }
  if (direction === 'request' || (!direction && raw.event_id && !raw.data)) {
    current.pending = undefined;
    if (
      (pending && now <= pending.until) ||
      (current.ambiguousUntil ?? 0) > now
    ) {
      // Two outstanding requests cannot be distinguished by an anonymous reply.
      current.ambiguousUntil = now + maxWait;
      return;
    }
    if (
      raw.choice_number != null ||
      raw.story_id != null ||
      raw.current_turn != null ||
      !Number.isSafeInteger(raw.event_id) ||
      raw.event_id <= 0 ||
      (baseUrl?.includes('single_mode/') &&
        !baseUrl.includes('single_mode/get_choice_reward'))
    )
      return;
    const matches = current.info.gameEvents.filter(
      (e) => e.uafEventId === raw.event_id,
    );
    if (matches.length === 1 && matches[0].options.length > 1) {
      current.pending = { event: matches[0], until: now + maxWait };
    }
    return;
  }
  current.pending = undefined;
  if (
    !pending ||
    now > pending.until ||
    (raw.response_code != null && raw.response_code !== 1) ||
    (raw.data_headers?.result_code != null &&
      ![0, 1].includes(raw.data_headers.result_code))
  )
    return;
  const { event } = pending;
  const { data } = raw;
  if (
    !data ||
    data.chara_info ||
    data.single_mode_load_common ||
    data.unchecked_event_array ||
    data.home_info ||
    (data.current_turn != null &&
      data.current_turn !== current.info.gameStats.turn) ||
    (data.start_time != null &&
      data.start_time !== current.info.gameStats.startTime) ||
    (data.card_id != null && data.card_id !== current.info.cardId) ||
    (data.scenario_id != null && data.scenario_id !== 7) ||
    (data.event_id != null && data.event_id !== event.uafEventId) ||
    (data.story_id != null && data.story_id !== event.eventId)
  )
    return;
  const rewards = parseUafRewards(data.choice_reward_array, event);
  if (!rewards) return;
  const settled = { ...event, uafRewards: rewards };
  const gameEvents = current.info.gameEvents.map((e) =>
    e === event ? settled : e,
  );
  const detail = uafStoryDetail(event.eventId, uafMenuOutcomes(settled));
  const eventDetails = { ...current.info.eventDetails };
  if (
    detail &&
    gameEvents.filter((e) => e.eventId === event.eventId).length === 1
  ) {
    eventDetails[event.eventId] = detail;
  }
  current.info = {
    ...current.info,
    gameEvents,
    eventDetails,
    eventStateIncluded: true,
  };
  view.webContents.send('core-info-update', current.info);
}
