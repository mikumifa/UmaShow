import { buildPlanningCalendar } from 'renderer/utils/racePlannerCatalog';
import type { SupportCardMetaFile } from 'types/supportCard';
import { getSupportCardLevel } from 'utils/supportCardSpecialty';
import { UAF_SCENARIO_ID } from './shared';
import type { CareerSetting, Dashboard, Preset, SupportInfo } from './types';

// single_mode_restrict_support, scenario_id = 7. Applies to borrowed cards too.
export const UAF_RESTRICTED_SUPPORT = 30081;

export type BorrowableSupport = SupportInfo & { borrowedLevel?: number };

function borrowedLevel(
  card: SupportInfo,
  supportCardLevels: SupportCardMetaFile['supportCardLevels'],
) {
  const rarity = ['?', 'R', 'SR', 'SSR'].indexOf(card.rarity);
  if (rarity > 0 && Object.keys(supportCardLevels[rarity] || {}).length) {
    return getSupportCardLevel({
      exp: card.exp,
      rarity,
      limitBreakCount: card.limit_break_count,
      supportCardLevels,
    });
  }
  // Older local databases may only include the fully uncapped threshold.
  return card.limit_break_count >= 4 && card.max_exp > 0 && card.exp >= card.max_exp
    ? card.max_level
    : 0;
}

export function friendSupportChoices(
  supports: SupportInfo[],
  friends: Dashboard['friends'],
  onlineUaf: boolean,
  levels: SupportCardMetaFile['supportCardLevels'] = {},
): BorrowableSupport[] {
  const metadata = new Map(supports.map((support) => [support.id, support]));
  const best = new Map<number, SupportInfo>();
  friends.forEach((friend) => {
    const support = metadata.get(friend.support_card_id);
    if (!support || !(friend.viewer_id > 0)) return;
    if (onlineUaf) {
      if (support.id === UAF_RESTRICTED_SUPPORT) return;
    } else {
      const followed = friend.friend_state === undefined || [1, 3].includes(friend.friend_state);
      const maxed = friend.limit_break_count >= 4 && (!support.max_exp || friend.exp >= support.max_exp);
      if (!followed || !maxed) return;
    }
    const current = best.get(support.id);
    if (
      !current ||
      friend.limit_break_count > current.limit_break_count ||
      (friend.limit_break_count === current.limit_break_count && friend.exp > current.exp)
    ) {
      best.set(support.id, {
        ...support,
        exp: friend.exp,
        limit_break_count: friend.limit_break_count,
      });
    }
  });
  const cards = [...best.values()];
  if (!onlineUaf) return cards.sort((a, b) => a.id - b.id);
  return cards
    .sort((a, b) => b.limit_break_count - a.limit_break_count || b.exp - a.exp || a.id - b.id)
    .map((card) => ({ ...card, borrowedLevel: borrowedLevel(card, levels) }));
}

export function uafDeckError(cards: number[], friendCardId?: number): string {
  if (!Array.isArray(cards) || cards.length !== 5) return '请选择包含 5 张支援卡的卡组';
  const all = friendCardId === undefined ? cards : [...cards, friendCardId];
  if (all.includes(UAF_RESTRICTED_SUPPORT)) {
    return `UAF 不可使用支援卡 ${UAF_RESTRICTED_SUPPORT}，请更换卡组或借用卡`;
  }
  if (all.some((id) => !Number.isSafeInteger(id) || id <= 0)) return '支援卡信息不完整';
  if (new Set(all).size !== all.length) return '支援卡不能重复';
  return '';
}

export function uafRaceCalendar(cardId: number) {
  const calendar = buildPlanningCalendar(Math.floor(cardId / 100), UAF_SCENARIO_ID);
  const allowed = new Set(
    calendar.races
      .filter(({ turn }) => !calendar.fixedRaces[turn] && !calendar.blockedTurns.includes(turn))
      .map(({ id }) => id),
  );
  return {
    allowed,
    lockedRaces: calendar.fixedRaces,
    races: calendar.races,
    error: calendar.errors[0],
  };
}

export function uafRaceError(cardId: number, ids: number[]): string {
  if (!ids.length) return '';
  if (!cardId) return '请先选择育成马娘，再安排预设比赛';
  const calendar = uafRaceCalendar(cardId);
  if (calendar.error) return calendar.error;
  if (ids.some((id) => !calendar.allowed.has(id))) {
    return '预设比赛不适用于当前马娘或与生涯目标冲突，请检查赛程设置';
  }
  const selected = new Set(ids);
  const turns = new Set(
    calendar.races.filter(({ id }) => selected.has(id)).map(({ turn }) => turn),
  );
  return turns.size === ids.length
    ? ''
    : '同一天只能安排一场比赛，请检查赛程设置';
}

export function uafSettingError(
  setting: Pick<CareerSetting, 'support_card_ids' | 'friend_card_id' | 'card_id'>,
  preset: Preset,
): string {
  if (!setting.friend_card_id) return '请选择好友支援卡';
  const error = uafDeckError(setting.support_card_ids, setting.friend_card_id);
  if (error) return error;
  return uafRaceError(setting.card_id, preset.extra_race_list ?? []);
}
