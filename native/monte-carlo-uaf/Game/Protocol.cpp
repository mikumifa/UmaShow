#include "Game.h"
#include <algorithm>
#include <stdexcept>

namespace {

int checked(const json& value, int min, int max, const char* name)
{
  if (!value.is_number_integer() || value < min || value > max)
    throw std::runtime_error(std::string("UAF 回合数据超出范围 ") + name);
  return value.get<int>();
}

} // namespace

void Game::loadGameFromJson(const json& j, bool event)
{
  if (j.value("scenarioId", 7) != 7)
    throw std::runtime_error("需要 UAF 剧本数据");
  const int currentTurn = checked(j.at("turn"), 0, TOTAL_TURN - 1, "turn");
  if (!event && (j.value("isRacing", false) || currentTurn == 11 ||
      (currentTurn >= 73 && currentTurn % 2 == 1)))
    throw std::runtime_error("固定比赛回合无需训练推荐");
  const int id = j.at("umaId").get<int>();
  if (!GameDatabase::AllUmas.count(id))
    throw std::runtime_error("未找到育成角色数据 #" + std::to_string(id));

  int cards[6], blue[5];
  int inheritance[6] = {10, 10, 30, 0, 10, 70};
  for (int i = 0; i < 6; ++i)
  {
    cards[i] = j.at("cardId").at(i).get<int>();
    const auto it = GameDatabase::AllCards.find(cards[i]);
    if (it == GameDatabase::AllCards.end() || !it->second.filled)
      throw std::runtime_error("未找到支援卡数据 #" + std::to_string(cards[i] / 10));
    const auto& card = it->second;
    if (card.cardType < 0 || card.cardType > 6)
      throw std::runtime_error("未知 UAF 支援卡类型 #" + std::to_string(cards[i] / 10));
    if (card.uniqueEffectType && card.uniqueEffectParam.size() < 6)
      throw std::runtime_error("支援卡固有数据不完整 #" + std::to_string(cards[i] / 10));
    if (i < 5) blue[i] = checked(j.at("zhongMaBlueCount").at(i), 0, 18, "zhongMaBlueCount");
    if (j.contains("zhongMaExtraBonus"))
      inheritance[i] = checked(j.at("zhongMaExtraBonus").at(i), 0, 1000, "zhongMaExtraBonus");
  }

  std::mt19937_64 random(114514);
  newGame(random, false, id, checked(j.at("umaStar"), 1, 5, "umaStar"), cards, blue, inheritance);
  turn = currentTurn;
  isRacingTurn[turn] = false;
  isIll = j.value("isIll", false);
  canRace = j.value("canRace", true);
  lastRaceRank = checked(j.value("uaf_lastRaceRank", json(turn <= 11 ? 0 : -1)), -1, 18, "uaf_lastRaceRank");
  raceLosses = checked(j.value("uaf_raceLosses", json(0)), 0, 3, "uaf_raceLosses");
  if (j.contains("raceGrades"))
    for (int i = 0; i < TOTAL_TURN; ++i)
      raceGrades[i] = checked(j.at("raceGrades").at(i), 0, 4, "raceGrades");
  maxVital = checked(j.at("maxVital"), 1, 200, "maxVital");
  vital = checked(j.at("vital"), 0, maxVital, "vital");
  motivation = checked(j.at("motivation"), 1, 5, "motivation");
  skillPt = checked(j.at("skillPt"), 0, 20000, "skillPt");
  if (j.contains("uaf_skillCounts"))
  {
    const auto& counts = j.at("uaf_skillCounts");
    if (!counts.is_array() || counts.size() != 3)
      throw std::runtime_error("UAF 技能计数应包含速度、加速、回复三项");
    for (int i = 0; i < 3; ++i)
      learnedSkillCounts[i] = checked(counts.at(i), 0, 10000, "uaf_skillCounts");
  }
  setPtScoring(j.value("ptScoreRate", GameConstants::ScorePtRate), j.value("isQieZhe", false));
  if (j.contains("uaf_uniqueLevel"))
    skillScore = checked(j.at("uaf_uniqueLevel"), 1, 6, "uaf_uniqueLevel") *
                 (j.at("umaStar").get<int>() >= 3 ? 170 : 120);
  failureRateBias = j.value("failureRateBias", 0);
  isAiJiao = j.value("isAiJiao", false);
  isCharmingToStaff = j.value("isCharmingToStaff", false);
  isPositiveThinking = j.value("isPositiveThinking", false);
  auto counts = [&](const char* key, auto& output, int maximum) {
    if (!j.contains(key)) return;
    const auto& input = j.at(key);
    if (!input.is_array() || input.size() != output.size())
      throw std::invalid_argument(std::string("Invalid UAF event counts: ") + key);
    for (size_t i = 0; i < input.size(); ++i)
      output[i] = checked(input.at(i), 0, maximum, key);
  };
  counts("uaf_chainRemaining", events.chainRemaining, 3);
  counts("uaf_singleRemaining", events.singleRemaining, 4);
  eventStatusBonus.fill(0);
  eventRecoveryBonus.fill(0);
  counts("uaf_eventStatusBonus", eventStatusBonus, 500);
  counts("uaf_eventRecoveryBonus", eventRecoveryBonus, 500);
  if (j.contains("uaf_fixedEventTurns"))
  {
    const auto& turns = j.at("uaf_fixedEventTurns");
    if (!turns.is_array() || turns.size() != TOTAL_TURN)
      throw std::invalid_argument("Invalid UAF fixed event calendar");
    for (int i = 0; i < TOTAL_TURN; ++i)
      events.fixedTurns[i] = turns.at(i).get<bool>();
  }
  events.scenarioEvents = checked(j.value("uaf_scenarioEvents", json(0)), 0, 2, "uaf_scenarioEvents");
  events.otherMask = checked(j.value("uaf_otherEventMask", json(0)), 0, 127, "uaf_otherEventMask");
  events.extraSeen = j.value("uaf_extraEventSeen", false);
  events.friendDeclined = j.value("uaf_friendDeclined", false);
  events.friendFirstTurn = checked(j.value("uaf_friendFirstTurn", json(-1)), -1, turn, "uaf_friendFirstTurn");
  for (int i = 0; i < MAX_HEAD_NUM; ++i)
  {
    const auto& p = j.at("persons").at(i);
    persons[i].friendship = checked(p.at("friendship"), 0, 100, "friendship");
    persons[i].isHint = i < 6 && p.value("isHint", false);
  }
  if (lianghua_type)
  {
    // Old frames only give the uncap tier. New frames include the actual
    // level effects. The current choice and deck stages are already scaled.
    if (j.contains("uaf_eventStatusBonus"))
      lianghua_statusBonus = 1.0 + 0.01 * eventStatusBonus[lianghua_personId] + 1e-10;
    if (j.contains("uaf_eventRecoveryBonus"))
      lianghua_vitalBonus = 1.0 + 0.01 * eventRecoveryBonus[lianghua_personId] + 1e-10;
    events.chainRemaining[lianghua_personId] = 0;
    lianghua_outgoingUsed = checked(j.at("lianghua_outgoingUsed"), 0, 5, "lianghua_outgoingUsed");
    persons[lianghua_personId].friendOrGroupCardStage =
      checked(j.at("lianghua_outgoingStage"), 0, 2, "lianghua_outgoingStage");
    checkLianghuaGuyou();
  }

  const int locked = j.value("lockedTrainingId", -1);
  frame.lockedLinks = j.value("uaf_lockedLinks", false);
  if (j.contains("uaf_sportRankGains"))
  {
    const auto& gains = j.at("uaf_sportRankGains");
    if (!gains.is_array() || gains.size() != 15)
      throw std::invalid_argument("Expected 15 UAF sport gains");
    for (int i = 0; i < 15; ++i)
      frame.sportGains[i] = checked(gains.at(i), 0, 100, "uaf_sportRankGains");
    frame.hasSportGains = true;
  }
  for (int i = 0; i < 5; ++i)
  {
    fiveStatus[i] = checked(j.at("fiveStatus").at(i), 0, 4000, "fiveStatus");
    fiveStatusLimit[i] = checked(j.at("fiveStatusLimit").at(i), 1, 4000, "fiveStatusLimit");
    enabledTrainings[i] = j.contains("enabledTrainings")
      ? j.at("enabledTrainings").at(i).get<bool>() : locked < 0 || locked == i;
    uaf_trainingColor[i] = checked(j.at("uaf_trainingColor").at(i), 1, 3, "uaf_trainingColor") - 1;
    if (j.contains("uaf_trainLevelGain"))
      frame.levelGains[i] = checked(j.at("uaf_trainLevelGain").at(i), 0, 100, "uaf_trainLevelGain");
    if (j.contains("failRate") && !j.at("failRate").at(i).is_null())
      frame.failureRates[i] = checked(j.at("failRate").at(i), 0, 100, "failRate");
    for (int h = 0; h < 5; ++h)
    {
      int p = j.at("personDistribution").at(i).at(h).get<int>();
      if (p == 102) p = 6;
      if (p == 103) p = 7;
      if (p == 111) p = 8;
      if (p < -1 || p >= MAX_HEAD_NUM || (p == 8 && lianghua_type))
        throw std::runtime_error("UAF 训练人员编号无效");
      personDistribution[i][h] = p;
    }
  }
  if (std::none_of(enabledTrainings, enabledTrainings + 5, [](bool b) { return b; }))
    throw std::runtime_error("本回合没有可用训练");
  uaf_lastTurnNotTrain = j.at("uaf_rankGainIncreased").get<bool>();
  uaf_xiangtanRemain = checked(j.at("uaf_xiangtanRemain"), 0, 3, "uaf_xiangtanRemain");
  for (int color = 0; color < 3; ++color)
  {
    uaf_buffActivated[color] = checked(j.at("uaf_buffActivated").at(color), 0, 10, "uaf_buffActivated");
    uaf_buffNum[color] = checked(j.at("uaf_buffNum").at(color), 0, 20, "uaf_buffNum");
    for (int i = 0; i < 5; ++i)
    {
      const int sport = color * 5 + i;
      uaf_trainingLevel[color][i] = checked(j.at("uaf_trainingLevel").at(sport), 1, 100, "uaf_trainingLevel");
      for (int meet = 0; meet < 5; ++meet)
      {
        const auto& win = j.at("uaf_winHistory").at(meet * 15 + sport);
        uaf_winHistory[meet][color][i] = win.is_boolean() ? win.get<bool>() : checked(win, 0, 1, "uaf_winHistory");
      }
    }
  }

  // Keep packet values for the visible commands. Consultations and following
  // turns recompute from the simulator because the color links can change.
  cardEffectCalculated = false;
  calculateTrainingValue();
  for (int i = 0; i < 5; ++i)
  {
    if (j.contains("trainValue"))
      for (int stat = 0; stat < 6; ++stat)
        trainValue[i][stat] = checked(j.at("trainValue").at(i).at(stat), 0, 400, "trainValue");
    if (j.contains("trainVitalChange"))
      trainVitalChange[i] = checked(j.at("trainVitalChange").at(i), -200, 200, "trainVitalChange");
  }
}
