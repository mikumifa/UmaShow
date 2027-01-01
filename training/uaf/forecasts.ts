// Generate the simulator's support forecasts from the same code as the client.
import {
  isUafOutingCard,
  uafCardStories,
} from '../../src/constant/uafEventData';
import {
  uafDeckEvents,
  uafEventBonus,
} from '../../src/constant/uafEventForecast';
import decks from './decks.json';

const cards = new Set(
  decks.flatMap((deck) => [...deck.cards, ...Object.values(deck.swaps).flat()]),
);
const result: Record<number, unknown> = {};
for (const card of cards) {
  if (!card) continue;
  for (let lb = 0; lb <= 4; lb += 1) {
    const [status, recovery] = uafEventBonus(card, lb, 0, 50);
    result[card * 10 + lb] = {
      status,
      recovery,
      remaining: isUafOutingCard(card)
        ? 0
        : Math.min(3, uafCardStories(card).length),
      uaf_deckEvents: Array.from({ length: 6 }, (_, slot) =>
        uafDeckEvents(card, slot, status, recovery),
      ),
    };
  }
}
process.stdout.write(JSON.stringify(result));
