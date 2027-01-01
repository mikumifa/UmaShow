#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <exception>
#include <stdexcept>
#include <unordered_map>
#include <vector>
#include "Deck.h"
#include "Game/EventChain.h"
#include "GameDatabase/Load.h"
#include "NeuralNet/Evaluator.h"
#include "Search/SearchParam.h"
#include "Search/UafTree.h"

namespace {

static_assert(NNINPUT_CHANNELS_V1 == 1121 && NNINPUT_CHANNELS_V2 == 2249 && NNOUTPUT_CHANNELS_POLICY_V1 == 53);

struct RaceSchedule
{
  struct Race { int grade, required, fans; };
  int fixed[TOTAL_TURN];
  std::array<std::vector<Race>, TOTAL_TURN> options;

  explicit RaceSchedule(const json& data)
  {
    using uaf_training::readInteger;
    uaf_training::readArray(data, "fixed", fixed, 1000000);
    for (const auto& row : data.at("options"))
    {
      const int turn = readInteger(row.at(0), "race turn", TOTAL_TURN - 1);
      const int grade = readInteger(row.at(1), "race grade", 4);
      if (!grade) throw std::invalid_argument("Missing free race grade");
      options[turn].push_back({grade, readInteger(row.at(2), "fan requirement"),
                              readInteger(row.at(3), "fan gain", 1000000)});
    }
  }
};

// Shared immutable schedules avoid resending all the race options per reset.
std::unordered_map<int, RaceSchedule> schedules;
struct Forecast {
  int status, recovery, remaining;
  DeckEvents slots;
};
std::unordered_map<int, Forecast> forecasts;

struct Episode
{
  Game game{};
  // Snapshots and chance nodes borrow the same immutable event table.
  std::shared_ptr<DeckEvents> events;
  std::mt19937_64 rng;
  Action action{};
  const RaceSchedule* schedule = nullptr;
  int fans = 0;
  int goal = 0;
  static int prepareRace(Game& game, int fans, const RaceSchedule* schedule)
  {
    // applyTrainingAndNextTurn resets canRace. Rebuild both the mask and the
    // observed grade before exposing this decision to any policy.
    int grade = 0;
    int raceFans = 0;
    if (game.turn > 12 && game.turn < 72)
      for (const auto& race : schedule->options[game.turn])
        if (race.required <= fans && (!grade || race.grade < grade ||
            (race.grade == grade && race.fans > raceFans)))
        {
          grade = race.grade;
          raceFans = race.fans;
        }
    game.raceGrades[game.turn] = static_cast<int8_t>(grade);
    game.canRace = grade != 0;
    return raceFans;
  }

  static void advance(Game& game, int& fans, Action action, std::mt19937_64& rng, const RaceSchedule* schedule)
  {
    const int turn = game.turn;
    if (action.train == TRA_race) fans += prepareRace(game, fans, schedule);
    game.applyTrainingAndNextTurn(rng, action);
    if (game.isEnd()) return;
    // The simulator assumes victories. Count base fans only, as support fan
    // bonuses are absent from monte_carlo.json. Only actual skipped races
    // can credit a fixed reward, even if the planner's default route differs.
    for (int t = turn + 1; t < game.turn; ++t)
      if (game.isRacingTurn[t]) fans += schedule->fixed[t];
    prepareRace(game, fans, schedule);
  }
};

// One batch per process. The caller owns contiguous observation and metric buffers.
std::vector<Episode> batch;
// Snapshots are independent of the main trajectory. Their original RNG state
// is never consulted by a branch, and their schedule lives until the next reset.
std::vector<Episode> branchRoots;

template<class F>
const char* checked(F execute)
{
  static thread_local std::string error;
  try
  {
    execute();
    return nullptr;
  }
  catch (const std::exception& e) { error = e.what(); }
  catch (const std::string& e) { error = e; }
  catch (...) { error = "Unknown UAF environment error"; }
  return error.c_str();
}

} // namespace

extern "C" const char* uaf_init(const char* dbPath)
{
  return checked([&] {
    if (!dbPath) throw std::invalid_argument("Missing database path");
    loadUmaShowDatabase(std::filesystem::u8path(dbPath));
    batch.clear();
    branchRoots.clear();
    schedules.clear();
    forecasts.clear();
  });
}

extern "C" const char* uaf_set_forecasts(const char* text)
{
  return checked([&] {
    if (!batch.empty() || !text) throw std::logic_error("Set forecasts before resetting");
    const auto data = json::parse(text);
    if (!data.is_object() || data.empty()) throw std::invalid_argument("Missing UAF forecasts");
    std::unordered_map<int, Forecast> next;
    for (auto it = data.begin(); it != data.end(); ++it) {
      const auto& v = it.value();
      next.emplace(std::stoi(it.key()), Forecast{v.at("status"), v.at("recovery"),
                   uaf_training::readInteger(v.at("remaining"), "remaining", 3), DeckEvents(v)});
    }
    forecasts.swap(next);
  });
}

extern "C" const char* uaf_set_schedules(const char* schedulesJson)
{
  return checked([&] {
    if (!batch.empty()) throw std::logic_error("Cannot replace active race schedules");
    if (!schedulesJson) throw std::invalid_argument("Missing race schedules");
    const auto data = json::parse(schedulesJson);
    std::unordered_map<int, RaceSchedule> next;
    for (auto it = data.begin(); it != data.end(); ++it)
      next.try_emplace(std::stoi(it.key()), it.value());
    schedules.swap(next);
  });
}

extern "C" const char* uaf_reset(int count, uint64_t firstSeed, const char* decksJson)
{
  return checked([&] {
    if (GameDatabase::AllUmas.empty()) throw std::logic_error("Call uaf_init first");
    if (count <= 0 || !decksJson) throw std::invalid_argument("Invalid count or decks");
    const auto data = json::parse(decksJson);
    if (!data.is_array() || data.size() != static_cast<size_t>(count))
      throw std::invalid_argument("Expected one deck per episode");
    std::vector<Episode> next(count);
    for (int i = 0; i < count; ++i)
    {
      const auto& row = data.at(i);
      const uint64_t seed = firstSeed + (row.contains("seed_offset")
        ? uaf_training::readInteger(row.at("seed_offset"), "seed_offset", count - 1) : i);
      uaf_training::Deck deck(row);
      auto& episode = next[i];
      if (row.contains("goal"))
        episode.goal = uaf_training::readInteger(row.at("goal"), "goal", 5);
      episode.rng.seed(seed);
      episode.schedule = &schedules.at(deck.uma / 100);
      deck.start(episode.game, episode.rng);
      if (row.contains("targets")) episode.game.setTargets(row.at("targets"));
      if (!forecasts.empty()) {
        episode.events = std::make_shared<DeckEvents>(json::object());
        for (int j = 0; j < 6; ++j) {
          const auto& forecast = forecasts.at(deck.cards[j]);
          episode.game.eventStatusBonus[j] = forecast.status;
          episode.game.eventRecoveryBonus[j] = forecast.recovery;
          episode.game.events.chainRemaining[j] = forecast.remaining;
          episode.events->cards.push_back(forecast.slots.cards.at(j));
        }
        episode.game.deckEvents = episode.events.get();
      }
      Episode::prepareRace(episode.game, episode.fans, episode.schedule);
    }
    batch.swap(next);
    branchRoots.clear();
  });
}

static const char* observe(int count, float* obs, int width)
{
  return checked([&] {
    if (batch.empty()) throw std::logic_error("Call uaf_reset first");
    if (count != static_cast<int>(batch.size())) throw std::invalid_argument("Batch size changed");
    if (!obs) throw std::invalid_argument("Missing observation buffer");
    SearchParam params;
    params.maxRadicalFactor = 3.0;
    for (const auto& episode : batch)
    {
      if (episode.game.isEnd()) std::fill_n(obs, width, 0.f);
      else if (width == NNINPUT_CHANNELS_V3) episode.game.getNNInputV3(obs, params);
      else if (width == NNINPUT_CHANNELS_V2) {
        episode.game.getNNInputV2(obs, params);
        // Slots 1..5 are reserved in V1/V2. Old models receive untagged rows.
        if (episode.goal) obs[episode.goal] = 1.f;
      }
      else episode.game.getNNInputV1(obs, params);
      obs += width;
    }
  });
}

extern "C" const char* uaf_observe(int count, float* obs)
{
  return observe(count, obs, NNINPUT_CHANNELS_V1);
}

extern "C" const char* uaf_observe_v2(int count, float* obs)
{
  return observe(count, obs, NNINPUT_CHANNELS_V2);
}

extern "C" const char* uaf_observe_v3(int count, float* obs)
{
  return observe(count, obs, NNINPUT_CHANNELS_V3);
}

extern "C" const char* uaf_discounts(int count, float* out)
{
  return checked([&] {
    if (count != int(batch.size()) || !out) throw std::invalid_argument("Invalid discount buffer");
    for (const auto& episode : batch) {
      const auto& g = episode.game;
      for (int i = 0; i < 5; ++i)
        *out++ = float(Game::statUtility(g.fiveStatus[i], 0) - g.statusScore(i));
    }
  });
}

extern "C" const char* uaf_step(int count, const int32_t* actions, int32_t* metrics)
{
  return checked([&] {
    if (batch.empty()) throw std::logic_error("Call uaf_reset first");
    if (count != static_cast<int>(batch.size())) throw std::invalid_argument("Batch size changed");
    if (!actions || !metrics) throw std::invalid_argument("Missing action or metric buffer");
    // Validate the entire batch before advancing any RNG or game.
    for (size_t i = 0; i < batch.size(); ++i)
    {
      auto& episode = batch[i];
      if (episode.game.isEnd()) continue;
      const int id = actions[i];
      if (id < -1 || id >= NNOUTPUT_CHANNELS_POLICY_V1)
        throw std::invalid_argument("Action outside -1..52 at row " + std::to_string(i));
      episode.action = id == -1 ? Evaluator::handWrittenStrategy(episode.game) : Action::intToAction(id);
      if (!episode.game.isLegal(episode.action))
        throw std::invalid_argument("Illegal action at row " + std::to_string(i));
    }
    for (auto& episode : batch)
    {
      auto& game = episode.game;
      if (!game.isEnd()) Episode::advance(game, episode.fans, episode.action, episode.rng, episode.schedule);
      std::fill_n(metrics, 3, 0);
      if (game.isEnd())
      {
        metrics[0] = game.finalScore();
        for (const auto& meet : game.uaf_winHistory)
          for (const auto& color : meet)
            for (bool win : color) metrics[1] += win;
        metrics[2] = game.skillPt;
      }
      metrics += 3;
    }
  });
}

// Independent random streams for search. The actual environment, including
// its future RNG, stays untouched until the caller explicitly calls uaf_step.
using Predict = int (*)(float*, float*, int);

extern "C" const char* uaf_capture(int count, const int32_t* indices)
{
  return checked([&] {
    if (!indices || count < 1 || count > 8192 || branchRoots.size() + count > 8192)
      throw std::invalid_argument("Invalid snapshot count");
    for (int i = 0; i < count; ++i)
      if (indices[i] < 0 || indices[i] >= int(batch.size()) || batch[indices[i]].game.isEnd())
        throw std::invalid_argument("Invalid snapshot index");
    for (int i = 0; i < count; ++i) branchRoots.push_back(batch[indices[i]]);
  });
}

// Only independent branch states are mutated in these loops. Keep compaction and
// prediction in the calling thread so callback order and per-game RNG never change.
template<class F>
static void branchLoop(int rows, int workers, F f)
{
  if (workers == 1 || rows < 64) {
    for (int i = 0; i < rows; ++i) f(i);
    return;
  }
#ifdef _OPENMP
  std::exception_ptr error;
  #pragma omp parallel for schedule(static) num_threads(workers)
  for (int i = 0; i < rows; ++i) {
    try { f(i); }
    catch (...) {
      #pragma omp critical(uaf_branch_error)
      { if (!error) error = std::current_exception(); }
    }
  }
  if (error) std::rethrow_exception(error);
#else
  throw std::runtime_error("Parallel simulation requires an OpenMP build");
#endif
}

// The search evaluator uses two greedy continuations. Paired PPO uses three or four
// forced first actions, then samples from the unchanged behavior policy.
static const char* compareBranches(const std::vector<Episode>& roots, bool sample,
                                   int count, const uint64_t* seeds, const int32_t* actions,
                                   int repeats, Predict predict, int32_t* finals, float* after,
                                   const int32_t* selected = nullptr, int offset = 0, int workers = 1)
{
  return checked([&] {
    const int sides = selected ? 4 : (sample ? 3 : 2);
    if (count < 1 || (!selected && count != int(roots.size())) || !seeds || !actions || !predict || !finals ||
        (!sample && !after) || repeats < 1 || repeats > 32 || count > 8192 / repeats ||
        offset < 0 || offset > 2048 - repeats || workers < 1 || workers > 256)
      throw std::invalid_argument("Invalid comparison buffers");
    constexpr int width = NNINPUT_CHANNELS_V2;
    constexpr int n = NNOUTPUT_CHANNELS_POLICY_V1;
    struct Branch {
      Game game;
      int fans, index, goal;
      const RaceSchedule* schedule;
      std::mt19937_64 stream;

      void step(int id) {
        if (id < 0 || id >= n || !game.isLegal(Action::intToAction(id)))
          throw std::invalid_argument("Illegal comparison action");
        std::mt19937_64 chance(stream());
        Episode::advance(game, fans, Action::intToAction(id), chance, schedule);
      }
    };
    int rows = count * repeats * sides;
    std::fill_n(finals, rows, 0);
    if (after) std::fill_n(after, rows * width, 0.f);
    std::vector<Branch> branches;
    branches.reserve(rows);
    SearchParam params;
    params.maxRadicalFactor = 3.;
    for (int i = 0; i < count; ++i) {
      const int index = selected ? selected[i] : i;
      if (index < 0 || index >= int(roots.size()))
        throw std::invalid_argument("Invalid comparison root");
      const auto& root = roots[index];
      if (root.game.isEnd() || (!sample && actions[2*i] == actions[2*i+1])) continue;
      std::mt19937_64 rng(seeds[i]);
      // Continue the same independent sequence across bounded batches.
      rng.discard(offset);
      for (int j = 0; j < repeats; ++j) {
        const auto seed = rng();
        for (int side = 0; side < sides; ++side) {
          const int index = sides * (i * repeats + j) + side;
          branches.push_back({root.game, root.fans, index, root.goal, root.schedule, std::mt19937_64(seed)});
          auto& b = branches.back();
          b.step(actions[sides*i+side]);
          if (after && !b.game.isEnd()) {
            b.game.getNNInputV2(after + index * width, params);
            if (b.goal) after[index * width + b.goal] = 1.f;
          }
        }
      }
    }
    std::vector<float> input(branches.size() * width), out(branches.size() * NNOUTPUT_CHANNELS_V1);
    std::vector<Branch*> live;
    for (auto& b : branches) live.push_back(&b);
    for (;;) {
      live.erase(std::remove_if(live.begin(), live.end(), [&](Branch* b) {
        if (!b->game.isEnd()) return false;
        finals[b->index] = b->game.finalScore();
        return true;
      }), live.end());
      if (live.empty()) break;
      branchLoop(int(live.size()), workers, [&](int i) {
        live[i]->game.getNNInputV2(input.data() + width * i, params);
        if (live[i]->goal) input[width * i + live[i]->goal] = 1.f;
      });
      if (predict(input.data(), out.data(), int(live.size())))
        throw std::runtime_error("UAF comparison inference failed");
      branchLoop(int(live.size()), workers, [&](int i) {
        const auto* y = out.data() + i * NNOUTPUT_CHANNELS_V1;
        int best = -1;
        double bestScore = 0;
        for (int k = 0; k < n; ++k) {
          if (!std::isfinite(y[k])) throw std::runtime_error("Non-finite rollout policy");
          // Each sibling consumes the same 53 draws, including masked actions.
          // The simulator itself has a separate RNG restarted by Branch::step.
          double score = y[k];
          if (sample) {
            const double u = (double(live[i]->stream() >> 12) + 0.5) * 0x1p-52;
            score -= std::log(-std::log(u));
          }
          if (input[i * width + 6 + k] && (best < 0 || score > bestScore)) {
            bestScore = score;
            best = k;
          }
        }
        live[i]->step(best);
      });
    }
  });
}

extern "C" const char* uaf_compare(int count, const uint64_t* seeds, const int32_t* actions,
                                  int repeats, Predict predict, int32_t* finals, float* after)
{
  return compareBranches(batch, false, count, seeds, actions, repeats, predict, finals, after);
}

extern "C" const char* uaf_paired(int count, const uint64_t* seeds, const int32_t* actions,
                                 int repeats, Predict predict, int32_t* finals)
{
  return compareBranches(branchRoots, true, count, seeds, actions, repeats, predict, finals, nullptr);
}

extern "C" const char* uaf_paired4(int count, const uint64_t* seeds, const int32_t* actions,
                                  int repeats, const int32_t* selected, int offset,
                                  Predict predict, int32_t* finals)
{
  if (!selected) return "Missing comparison indices";
  return compareBranches(branchRoots, true, count, seeds, actions, repeats, predict, finals, nullptr,
                         selected, offset);
}

extern "C" const char* uaf_paired4_parallel(int count, const uint64_t* seeds, const int32_t* actions,
                                           int repeats, const int32_t* selected, int offset, int workers,
                                           Predict predict, int32_t* finals)
{
  if (!selected) return "Missing comparison indices";
  return compareBranches(branchRoots, true, count, seeds, actions, repeats, predict, finals, nullptr,
                         selected, offset, workers);
}

static const char* searchBatch(int count, const uint64_t* seeds, int budget, int candidates,
    int depth, int finish, const float* floors, Predict predict, int32_t* stats, float* estimates,
    const int32_t* snapshots, int width = NNINPUT_CHANNELS_V2)
{
  return checked([&] {
    if (count < 1 || (snapshots ? count > 8192 : count != int(batch.size())) ||
        !seeds || !predict || !stats || !estimates)
      throw std::invalid_argument("Invalid tree search buffers");
    if (snapshots) {
      if (budget < 64 || budget > 4096 || depth < 1 || depth > 16)
        throw std::invalid_argument("Invalid proposal search settings");
      for (int i = 0; i < count; ++i)
        if (snapshots[i] < 0 || snapshots[i] >= int(branchRoots.size()))
          throw std::invalid_argument("Invalid tree snapshot");
    }
    uaf_tree::Options options;
    options.width = width;
    options.budget = budget;
    options.candidates = candidates;
    options.depth = depth;
    options.finish = finish;
    options.proposalsOnly = snapshots != nullptr;
    constexpr int n = NNOUTPUT_CHANNELS_POLICY_V1;
    std::fill_n(stats, count * 5, 0);
    std::fill_n(estimates, count * n * 5, 0.f);
    // Bound the amount of game state retained in memory across large batches.
    const int cost = snapshots ? budget * depth : std::max(1, budget);
    const int chunk = std::max(1, (snapshots ? 32768 : 8192) / cost);
    for (int first = 0; first < count; first += chunk) {
      std::vector<uaf_tree::Root> roots;
      std::vector<int> active;
      for (int i = first; i < std::min(first + chunk, count); ++i) {
        auto& episode = snapshots ? branchRoots[snapshots[i]] : batch[i];
        if (episode.game.isEnd()) continue;
        active.push_back(i);
        roots.push_back({&episode.game, seeds[i], episode.fans,
          [schedule = episode.schedule](Game& game, int& fans, Action a, std::mt19937_64& rng) {
            Episode::advance(game, fans, a, rng, schedule);
          }, floors ? floors[i] : 0.});
      }
      auto results = uaf_tree::run(roots, options, [predict](float* x, float* y, int rows) {
        if (predict(x, y, rows)) throw std::runtime_error("UAF tree inference failed");
      });
      for (size_t j = 0; j < active.size(); ++j) {
        const auto& r = results[j];
        const int i = active[j];
        int32_t* row = stats + i * 5;
        row[0] = r.best; row[1] = r.simulations; row[2] = r.nodes;
        row[3] = r.maxDepth; row[4] = r.terminal;
        for (int k = 0; k < n; ++k) {
          const auto& a = r.actions[k];
          float* p = estimates + (i*n + k)*5;
          p[0] = float(a.visits); p[1] = float(a.mean); p[2] = float(a.stdev);
          p[3] = float(a.prior); p[4] = a.finalist;
        }
      }
    }
  });
}

extern "C" const char* uaf_search_captured(int count, const uint64_t* seeds, const int32_t* snapshots,
    int budget, int depth, Predict predict, int32_t* stats, float* estimates)
{
  if (!snapshots) return "Missing tree snapshots";
  return searchBatch(count, seeds, budget, 16, depth, 0, nullptr, predict, stats, estimates, snapshots);
}

extern "C" const char* uaf_search_tree_goal(int count, const uint64_t* seeds, int budget, int candidates,
    int depth, int finish, const float* floors, Predict predict, int32_t* stats, float* estimates)
{
  return searchBatch(count, seeds, budget, candidates, depth, finish, floors, predict, stats, estimates, nullptr);
}

extern "C" const char* uaf_search_tree(int count, const uint64_t* seeds, int budget, int candidates,
                                      int depth, int finish, Predict predict, int32_t* stats, float* estimates)
{
  return uaf_search_tree_goal(count, seeds, budget, candidates, depth, finish, nullptr,
                              predict, stats, estimates);
}

extern "C" const char* uaf_search_tree_v3(int count, const uint64_t* seeds, int budget, int candidates,
                                         int depth, int finish, Predict predict, int32_t* stats, float* estimates)
{
  return searchBatch(count, seeds, budget, candidates, depth, finish, nullptr, predict, stats,
                     estimates, nullptr, NNINPUT_CHANNELS_V3);
}
