#pragma once
#include "../Game/Game.h"
#include <cmath>
#include <stdexcept>

namespace uaf_tree {
// The network and the terminal evaluator already price skill points and
// stats. Value only the extra utility of gains after the observed board.
struct Objective {
  double pt = GameConstants::ScorePtRate, power = 1., guts = 1.;

  static Objective read(const json& request) {
    if (!request.contains("objective")) return {};
    const auto& data = request.at("objective");
    if (!data.is_object() || data.size() != 3)
      throw std::invalid_argument("Invalid UAF objective");
    auto weight = [&](const char* name, double low, double high) {
      if (!data.contains(name) || !data.at(name).is_number())
        throw std::invalid_argument("Missing UAF objective weight");
      const double n = data.at(name).get<double>();
      if (!std::isfinite(n) || n < low || n > high)
        throw std::invalid_argument("Invalid UAF objective weight");
      return n;
    };
    return {weight("pt", 1., 4.), weight("power", .5, 1.5), weight("guts", .5, 1.5)};
  }

  double adjustment(const Game& root, const Game& board) const {
    if (pt == GameConstants::ScorePtRate && power == 1. && guts == 1.) return 0.;
    // Preserve the existing discount multiplier for 切者. Hints and
    // inherited skill values stay in the base score at their original rate.
    return (pt / GameConstants::ScorePtRate - 1.) * root.ptScoreRate * (board.skillPt - root.skillPt)
         + (power - 1.) * (board.statusScore(2) - root.statusScore(2))
         + (guts - 1.) * (board.statusScore(3) - root.statusScore(3));
  }
};
}
