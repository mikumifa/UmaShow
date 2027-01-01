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
#include "NeuralNet/NNInput.h"
#include "Search/SearchParam.h"
#ifdef UAF_BENCHMARK_TREE
#include "Search/UafTree.h"
#endif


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
  std::shared_ptr<DeckEvents> events;
  std::mt19937_64 rng;
  Action action{};
  const RaceSchedule* schedule = nullptr;
  int fans = 0;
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
      uaf_training::Deck deck(row);
      auto& episode = next[i];
      episode.rng.seed(firstSeed + i);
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
  });
}

extern "C" const char* uaf_observe(int count, float* obs)
{
  constexpr int width = NNINPUT_CHANNELS_V3;
  static_assert(width == 2289);
  return checked([&] {
    if (batch.empty()) throw std::logic_error("Call uaf_reset first");
    if (count != static_cast<int>(batch.size())) throw std::invalid_argument("Batch size changed");
    if (!obs) throw std::invalid_argument("Missing observation buffer");
    SearchParam params;
    params.maxRadicalFactor = 3.0;
    for (const auto& episode : batch)
    {
      if (episode.game.isEnd()) std::fill_n(obs, width, 0.f);
      else episode.game.getNNInputV3(obs, params);
      obs += width;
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
      if (id < 0 || id >= NNOUTPUT_CHANNELS_POLICY_V1)
        throw std::invalid_argument("Action outside 0..52 at row " + std::to_string(i));
      episode.action = Action::intToAction(id);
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

#ifdef UAF_BENCHMARK_TREE
// Use a separate RNG stream for search. Never advance or copy the hidden career RNG.
extern "C" const char* uaf_benchmark_tree(int count, uint64_t seed, int budget, int width, int last,
  int (*infer)(float*, float*, int), int32_t* actions)
{
  return checked([&] {
    if (!infer || !actions || batch.empty() || count != static_cast<int>(batch.size()))
      throw std::invalid_argument("Invalid UAF search buffers");
    uaf_tree::Options opt;
    opt.width = width;
    opt.budget = budget;
    if (last) opt.finish = last + 1;
    std::vector<uaf_tree::Root> roots;
    std::vector<int> indices;
    for (int i = 0; i < count; ++i) {
      const auto& ep = batch[i];
      if (ep.game.isEnd()) continue;
      if (last && std::count(ep.game.isRacingTurn + ep.game.turn,
                             ep.game.isRacingTurn + TOTAL_TURN, false) > last) {
        actions[i] = -1;
        continue;
      }
      if (width != NNINPUT_CHANNELS_V3)
        for (int target : ep.game.fiveStatusTarget)
          if (target) throw std::invalid_argument("Tree benchmarks with targets require V3");
      indices.push_back(i);
      roots.push_back({&ep.game, seed + i, ep.fans,
        [schedule = ep.schedule](Game& game, int& fans, Action a, std::mt19937_64& rng) {
          Episode::advance(game, fans, a, rng, schedule);
        }});
    }
    const auto results = uaf_tree::run(roots, opt, [&](float* x, float* y, int rows) {
      if (infer(x, y, rows)) throw std::runtime_error("UAF tree inference failed");
    });
    for (size_t i = 0; i < indices.size(); ++i) actions[indices[i]] = results[i].best;
  });
}
#endif

// Benchmark-only snapshot. Keep the training step and its three columns unchanged.
extern "C" const char* uaf_final_stats(int count, int32_t* out)
{
  return checked([&] {
    if (!out || batch.empty() || count != static_cast<int>(batch.size()))
      throw std::invalid_argument("Invalid UAF final stats buffer or batch size");
    for (const auto& episode : batch) {
      const auto& game = episode.game;
      if (!game.isEnd()) throw std::logic_error("UAF career still in progress");
      int score = game.finalScore();
      for (int i = 0; i < 5; ++i) {
        const auto raw = std::min(game.fiveStatus[i], game.fiveStatusLimit[i]);
        *out++ = static_cast<int32_t>(Game::displayedStat(raw));
        score += static_cast<int>(Game::statUtility(raw, 0)) - game.statusScore(i);
      }
      *out++ = score;
    }
  });
}
