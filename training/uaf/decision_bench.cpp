// One independently sampled board per career. See decision_bench.py for the CLI.
#include <chrono>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <random>
#include <vector>
#include "Deck.h"
#include "GameDatabase/Load.h"
#include "Search/Search.h"

namespace {
using Clock = std::chrono::steady_clock;
using Rng = std::mt19937_64;
constexpr int batchSize = 8;

double elapsedMs(Clock::time_point start)
{
  return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

void apply(Game& game, Rng& rng, Action action)
{
  if (!game.isLegal(action)) throw std::logic_error("Illegal decision");
  game.applyTrainingAndNextTurn(rng, action);
}

struct Choice
{
  Action action;
  double ms;
  int samples;
  double radical;
};

Choice choose(Search& search, const Game& board, uint64_t seed)
{
  Rng rng(seed);
  const auto start = Clock::now();
  const Action action = search.runSearch(board, rng);
  Choice result{action, elapsedMs(start), 0, search.allActionResults.at(action.toInt()).lastRadicalFactor};
  for (const auto& a : search.allActionResults) result.samples += a.num;
  return result;
}

json settings(const Search& search, const Model& model)
{
  const auto& p = search.param;
  return {
    {"model_version", model.inputWidth() == NNINPUT_CHANNELS_V1 ? 1 : 2},
    {"input_width", model.inputWidth()}, {"batch_size", search.batchSize},
    {"threads", search.threadNumInGame}, {"depth", p.maxDepth}, {"cpuct", p.searchCpuct},
    {"budget", p.searchTotalMax}, {"single_max", p.searchSingleMax},
    {"group_size", p.searchGroupSize}, {"radical_factor", p.maxRadicalFactor}
  };
}

// All continuations use V1 greedy. Recreate a private stream for each replica
// so a different action in one game cannot change any other replica's draws.
std::vector<int> finish(Evaluator& policy, const SearchParam& param, const Game& board,
                        Action first, const std::vector<uint64_t>& seeds)
{
  auto& games = policy.gameInput;
  std::vector<Rng> rngs;
  rngs.reserve(seeds.size());
  for (size_t i = 0; i < seeds.size(); ++i)
  {
    games[i] = board;
    rngs.emplace_back(seeds[i]);
    apply(games[i], rngs[i], first);
  }
  // Only mandatory races skip turns, and every replica shares the schedule.
  while (!games.front().isEnd())
  {
    policy.evaluateSelf(1, param);
    for (size_t i = 0; i < games.size(); ++i)
      apply(games[i], rngs[i], policy.actionResults[i]);
  }
  std::vector<int> scores;
  for (const auto& game : games)
  {
    if (!game.isEnd()) throw std::logic_error("Divergent career lengths");
    scores.push_back(game.finalScore());
  }
  return scores;
}

int run(char** argv)
{
  loadUmaShowDatabase(std::filesystem::u8path(argv[1]));
  SearchResult::initNormDistributionCdfTable();
  Model baseline(std::filesystem::u8path(argv[2]));
  Model candidate(std::filesystem::u8path(argv[3]));
  if (baseline.inputWidth() != NNINPUT_CHANNELS_V1)
    throw std::invalid_argument("Expected a V1 baseline");
  std::ifstream input(std::filesystem::u8path(argv[4]));
  const json request = json::parse(input);
  const int budget = uaf_training::readInteger(request.at("budget"), "budget", 10000000);
  const int repeats = uaf_training::readInteger(request.at("rollouts"), "rollouts", 4096);
  const int group = uaf_training::readInteger(request.value("group_size", json(batchSize)), "group_size", 4096);
  const double radical = request.value("candidate_radical", 3.0);
  if (budget < batchSize || budget % batchSize || !repeats)
    throw std::invalid_argument("Expected positive rollouts and budget divisible by 8");
  if (group < batchSize || group % batchSize || group > budget)
    throw std::invalid_argument("Group size must be a multiple of 8 within the search budget");
  if (!std::isfinite(radical) || radical < 0 || radical > 20)
    throw std::invalid_argument("Candidate radical factor must be in [0, 20]");
  const SearchParam param(budget, budget, group, 1.0, 2, 3.0);
  SearchParam candidateParam = param;
  candidateParam.maxRadicalFactor = radical;
  Search v1(&baseline, batchSize, 1, param), v2(&candidate, batchSize, 1, candidateParam);
  const json config = {
    {"baseline", settings(v1, baseline)}, {"candidate", settings(v2, candidate)},
    {"greedy", {{"model_version", 1}, {"radical_factor", param.maxRadicalFactor}}}
  };
  Evaluator prefix(&baseline, 1), continuation(&baseline, repeats);
  std::ofstream out(std::filesystem::u8path(argv[5]));
  out.exceptions(std::ios::badbit | std::ios::failbit);
  for (const auto& item : request.at("boards"))
  {
    const auto start = Clock::now();
    const uint64_t seed = item.at("seed").get<uint64_t>();
    const int stage = uaf_training::readInteger(item.at("stage"), "stage", 2);
    Rng career(seed), streams(seed ^ 0x55414642454e4348ULL);
    uaf_training::Deck deck(item.at("deck"));
    Game& board = prefix.gameInput[0];
    board = Game{};
    deck.start(board, career);
    std::vector<int> turns;
    for (int t = stage * 24; t < (stage == 2 ? TOTAL_TURN : (stage + 1) * 24); ++t)
      if (!board.isRacingTurn[t]) turns.push_back(t);
    if (turns.empty()) throw std::logic_error("No playable turn in stage");
    const int turn = turns[streams() % turns.size()];
    while (board.turn < turn)
    {
      prefix.evaluateSelf(1, param);
      apply(board, career, prefix.actionResults[0]);
    }
    if (board.turn != turn || board.isEnd()) throw std::logic_error("Missed requested turn");

    const auto searchSeed = streams();
    Choice a{}, b{};
    if (streams() % 2)
    {
      a = choose(v1, board, searchSeed);
      b = choose(v2, board, searchSeed);
    }
    else
    {
      b = choose(v2, board, searchSeed);
      a = choose(v1, board, searchSeed);
    }
    std::vector<uint64_t> seeds(repeats);
    for (auto& s : seeds) s = streams();
    const auto before = finish(continuation, param, board, a.action, seeds);
    const bool same = a.action.toInt() == b.action.toInt();
    const auto after = same ? before : finish(continuation, param, board, b.action, seeds);
    // v1/v2 are stable column names for the two arms, even in V1 vs V1 tests.
    const json row = {
      {"settings", config}, {"v1_effective_radical", a.radical}, {"v2_effective_radical", b.radical},
      {"seed", seed}, {"stage", stage}, {"turn", turn}, {"search_seed", searchSeed},
      {"v1_action", a.action.toInt()}, {"v2_action", b.action.toInt()},
      {"v1_samples", a.samples}, {"v2_samples", b.samples},
      {"v1_ms", a.ms}, {"v2_ms", b.ms}, {"elapsed_ms", elapsedMs(start)},
      {"v1_scores", before}, {"v2_scores", after}
    };
    out << row.dump() << std::endl;
  }
  return 0;
}
} // namespace

int main(int argc, char** argv)
{
  try
  {
    if (argc != 6)
      throw std::invalid_argument("Usage: decision_bench DATABASE BASELINE CANDIDATE REQUEST OUTPUT");
    return run(argv);
  }
  catch (const std::exception& e) { std::cerr << e.what() << '\n'; }
  catch (const std::string& e) { std::cerr << e << '\n'; }
  catch (...) { std::cerr << "Unknown UAF search error\n"; }
  return 1;
}
