#pragma once
#include "Evaluator.h"
#include "../Game/EventChain.h"
#include "../Search/SearchParam.h"

namespace uaf_event {
// A choice changes the board before the next policy decision. Keep outcomes
// in menu order so the caller can aggregate probabilities and random variants.
struct Values {
  std::vector<float> scores;
  int batchSize = 0;
};

inline Values evaluate(const json& request, const Game& base, Model& model,
                       const SearchParam& param) {
  const auto& outcomes = request.at("outcomes");
  if (!outcomes.is_array() || outcomes.empty() || outcomes.size() > 48)
    throw std::invalid_argument("Expected 1..48 UAF event outcomes");
  const auto seed = request.at("seed").get<uint64_t>();
  const bool consumed = request.value("consumed", false);
  const int slot = request.at("slot").get<int>();
  const int remaining = request.value("remaining", 0);
  if (slot < -1 || slot >= 6 || remaining < 0 || remaining > 5)
    throw std::invalid_argument("Invalid UAF event chain");

  Values result;
  result.scores.resize(outcomes.size());
  std::vector<size_t> indices;
  std::vector<Game> pending;
  pending.reserve(outcomes.size());
  const bool advance = consumed || base.isRacingTurn[base.turn];
  // The packet overrides visible training gains. Use simulator deltas so
  // a neutral outcome preserves the observed board exactly.
  Game reference = base;
  if (!advance) {
    reference.cardEffectCalculated = false;
    reference.calculateTrainingValue();
  }
  for (size_t i = 0; i < outcomes.size(); ++i) {
    Game game = base;
    const EventEffect effect(outcomes[i]);
    effect.apply(game, slot);
    if (remaining && slot >= 0 && slot != game.lianghua_personId && !effect.stops)
      game.events.chainRemaining[slot] = remaining;

    // The event can interrupt the start of a mandatory race, or follow
    // an already completed command. Never replay that previous command.
    if (advance) {
      std::mt19937_64 rng(seed);
      game.frame = {};
      game.blockedActions.reset();
      std::fill_n(game.enabledTrainings, 5, true);
      if (consumed) ++game.turn;
      if (!game.isEnd() && game.isRacingTurn[game.turn]) {
        const int start = game.turn;
        game.isRacing = true;
        game.checkEventAfterTrain(rng);
        for (int t = start; t < game.turn; ++t) {
          game.raceStreak = std::min(5, game.raceStreak + 1);
        }
      }
      if (!game.isEnd()) {
        game.randomDistributeCards(rng);
        game.canRace = game.raceGrades[game.turn] > 0;
      }
    } else {
      // Recompute training and failures after changes in mood, energy or
      // friendship. The live packet describes the board BEFORE the event.
      if (game.vital != base.vital || game.failureRateBias != base.failureRateBias)
        std::fill_n(game.frame.failureRates, 5, -1);
      for (int j = 0; j < 6; ++j)
        if ((base.persons[j].friendship >= 80) != (game.persons[j].friendship >= 80)) {
          game.frame.hasSportGains = false;
          std::fill_n(game.frame.levelGains, 5, 0);
        }
      game.cardEffectCalculated = false;
      game.calculateTrainingValue();
      for (int t = 0; t < 5; ++t) {
        for (int k = 0; k < 6; ++k) {
          const int delta = game.trainValue[t][k] - reference.trainValue[t][k];
          game.trainValue[t][k] = std::clamp(base.trainValue[t][k] + delta, 0, 400);
        }
        const int delta = game.trainVitalChange[t] - reference.trainVitalChange[t];
        game.trainVitalChange[t] = delta == 0 && game.vital == base.vital && game.maxVital == base.maxVital
          ? base.trainVitalChange[t]
          : std::clamp(base.trainVitalChange[t] + delta, -game.vital, game.maxVital - game.vital);
      }
    }
    if (game.isEnd()) {
      result.scores[i] = float(game.finalScore());
    } else {
      indices.push_back(i);
      pending.push_back(std::move(game));
    }
  }
  if (pending.empty()) return result;
  result.batchSize = int(pending.size());
  Evaluator evaluator(&model, result.batchSize);
  evaluator.gameInput.swap(pending);
  evaluator.evaluateSelf(0, param);
  for (size_t j = 0; j < indices.size(); ++j)
    result.scores[indices[j]] = evaluator.valueResults[j].scoreMean;
  return result;
}
} // namespace uaf_event
