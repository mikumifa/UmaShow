#include "UafTree.h"
#include "SearchParam.h"
#include <cmath>
#include <deque>
#include <memory>
#include <stdexcept>

namespace uaf_tree {
namespace {
constexpr int actions = NNOUTPUT_CHANNELS_POLICY_V1;
constexpr int outputs = NNOUTPUT_CHANNELS_V1;

struct Node;
struct Edge {
  int id;
  double prior;
  int visits = 0;
  double sum = 0, second = 0;
  std::vector<Node*> outcomes;
  double mean() const { return sum / visits; }
  void add(double score, double sigma) {
    ++visits;
    sum += score;
    second += score * score + sigma * sigma;
  }
};

struct Node {
  Game game;
  int fans;
  std::vector<Edge> edges;
  int visits = 0;
  double value = 0, sigma = 0;
  double scoreFloor = 0;
  const Node* root = nullptr;
  double rawSigma = 0;

  void expand(const float* row, bool proposalsOnly) {
    for (int i = 0; i < outputs; ++i)
      if (!std::isfinite(row[i])) throw std::runtime_error("Non-finite tree prediction");
    value = 38000. + 300. * row[actions];
    rawSigma = std::abs(150. * row[actions + 1]);
    sigma = rawSigma;
    if (scoreFloor > 0) {
      // Use a common residual spread for sibling leaves. Otherwise an
      // out-of-distribution move can win by inflating the frozen critic's
      // uncertainty. Simulated outcome variance still differs across moves.
      if (root) sigma = root->rawSigma;
      // First two moments of max(S - floor, 0) for a Gaussian leaf.
      const double gap = value - scoreFloor;
      const double z = gap / std::max(1.e-8, sigma);
      const double p = .5 * std::erfc(-z / std::sqrt(2.));
      value = std::max(0., gap * p + sigma * .3989422804014327 * std::exp(-.5 * z * z));
      sigma = std::sqrt(std::max(0., gap * value + sigma * sigma * p - value * value));
    }
    for (int i = 0; i < actions; ++i) {
      if (proposalsOnly && row[i] <= excludedProposal) continue;
      if (game.isLegal(Action::intToAction(i))) edges.push_back({i, row[i]});
    }
    if (edges.empty()) throw std::logic_error("No legal UAF action");
    std::stable_sort(edges.begin(), edges.end(), [](const Edge& a, const Edge& b) {
      return a.prior > b.prior;
    });
    const double top = edges.front().prior;
    double total = 0;
    for (auto& e : edges) total += e.prior = std::exp(e.prior - top);
    for (auto& e : edges) e.prior /= total;
  }

  Edge& select(const Options& opt, double adjustment) {
    Edge* best = nullptr;
    double high = -1e30;
    for (auto& e : edges) {
      // Give each expert proposal a turn on repeated visits to the same
      // chance outcome, even when the fitted prior is nearly deterministic.
      if (opt.proposalsOnly && !e.visits) return e;
      const double q = e.visits ? e.mean() : value + adjustment;
      const double u = opt.cpuct * std::max(100., sigma) * std::sqrt(1. + visits)
                     * (0.95 * e.prior + 0.05 / edges.size()) / (1 + e.visits);
      if (q + u > high) { high = q + u; best = &e; }
    }
    return *best;
  }
};

int decisionsLeft(const Game& game) {
  int count = 0;
  for (int t = game.turn; t < TOTAL_TURN; ++t) count += !game.isRacingTurn[t];
  return count;
}

struct Tree {
  const Root& source;
  const Options& opt;
  std::deque<Node> nodes;
  std::vector<Edge*> active;
  Result result;
  int remaining, roundsLeft = 0, horizon = 1;
  bool screening = true;
  std::mt19937_64 rng;

  Tree(const Root& root, const Options& options) :
    source(root), opt(options), remaining(decisionsLeft(*root.game)), rng(root.seed) {
    nodes.push_back({*root.game, source.fans});
    nodes.front().scoreFloor = source.scoreFloor;
    nodes.front().game.playerPrint = false;
  }
  void start() {
    for (auto& edge : nodes.front().edges) active.push_back(&edge);
    // Look through the next board, and further for ambiguous policies or
    // upcoming meets/camps. Revisited branches can grow up to opt.depth.
    horizon = active[0]->prior < .55 ? 3 : 2;
    for (int event : {23, 35, 47, 59, 71}) {
      const int until = event - source.game->turn;
      if (until >= 0 && until <= 3) horizon = std::max(horizon, until + 2);
    }
    horizon = std::min(horizon, opt.depth);
    roundsLeft = 1; // One paired probe per legal action before pruning.
  }
  void nextRound() {
    const int left = opt.budget - result.simulations;
    if (screening) {
      screening = false;
      // Keep policy favourites, the best quick probes outside that set and
      // one uniformly drawn outsider. Every legal option was evaluated.
      // Reserve a balanced round for each elimination, even at budget 64.
      int k = std::min<int>(opt.candidates, active.size());
      while (k > 2) {
        int cost = 0;
        for (int n = k; n > 1; n = (n + 1) / 2) cost += n;
        if (cost <= left) break;
        --k;
      }
      if (k < int(active.size())) {
        auto middle = active.begin() + k / 2;
        std::stable_sort(middle, active.end(), [](Edge* a, Edge* b) { return a->mean() > b->mean(); });
        if (k > 2)
          std::swap(active[k-1], active[std::uniform_int_distribution<int>(k-1, int(active.size())-1)(rng)]);
        active.resize(k);
      }
    } else {
      std::stable_sort(active.begin(), active.end(), [](Edge* a, Edge* b) { return a->mean() > b->mean(); });
      if (active.size() <= 2 || left < 2) { roundsLeft = 0; return; }
      active.resize((active.size() + 1) / 2);
    }
    const int count = int(active.size());
    const int phases = std::max(1, int(std::ceil(std::log2(count))));
    // Only balanced comparisons. An odd final sample stays unused.
    int reserve = 0;
    for (int n = (count + 1) / 2; n > 1; n = (n + 1) / 2) reserve += n;
    roundsLeft = std::min((left - reserve) / count, std::max(1, left / count / phases));
  }
  Result finish() {
    for (auto* e : active) result.actions[e->id].finalist = true;
    for (const auto& e : nodes.front().edges) {
      auto& a = result.actions[e.id];
      a.visits = e.visits;
      a.mean = e.mean();
      a.prior = e.prior;
      a.stdev = std::sqrt(std::max(0., e.second / e.visits - a.mean * a.mean));
      if (a.finalist && (result.best < 0 || a.mean > result.actions[result.best].mean))
        result.best = e.id;
    }
    result.nodes = int(nodes.size());
    // Below one expected excess point the Gaussian tail is not actionable.
    // Break this practical tie with the conditioned policy itself.
    if (source.scoreFloor > 0 && result.actions[result.best].mean < 1.)
      result.best = nodes.front().edges.front().id;
    return result;
  }
};

struct Simulation {
  Tree& tree;
  Node* leaf;
  std::vector<Edge*> path;
  std::mt19937_64 rng;
  std::unique_ptr<Node> rollout;
  int distance = 0;
  double adjustment = 0.;

  void arrive(Node* next) {
    leaf = next;
    ++distance;
    // Compare gains over a common horizon, including reused chance nodes.
    // A deeper revisit must not be rewarded just for simulating more turns.
    // Near the finish all paths roll out to the same terminal board date.
    if (tree.opt.rollToEnd || distance <= tree.horizon || tree.remaining - tree.horizon < tree.opt.finish)
      adjustment = tree.opt.objective.adjustment(*tree.source.game, leaf->game);
  }

  void step(Node* next, Action a, uint64_t draw) {
    next->scoreFloor = tree.source.scoreFloor;
    next->root = &tree.nodes.front();
    // Conditional draws in one turn cannot shift the next turn's stream.
    std::mt19937_64 transition(draw);
    if (tree.source.step) tree.source.step(next->game, next->fans, a, transition);
    else next->game.applyTrainingAndNextTurn(transition, a);
    arrive(next);
  }

  void advance(Edge& edge) {
    const auto a = Action::intToAction(edge.id);
    if (!leaf->game.isLegal(a)) throw std::logic_error("Illegal UAF tree action");
    ++leaf->visits;
    path.push_back(&edge);
    const int left = tree.remaining - (distance + 1);
    // Grow a finite sample of observable chance outcomes. Revisit a sampled
    // board to refine its decision rather than expanding a fresh, nearly
    // unique card layout on every visit. Never store or read a future RNG.
    const int limit = (path.size() == 1 ? 4 : 2) + int(std::sqrt(edge.visits));
    const auto draw = rng();
    // A terminal result has no decision to refine. Sample it independently
    // instead of revisiting the first stored outcome with zero node visits.
    if (left < tree.opt.finish || (tree.opt.proposalsOnly && left == 0) ||
        distance + 1 >= tree.opt.depth) {
      rollout.reset(new Node{leaf->game, leaf->fans});
      step(rollout.get(), a, draw);
      return;
    }
    if (int(edge.outcomes.size()) >= limit) {
      arrive(*std::min_element(edge.outcomes.begin(), edge.outcomes.end(), [](Node* a, Node* b) {
        return a->visits < b->visits;
      }));
      return;
    }
    tree.nodes.push_back({leaf->game, leaf->fans});
    edge.outcomes.push_back(&tree.nodes.back());
    step(&tree.nodes.back(), a, draw);
  }
  void descend(Edge& first) {
    advance(first);
    while (!leaf->edges.empty() && distance < tree.opt.depth)
      advance(leaf->select(tree.opt, adjustment));
  }
  bool extend() {
    if (leaf->game.isEnd()) return false;
    if (tree.opt.proposalsOnly) {
      // Continue the tree even inside a fitted suffix. Only a depth cutoff
      // uses the learned value. Never substitute a greedy endgame rollout.
      if (distance >= tree.opt.depth) return false;
      advance(leaf->select(tree.opt, adjustment));
      return true;
    }
    const bool finish = tree.opt.rollToEnd || tree.remaining - distance < tree.opt.finish;
    if (!finish && (tree.screening || distance >= tree.horizon)) return false;
    // Rollout decisions are not tree visits. Keep one scratch board per
    // active simulation and never back up into a temporary edge.
    const Action action = Action::intToAction(leaf->edges.front().id);
    if (!rollout) rollout.reset(new Node{leaf->game, leaf->fans});
    rollout->edges.clear();
    step(rollout.get(), action, rng());
    return true;
  }
  void backup() {
    const bool terminal = leaf->game.isEnd();
    // The offline model assumes every career can finish. A missed fan goal
    // invalidates even a high-scoring leaf before the last simulated turn.
    double value = terminal ? leaf->game.finalScore() : leaf->value;
    if (terminal && tree.source.scoreFloor > 0)
      value = std::max(0., value - tree.source.scoreFloor);
    const double score = value + adjustment - leaf->game.fanPenalty;
    for (auto* edge : path) edge->add(score, terminal ? 0. : leaf->sigma);
    ++tree.result.simulations;
    tree.result.maxDepth = std::max(tree.result.maxDepth, distance);
    tree.result.terminal += terminal;
  }
};

void evaluate(std::vector<Node*>& pending, const Options& options, const Infer& infer) {
  if (pending.empty()) return;
  SearchParam params;
  params.maxRadicalFactor = 3.; // same observation as the training environment
  const int width = options.width;
  std::vector<float> inputs(pending.size() * width), out(pending.size() * outputs);
  for (size_t i = 0; i < pending.size(); ++i) {
    const Game& game = pending[i]->game;
    if (width == NNINPUT_CHANNELS_V3) game.getNNInputV3(inputs.data() + i * width, params);
    else if (width == NNINPUT_CHANNELS_V2) game.getNNInputV2(inputs.data() + i * width, params);
    else game.getNNInputV1(inputs.data() + i * width, params);
  }
  infer(inputs.data(), out.data(), int(pending.size()));
  for (size_t i = 0; i < pending.size(); ++i)
    pending[i]->expand(out.data() + i * outputs, options.proposalsOnly);
  pending.clear();
}
}

std::vector<Result> run(const std::vector<Root>& roots, const Options& options, const Infer& infer) {
  if (options.budget < 64 || options.budget > 4096 || options.candidates < 2 ||
      options.candidates > 16 || options.depth < 1 || options.depth > 16 ||
      options.finish < 0 || options.finish > 8 || (options.proposalsOnly && options.finish != 0) ||
      (options.width != NNINPUT_CHANNELS_V1 && options.width != NNINPUT_CHANNELS_V2 &&
       options.width != NNINPUT_CHANNELS_V3))
    throw std::invalid_argument("Invalid UAF tree settings");
  std::deque<Tree> trees;
  std::vector<Node*> pending;
  for (const auto& root : roots) {
    if (!root.game || root.game->isEnd() || root.game->isRacing || root.game->isIll)
      throw std::invalid_argument("Invalid UAF search board");
    trees.emplace_back(root, options);
    pending.push_back(&trees.back().nodes.front());
  }
  evaluate(pending, options, infer);
  for (auto& tree : trees) tree.start();
  for (;;) {
    std::deque<Simulation> wave;
    for (auto& tree : trees) {
      if (!tree.roundsLeft) continue;
      const auto seed = tree.rng();
      for (auto* e : tree.active) {
        wave.push_back({tree, &tree.nodes.front(), {}, std::mt19937_64(seed)});
        wave.back().descend(*e);
      }
    }
    if (wave.empty()) break;
    for (;;) {
      for (auto& s : wave)
        if (!s.leaf->game.isEnd() && s.leaf->edges.empty()) pending.push_back(s.leaf);
      evaluate(pending, options, infer);
      bool rolling = false;
      for (auto& s : wave) rolling |= s.extend();
      if (!rolling) break;
    }
    for (auto& s : wave) s.backup();
    for (auto& tree : trees)
      if (tree.roundsLeft && !--tree.roundsLeft) tree.nextRound();
  }
  std::vector<Result> result;
  for (auto& tree : trees) result.push_back(tree.finish());
  return result;
}
}
