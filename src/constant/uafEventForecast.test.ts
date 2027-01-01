import { uafDeckEvents, uafEventBonus } from './uafEventForecast';
import { applyUafEventBonus } from './uafEventData';

describe('UAF support event bonuses', () => {
  it('uses the equipped card level and caps it at its actual limit break', () => {
    expect(
      [0, 1, 2, 3, 4].map((tier) => {
        const bonuses = uafEventBonus(30188, tier, 118185);
        return applyUafEventBonus({ vital: 20 }, ...bonuses).vital;
      }),
    ).toEqual([28, 29, 30, 31, 32]);
    expect(uafEventBonus(30188, 4, 23885)).toEqual([20, 40]);
    expect(uafEventBonus(30188, 4, 0)).toEqual([0, 10]);
    expect(uafEventBonus(30188, 1, 0, 50)).toEqual([21, 45]);
  });
  it('applies individual event terms on other friends and team cards', () => {
    expect(uafEventBonus(30021, 4, 118185)).toEqual([35, 60]);
    expect(uafEventBonus(30137, 4, 118185)).toEqual([20, 30]);
    expect(uafEventBonus(10074, 4, 118185)).toEqual([25, 0]);
    expect(uafEventBonus(30161, 4, 118185)).toEqual([0, 0]);
  });
  it('keeps outings out of the random support draw', () => {
    [30021, 30137, 30188].forEach((card) => {
      expect(uafDeckEvents(card, 2, ...uafEventBonus(card, 4, 118185))).toEqual(
        [],
      );
    });
  });
});
