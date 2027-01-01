import {
  canSelectCareerSetting,
  careerSettingMatchesCurrent,
  hasRestrictedCareer,
  isOnlineUaf,
} from './shared';
import { friendSupportChoices, uafDeckError, uafRaceCalendar, uafSettingError } from './uafCareer';
import type { CareerSetting, Dashboard, ScheduleIntent, SessionAccount, SupportInfo } from './types';

const setting = {
  mode: 'online',
  card_id: 100101,
  scenario_id: 7,
  support_card_ids: [1, 2, 3, 4, 5],
  friend_card_id: 6,
} as CareerSetting;
const preset = { name: '中距离', scenario_id: 7 };

test('only grants online UAF with a matching preset and permission', () => {
  expect(canSelectCareerSetting(setting, preset, false)).toBe(false);
  expect(canSelectCareerSetting(setting, undefined, true)).toBe(false);
  expect(canSelectCareerSetting(setting, { ...preset, scenario_id: 1 }, true)).toBe(false);
  expect(canSelectCareerSetting({ ...setting, scenario_id: 5 }, preset, true)).toBe(false);
  expect(canSelectCareerSetting(setting, preset, true)).toBe(true);
  expect(isOnlineUaf({ mode: 'online' }, preset)).toBe(true);
  const offline = { ...setting, mode: 'offline' as const, offline_scenario_id: 7 };
  expect(isOnlineUaf(offline, preset)).toBe(false);
  expect(canSelectCareerSetting(offline, undefined, false)).toBe(true);
});

test('only resumes the same character and scenario', () => {
  const career = { card_id: 100101, scenario_id: 7 } as NonNullable<SessionAccount['career']>;
  expect(careerSettingMatchesCurrent(setting, career)).toBe(true);
  expect(careerSettingMatchesCurrent({ ...setting, mode: 'offline' }, career)).toBe(false);
  expect(careerSettingMatchesCurrent(setting, { ...career, scenario_id: 5 })).toBe(false);
  expect(careerSettingMatchesCurrent(setting, { ...career, card_id: 100201 })).toBe(false);
});

test('revocation restricts the whole queue only if it contains online UAF', () => {
  const schedule: ScheduleIntent = {
    cadence: 'once',
    start_time: '05:00',
    end_time: '05:00',
    items: [{
      id: 'first',
      career_setting_id: 'saved',
      career_setting_name: '养成',
      career_mode: 'offline',
      goal: 'single',
      target: 1,
      max_steps: 2500,
      burn_clocks: false,
      request: { scenario_id: 7 },
      preset: {},
    }],
  };
  expect(hasRestrictedCareer(schedule, false)).toBe(false);
  schedule.items.push({ ...schedule.items[0], career_mode: 'online' });
  expect(hasRestrictedCareer(schedule, false)).toBe(true);
  expect(hasRestrictedCareer(schedule, true)).toBe(false);
});

test('checks own and borrowed cards before submitting a UAF career', () => {
  expect(uafDeckError([1, 2, 3, 4])).toContain('5 张');
  expect(uafDeckError([1, 2, 3, 4, 0])).toContain('不完整');
  expect(uafDeckError([1, 2, 3, 4, 30081])).toContain('30081');
  expect(uafDeckError(setting.support_card_ids, 30081)).toContain('30081');
  expect(uafDeckError(setting.support_card_ids, 3)).toContain('重复');
  expect(uafSettingError({ ...setting, friend_card_id: 0 }, preset)).toContain('好友');
  expect(uafSettingError(setting, preset)).toBe('');
});

test('only online UAF ranks all lenders by limit breaks then experience', () => {
  const supports: SupportInfo[] = [10, 11, 12, 13, 14, 30081].map((id) => ({
    id, chara_id: id, name: String(id), rarity: 'SSR', type: 'Speed',
    max_level: 50, max_exp: 1000, owned: true, limit_break_count: 4, exp: 1000,
  }));
  const friends: Dashboard['friends'] = [
    [10, 1, 1, 700], [10, 3, 2, 100], [10, 0, 2, 250],
    [11, 0, 4, 1000], [12, 1, 4, 999], [13, 3, 4, 1000],
    [14, 2, 2, 260], [30081, 1, 4, 1000],
  ].map(([id, state, breaks, exp], index) => ({
    support_card_id: id, viewer_id: index + 1, name: '', support_name: '',
    chara_id: id, rarity: 'SSR', type: 'Speed', friend_state: state,
    limit_break_count: breaks, exp,
  }));
  const levels = { 3: { 1: 0, 20: 250, 21: 260, 40: 700, 49: 999, 50: 1000 } };
  const uaf = friendSupportChoices(supports, friends, true, levels);
  expect(uaf.map(({ id }) => id)).toEqual([11, 13, 12, 14, 10]);
  expect(uaf.at(-1)).toMatchObject({ borrowedLevel: 20, exp: 250, limit_break_count: 2 });
  expect(uaf[2].borrowedLevel).toBe(49);
  expect(supports[0].exp).toBe(1000);
  const offline = friendSupportChoices(supports, friends, false, levels);
  expect(offline.map(({ id }) => id)).toEqual([13, 30081]);
  expect(offline[0].borrowedLevel).toBeUndefined();
  expect(friendSupportChoices(supports, friends, true).at(-1)?.borrowedLevel).toBe(0);
});

test('locks character goals and excludes scenario-only races from UAF presets', () => {
  const calendar = uafRaceCalendar(setting.card_id);
  const goal = Object.values(calendar.lockedRaces).flat()[0];
  expect(goal).toBeGreaterThan(0);
  expect(calendar.allowed.has(goal)).toBe(false);
  const errorForRace = (id: number) =>
    uafSettingError(setting, { ...preset, extra_race_list: [id] });
  expect(errorForRace(goal)).toContain('目标冲突');
  expect(errorForRace(2801)).toContain('不适用');
  expect(errorForRace([...calendar.allowed][0])).toBe('');
});
