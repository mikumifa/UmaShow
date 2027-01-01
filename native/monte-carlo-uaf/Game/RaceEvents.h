#pragma once
#include "Game.h"

// Optional races have one pre-race and one post-race draw. Rates are per
// thousand, with each row sharing a roll across its mutually exclusive events.
namespace uaf_race_events {

enum class Before { None, Ready, Resolve };
enum class After { Normal, Interview, DeepInterview, Comeback };

constexpr Before before(int previousRank, int roll)
{
  if (previousRank < 0) return Before::None; // no reliable previous result
  const int ready = previousRank == 0 ? 373 : previousRank == 1 ? 343 :
                    previousRank <= 3 ? 375 : previousRank <= 5 ? 167 : 120;
  const int resolve = previousRank <= 3 ? 0 : previousRank <= 5 ? 92 : 97;
  if (roll < ready) return Before::Ready;
  return roll < ready + resolve ? Before::Resolve : Before::None;
}

constexpr After after(int rank, int lossesIncludingCurrent, int roll)
{
  if (rank == 1 && roll < 292) return After::Interview;
  if (rank <= 5) return After::Normal;
  const bool streak = lossesIncludingCurrent >= 3;
  if (roll < (streak ? 321 : 318)) return After::DeepInterview;
  return streak && roll < 321 + 106 ? After::Comeback : After::Normal;
}

inline int roll(std::mt19937_64& rng)
{
  return std::uniform_int_distribution<int>(0, 999)(rng);
}

inline void prepare(Game& game, std::mt19937_64& rng)
{
  switch (before(game.lastRaceRank, roll(rng))) {
    case Before::Ready: { // 抖擞精神
      const int stat = rng() % 5;
      game.addStatus(stat, Game::calculateRealStatusGain(game.fiveStatus[stat], 5));
      break;
    }
    case Before::Resolve: game.addMotivation(1); break;     // 这次一定要赢！
    case Before::None: break;
  }
}

inline void record(Game& game, int rank)
{
  game.lastRaceRank = rank;
  game.raceLosses = rank <= 5 ? 0 : std::min(3, game.raceLosses + 1);
}

// The first option replaces the ordinary race event. It includes the
// energy cost, but not a second copy of the race's grade-scaled stats or PT.
inline void settle(Game& game, int rank, int eventRoll, int interviewRoll)
{
  record(game, rank);
  const After result = after(rank, game.raceLosses, eventRoll);
  game.raceEventFans = 0;
  if (result == After::Interview || result == After::DeepInterview) {
    if (result == After::Interview || interviewRoll < 571) {
      game.addVital(-15);
      game.addMotivation(1);
      game.addJiBan(7, 15);
      game.raceEventFans = result == After::Interview ? 500 : 400;
    } else {
      game.addVital(-25);
      game.addMotivation(-1);
      game.addJiBan(7, -std::min<int>(10, game.persons[7].friendship));
    }
  } else {
    game.addVital(rank == 1 ? -15 : rank <= 5 ? -20 : -25);
    if (result == After::Comeback) game.addMotivation(1); // 下一次一定要赢！
  }
}

inline void settle(Game& game, std::mt19937_64& rng, int rank)
{
  const int eventRoll = roll(rng);
  const int interviewRoll = rank >= 6 ? roll(rng) : 0;
  settle(game, rank, eventRoll, interviewRoll);
}

// Match Game's projected winning stats and PT. The schedule provides
// expected fan income but no actual finish for an unrun race.
constexpr int projectedRank = 1;

} // namespace uaf_race_events
