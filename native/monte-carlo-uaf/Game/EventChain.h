#pragma once
#include "Game.h"
#include <cmath>
#include <stdexcept>

// Branches come from a local reward snapshot or the in-game choice preview.
// A projected follow-up replaces the corresponding generic support event. It
// is never paid up front or in addition to the random support reward.
struct EventEffect {
  int gains[6]{}, bonds[9]{};
  int vital, cap, mood, rank, hint, skill, outing, progress, fans;
  bool stops;
  double probability;
  std::vector<int> add, remove;

  // Offline starts have no packet. Use the compiled snapshot of the same
  // forecasts, with the bond paid to the actual slot, even in copied games.
  struct Forecast {
    int card, left, stats[6], vital, cap, mood, bond, effect;
    double probability;
  };

  EventEffect(const Forecast& row, int slot)
    : vital(row.vital), cap(row.cap), mood(row.mood), rank(0), hint(0), skill(0),
      outing(0), progress(0), fans(0), stops(false), probability(row.probability) {
    std::copy_n(row.stats, 6, gains);
    bonds[slot] = row.bond;
    if (row.effect) add.push_back(row.effect);
  }

  explicit EventEffect(const json& input) {
    auto number = [](const json& value, int low, int high) {
      if (!value.is_number_integer() || value < low || value > high)
        throw std::invalid_argument("Invalid UAF event value");
      return value.get<int>();
    };
    for (int i = 0; i < 6; ++i)
      gains[i] = number(input.at("stats").at(i), -500, 500);
    for (int i = 0; i < 9; ++i)
      bonds[i] = number(input.at("bonds").at(i), -100, 100);
    vital = number(input.at("vital"), -200, 200);
    cap = number(input.at("cap"), -100, 100);
    mood = number(input.at("mood"), -5, 5);
    rank = number(input.at("rank"), 0, 100);
    hint = number(input.at("hint"), 0, 5000);
    skill = number(input.at("skill"), -5000, 5000);
    fans = number(input.at("fans"), 0, 10000000);
    outing = input.value("outing", false);
    progress = input.value("progress", false);
    stops = input.value("stop", false);
    probability = input.value("probability", 1.);
    if (!std::isfinite(probability) || probability < 0. || probability > 1.)
      throw std::invalid_argument("Invalid UAF event probability");
    for (const auto& id : input.at("add")) add.push_back(number(id, 1, 10000));
    for (const auto& id : input.at("remove")) remove.push_back(number(id, 1, 10000));
  }

  void apply(Game& game, int slot) const {
    for (int i = 0; i < 5; ++i) {
      int delta = Game::calculateRealStatusGain(game.fiveStatus[i], gains[i]);
      if (gains[i] < 0 && game.fiveStatus[i] > 1200)
        delta -= std::min(-gains[i], (game.fiveStatus[i] - 1200) / 2);
      game.addStatus(i, delta);
    }
    game.skillPt = std::clamp(game.skillPt + gains[5], 0, 9999);
    game.hintPt += hint;
    game.skillScore += skill;
    game.maxVital = std::clamp(game.maxVital + cap, 1, 120);
    game.addVital(vital);
    game.addMotivation(mood);
    for (int i = 0; i < 9; ++i) {
      if (bonds[i] > 0) game.addJiBan(i, bonds[i]);
      if (bonds[i] < 0)
        game.persons[i].friendship = std::max(0, game.persons[i].friendship + bonds[i]);
    }
    if (stops && slot >= 0 && slot < 6)
      game.events.chainRemaining[slot] = 0;
    if (game.lianghua_type && slot == game.lianghua_personId) {
      auto& stage = game.persons[game.lianghua_personId].friendOrGroupCardStage;
      if (outing) stage = 2;
      else if (stops && stage == 1) game.events.friendDeclined = true;
      if (progress) game.lianghua_outgoingUsed = std::min(5, game.lianghua_outgoingUsed + 1);
    }
    if (rank) {
      for (auto& color : game.uaf_trainingLevel)
        for (auto& level : color) level = std::min(100, level + rank);
      game.uaf_checkNewBuffAfterLevelGain();
    }
    auto set = [&](int id, bool active) {
      if (id == 8) game.isAiJiao = active;
      if (id == 9) game.isCharmingToStaff = active;
      if (id == 25) game.isPositiveThinking = active;
      if (id == 6 || id == 10) game.failureRateBias = active ? (id == 6 ? 2 : -2) : 0;
      if (id == 7) game.setPtScoring(game.basePtScoreRate, active);
    };
    for (int id : remove) set(id, false);
    for (int id : add) set(id, true);
    game.checkLianghuaGuyou();
  }
};

struct EventChain {
  int slot;
  std::vector<std::vector<EventEffect>> stages;
  explicit EventChain(const json& request) : slot(request.at("slot").get<int>()) {
    const auto& chain = request.at("future");
    if (!chain.is_array() || chain.size() > 5 || slot < -1 || slot >= 6)
      throw std::invalid_argument("Invalid UAF event chain");
    for (const auto& stage : chain) {
      if (!stage.is_array() || stage.empty() || stage.size() > 32)
        throw std::invalid_argument("Invalid UAF event stage");
      double total = 0.;
      stages.emplace_back();
      for (const auto& row : stage) total += stages.back().emplace_back(row).probability;
      if (std::abs(total - 1.) > 1e-6)
        throw std::invalid_argument("Incomplete UAF event probabilities");
    }
  }

  void advance(Game& game, std::mt19937_64& rng) const {
    if (game.chainStep >= int(stages.size())) return;
    applyStage(game, game.chainStep++, rng);
  }

  void applyStage(Game& game, int index, const std::mt19937_64& rng) const {
    const auto& stage = stages.at(index);
    // Keep all other draws paired when the same event slot is blocked.
    auto copy = rng;
    double draw = std::generate_canonical<double, 53>(copy);
    for (const auto& branch : stage) {
      if ((draw -= branch.probability) < 0. || &branch == &stage.back()) {
        branch.apply(game, slot);
        if (branch.stops && game.eventChain == this) game.chainStep = int(stages.size());
        break;
      }
    }
  }
};

// Indexed by slot and remaining stage count. Only effects are shared between
// paths. The remaining count belongs to the individual simulated Game.
struct DeckEvents {
  std::vector<EventChain> cards;
  explicit DeckEvents(const json& state) {
    if (!state.contains("uaf_deckEvents")) return;
    const auto& rows = state.at("uaf_deckEvents");
    if (!rows.is_array() || rows.size() != 6)
      throw std::invalid_argument("Expected six UAF support event lists");
    for (int i = 0; i < 6; ++i)
      cards.emplace_back(json{{"slot", i}, {"future", rows.at(i)}});
  }
  bool apply(Game& game, int slot, int left, const std::mt19937_64& rng) const {
    if (cards.empty()) return false;
    const auto& chain = cards.at(slot);
    int index = int(chain.stages.size()) - 1 - left;
    if (index < 0) return false;
    chain.applyStage(game, index, rng);
    return true;
  }
};
