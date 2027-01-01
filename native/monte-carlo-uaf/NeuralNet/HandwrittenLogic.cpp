#include "Evaluator.h"
#include <algorithm>
#include <limits>

namespace {

// A rollout uses relative action values, never these estimates as final scores.
// Share all work independent of the selected color conversion across the board.
struct TurnValues {
  const Game& g;
  int choices = 0;       // Remaining training decisions AFTER this one
  int untilReset = 0;
  int untilMeet = 0;
  int required = 0;
  int qualified = 0;
  bool perfect = true;
  bool overall = true;
  double room[5], reserve[5], partners[5];
  double consultation[3] = {};
  double heatCost = 0;
  double mood = 0;
  double recoverLimit = 0;
  double vitalFactor = 1;

  explicit TurnValues(const Game& game) : g(game) {
    const int finished = g.uaf_competitionFinishedNum();
    const int meet = 23 + finished * 12;
    const int reset = g.turn < 12 ? 11 : std::min(meet, TOTAL_TURN - 1);
    for (int t = g.turn + 1; t < TOTAL_TURN; ++t) {
      if (g.isRacingTurn[t]) continue;
      ++choices;
      if (t <= reset) ++untilReset;
      if (t <= meet) ++untilMeet;
    }
    for (int n = 0; n < finished; ++n) {
      int wins = 0;
      for (const auto& sports : g.uaf_winHistory[n])
        wins += std::count(sports, sports + 5, true);
      perfect &= wins == 15;
      overall &= wins >= 12;
    }
    if (finished < 5) {
      required = (finished + 1) * 10;
      for (const auto& sports : g.uaf_trainingLevel)
        for (int rank : sports) qualified += rank >= required;
    }

    // Discount gains likely to hit a cap once fixed rewards and future
    // training are included. A stacked deck needs more headroom in its specialty.
    const int uraRaces = (g.turn < 73) + (g.turn < 75) + (g.turn < 77);
    const int inherited = (g.turn <= 29) + (g.turn <= 53);
    const int endStats = (perfect ? 55 : overall ? 30 : 20) + 5 +
      uraRaces * ((100 + g.saihou) / 10);
    const int budget = std::min(420, 9 * choices);
    for (int i = 0; i < 5; ++i) {
      reserve[i] = 3 * budget;
      const int cap = g.fiveStatusLimit[i];
      const int current = g.fiveStatus[i];
      int fixed = endStats + inherited * g.zhongMaBlueCount[i] * 6;
      if ((i == 0 || i == 4) && g.lianghua_type &&
          g.persons[g.lianghua_personId].friendOrGroupCardStage >= 2)
        fixed += int(25 * g.lianghua_statusBonus);
      room[i] = std::max(0, cap - current - fixed);
    }
    for (int id = 0; id < 6; ++id) {
      const int type = g.persons[id].cardParam.cardType;
      if (type >= 0 && type < 5) reserve[type] += budget;
    }
    for (int t = 0; t < 5; ++t) partners[t] = socialValue(t);

    // UmaAi's consultation opportunity costs, indexed by uses left after
    // spending one and playable turns before reset. Price both uses in order.
    static constexpr int costs[3][12] = {
      {0, 5, 7, 8, 9, 10, 11, 11, 12, 12, 12, 12},
      {0, 2, 5, 6, 7, 7, 8, 8, 9, 9, 10, 10},
      {0, 0, 2, 5, 5, 6, 6, 7, 7, 7, 8, 8}
    };
    for (int n = 1; n <= 2 && n <= g.uaf_xiangtanRemain; ++n) {
      const int left = std::min(2, g.uaf_xiangtanRemain - n);
      consultation[n] = consultation[n-1] +
        (g.turn < 12 ? 37.4 : 44.0) * costs[left][std::min(11, untilReset)];
    }
    const double heatValue[] = {64, 30 + g.turn * 0.8, 38};
    for (int c = 0; c < 3; ++c)
      if (g.uaf_buffNum[c] > 0 && choices >= g.uaf_buffNum[c])
        heatCost += 1.5 * heatValue[c] * std::min(1.0, choices / 4.0);

    mood = 1.5 * std::min(115, choices * 15);
    int automaticRecovery = required && untilMeet == 0 && qualified >= 12 ? 15 : 0;
    if (untilMeet == 0 && (meet == 23 || meet == 47)) automaticRecovery += 15;
    recoverLimit = std::min<int>(g.maxVital - automaticRecovery,
      choices == 0 ? 0 : 50 + 17 * (choices - 1));
    if ((g.turn >= 34 && g.turn <= 35) || (g.turn >= 58 && g.turn <= 59))
      vitalFactor = 1.25;
  }

  double stat(int i, int gain) const {
    const double applied = std::min<double>(gain, room[i]);
    if (!applied) return 0;
    const double scale = reserve[i] > 0
      ? std::min(1.0, (room[i] - applied * 0.5) / reserve[i]) : 1;
    return 4.5 * applied * scale * g.retainedGain(i, int(g.fiveStatusLimit[i] - room[i]), int(applied));
  }

  double vital(int change) const {
    // Integrate piecewise marginal utility over the actual recovery or cost.
    auto utility = [&](int raw) {
      const double v = std::clamp<double>(raw, 0, recoverLimit);
      return 2 * v + 4 * std::min(v, 75.0) + 4 * std::min(v, 48.0);
    };
    return 1.65 * vitalFactor * (utility(g.vital + change) - utility(g.vital));
  }

  double socialValue(int train) const {
    double value = 0, hints = 0;
    int numHints = 0;
    const double early = std::min(1.0, choices / 32.0);
    for (int id : g.personDistribution[train]) {
      if (id < 0) break;
      const auto& p = g.persons[id];
      const int bond = p.friendship;
      if (p.personType == PersonType_lianghuaCard) {
        if (p.friendOrGroupCardStage == 0) value += 184 * early;
        else if (g.lianghua_type == 1 && bond < 60) value += 84 * early;
        else value += 30 * std::min(1.0, choices / 5.0);
      } else if (p.personType == PersonType_card) {
        const int need = std::max(0, 80 - bond);
        const int base = g.isAiJiao ? 9 : 7;
        value += early * 12 * std::min(need, base);
        if (need > 0 && need <= base) value += 42 * early;
        if (p.isHint || g.uaf_buffNum[2] > 0) {
          ++numHints;
          const auto& bonus = p.cardParam.hintBonus;
          double draw = 0.; // Hint discounts are included in the PT rate.
          for (int i = 0; i < 5; ++i) draw += stat(i, bonus[i]);
          hints += draw * (g.uaf_buffNum[2] > 0 ? 2 : 1) +
            early * 12 * std::clamp(need - base, 0, base - 2);
        }
      } else {
        const int evaluated = bond + (g.isCharmingToStaff ? 4 : 2);
        const int bonus = p.personType == PersonType_lianghuaNonCard
          ? 2 + (bond >= 40) + (bond >= 60) + (bond >= 80)
          : 2 + (evaluated >= 40) + (evaluated >= 70) + (evaluated >= 90);
        value += p.personType == PersonType_jizhe ? stat(train, bonus) : bonus * g.ptScoreRate;
        if (p.personType == PersonType_lishizhang && g.turn <= 53 && bond < 60)
          value += 20;
      }
    }
    return value + (numHints ? hints / numHints : 0);
  }

  double rankProgress(int current, int gain) const {
    if (!required) return 0;
    const int gap = std::max(0, required - current);
    const double urgency = 3.0 / (untilMeet + 3);
    double value = 6 * gain + 5 * std::max(0, gain - 5);
    // Close this meet's gaps first, while banking progress for the next one.
    if (gap > 0)
      value += 60 * urgency * (std::min(gap, gain) + (gain >= gap ? 8 * urgency : 0));
    if (required < 50)
      value += 240.0 / (untilMeet + 15) * std::clamp(required + 10 - current, 0, gain);
    return value;
  }

  double heat(int color, int added) const {
    const int before = g.uaf_trainLevelColorTotal[color];
    const int levels = (before + added) / 50 - before / 50;
    const int useful = std::clamp(choices - int(g.uaf_buffNum[color]), 0, levels * 2);
    const double perUse[] = {57, 38 + g.turn * 0.65, 36};
    return 0.25 * useful * perUse[color];
  }

  double linkedRanks(const Game& board, int color) const {
    int added = 0;
    double value = 0;
    const bool locked = board.trainingLocked();
    for (int t = 0; t < 5; ++t) {
      if (board.uaf_trainingColor[t] != color || (locked && !board.enabledTrainings[t])) continue;
      const int rank = board.uaf_trainingLevel[color][t];
      const int gain = std::min<int>(100 - rank, board.uaf_trainLevelGain[t]);
      added += gain;
      value += rankProgress(rank, gain);
    }
    return value + heat(color, added);
  }

  double outing() const {
    const double motivate = g.motivation < 5 ? mood : 0;
    if (!g.lianghua_type || g.lianghua_outgoingUsed >= 5 ||
        g.persons[g.lianghua_personId].friendOrGroupCardStage < 2)
      return 0.5 * vital(10) + motivate + (g.motivation <= 3 ? 0.5 * mood : 0);

    const int stage = g.lianghua_outgoingUsed;
    const bool speedChoice = stage == 2 && g.preferSpeedOnThirdOuting();
    const int recovery[] = {35, 30, speedChoice ? 0 : 50, 30, 39};
    const int speed[] = {15, 10, speedChoice ? 45 : 0, 25, 26};
    double value = motivate + vital(int(recovery[stage] * g.lianghua_vitalBonus)) +
      stat(0, int(speed[stage] * g.lianghua_statusBonus));
    if (stage == 1) value += stat(4, int(10 * g.lianghua_statusBonus));
    for (int c = 0; c < 3; ++c) {
      int added = 0;
      for (int rank : g.uaf_trainingLevel[c]) {
        if (rank >= 100) continue;
        ++added;
        // Keep outings available for recovery and last-minute qualifications.
        value += 0.2 * rankProgress(rank, 1);
      }
      value += heat(c, added);
    }
    return value;
  }

  double race() const {
    const int grade = g.raceGrades[g.turn];
    const int statGain = !grade ? 2 : grade == 1 ? 10 : grade <= 3 ? 8 : 5;
    const int pt = grade == 1 ? 45 : grade == 4 ? 30 : 35;
    double value = vital(-15) + g.ptScoreRate * (pt * (100 + g.saihou) / 100);
    for (int i = 0; i < 5; ++i)
      value += stat(i, statGain * (100 + g.saihou) / 100) / (grade ? 5 : 1);
    return value + (g.motivation < 5 ? 0.1 * mood : 0);
  }
};
} // namespace

Evaluator::ActionScores Evaluator::handWrittenScores(const Game& game)
{
  ActionScores scores;
  scores.fill(-std::numeric_limits<double>::infinity());
  if (game.isEnd() || game.isRacing) return scores;
  const TurnValues values(game);
  const double charge = game.turn < 71 && !game.isRacingTurn[game.turn + 1] ? 75 : 0;
  const double motivation = game.motivation < 5 ? values.mood : 0;
  scores[50] = charge + (game.isXiahesu() ? values.vital(40) + motivation :
    0.25 * values.vital(70) + 0.57 * values.vital(50) + 0.18 * values.vital(30));
  if (game.isLegal({TRA_outgoing, XT_none})) scores[51] = charge + values.outing();
  if (game.isLegal({TRA_race, XT_none})) scores[52] = charge + values.race();
  if (game.isLegal({TRA_cure, XT_none}))
    scores[53] = charge + values.vital(20) + 0.8 * std::min(360, 12 * values.choices);

  Game board = game;
  for (int16_t xt = XT_none; xt <= XT_y; ++xt) {
    if (!game.isXiangtanLegal(xt)) continue;
    if (xt != XT_none) {
      std::copy_n(game.uaf_trainingColor, 5, board.uaf_trainingColor);
      board.uaf_xiangtanRemain = game.uaf_xiangtanRemain;
      board.xiangtanAndRecalculate(xt, false);
    }
    double byColor[3] = {-1, -1, -1};
    for (int16_t t = 0; t < 5; ++t) {
      const Action action{t, xt};
      if (!game.isLegal(action)) continue;
      const int color = board.uaf_trainingColor[t];
      if (byColor[color] < 0) byColor[color] = values.linkedRanks(board, color);
      double success = byColor[color] + values.partners[t] + values.vital(board.trainVitalChange[t]);
      for (int i = 0; i < 5; ++i) success += values.stat(i, board.trainValue[t][i]);
      success += 1.8 * game.ptScoreRate * board.trainValue[t][5];
      const double risk = board.failRate[t] * 0.01;
      const double failure = 155 + (game.motivation > 1 ? values.mood : 0) +
        (board.failRate[t] >= 20 ? 400 * risk : 0);
      // A failed training also consumes the consultation and active heat.
      scores[action.toInt()] = success * (1 - risk) - 1.2 * risk * failure -
        values.consultation[Action::XiangtanNumCost[xt]] - values.heatCost;
    }
  }
  return scores;
}

Action Evaluator::handWrittenStrategy(const Game& game)
{
  if (game.isEnd() || game.isRacing) return Action::Action_RedistributeCardsForTest;
  const auto scores = handWrittenScores(game);
  return Action::intToAction(int(std::max_element(scores.begin(), scores.end()) - scores.begin()));
}
