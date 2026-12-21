/** Provisional conditional rates from offline training observations.
 * Use the uncapped win rate after streak penalties and the career goal bonus.
 * Only GI/GII/GIII, SP (EX) and Goddess Cup scenario races can drop jewels;
 * OP, Pre-OP, Maiden and Debut races never drop jewels.
 * The output is expected drop events, not a diamond quantity.
 */
export const JEWEL_MODEL_VERSION = 'raw-win-rate-grade-v5';
export const JEWEL_ELIGIBLE_GRADES = [100, 200, 300, 1000] as const;
// Year-end scenario events occur outside the regular race streak.
export const SCENARIO_RACE_DROP_RATE = 0.05;
// master.mdb single_mode_reward_set awards 5 jewels (item 43) per drop.
export const JEWELS_PER_RACE_DROP = 5;

export function canRaceDropJewels(grade: number): boolean {
  return (JEWEL_ELIGIBLE_GRADES as readonly number[]).includes(grade);
}

export function jewelProbabilityGivenWin(
  rawWinRate: number,
  grade = 100,
): number {
  if (!canRaceDropJewels(grade)) return 0;
  if (rawWinRate >= 1.1) return 0.05;
  return rawWinRate >= 1 ? 0.04 : 0.01;
}

export function expectedJewelDrops(rawWinRate: number, grade = 100) {
  return Math.min(1, rawWinRate) * jewelProbabilityGivenWin(rawWinRate, grade);
}
