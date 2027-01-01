import type { GameEvent, StoryDetail } from '../types/gameTypes';
import eventEffects from './uafEventEffects.json';
import eventNames from './uafEventNames.json';

/** Numeric event format shared with career_bot.uaf_event_data.EventBranch. */
export interface UafEventBranch {
  probability?: number | null;
  samples?: number;
  stats?: number[]; // speed, stamina, power, guts, wiz, PT
  vital?: number;
  max_vital?: number;
  motivation?: number;
  bond?: number;
  bond_chara_id?: number;
  lowest_bond?: [number, number, number];
  fans?: number;
  sport_rank?: number;
  last_training?: number;
  random_stats?: [number, number][];
  hints?: [number, number][];
  future_hints?: [number, number][];
  granted_skill_ids?: number[];
  effects_add?: number[];
  effects_remove?: number[];
  random_cure?: number[];
  cure_all?: boolean;
  progress?: boolean;
  outing?: boolean;
  breaks_chain?: boolean;
  unknown?: string[];
  early_gold?: [number, number, number][];
}

export type UafStoryChoices = Record<number, UafEventBranch[]>;
type RaceKind = 'win' | 'place' | 'lose' | 'retry' | 'interview';
const table = eventEffects as unknown as Record<number, UafStoryChoices>;
const names = eventNames as unknown as {
  characters: Record<number, string>;
  skills: Record<number, string>;
  effects: Record<number, string>;
  cards: Record<number, number>;
  laterGold: Record<number, { card: number; levels: Record<number, number> }>;
  following: Record<number, number[]>;
  cardStories: Record<number, number[]>;
  raceStories: Record<number, [RaceKind, number, boolean]>;
  raceTemplates: Record<RaceKind, UafStoryChoices>;
};

export function uafRaceDefinition(story: number) {
  const row = names.raceStories[story];
  if (!row) return null;
  const [kind, owner, heavy] = row;
  return { kind, owner, heavy, template: names.raceTemplates[kind] };
}

export const uafFollowingStories = (storyId: number) =>
  names.following[storyId] ?? [];
// Group and friend progress numbers belong to outings. Keep these paths
// available to the menu, but never draw them as random support stories.
export const isUafOutingCard = (card: number) =>
  eventNames.outingCards.includes(card);
export const uafCardStories = (supportCardId: number) =>
  names.cardStories[supportCardId] ?? [];

export function uafBondCharacter(id: number) {
  return id >= 1000 && id < 10000 ? id : names.cards[id];
}

/** The two support effects apply only to positive gains. The board supplies
 * the active percentages for each slot, including the card's current level. */
export function applyUafEventBonus(
  branch: UafEventBranch,
  status: number,
  recovery: number,
): UafEventBranch {
  if (!status && !recovery) return branch;
  const scale = (amount: number, bonus: number) =>
    amount > 0 && Number.isFinite(bonus) && bonus > 0
      ? Math.floor((amount * (100 + bonus)) / 100)
      : amount;
  const result = { ...branch };
  if (branch.vital) result.vital = scale(branch.vital, recovery);
  if (branch.stats) result.stats = branch.stats.map((n) => scale(n, status));
  if (branch.last_training)
    result.last_training = scale(branch.last_training, status);
  if (branch.random_stats) {
    result.random_stats = branch.random_stats.map(([count, gain]) => [
      count,
      scale(gain, status),
    ]);
  }
  return result;
}

export function uafSupportEventBonus(event: GameEvent): [number, number] {
  const board = event.uafBoard;
  const source = event.uafSupportCardId;
  if (!source) return [0, 0];
  if (!Array.isArray(board?.cardId)) return event.uafSupportBonus ?? [0, 0];
  const cards = board.cardId.map((encoded: number) => Math.floor(encoded / 10));
  const slot = cards.indexOf(source);
  if (slot < 0 || cards.lastIndexOf(source) !== slot) return [0, 0];
  const bonus = (values: unknown, index: number) =>
    Array.isArray(values) && Number.isFinite(values[slot])
      ? values[slot]
      : (event.uafSupportBonus?.[index] ?? 0);
  return [
    bonus(board.uaf_eventStatusBonus, 0),
    bonus(board.uaf_eventRecoveryBonus, 1),
  ];
}

export function uafEventResults(
  storyId: number,
  branches: UafEventBranch[],
  supportCardId?: number,
): UafEventBranch[] {
  const later = names.laterGold[storyId];
  return branches.map((branch) => {
    const early: UafEventBranch['early_gold'] = [];
    if (
      later &&
      (!supportCardId || !later.card || later.card === supportCardId)
    ) {
      branch.hints?.forEach(([skill, level]) => {
        if (level > 0 && level < later.levels[skill]) {
          early.push([skill, level, later.levels[skill]]);
        }
      });
    }
    return {
      ...branch,
      probability:
        branch.probability ??
        (branches.length === 1 && !branch.unknown?.length ? 1 : null),
      ...(early.length ? { early_gold: early } : {}),
    };
  });
}

/** Exact IDs only. Stories with matching suffixes can have different outcomes. */
export function uafStoryChoices(storyId: number): UafStoryChoices {
  const options = table[storyId];
  if (!options) return {};
  return Object.fromEntries(
    Object.entries(options).map(([index, branches]) => [
      index,
      uafEventResults(storyId, branches),
    ]),
  );
}

export function hasUafEventChoices(storyId: number) {
  return Boolean(table[storyId]?.[2]);
}

export function bindUafEventChoices(
  event: { options: Array<{ choiceNumber?: number }> },
  options: UafStoryChoices,
): UafStoryChoices {
  const numbers = event.options.map(
    (choice, i) => choice.choiceNumber ?? i + 1,
  );
  if (
    numbers.length !== Object.keys(options).length ||
    new Set(numbers).size !== numbers.length
  ) {
    return {};
  }
  const byNumber = numbers.every((n) => options[n]);
  if (!byNumber && !numbers.every((_, i) => options[i + 1])) return {};
  return Object.fromEntries(
    numbers.map((n, i) => [i + 1, options[byNumber ? n : i + 1]]),
  );
}

/** Scale only the offline reference. Panel rows already include card bonuses. */
export function uafLocalMenu(event: GameEvent): UafStoryChoices {
  const choices = bindUafEventChoices(event, uafStoryChoices(event.eventId));
  const [status, recovery] = uafSupportEventBonus(event);
  if (!status && !recovery) return choices;
  return Object.fromEntries(
    Object.entries(choices).map(([index, rows]) => [
      index,
      rows.map((row) => applyUafEventBonus(row, status, recovery)),
    ]),
  );
}

const labels = ['速度', '耐力', '力量', '毅力', '智力', '技能点数'];
const unknownLabels: Record<string, string> = {
  skill: '技能未识别',
  condition: '状态未识别',
  bond_target: '羁绊对象未识别',
  deck_conditional: '仅编入时生效',
  race_result: '取决于比赛结果',
  prevented: '部分效果已被抵消',
  empty: '收益未收录',
  other: '另有效果未识别',
};
const skillName = (id: number) => names.skills[id] || `技能 ${id}`;
export { skillName as uafSkillName };
const characterName = (id: number) => names.characters[id] || `角色 ${id}`;
const effectName = (id: number) => names.effects[id] || `状态 ${id}`;

function gainText(branch: UafEventBranch, total: number) {
  const parts: string[] = [];
  const amount = (label: string, value?: number) => {
    if (value)
      parts.push(`${label}${value > 0 ? '提升' : '降低'}[${Math.abs(value)}]`);
  };
  if (branch.probability == null) parts.push('概率未知');
  else if (branch.samples) {
    parts.push(
      `实测 ${(100 * branch.probability).toFixed(1)}%（${total} 次中 ${branch.samples} 次）`,
    );
  } else if (branch.probability < 1) {
    parts.push(`参考 ${(100 * branch.probability).toFixed(1)}%`);
  }
  branch.stats?.forEach((value, i) => amount(labels[i], value));
  amount('体力', branch.vital);
  amount('体力上限', branch.max_vital);
  amount('干劲', branch.motivation);
  amount('粉丝数', branch.fans);
  amount('竞技等级', branch.sport_rank);
  amount('上次训练属性', branch.last_training);
  branch.random_stats?.forEach(([count, value]) =>
    amount(`随机 ${count} 项属性`, value),
  );
  if (branch.bond && branch.bond_chara_id) {
    parts.push(
      `支援角色[${characterName(branch.bond_chara_id)}]友情槽提升[${branch.bond}]`,
    );
  }
  if (branch.lowest_bond) {
    const [count, value, except] = branch.lowest_bond;
    const exclusion = except ? `（除${characterName(except)}）` : '';
    amount(`羁绊最低的 ${count} 人${exclusion}友情槽`, value);
  }
  branch.hints?.forEach(([id, level]) =>
    parts.push(`技能[${skillName(id)}]灵感等级提升[${level}]`),
  );
  branch.granted_skill_ids?.forEach((id) =>
    parts.push(`技能[${skillName(id)}]`),
  );
  branch.effects_add?.forEach((id) => parts.push(`获得[${effectName(id)}]`));
  branch.effects_remove?.forEach((id) => parts.push(`解除${effectName(id)}`));
  if (branch.random_cure?.length)
    parts.push(
      `随机解除一项（${branch.random_cure.map(effectName).join('、')}）`,
    );
  if (branch.cure_all) parts.push('解除全部负面状态');
  if (branch.outing) parts.push('解锁外出');
  if (branch.progress) parts.push('剧情进度提升');
  if (branch.breaks_chain) parts.push('中断连续事件');
  branch.future_hints?.forEach(([id]) =>
    parts.push(`后续可能获得${skillName(id)}`),
  );
  branch.early_gold?.forEach(([id, , level]) =>
    parts.push(`提前获得金技灵感，后续${skillName(id)}最高 Lv${level}`),
  );
  branch.unknown?.forEach((code) =>
    parts.push(unknownLabels[code] ?? '另有效果未识别'),
  );
  return parts.join(' / ') || '无额外变化';
}

export function uafStoryDetail(
  storyId: number,
  choices = uafStoryChoices(storyId),
): StoryDetail | null {
  if (!Object.keys(choices).length) return null;
  return {
    storyId,
    optionList: Object.entries(choices).map(([number, branches]) => {
      const total = branches.reduce(
        (count, branch) => count + (branch.samples ?? 0),
        0,
      );
      return {
        option: `选项${number}`,
        gainList: branches.map((branch) => gainText(branch, total)),
      };
    }),
  };
}
