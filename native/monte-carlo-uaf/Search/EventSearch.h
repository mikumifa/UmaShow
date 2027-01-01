#pragma once
#include "UafTree.h"
#include "../Game/EventChain.h"

namespace uaf_tree {
// Both the passive desktop monitor and headless client evaluate independent
// roots with common random streams. Only the host knows the race calendar.
template<class Fixed, class Prepare, class Step>
std::vector<float> evaluateEvents(const json& request, const Game& base, int initialFans,
    Options config, Fixed fixed, Prepare prepare, Step step, const Infer& infer) {
  const auto& outcomes = request.at("outcomes");
  if (!outcomes.is_array() || outcomes.empty() || outcomes.size() > 48)
    throw std::invalid_argument("Expected 1..48 UAF event outcomes");
  const auto seed = request.at("seed").get<uint64_t>();
  const bool consumed = request.value("consumed", false);
  const EventChain chain(request);
  // A chain can still fire well beyond the ordinary short search window.
  config.rollToEnd = config.rollToEnd || !chain.stages.empty() || request.value("invitation", false);
  std::vector<float> results(outcomes.size() * 3);
  std::vector<size_t> indices;
  std::vector<Game> boards(outcomes.size(), base);
  std::vector<uaf_tree::Root> roots;
  for (size_t i = 0; i < outcomes.size(); ++i) {
    auto& game = boards[i];
    const EventEffect effect(outcomes[i]);
    int fans = initialFans + effect.fans;
    effect.apply(game, chain.slot);
    if (!chain.stages.empty()) {
      game.eventChain = &chain;
      game.chainStep = effect.stops ? int(chain.stages.size()) : 0;
      if (chain.slot >= 0 && chain.slot != game.lianghua_personId && !effect.stops)
        game.events.chainRemaining[chain.slot] = int(chain.stages.size());
    }
    // The event can interrupt the start of a mandatory race, or follow
    // an already completed command. Never replay that previous command.
    if (consumed || game.isRacingTurn[game.turn]) {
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
          fans += std::max(0, fixed(t));
          game.raceStreak = std::min(5, game.raceStreak + 1);
        }
      }
      if (!game.isEnd()) game.randomDistributeCards(rng);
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
    }
    if (game.isEnd()) {
      results[3*i] = float(game.finalScore() + config.objective.adjustment(base, game));
      results[3*i+1] = results[3*i+2] = 0;
      continue;
    }
    prepare(game, fans);
    indices.push_back(i);
    roots.push_back({&game, seed, fans, [&](Game& board, int& total, Action action, std::mt19937_64& rng) {
      step(board, total, action, rng);
    }});
  }
  if (roots.empty()) return results;
  const auto estimates = uaf_tree::run(roots, config, infer);
  for (size_t j = 0; j < estimates.size(); ++j) {
    const auto i = indices[j];
    const auto& search = estimates[j];
    results[3*i] = float(search.actions.at(search.best).mean + config.objective.adjustment(base, boards[i]));
    results[3*i+1] = float(search.simulations);
    results[3*i+2] = float(search.maxDepth);
  }
  return results;
}
}
