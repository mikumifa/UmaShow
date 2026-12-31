#pragma once
#include <algorithm>
#include <limits>
#include <stdexcept>
#include "Game/Game.h"

namespace uaf_training {

inline int readInteger(const json& value, const char* name, int max = std::numeric_limits<int>::max())
{
  if (!value.is_number_integer() || value < 0 || value > max)
    throw std::invalid_argument(std::string("Invalid ") + name + " in UAF deck");
  return value.get<int>();
}

template<size_t N>
void readArray(const json& deck, const char* name, int (&values)[N], int max)
{
  const auto& array = deck.at(name);
  if (!array.is_array() || array.size() != N)
    throw std::invalid_argument(std::string(name) + " must have length " + std::to_string(N));
  for (size_t i = 0; i < N; ++i)
    values[i] = readInteger(array.at(i), name, max);
}

struct Deck
{
  int uma, cards[6], blue[5], extra[6], grades[TOTAL_TURN];

  explicit Deck(const json& deck) : uma(readInteger(deck.at("uma"), "uma"))
  {
    if (!GameDatabase::AllUmas.count(uma))
      throw std::invalid_argument("Unknown uma " + std::to_string(uma));
    readArray(deck, "cards", cards, std::numeric_limits<int>::max());
    readArray(deck, "blue", blue, 18);
    readArray(deck, "extra", extra, 1000);
    readArray(deck, "grades", grades, 4);
    for (int id : cards)
    {
      const auto it = GameDatabase::AllCards.find(id);
      if (it == GameDatabase::AllCards.end() || !it->second.filled)
        throw std::invalid_argument("Unknown card " + std::to_string(id));
      const auto& card = it->second;
      if (card.cardType < 0 || card.cardType > 5 ||
          (card.cardType == 5 && id / 10 != 30188 && id / 10 != 10104) ||
          (card.uniqueEffectType && card.uniqueEffectParam.size() < 6))
        throw std::invalid_argument("Unsupported UAF card " + std::to_string(id));
    }
  }

  void start(Game& game, std::mt19937_64& rng) {
    game.newGame(rng, false, uma, 5, cards, blue, extra);
    std::copy_n(grades, TOTAL_TURN, game.raceGrades);
  }
};

} // namespace uaf_training
