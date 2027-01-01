import type { CommandParam } from '../types/gameTypes';

// single_mode_sport_sport_type, text_data 55. The last digit is the
// attribute in display order, unlike the regular training command IDs.
export const UAF_SPORT_NAMES: Record<number, string> = {
  2101: '机枪接球',
  2102: '魔鬼水球',
  2103: '泰山扣篮',
  2104: '无限颠球',
  2105: '狙击掷球',
  2201: '神速空手道',
  2202: '猛推巨石',
  2203: '推掌击桩',
  2204: '巨力投掷',
  2205: '音速击剑',
  2301: '究极跳远',
  2302: '悬垂攀岩',
  2303: '动感链球',
  2304: '潜艇闭气',
  2305: '特技弓箭',
};
export const UAF_COMMAND_IDS = Object.keys(UAF_SPORT_NAMES).map(Number);
export const uafColor = (id: number) =>
  UAF_SPORT_NAMES[id] ? Math.floor(id / 100) - 20 : 0;
export const uafTarget = (id: number) => (UAF_SPORT_NAMES[id] ? id % 10 : 0);

// single_mode_sport_competition uses one-based (packet) turns.
export const UAF_MEETS = [
  { name: '摸底测试', turn: 24, rank: 10 },
  { name: '选拔赛第 1 轮', turn: 36, rank: 20 },
  { name: '选拔赛第 2 轮', turn: 48, rank: 30 },
  { name: '选拔赛第 3 轮', turn: 60, rank: 40 },
  { name: '最终决赛', turn: 72, rank: 50 },
];

type RankGain = { commandId: number; gain: number };

export interface UafData {
  ranks: Record<number, number>;
  buffs: number[];
  consultations: number;
  rankGainIncreased: boolean;
  competitions: {
    type: number;
    state: number;
    wins: number[];
    prizes: number[];
  }[];
  commandInfo: {
    commandId: number;
    params: CommandParam[];
    gains: RankGain[];
  }[];
  trainingGains: RankGain[];
  trainingBonus: number;
}

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((item) => item && typeof item === 'object')
    : [];
const ids = (value: unknown): number[] =>
  Array.isArray(value) ? value.map(Number).filter(Number.isInteger) : [];
const gains = (value: unknown): RankGain[] =>
  rows(value).map((row) => ({
    commandId: Number(row.command_id),
    gain: Number(row.gain_rank) || 0,
  }));

export function extractUafData(input: unknown): UafData | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const data = input as Row;
  if (!Object.keys(data).length) return undefined;
  const ranks: Record<number, number> = {};
  rows(data.training_array).forEach((row) => {
    const id = Number(row.command_id);
    if (uafColor(id) && Number.isFinite(Number(row.sport_rank))) {
      ranks[id] = Number(row.sport_rank);
    }
  });
  const buffs = [0, 0, 0];
  rows(data.effected_stance_array).forEach((row) => {
    const color = Math.floor(Number(row.stance_id) / 100);
    if (color >= 1 && color <= 3) {
      buffs[color - 1] += Math.max(0, Number(row.remain_count) || 0);
    }
  });
  const competitions = rows(data.competition_result_array).map((row) => ({
    type: Number(row.compe_type),
    state: Number(row.result_state),
    wins: ids(row.win_command_id_array),
    prizes: ids(row.prize_command_id_array),
  }));
  const commandInfo = rows(data.command_info_array).map((row) => ({
    commandId: Number(row.command_id),
    params: rows(row.params_inc_dec_info_array).map((param) => ({
      targetType: Number(param.target_type),
      value: Number(param.value) || 0,
    })),
    gains: gains(row.gain_sport_rank_array),
  }));
  // Older clients only send per-action gains, including linked sports.
  const bySport = new Map<number, RankGain>();
  commandInfo.forEach((cmd) =>
    cmd.gains.forEach((gain) => {
      if (!bySport.has(gain.commandId) || gain.commandId === cmd.commandId) {
        bySport.set(gain.commandId, gain);
      }
    }),
  );
  const globalGains = gains(data.training_gain_rank_array);
  const trainingGains = globalGains.length
    ? globalGains
    : [...bySport.values()];
  const activeGains = trainingGains.filter((item) => uafColor(item.commandId));
  // After a non-training turn the base gain increases from 3 to 6.
  // A single shining training is insufficient evidence of this bonus.
  const rankGainIncreased =
    new Set(activeGains.map((item) => uafTarget(item.commandId))).size === 5 &&
    activeGains.every((item) => item.gain >= 6);
  // single_mode_sport_compe_effect, one active tier per color.
  const tiers = [0, 1, 3, 7, 12, 17];
  const effects = ids(data.compe_effect_id_array);
  const trainingBonus = [1, 2, 3].reduce((sum, color) => {
    const wins = competitions.reduce(
      (n, meet) => n + meet.wins.filter((id) => uafColor(id) === color).length,
      0,
    );
    const tier = effects.length
      ? Math.max(
          0,
          ...effects
            .filter((id) => Math.floor(id / 1000) === color)
            .map((id) => Math.floor((id % 100) / 10)),
        )
      : [1, 5, 10, 15, 20].filter((threshold) => wins >= threshold).length;
    return sum + (tiers[tier] ?? 0);
  }, 0);
  return {
    ranks,
    buffs,
    consultations: ids(data.item_id_array).filter((id) => id === 6).length,
    rankGainIncreased,
    competitions,
    commandInfo,
    trainingGains,
    trainingBonus,
  };
}
