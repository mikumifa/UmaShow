#include <algorithm>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <random>
#include "Game/Game.h"
#include "Game/EventChain.h"
#include "GameDatabase/Load.h"
#include "Search/Search.h"
#ifndef __ANDROID__
#include <future>
#include "Search/UafTree.h"
#include "Search/EventSearch.h"
#endif

namespace {

using Clock = std::chrono::steady_clock;

void loadDatabase(const std::filesystem::path& path)
{
  loadUmaShowDatabase(path);
  SearchResult::initNormDistributionCdfTable();
}

#ifndef __ANDROID__
std::filesystem::path bundledModel;
std::unique_ptr<Model> cachedModel;

Model* loadModel(const std::filesystem::path& path)
{
  static std::filesystem::path loaded;
  static std::filesystem::file_time_type modified;
  if (!std::filesystem::is_regular_file(path))
    throw std::runtime_error("未找到 UAF 模型文件");
  const auto timestamp = std::filesystem::last_write_time(path);
  if (!cachedModel || loaded != path || modified != timestamp)
  {
    cachedModel = std::make_unique<Model>(path);
    loaded = path;
    modified = timestamp;
  }
  return cachedModel.get();
}
#endif

std::string actionLabel(const Action& action, const Game& game)
{
  if (action.train == TRA_outgoing && game.lianghua_type &&
      game.persons[game.lianghua_personId].friendOrGroupCardStage >= 2 &&
      game.lianghua_outgoingUsed < 5)
    return "凉花外出";
  return action.toString();
}

json actionJson(const Game& game, int id, int visits, double mean, double deviation,
                double value, double best)
{
  const auto action = Action::intToAction(id);
  json item = {
    {"id", id}, {"label", actionLabel(action, game)}, {"type", 0},
    {"train", action.train}, {"xiangtanType", action.xiangtanType},
    {"overdrive", false}, {"searches", visits},
    {"scoreMean", mean}, {"scoreStdev", deviation},
    {"value", value}, {"deltaFromBest", std::max(0., best - value)},
  };
  if (action.train < 5)
  {
    Game preview = game;
    preview.xiangtanAndRecalculate(action.xiangtanType, false);
    item["trainValue"] = preview.trainValue[action.train];
    item["trainVitalChange"] = preview.trainVitalChange[action.train];
    item["failRate"] = preview.failRate[action.train];
    item["uafTrainLevelGain"] = preview.linkedRankGains(action.train);
  }
  return item;
}

json analyze(const json& request)
{
  const auto start = Clock::now();
  Game game{};
  const auto& state = request.at("state");
  const bool event = state.contains("uafEventSearch");
  game.loadGameFromJson(state, event);
  const DeckEvents deck(state);
  game.deckEvents = &deck;
  if (event && state.value("isRacing", false)) game.isRacingTurn[game.turn] = true;
  auto options = request.value("options", json::object());
  const int samples = std::clamp(options.value("searchSingleMax", 4096), 1, 65536);
  const int threads = std::clamp(options.value("threadNum", 8), 1, std::min(samples, 32));
  const double radical = std::clamp(options.value("radicalFactor", 3.0), 0.0, 20.0);
  const double cpuct = std::clamp(options.value("searchCpuct", 1.0), 0.0, 50.0);
  const int depth = std::clamp(options.value("maxDepth", 2), 1, TOTAL_TURN);
  const auto seed = request.value("seed", std::uint64_t(std::random_device{}()));
  game.eventStrength = std::clamp(options.value<int>("eventStrength", game.eventStrength), 0, 1000);
  if (options.contains("scorePtRate"))
    game.setPtScoring(std::clamp(options.at("scorePtRate").get<double>(), 0., 20.), game.isQieZhe);

  if (options.contains("uafTargets")) game.setTargets(options.at("uafTargets"));
  else {
    // Existing clients provide displayed units directly, including custom
    // targets outside the trained grid. Keep their full-simulation fallback.
    const char* keys[] = {"targetSpeed", "targetStamina", "targetPower", "targetGuts", "targetWisdom"};
    for (int i = 0; i < 5; ++i) {
      const int target = std::clamp(options.value(keys[i], 0), 0, 3000);
      if (Game::internalStat(target) < game.fiveStatusLimit[i]) game.fiveStatusTarget[i] = target;
    }
  }
  const bool hasTarget = std::any_of(std::begin(game.fiveStatusTarget), std::end(game.fiveStatusTarget),
    [](int v) { return v > 0; });

  const auto inGrid = [](int v, int low, int high) {
    return v == 0 || (v >= low && v <= high && v % 100 == 0);
  };
  const auto& goal = game.fiveStatusTarget;
  const bool supported = !goal[0] && !goal[2] && !goal[4] &&
    inGrid(goal[1], 600, 1400) && inGrid(goal[3], 1000, 1500);
  const std::string modelPath = options.value("modelPath", "");
  std::string resolved;
  std::string fallback;
  auto search = [&](Model* model) {
#ifndef __ANDROID__
    const std::string mode = options.value("uafSearchMode", "auto");
    if (model && (mode == "tree" ||
                  (mode == "auto" && model->inputWidth() >= NNINPUT_CHANNELS_V2)))
    {
      uaf_tree::Options tree;
      tree.width = model->inputWidth();
      // Old critics cannot value a cap. Event branches still need a policy.
      tree.rollToEnd = hasTarget && (!supported || tree.width != NNINPUT_CHANNELS_V3);
      tree.budget = std::clamp(options.value("uafTreeBudget", tree.budget), 64, 4096);
      tree.candidates = std::clamp(options.value("uafTreeCandidates", tree.candidates), 2, 16);
      tree.depth = std::clamp(options.value("uafTreeDepth", tree.depth), 1, 16);
      tree.cpuct = cpuct;
      auto infer = [&](float* x, float* y, int rows) {
        const int size = (rows + threads - 1) / threads;
        std::vector<std::future<void>> tasks;
        for (int i = size; i < rows; i += size) {
          tasks.emplace_back(std::async(std::launch::async, [&, i] {
            model->evaluate(x + i * tree.width, y + i * NNOUTPUT_CHANNELS_V1, std::min(size, rows - i));
          }));
        }
        model->evaluate(x, y, size);
        for (auto& task : tasks) task.get();
      };
      uaf_tree::Root root{&game, seed};
      if (request.at("state").contains("raceGrades")) {
        root.step = [](Game& board, int&, Action action, std::mt19937_64& rng) {
          board.applyTrainingAndNextTurn(rng, action);
          if (!board.isEnd()) board.canRace = board.raceGrades[board.turn] > 0;
        };
      }
      if (event) {
        const auto& branch = state.at("uafEventSearch");
        tree.budget = 64;
        const auto values = uaf_tree::evaluateEvents(
          branch, game, 0, tree, [](int) { return 0; },
          [&](Game& board, int) {
            if (board.turn != game.turn) board.canRace = board.raceGrades[board.turn] > 0;
          },
          [](Game& board, int&, Action action, std::mt19937_64& rng) {
            board.applyTrainingAndNextTurn(rng, action);
            if (!board.isEnd()) board.canRace = board.raceGrades[board.turn] > 0;
          }, infer);
        json scores = json::array();
        for (size_t i = 0; i < values.size(); i += 3) scores.push_back(values[i]);
        return json{{"ok", true}, {"id", request.value("id", "")}, {"scenarioId", 7},
          {"turn", game.turn}, {"backend", "onnx"}, {"eventScores", std::move(scores)}};
      }
      if (mode == "auto" && tree.width == NNINPUT_CHANNELS_V3) {
        const int left = int(std::count(game.isRacingTurn + game.turn, game.isRacingTurn + TOTAL_TURN, false));
        if (left > 4) {
          SearchParam param;
          param.maxRadicalFactor = 3.;
          Evaluator evaluator(model, 1);
          evaluator.gameInput[0] = game;
          evaluator.evaluateSelf(1, param);
          const Action action = evaluator.actionResults[0];
          if (!game.isLegal(action)) throw std::runtime_error("模型未返回合法动作");
          const int id = action.toInt();
          // The critic estimates the current board, not each alternative.
          const auto value = Evaluator::extractValueFromNNOutputBuf(evaluator.outputBuf.data());
          const auto mean = value.scoreMean;
          const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start);
          options["uafSearchMode"] = "policy";
          return json{
            {"ok", true}, {"id", request.value("id", "")}, {"scenarioId", 7},
            {"turn", game.turn}, {"gameStage", 1}, {"bestActionId", id},
            {"bestAction", actionLabel(action, game)}, {"bestValue", mean}, {"predictedScore", mean},
            {"actions", json::array({actionJson(game, id, 0, mean, std::abs(value.scoreStdev), mean, mean)})},
            {"backend", "onnx"}, {"modelLoaded", true}, {"modelPath", modelPath},
            {"resolvedModelPath", resolved}, {"inferenceProvider", "cpu"}, {"fallbackReason", fallback},
            {"searchStats", {{"simulations", 0}, {"nodes", 0}, {"elapsedMs", elapsed.count()}}},
            {"options", options},
          };
        }
        tree.budget = 64;
        tree.finish = 5;
      }
      const auto result = uaf_tree::run({root}, tree, infer).front();
      const double best = result.actions.at(result.best).mean;
      json actions = json::array();
      for (int id = 0; id < NNOUTPUT_CHANNELS_POLICY_V1; ++id) {
        const auto& a = result.actions[id];
        if (!a.visits) continue;
        auto item = actionJson(game, id, a.visits, a.mean, a.stdev, a.mean, best);
        item["prior"] = a.prior;
        item["treeFinalist"] = a.finalist;
        actions.push_back(std::move(item));
      }
      std::stable_sort(actions.begin(), actions.end(), [&](const json& a, const json& b) {
        if (a.at("id") == result.best || b.at("id") == result.best)
          return a.at("id") == result.best && b.at("id") != result.best;
        if (a.at("treeFinalist") != b.at("treeFinalist")) return a.at("treeFinalist") == true;
        return a.at("value") > b.at("value");
      });
      options["uafSearchMode"] = "tree";
      options["uafTreeBudget"] = tree.budget;
      options["uafTreeDepth"] = tree.depth;
      options["uafTreeCandidates"] = tree.candidates;
      const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start);
      return json{
        {"ok", true}, {"id", request.value("id", "")}, {"scenarioId", 7},
        {"turn", game.turn}, {"gameStage", 1}, {"bestActionId", result.best},
        {"bestAction", actionLabel(Action::intToAction(result.best), game)}, {"bestValue", best},
        {"predictedScore", best}, {"actions", std::move(actions)},
        {"backend", "onnx"}, {"modelLoaded", true}, {"modelPath", modelPath},
        {"resolvedModelPath", resolved}, {"inferenceProvider", "cpu"}, {"fallbackReason", fallback},
        {"searchStats", {{"simulations", result.simulations}, {"nodes", result.nodes},
          {"maxDepth", result.maxDepth}, {"terminal", result.terminal}, {"elapsedMs", elapsed.count()}}},
        {"options", options},
      };
    }
#endif
    if (event) throw std::runtime_error("事件推荐需要本地 UAF 树搜索模型");
    options["uafSearchMode"] = "classic";
    // A full UAF board has over 40 choices. Start with one group per legal
    // action, then let UmaAi allocate the remaining ONNX budget adaptively.
    const int defaultGroup = model ? std::clamp(samples / 64, 16, 64) : 128;
    const int group = std::clamp(options.value("searchGroupSize", defaultGroup),
      threads, std::min(samples, 4096));
    const int total = std::clamp(options.value("searchTotalMax", model ? samples : 0), 0, 10000000);
    SearchParam param(samples, total, group, cpuct, model ? depth : TOTAL_TURN, radical);
    const int batchSize = model ? std::min((group + threads - 1) / threads, 64) : 1;
    Search engine(model, batchSize, threads, param);
    std::mt19937_64 random(seed);
    const Action best = engine.runSearch(game, random);
    const auto& bestScore = engine.allActionResults.at(best.toInt()).lastCalculate;
    json actions = json::array();
    int simulations = 0;
    for (int id = 0; id < Action::MAX_ACTION_TYPE; ++id)
    {
      const auto& result = engine.allActionResults[id];
      if (!result.isLegal) continue;
      simulations += result.num;
      const auto& score = result.lastCalculate;
      actions.push_back(actionJson(game, id, result.num, score.scoreMean, score.scoreStdev,
                                   score.value, bestScore.value));
    }
    std::stable_sort(actions.begin(), actions.end(), [](const json& a, const json& b) {
      return a.at("value") > b.at("value");
    });
    const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start);
    options["searchSingleMax"] = engine.param.searchSingleMax;
    options["searchGroupSize"] = engine.param.searchGroupSize;
    options["searchTotalMax"] = total;
    options["threadNum"] = threads;
    options["radicalFactor"] = radical;
    options["maxDepth"] = param.maxDepth;
    return json{
      {"ok", true}, {"id", request.value("id", "")}, {"scenarioId", 7},
      {"turn", game.turn}, {"gameStage", 1}, {"bestActionId", best.toInt()},
      {"bestAction", actionLabel(best, game)}, {"bestValue", bestScore.value},
      {"predictedScore", bestScore.scoreMean}, {"actions", std::move(actions)},
      {"backend", model ? "onnx" : "builtin"}, {"modelLoaded", model != nullptr},
      {"modelPath", modelPath}, {"resolvedModelPath", model ? resolved : ""},
      {"inferenceProvider", "cpu"}, {"fallbackReason", fallback},
      {"searchStats", {{"simulations", simulations}, {"nodes", 0}, {"elapsedMs", elapsed.count()}}},
      {"options", options},
    };
  };
#ifndef __ANDROID__
  if (!event && game.isIll)
    fallback = "本回合使用包含治病的完整模拟";
  else
  {
    try
    {
      const auto path = modelPath.empty() ? bundledModel : std::filesystem::u8path(modelPath);
      resolved = path.u8string();
      Model* model = loadModel(path);
      if (!event && hasTarget && (!supported || model->inputWidth() != NNINPUT_CHANNELS_V3))
        fallback = "模型不支持该目标，按设定模拟至终局";
      else return search(model);
    }
    catch (const std::exception& error)
    {
      if (event) throw;
      fallback = std::string("UAF 模型不可用，已改用内置模拟。") + error.what();
    }
  }
#endif
  return search(nullptr);
}

json handle(const std::string& line)
{
  std::string id;
  try
  {
    const auto request = json::parse(line);
    id = request.value("id", "");
    return analyze(request);
  }
  catch (const std::exception& error)
  {
    return {{"ok", false}, {"id", id}, {"error", error.what()}};
  }
  catch (const std::string& error)
  {
    return {{"ok", false}, {"id", id}, {"error", error}};
  }
  catch (...)
  {
    return {{"ok", false}, {"id", id}, {"error", "UAF 推荐计算失败"}};
  }
}

} // namespace

#ifdef __ANDROID__
#include <jni.h>

extern "C" JNIEXPORT jstring JNICALL
Java_io_github_mikumifa_umashow_MonitorPlugin_analyzeUafTurn(
  JNIEnv* env, jclass, jstring database, jstring request)
{
  const char* path = env->GetStringUTFChars(database, nullptr);
  const char* input = env->GetStringUTFChars(request, nullptr);
  json result;
  try
  {
    static bool ready = false;
    if (!ready)
    {
      loadDatabase(path);
      ready = true;
    }
    result = handle(input);
  }
  catch (const std::exception& error)
  {
    result = {{"ok", false}, {"error", error.what()}};
  }
  env->ReleaseStringUTFChars(database, path);
  env->ReleaseStringUTFChars(request, input);
  return env->NewStringUTF(result.dump(-1, ' ', true, json::error_handler_t::replace).c_str());
}
#else
void writeResponse(const json& result)
{
  std::cout << "UMASHOW_JSON:" << result.dump(-1, ' ', false, json::error_handler_t::replace) << std::endl;
}

#ifdef _WIN32
int wmain(int argc, wchar_t** argv)
#else
int main(int argc, char** argv)
#endif
{
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);
  try
  {
    if (argc < 2) throw std::runtime_error("缺少 UmaShow 数据文件路径");
    loadDatabase(argv[1]);
    bundledModel = std::filesystem::absolute(argv[0]).parent_path() / "UAF-V3-D256-ppo.onnx";
    writeResponse({{"ok", true}, {"type", "ready"}, {"scenarioId", 7}});
  }
  catch (const std::exception& error)
  {
    writeResponse({{"ok", false}, {"type", "fatal"}, {"error", error.what()}});
    return 1;
  }
  std::string line;
  while (std::getline(std::cin, line))
    if (!line.empty()) writeResponse(handle(line));
  // Release the ORT environment before runtime static mutexes are destroyed.
  cachedModel.reset();
}
#endif
