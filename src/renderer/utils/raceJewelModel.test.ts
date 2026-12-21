import {
  canRaceDropJewels,
  expectedJewelDrops,
  jewelProbabilityGivenWin,
} from './raceJewelModel';

test.each([
  [1.2, 0.05],
  [1.1, 0.05],
  [1.099, 0.04],
  [1.05, 0.04],
  [1, 0.04],
  [0.999, 0.01],
  [0.6, 0.01],
  [0, 0.01],
])(
  'raw win rate %f has conditional drop probability %f',
  (rate, probability) => {
    expect(jewelProbabilityGivenWin(rate)).toBe(probability);
    [100, 200, 300, 1000].forEach((grade) => {
      expect(canRaceDropJewels(grade)).toBe(true);
      expect(jewelProbabilityGivenWin(rate, grade)).toBe(probability);
      expect(expectedJewelDrops(rate, grade)).toBeCloseTo(
        Math.min(1, rate) * probability,
      );
    });
  },
);

test.each([400, 700, 800, 900])(
  'non-eligible grade %i (OP, Pre-OP, Maiden, Debut) never drops jewels',
  (grade) => {
    expect(canRaceDropJewels(grade)).toBe(false);
    [0.9, 1, 1.1, 1.2].forEach((rate) => {
      expect(jewelProbabilityGivenWin(rate, grade)).toBe(0);
      expect(expectedJewelDrops(rate, grade)).toBe(0);
    });
  },
);
