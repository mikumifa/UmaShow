#pragma once
#include <array>
#include <functional>
#include <vector>
#include "../Game/Game.h"
#include "../NeuralNet/NNInput.h"
#include "Objective.h"

namespace uaf_tree {
struct Options {
  int budget = 192;
  int candidates = 8;
  int depth = 8;
  int finish = 4;
  int width = NNINPUT_CHANNELS_V2;
  double cpuct = 1.;
  Objective objective;
  bool rollToEnd = false;
  // Offline expert search only. Excluded actions have a sentinel logit.
  bool proposalsOnly = false;
};

constexpr float excludedProposal = -1e9f;

struct Root {
  const Game* game;
  uint64_t seed;
  // Offline careers also track race entry requirements outside Game.
  int fans = 0;
  std::function<void(Game&, int&, Action, std::mt19937_64&)> step;
  // Held fixed across all actions and future states for this lineup.
  double scoreFloor = 0;
};

struct Estimate {
  int visits = 0;
  double mean = 0, stdev = 0, prior = 0;
  bool finalist = false;
};

struct Result {
  int best = -1, simulations = 0, nodes = 0, maxDepth = 0, terminal = 0;
  std::array<Estimate, NNOUTPUT_CHANNELS_POLICY_V1> actions{};
};

// Row-major float tensors, [batch, width] -> [batch, 56]. The desktop
// adapter calls ORT. The training host batches independent roots on CUDA.
using Infer = std::function<void(float*, float*, int)>;
std::vector<Result> run(const std::vector<Root>& roots, const Options& options, const Infer& infer);
}
