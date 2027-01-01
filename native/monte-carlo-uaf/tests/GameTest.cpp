// Run from native/monte-carlo-uaf, no game database, search or ONNX runtime needed.
// MSVC Developer Prompt:
//   cl /nologo /std:c++17 /utf-8 /EHsc /I../monte-carlo-larc/External tests/GameTest.cpp NeuralNet/HandwrittenLogic.cpp NeuralNet/NNInput.cpp Search/SearchParam.cpp Game/Action.cpp Game/Game.cpp Game/Person.cpp GameDatabase/GameConstants.cpp GameDatabase/KnownSupportCards.cpp SupportCard/CardEffect.cpp /Fe:GameTest.exe && GameTest.exe
// Linux:
//   c++ -std=c++17 -I../monte-carlo-larc/External tests/GameTest.cpp NeuralNet/HandwrittenLogic.cpp NeuralNet/NNInput.cpp Search/SearchParam.cpp Game/Action.cpp Game/Game.cpp Game/Person.cpp GameDatabase/GameConstants.cpp GameDatabase/KnownSupportCards.cpp SupportCard/CardEffect.cpp -o GameTest && ./GameTest
#include "../Game/Game.h"
#include "../NeuralNet/Evaluator.h"
#include "../Search/SearchParam.h"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {

#define CHECK(expr) do { if (!(expr)) throw std::runtime_error( \
  std::string(__func__) + " line " + std::to_string(__LINE__) + " " #expr); } while (false)

// Empty blue board, neutral mood, no support multipliers or risk of failure.
Game board()
{
  Game game{};
  game.vital = game.maxVital = 100;
  game.motivation = 3;
  game.persons[6].setNonCard(PersonType_lishizhang);
  std::fill_n(game.fiveStatus, 5, 100);
  std::fill_n(game.fiveStatusLimit, 5, 2000);
  for (auto& lineup : game.personDistribution) std::fill_n(lineup, 5, -1);
  for (auto& ranks : game.uaf_trainingLevel) std::fill_n(ranks, 5, 1);
  return game;
}

void linksAndCamp()
{
  auto game = board();
  game.uaf_trainingColor[TRA_wiz] = 1;
  game.calculateTrainingValue();
  CHECK(game.trainVitalChange[TRA_speed] == -17);
  CHECK(game.trainVitalChange[TRA_wiz] == -15);
  CHECK(game.trainValue[TRA_speed][TRA_stamina] == 1);

  game.uaf_xiangtanRemain = 1;
  game.frame.levelGains[TRA_wiz] = 7;
  game.xiangtanAndRecalculate(XT_rb, false);
  CHECK(game.uaf_xiangtanRemain == 0);
  CHECK(game.uaf_trainLevelGain[TRA_wiz] == 7);
  CHECK(game.trainVitalChange[TRA_speed] == -18);
  CHECK(game.trainValue[TRA_speed][TRA_speed] == 15); // floor(12 * 1.30)

  game.turn = 36; // Camp sets the main base to level 5, not the linked sport.
  game.calculateTrainingValue();
  CHECK(game.trainValue[TRA_speed][TRA_speed] == 22); // floor(16 * 1.40)
  CHECK(game.trainValue[TRA_speed][TRA_stamina] == 1);
  game.uaf_trainingLevel[0][TRA_stamina] = 50;
  game.calculateTrainingValue();
  CHECK(game.trainValue[TRA_speed][TRA_stamina] == 3);
  CHECK(game.trainVitalChange[TRA_speed] == -18);
}

void summerCampStories()
{
  auto game = board();
  std::mt19937_64 rng(711);
  // Isolate the fixed stories from the draws on the first day after camp.
  game.events.extraSeen = true;
  game.events.fixedTurns.set(40);
  game.events.fixedTurns.set(64);
  game.turn = 37;
  game.checkEventAfterTrain(rng);
  for (auto stat : game.fiveStatus) CHECK(stat == 100);
  game.checkEventAfterTrain(rng);
  CHECK(game.turn == 39);
  for (int i = 0; i < 5; ++i)
    CHECK(game.fiveStatus[i] == (i == TRA_power ? 110 : 100));
  const auto before = game;
  game.checkEventAfterTrain(rng);
  CHECK(game.turn == 40);
  int changed = 0;
  for (int i = 0; i < 5; ++i) {
    const int delta = game.fiveStatus[i] - before.fiveStatus[i];
    CHECK(delta == 0 || delta == 5);
    if (delta) ++changed;
  }
  CHECK(changed == 3 && game.skillPt == 0);

  game.turn = 62;
  std::fill_n(game.fiveStatus, 5, 1400);
  game.checkEventAfterTrain(rng);
  for (auto stat : game.fiveStatus) CHECK(stat == 1400);
  game.checkEventAfterTrain(rng);
  CHECK(game.turn == 64 && game.skillPt == 0);
  // Above 1200, +5 gives two displayed points (four internal units).
  const auto count = [&](int value) {
    return std::count(game.fiveStatus, game.fiveStatus + 5, value);
  };
  CHECK(count(1404) == 3 && count(1400) == 2);

  // Crossing from 1196 by five grants the minimum one point over 1200.
  game.turn = 39;
  std::fill_n(game.fiveStatus, 5, 1196);
  game.checkFixedEvents(rng);
  CHECK(count(1202) == 3 && count(1196) == 2);
}

void lockedTraining()
{
  auto game = board();
  std::fill_n(game.enabledTrainings, 5, false);
  game.enabledTrainings[TRA_speed] = true;
  game.calculateTrainingValue();
  CHECK(game.isLegal({TRA_speed, XT_none}));
  CHECK(!game.isLegal({TRA_stamina, XT_none}));
  CHECK(game.trainVitalChange[TRA_speed] == -15);
  CHECK(game.trainValue[TRA_speed][TRA_speed] == 12);
  CHECK(game.trainValue[TRA_speed][TRA_stamina] == 0);
  CHECK(game.trainValue[TRA_speed][5] == 6);
  std::mt19937_64 rng(0);
  CHECK(game.applyTraining(rng, {TRA_speed, XT_none}));
  CHECK(game.uaf_trainingLevel[0][TRA_speed] == 4);
  CHECK(game.uaf_trainingLevel[0][TRA_stamina] == 1);
}

void competition(int wins, bool link, int statGain)
{
  auto game = board();
  game.isLinkUma = link;
  game.vital = 50;
  // Second meet needs rank 20. Exercise both sides of the exact threshold.
  for (int i = 0; i < 15; ++i)
    game.uaf_trainingLevel[i / 5][i % 5] = i < wins ? 20 : 19;
  game.uaf_runCompetition(1);
  for (int i = 0; i < 15; ++i)
    CHECK(game.uaf_winHistory[1][i / 5][i % 5] == (i < wins));
  for (auto stat : game.fiveStatus) CHECK(stat == 100 + statGain);
  CHECK(game.uaf_xiangtanRemain == 3);
  CHECK(game.vital == (wins >= 12 ? 65 : 50));
  CHECK(game.motivation == (wins >= 12 ? 4 : 3));
  CHECK(game.persons[6].friendship == (wins >= 12 ? 5 : 0));
  CHECK(game.skillPt == (wins >= 12 ? 50 : 40));
}

void clinicAndRace()
{
  auto game = board();
  game.vital = 50;
  game.uaf_buffNum[0] = 1;
  const Action clinic = Action::intToAction(53);
  CHECK(clinic.train == TRA_cure && clinic.toInt() == 53);
  CHECK(!game.isLegal(clinic));
  game.isIll = true;
  game.failureRateBias = 2;
  game.turn = 36;
  CHECK(!game.isLegal(clinic));
  game.turn = 40;
  CHECK(game.isLegal(clinic));
  // Fixed mt19937_64 seeds cover both branches of the 80% cure roll.
  auto failed = game;
  std::mt19937_64 miss(0);
  CHECK(failed.applyTraining(miss, clinic));
  CHECK(failed.vital == 70 && failed.isIll && failed.failureRateBias == 2);
  std::mt19937_64 rng(1);
  CHECK(game.applyTraining(rng, clinic));
  CHECK(game.vital == 70);
  CHECK(!game.isIll && game.failureRateBias == 0);
  CHECK(game.uaf_buffNum[0] == 1);
  game.calculateTrainingValue();
  CHECK(game.uaf_trainLevelGain[TRA_speed] == 6);

  game.saihou = 25;
  game.runRace(3, 45);
  CHECK(game.skillPt == 56);
  for (auto stat : game.fiveStatus) CHECK(stat == 103);
  CHECK(game.vital == 70);
}

Game policyBoard(int turn)
{
  auto game = board();
  game.turn = turn;
  game.ptScoreRate = 2;
  for (int t : {11, 73, 75, 77}) game.isRacingTurn[t] = true;
  // Speed is the only blue sport. The board allows all nine conversions.
  game.uaf_trainingColor[1] = game.uaf_trainingColor[2] = 1;
  game.uaf_trainingColor[3] = game.uaf_trainingColor[4] = 2;
  game.calculateTrainingValue();
  return game;
}

double score(const Game& game, TrainActionTypeEnum train, XiangtanTypeEnum xt = XT_none)
{
  return Evaluator::handWrittenScores(game).at(Action{train, xt}.toInt());
}

void policyLegality()
{
  const double unavailable = -std::numeric_limits<double>::infinity();
  for (const int turn : {0, 23, 38, 60, 71, 76}) {
    auto game = policyBoard(turn);
    game.isIll = true;
    for (int uses = 0; uses <= 3; ++uses) {
      game.uaf_xiangtanRemain = uses;
      const auto values = Evaluator::handWrittenScores(game);
      for (int i = 0; i < Action::MAX_ACTION_TYPE; ++i) {
        const Action action = Action::intToAction(i);
        CHECK(action.toInt() == i);
        CHECK(game.isLegal(action) ? std::isfinite(values[i]) : values[i] == unavailable);
      }
      const auto best = Evaluator::handWrittenStrategy(game);
      CHECK(game.isLegal(best));
      CHECK(values[best.toInt()] == *std::max_element(values.begin(), values.end()));
      CHECK(game.uaf_xiangtanRemain == uses && game.uaf_trainingColor[TRA_speed] == 0);
    }
  }
  for (const int turn : {11, 77, 78}) {
    auto game = policyBoard(turn);
    game.isRacing = turn != TOTAL_TURN;
    for (double value : Evaluator::handWrittenScores(game)) CHECK(value == unavailable);
    CHECK(Evaluator::handWrittenStrategy(game).train < 0);
  }
}

void softCaps()
{
  auto game = board();
  game.setTargets({0, 1000, 0, 1500, 0});
  CHECK(Game::internalStat(1300) == 1400);
  const auto& score = GameConstants::FiveStatusFinalScore;
  double expected = score[1000];
  for (int i = 0; i < 7; ++i) {
    const int lo = Game::internalStat(1000 + i * 100);
    const int hi = Game::internalStat(1100 + i * 100);
    const double ratio = std::max(1, 5 - i) * .1;
    CHECK(std::abs(game.retainedGain(1, lo, hi-lo) - ratio) < 1e-8);
    expected += ratio * (score[hi] - score[lo]);
    CHECK(std::abs(Game::statUtility(hi, 1000) - expected) < 1e-8);
    CHECK(Game::statUtility(hi, 0) == score[hi]);
  }
  game.fiveStatus[1] = 1600;
  CHECK(game.statusScore(1) == std::round(Game::statUtility(1600, 1000)));
  const int before = game.finalScore();
  game.skillPt += 100;
  game.hintPt += 10;
  CHECK(game.finalScore() == before + 220);
  game.setPtScoring(GameConstants::ScorePtRate, true);
  CHECK(game.finalScore() == before + 242);
  game.hintPt += 250;
  CHECK(game.finalScore() == before + 242 && game.skillPt == 100);
  for (int bad : {-1, 500, 850, 1500}) {
    bool rejected = false;
    try { game.setTargets({0, bad, 0, 0, 0}); }
    catch (const std::invalid_argument&) { rejected = true; }
    CHECK(rejected);
  }
}

void previewFeatures()
{
  static_assert(NNINPUT_CHANNELS_V1 == 1121 && NNINPUT_CHANNELS_V2 == 2249);
  SearchParam param(16, 3);
  auto game = policyBoard(23);
  for (int i = 0; i < 6; ++i) {
    game.persons[i].personType = PersonType_card;
    game.persons[i].cardParam.isDBCard = true;
  }
  // 46 blue ranks, 2 already qualified. Converting both other colors to
  // blue gains 15 ranks, qualifies 3 sports and crosses the 50-rank heat.
  const int blue[] = {9, 8, 9, 10, 10};
  std::copy_n(blue, 5, game.uaf_trainingLevel[0]);
  for (int i = 0; i < 5; ++i) game.frame.levelGains[i] = i + 1;
  game.uaf_xiangtanRemain = 2;
  game.calculateTrainingValue();
  std::array<float, NNINPUT_CHANNELS_V1> v1;
  std::array<float, NNINPUT_CHANNELS_V2> v2;
  std::array<float, NNINPUT_CHANNELS_V3> v3;
  auto encode = [&] {
    game.getNNInputV1(v1.data(), param);
    game.getNNInputV2(v2.data(), param);
    auto conditioned = game;
    conditioned.setTargets({0, 900, 0, 1200, 0});
    conditioned.getNNInputV3(v3.data(), param);
    CHECK(std::equal(v2.begin(), v2.end(), v3.begin()));
    CHECK(v3[NNINPUT_CHANNELS_V2 + 6] == 1 && v3[NNINPUT_CHANNELS_V2 + 24] == 0);
    CHECK(std::equal(v1.begin(), v1.end(), v2.begin()));
    for (int id = 0; id < 50; ++id) {
      const auto action = Action::intToAction(id);
      const auto* row = v2.data() + NNINPUT_CHANNELS_V1 + id * NNINPUT_PREVIEW_CHANNELS_V2;
      CHECK(v1[NNINPUT_POLICY_OFFSET_V1 + id] == float(game.isLegal(action)));
      if (!game.isLegal(action)) {
        CHECK(std::all_of(row, row + 20, [](float x) { return x == 0; }));
        continue;
      }
      auto after = game;
      after.xiangtanAndRecalculate(action.xiangtanType, false);
      const int t = action.train;
      for (int i = 0; i < 6; ++i) CHECK(row[i] == after.trainValue[t][i] * 0.02f);
      CHECK(row[6] == after.trainVitalChange[t] * 0.05f);
      CHECK(row[7] == after.failRate[t] * 0.01f);
      for (int c = 0; c < 3; ++c) CHECK(row[8 + c] == float(after.uaf_trainingColor[t] == c));
      CHECK(row[19] == (game.uaf_xiangtanRemain - after.uaf_xiangtanRemain) * 0.5f);
    }
  };
  encode();
  const auto* allBlue = v2.data() + NNINPUT_CHANNELS_V1 + XT_b * 5 * NNINPUT_PREVIEW_CHANNELS_V2;
  for (int i = 0; i < 5; ++i) CHECK(allBlue[11 + i] == (i + 1) * 0.1f);
  CHECK(allBlue[16] == 0.6f && allBlue[17] == 5.f / 15 && allBlue[18] == 1);
  CHECK(game.uaf_xiangtanRemain == 2 && game.uaf_trainingColor[1] == 1);

  std::fill_n(game.enabledTrainings, 5, false);
  game.enabledTrainings[0] = true;
  game.calculateTrainingValue();
  encode();
  CHECK(allBlue[11] == 0.1f);
  for (int i = 1; i < 5; ++i) CHECK(allBlue[11 + i] == 0);
  CHECK(allBlue[16] == 0.2f && allBlue[17] == 3.f / 15 && allBlue[18] == 0);

  game.turn = 76;
  game.uaf_trainingLevel[0][0] = 99;
  game.frame.levelGains[0] = 7;
  game.calculateTrainingValue();
  encode();
  CHECK(allBlue[11] == 0.1f && allBlue[16] == 0 && allBlue[17] == 1);
  game.uaf_xiangtanRemain = 0;
  encode();
  CHECK(std::all_of(allBlue, allBlue + 20, [](float x) { return x == 0; }));
}

void expiringResources()
{
  // Compare an action including consultation to the same action on the
  // already converted board. Only the opportunity cost should differ.
  for (const int turn : {9, 10, 76}) {
    auto game = policyBoard(turn);
    game.uaf_xiangtanRemain = 1;
    const double paid = score(game, TRA_speed, XT_rb);
    game.xiangtanAndRecalculate(XT_rb, false);
    const double converted = score(game, TRA_speed);
    if (turn == 9) CHECK(paid < converted);
    else CHECK(std::abs(paid - converted) < 1e-8); // debut or final race next
  }

  auto last = policyBoard(76);
  last.vital = 60;
  last.calculateTrainingValue();
  const double train = score(last, TRA_speed);
  const double rest = score(last, TRA_rest);
  CHECK(train > rest);
  last.vital = 100;
  CHECK(score(last, TRA_rest) == rest);
  last.trainVitalChange[TRA_speed] = 0;
  last.uaf_trainLevelGain[TRA_speed] = 15;
  // Hold observed gains constant to isolate the cost of consuming a heat.
  last.uaf_buffNum[0] = 1;
  CHECK(std::abs(train - score(last, TRA_speed)) < 1e-8);

  auto early = policyBoard(17);
  early.failRate[TRA_speed] = 100;
  const double failed = score(early, TRA_speed);
  early.uaf_buffNum[0] = 1;
  CHECK(score(early, TRA_speed) < failed);
}

void meetAndHeat()
{
  // A single speed training qualifies one more sport, at the same cost.
  auto meetValue = [](int qualified) {
    auto game = policyBoard(23);
    game.uaf_trainingLevel[0][0] = 9;
    for (int sport = 1; sport < 15; ++sport)
      game.uaf_trainingLevel[sport / 5][sport % 5] = sport <= qualified ? 12 : 1;
    game.calculateTrainingValue();
    return score(game, TRA_speed);
  };
  // The heuristic values closing gaps, without a second fixed 12/15 bonus.
  CHECK(meetValue(11) == meetValue(10));
  CHECK(meetValue(14) == meetValue(13));

  auto game = policyBoard(17);
  std::fill_n(game.uaf_trainingLevel[0], 5, 10);
  game.uaf_trainingLevel[0][4] = 6;
  game.calculateTrainingValue();
  const double reaches49 = score(game, TRA_speed);
  ++game.uaf_trainingLevel[0][4];
  game.calculateTrainingValue();
  CHECK(score(game, TRA_speed) > reaches49);

  game.uaf_trainingColor[TRA_wiz] = 0;
  std::fill_n(game.enabledTrainings, 5, false);
  game.enabledTrainings[TRA_speed] = true;
  game.calculateTrainingValue();
  const double locked = score(game, TRA_speed);
  game.uaf_trainLevelGain[TRA_wiz] += 10;
  CHECK(score(game, TRA_speed) == locked);
  CHECK(!std::isfinite(score(game, TRA_wiz)));

  // Only the effective gain up to rank 100 counts.
  game.uaf_trainingLevel[0][TRA_speed] = 99;
  game.calculateTrainingValue();
  game.uaf_trainLevelGain[TRA_speed] = 1;
  const double reaches100 = score(game, TRA_speed);
  game.uaf_trainLevelGain[TRA_speed] = 7;
  CHECK(score(game, TRA_speed) == reaches100);
}

void terminalObjective()
{
  auto perfect = board();
  perfect.turn = 77;
  perfect.isRacing = true;
  perfect.ptScoreRate = 2;
  for (auto& meet : perfect.uaf_winHistory)
    for (auto& ranks : meet) std::fill_n(ranks, 5, true);
  for (auto& color : perfect.uaf_trainingLevel) std::fill_n(color, 5, 70);
  const auto qualified = perfect;
  auto missed = perfect;
  missed.uaf_winHistory[4][0][0] = false;
  missed.uaf_haveLose = true;
  // Changing the win record alone never changes the objective.
  CHECK(perfect.finalScore() == missed.finalScore());
  std::mt19937_64 a(4), b(4);
  perfect.checkFixedEvents(a);
  missed.checkFixedEvents(b);
  for (int i = 0; i < 5; ++i)
    CHECK(perfect.fiveStatus[i] == missed.fiveStatus[i] + 25);
  // URA final + reporter + UAF result + character ending.
  CHECK(perfect.skillPt == 80 + 5 + 140 + 20);
  CHECK(missed.skillPt == 80 + 5 + 90 + 20);
  CHECK(perfect.skillPt == missed.skillPt + 50);
  CHECK(perfect.skillScore == missed.skillScore);
  CHECK(perfect.finalScore() > missed.finalScore());

  // With the win record held at 75, every color needs 350 for the higher hint.
  for (int color = 0; color < 3; ++color) {
    auto below = qualified;
    --below.uaf_trainingLevel[color][0];
    std::mt19937_64 rng(4);
    below.checkFixedEvents(rng);
    CHECK(perfect.skillPt == below.skillPt);
    CHECK(perfect.hintPt == below.hintPt + 40);
    CHECK(perfect.finalScore() == below.finalScore());
  }
  std::copy_n(missed.fiveStatus, 5, perfect.fiveStatus);
  perfect.skillPt = missed.skillPt;
  CHECK(perfect.finalScore() == missed.finalScore());
}

void lastPacketRewards()
{
  // Snapshot before the final reward queue, with 45% race bonus and a
  // completed SSR friend chain. The last packet precedes skill purchases.
  auto game = board();
  game.turn = 77;
  game.isRacing = true;
  game.saihou = 45;
  game.skillPt = 3448;
  game.persons[7].friendship = 90;
  game.lianghua_type = 1;
  game.lianghua_personId = 0;
  game.lianghua_statusBonus = 1.25;
  game.lianghua_outgoingUsed = 5;
  game.persons[0].friendOrGroupCardStage = 2;
  for (auto& meet : game.uaf_winHistory)
    for (auto& ranks : meet) std::fill_n(ranks, 5, true);
  const int initial[] = {1713, 1223, 1258, 1464, 1031};
  const int caps[] = {1713, 1500, 1526, 1561, 1307};
  const int expected[] = {1713, 1261, 1296, 1502, 1147};
  const auto internal = [](int value) { return value + std::max(0, value - 1200); };
  for (int i = 0; i < 5; ++i) {
    game.fiveStatus[i] = internal(initial[i]);
    game.fiveStatusLimit[i] = internal(caps[i]);
  }
  std::mt19937_64 rng(8);
  game.checkEventAfterTrain(rng);
  CHECK(game.isEnd());
  CHECK(game.skillPt == 3448 + 116 + 20 + 140 + 56 + 20);
  for (int i = 0; i < 5; ++i)
    CHECK(game.fiveStatus[i] == internal(expected[i]));
}

void nonTrainingPolicy()
{
  auto game = policyBoard(40);
  game.raceGrades[40] = 4;
  const double open = score(game, TRA_race);
  game.raceGrades[40] = 1;
  const double gradeOne = score(game, TRA_race);
  CHECK(gradeOne > open);
  game.saihou = 25;
  CHECK(score(game, TRA_race) > gradeOne);
  game.canRace = false;
  CHECK(!std::isfinite(score(game, TRA_race)));
  CHECK(!std::isfinite(score(game, TRA_cure)));
  game.isIll = true;
  CHECK(score(game, TRA_cure) > score(game, TRA_rest));
  game.turn = 36;
  CHECK(!std::isfinite(score(game, TRA_cure)));
  CHECK(!std::isfinite(score(game, TRA_outgoing)));
  CHECK(std::isfinite(score(game, TRA_rest)));
}

void ryokaAndBonds()
{
  auto game = policyBoard(23);
  game.motivation = 5;
  const double solo = score(game, TRA_outgoing);
  const double rest = score(game, TRA_rest);
  game.lianghua_type = 1;
  game.lianghua_personId = 0;
  game.lianghua_vitalBonus = game.lianghua_statusBonus = 1;
  game.persons[0].personType = PersonType_lianghuaCard;
  game.persons[0].friendOrGroupCardStage = 2;
  game.lianghua_outgoingUsed = 2;
  for (auto& ranks : game.uaf_trainingLevel) std::fill_n(ranks, 5, 9);
  game.calculateTrainingValue();
  CHECK(game.preferSpeedOnThirdOuting());
  CHECK(score(game, TRA_rest) == rest);
  CHECK(score(game, TRA_outgoing) > solo);
  CHECK(Evaluator::handWrittenStrategy(game).train == TRA_outgoing);
  auto recovered = game;
  recovered.vital = 25;
  CHECK(!recovered.preferSpeedOnThirdOuting());
  std::mt19937_64 random(3);
  recovered.handleFriendOutgoing(random);
  CHECK(recovered.vital == 75 && recovered.fiveStatus[0] == 100);
  game.handleFriendOutgoing(random);
  CHECK(game.fiveStatus[0] == 145);
  for (const auto& ranks : game.uaf_trainingLevel)
    for (int rank : ranks) CHECK(rank == 10);

  auto bond = policyBoard(5);
  bond.personDistribution[0][0] = 0;
  bond.persons[0].personType = PersonType_card;
  bond.persons[0].friendship = 70;
  const double far = score(bond, TRA_speed);
  bond.persons[0].friendship = 79;
  CHECK(score(bond, TRA_speed) < far);
  const double normal = score(bond, TRA_speed);
  bond.fiveStatusTarget[0] = bond.fiveStatus[0];
  CHECK(score(bond, TRA_speed) < normal);
}

} // namespace

int main()
{
  try {
    softCaps();
    linksAndCamp();
    summerCampStories();
    lockedTraining();
    competition(11, true, 5);
    competition(12, false, 10);
    competition(12, true, 13);
    competition(15, true, 13);
    clinicAndRace();
    policyLegality();
    previewFeatures();
    expiringResources();
    meetAndHeat();
    terminalObjective();
    lastPacketRewards();
    nonTrainingPolicy();
    ryokaAndBonds();
  } catch (const std::exception& error) {
    std::cerr << "UAF check failed: " << error.what() << '\n';
    return 1;
  }
  std::cout << "UAF game checks passed\n";
}
