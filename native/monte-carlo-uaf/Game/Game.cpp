#include <iostream>
#include <cassert>
#include "Game.h"
#include "EventChain.h"
#include "RaceEvents.h"
using namespace std;
static bool randBool(mt19937_64& rand, double p)
{
  return rand() % 65536 < p * 65536;
}

//尽量与Game类的顺序一致
void Game::newGame(mt19937_64& rand, bool enablePlayerPrint, int newUmaId, int umaStars, int newCards[6], int newZhongMaBlueCount[5], int newZhongMaExtraBonus[6])
{
  playerPrint = enablePlayerPrint;
  frame = {};
  fill_n(fiveStatusTarget, 5, 0);

  umaId = newUmaId;
  isLinkUma = GameConstants::isLinkChara(umaId);
  for (int i = 0; i < TOTAL_TURN; i++)
    isRacingTurn[i] = GameDatabase::AllUmas.at(umaId).races[i];
  assert(isRacingTurn[11] == true);//出道赛
  isRacingTurn[TOTAL_TURN - 5] = true;//ura1
  isRacingTurn[TOTAL_TURN - 3] = true;//ura2
  isRacingTurn[TOTAL_TURN - 1] = true;//ura3

  for (int i = 0; i < 5; i++)
    fiveStatusBonus[i] = GameDatabase::AllUmas.at(umaId).fiveStatusBonus[i];
  eventStrength = GameConstants::EventStrengthDefault;
  turn = 0;
  vital = 100;
  maxVital = 100;
  motivation = 3;

  for (int i = 0; i < 5; i++)
    fiveStatus[i] = GameDatabase::AllUmas.at(umaId).fiveStatusInitial[i] - 10 * (5 - umaStars); //赛马娘初始值
  for (int i = 0; i < 5; i++)
    fiveStatusLimit[i] = GameConstants::BasicFiveStatusLimit[i]; //原始属性上限

  skillPt = 120;
  hintPt = 0;
  eventChain = nullptr;
  deckEvents = nullptr;
  chainStep = 0;
  events = {};
  fill_n(learnedSkillCounts, 3, -1);
  skillScore = umaStars >= 3 ? 170 * (umaStars - 2) : 120 * (umaStars);//固有技能
  setPtScoring(GameConstants::ScorePtRate, false);

  failureRateBias = 0;
  isAiJiao = false;
  isCharmingToStaff = false;
  isPositiveThinking = false;

  for (int i = 0; i < 5; i++)
    zhongMaBlueCount[i] = newZhongMaBlueCount[i];
  for (int i = 0; i < 6; i++)
    zhongMaExtraBonus[i] = newZhongMaExtraBonus[i];

  for (int i = 0; i < 5; i++)
    fiveStatusLimit[i] += int(zhongMaBlueCount[i] * 5.34 * 2); //属性上限--种马基础值
  for (int i = 0; i < 5; i++)
    addStatus(i, zhongMaBlueCount[i] * 7); //种马

  isRacing = false;
  lastRaceRank = raceLosses = raceEventFans = 0;

  for (int i = 0; i < MAX_HEAD_NUM; i++)
  {
    persons[i] = Person();
  }

  saihou = 0;
  lianghua_type = 0;
  lianghua_personId = -1;
  lianghua_outgoingUsed = 0;
  lianghua_vitalBonus = 1.0;
  lianghua_statusBonus = 1.0;
  lianghua_guyouEffective = false;
  for (int i = 0; i < 6; i++)
  {
    int cardId = newCards[i];
    persons[i].setCard(cardId);
    // Clients with story history supply the exact remaining counts in Protocol.
    const bool ordinary = persons[i].personType == PersonType_card;
    events.chainRemaining[i] = ordinary ? (cardId >= 300000 ? 3 : cardId >= 200000 ? 2 : 0) : 0;
    events.singleRemaining[i] = ordinary ? 2 : 1;
    saihou += persons[i].cardParam.saiHou;

    if (persons[i].personType == PersonType_lianghuaCard)
    {
      lianghua_personId = i;
      bool isSSR = cardId > 300000;
      if (isSSR)
        lianghua_type = 1;
      else
        lianghua_type = 2;
      int friendLevel = cardId % 10;
      if (lianghua_type ==1)
      {
        lianghua_vitalBonus = GameConstants::FriendVitalBonusSSR[friendLevel];
        lianghua_statusBonus = GameConstants::FriendStatusBonusSSR[friendLevel];
      }
      else
      {
        lianghua_vitalBonus = GameConstants::FriendVitalBonusR[friendLevel];
        lianghua_statusBonus = GameConstants::FriendStatusBonusR[friendLevel];
      }
      lianghua_vitalBonus += 1e-10;
      lianghua_statusBonus += 1e-10;//加个小量，避免因为舍入误差而算错
    }
  }

  for (int i = 0; i < 6; i++)//支援卡初始加成
  {
    const auto& card = persons[i].cardParam;
    for (int j = 0; j < 5; j++)
      addStatus(j, card.initialBonus[j]);
    skillPt += card.initialBonus[5];
    // Master effect 105 (e.g. wisdom Mihono Bourbon) includes the owner.
    if (card.uniqueEffectType == 5)
    {
      for (int slot = 0; slot < 6; ++slot)
      {
        const int type = persons[slot].cardParam.cardType;
        if (type >= 0 && type < 5) addStatus(type, card.uniqueEffectParam.at(1));
        else addAllStatus(card.uniqueEffectParam.at(2));
      }
    }
  }

  persons[6].setNonCard(PersonType_lishizhang);
  persons[7].setNonCard(PersonType_jizhe);
  if (lianghua_type == 0)
    persons[8].setNonCard(PersonType_lianghuaNonCard);
  else
    persons[8].personType = 0;

  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 5; j++)
      uaf_trainingLevel[i][j] = 1;

  for (int k = 0; k < 5; k++)
    for (int i = 0; i < 3; i++)
      for (int j = 0; j < 5; j++)
        uaf_winHistory[k][i][j] = false;

  uaf_lastTurnNotTrain = false;
  uaf_xiangtanRemain = 3;

  for (int i = 0; i < 3; i++)
    uaf_buffActivated[i] = 0;

  for (int i = 0; i < 3; i++)
    uaf_buffNum[i] = 0;

  randomDistributeCards(rand);
}

void Game::randomDistributeCards(std::mt19937_64& rand)
{
  cardEffectCalculated = false;
  checkLianghuaGuyou();

  //比赛回合的人头分配，不需要置零，因为不输入神经网络
  if (isRacing)
    return;//比赛不用分配卡组

  for (int i = 0; i < 5; i++)
    for (int j = 0; j < 5; j++)
      personDistribution[i][j] = -1;

  int headN[5] = { 0,0,0,0,0 };
  vector<int8_t> buckets[5];
  for (int i = 0; i < 5; i++)
    buckets[i].clear();
  //先放友人/理事长/记者
  for (int i = 0; i < MAX_HEAD_NUM; i++)
  {
    Person& p = persons[i];
    if (p.personType == PersonType_jizhe && turn <= 12)//记者第13回合来
      continue;
    if (p.personType == PersonType_lianghuaCard ||
      p.personType == PersonType_otherFriend ||
      p.personType == PersonType_groupCard ||
      p.personType == PersonType_lishizhang ||
      p.personType == PersonType_jizhe)
    {
      int atTrain = p.distribution(rand);
      if (atTrain < 5)
      {
        buckets[atTrain].push_back(i);
      }
    }
  }
  for (int i = 0; i < 5; i++)
  {
    if (buckets[i].size() == 1)
    {
      personDistribution[i][0] = buckets[i][0];
      headN[i] += 1;
    }
    else if (buckets[i].size() > 1)//随机选一个人头
    {
      personDistribution[i][0] = buckets[i][rand() % buckets[i].size()];
      headN[i] += 1;
    }
    buckets[i].clear();
  }

  //然后是普通支援卡/npc(如果有)
  for (int i = 0; i < MAX_HEAD_NUM; i++)
  {
    Person& p = persons[i];
    if (p.personType == PersonType_card ||
      p.personType == PersonType_lianghuaNonCard ||
      p.personType == PersonType_npc)
    {
      int atTrain = p.distribution(rand);
      if (atTrain < 5)
      {
        buckets[atTrain].push_back(i);
      }
    }
  }
  for (int i = 0; i < 5; i++)
  {
    int maxHead = 5 - headN[i];
    if (buckets[i].size() <= maxHead)
    {
      for (int j = 0; j < buckets[i].size(); j++)
      {
        personDistribution[i][headN[i]] = buckets[i][j];
        headN[i] += 1;
      }
    }
    else//总人数超过5了，随机选maxHead个
    {
      for (int j = 0; j < maxHead; j++)
      {
        int idx = rand() % (buckets[i].size() - j);

        int count = 0;
        for (int k = 0; k < buckets[i].size(); k++)
        {
          if (buckets[i][k] != -1)
          {
            if (idx == count)
            {
              personDistribution[i][headN[i]] = buckets[i][k];
              buckets[i][k] = -1;
              headN[i] += 1;
              break;
            }
            else
              count++;
          }
        }
      }
      assert(headN[i] == 5);
    }
  }

  //是否有hint
  for (int i = 0; i < 6; i++)
    persons[i].isHint = false;

  for (int t = 0; t < 5; t++)
  {
    for (int h = 0; h < 5; h++)
    {
      int pid = personDistribution[t][h];
      if (pid < 0)break;

      if (persons[pid].personType == PersonType_card)
      {
        if (uaf_buffNum[2] > 0)//黄buff
          persons[pid].isHint = true;
        else
        {
          double hintProb = 0.075 * (1 + 0.01 * persons[pid].cardParam.hintProbIncrease);
          persons[pid].isHint = randBool(rand, hintProb);
        }
      }
    }
  }

  //随机颜色
  for (int i = 0; i < 5; i++)
    uaf_trainingColor[i] = rand() % 3;

  calculateTrainingValue();
}

//小写为一个数，大写为向量（6项，速耐力根智pt）
//k = 人头 * 训练 * 干劲 * 友情    //支援卡倍率
//B = 训练基础值 + 支援卡加成  //基础值
//C = link基础值加成，lv12345是当前属性加11223，pt均为加1
//G = 马娘成长率

//L = k * B * G //下层，先不取整
//P1 = L + k * C
//P2 = P1 * (1 + 红buff倍率)，红buff倍率只乘在当前训练的主属性上
//P3 = P2 * (1 + link数加成 + 大会优胜数加成)
//总数T = P3 + 蓝buff
//上层U = T - L

void Game::calculateTrainingValue()
{

  //剧本训练加成
  uaf_trainingBonus = 0;
  int competitionFinishedNum = uaf_competitionFinishedNum();
  uaf_haveLose = false;
  uaf_haveLoseColor[0] = false;
  uaf_haveLoseColor[1] = false;
  uaf_haveLoseColor[2] = false;
  for (int color = 0; color < 3; color++)
  {
    int levelTotal = 0;
    int winCount = 0;
    for (int i = 0; i < 5; i++)
      levelTotal += uaf_trainingLevel[color][i];

    for (int i = 0; i < competitionFinishedNum; i++)
      for (int j = 0; j < 5; j++)
      {
        if(uaf_winHistory[i][color][j])
          winCount += 1;
        else
        {
          uaf_haveLose = true;
          uaf_haveLoseColor[color] = true;
        }
      }

    uaf_trainLevelColorTotal[color] = levelTotal;
    uaf_colorWinCount[color] = winCount;
    uaf_trainingBonus += GameConstants::UAF_WinNumTrainingBonus[winCount];
  }

  //训练等级增加量与卡数的关系
  static const int cardNumLevelBonus[6] = { 0,1,2,2,3,3 };

  //把闪彩的卡按persons的编号记下来
  bool isCardShining_record[6] = { false,false,false,false,false,false };
  int cardNum_record[5];

  //计算等级增加量
  for (int tra = 0; tra < 5; tra++)
  {
    int cardNum = 0;
    int guests = 0;
    int shiningNum = 0;
    int linkNum = 0;
    for (int h = 0; h < 5; h++)
    {
      int pIdx = personDistribution[tra][h];
      if (pIdx < 0)break;
      const Person& p = persons[pIdx];
      if (p.personType == PersonType_lianghuaNonCard)
      {
        // Guest Ryoka contributes to sport rank and scenario link only.
        ++guests;
        ++linkNum;
      }
      if (pIdx >= 6)continue;//不是支援卡
      assert(p.personType == PersonType_card || p.personType == PersonType_lianghuaCard || p.personType == PersonType_otherFriend || p.personType == PersonType_groupCard);

      cardNum += 1;
      if (isCardShining(pIdx, tra))
      {
        shiningNum += 1;
        isCardShining_record[pIdx] = true;
      }
      if (p.cardParam.isLink)
      {
        linkNum += 1;
      }

    }
    cardNum_record[tra] = cardNum;
    trainShiningNum[tra] = shiningNum;

    int levelGain = 3 + cardNumLevelBonus[cardNum + guests];
    if (shiningNum > 0)
      levelGain *= 2;
    levelGain += linkNum;
    if (uaf_lastTurnNotTrain)
      levelGain += 3;
    uaf_trainLevelGain[tra] = frame.levelGains[tra] > 0 ? frame.levelGains[tra] : levelGain;
  }

  //link统计与加成
  int trainingColorNum[3];//三种颜色的训练个数
  const bool locked = trainingLocked() && !frame.lockedLinks;
  int linkBasicValueBonus[3][6];//三种颜色的基础值增加量

  for (int color = 0; color < 3; color++)
  {
    trainingColorNum[color] = 0;
    for (int i = 0; i < 6; i++)
      linkBasicValueBonus[color][i] = 0;

    for (int t = 0; t < 5; t++)
    {
      if (uaf_trainingColor[t] != color)
        continue;
      trainingColorNum[color] += 1;
      int splevel = uaf_trainingLevel[color][t];
      // Camp boosts the selected site's level, but each linked side stat
      // still uses the rank of that sport in the new color.
      int gain = splevel < 30 ? 1 : splevel < 50 ? 2 : 3;
      linkBasicValueBonus[color][t] += gain;
    }
    // Each additional site adds one base skill point before multipliers.
    linkBasicValueBonus[color][5] = std::max(0, trainingColorNum[color] - 1);
    if (locked || trainingColorNum[color] <= 1)
    {
      for (int t = 0; t < 6; t++)
        linkBasicValueBonus[color][t] = 0;//一个link都没有吃不到加成
    }
  }

  //计算五个训练的各种数值
  for (int t = 0; t < 5; t++)
  {
    int basicValueLower[6] = { 0,0,0,0,0,0 };//训练的下层基础值，=原基础值+支援卡加成
    double valueLowerDouble[6] = { 0,0,0,0,0,0 };//训练的下层值，先不取整
    double valueDouble[6] = { 0,0,0,0,0,0 };//训练的总数，先不取整
    //int basicValue[6];//训练的基础值，= basicValueLower + linkBasicValueBonus
    int cardNum = 0;//几张卡，理事长记者不算
    int totalXunlian = 0;//训练1+训练2+...
    int totalGanjing = 0;//干劲1+干劲2+...
    double totalYouqingMultiplier = 1.0;//(1+友情1)*(1+友情2)*...
    int vitalCostBasic;//体力消耗基础量，=ReLU(基础体力消耗+link体力消耗增加-智彩体力消耗减少)
    double vitalCostMultiplier = 1.0;//(1-体力消耗减少率1)*(1-体力消耗减少率2)*...
    double failRateMultiplier = 1.0;//(1-失败率下降率1)*(1-失败率下降率2)*...

    int color = uaf_trainingColor[t];
    int colorNum = locked ? 1 : trainingColorNum[color];
    int tlevel = getTrainingLevel(t);
    for (int i = 0; i < 6; i++)
      basicValueLower[i] = GameConstants::TrainingBasicValue[color][t][tlevel][i];
    static constexpr int linkVitalCost[] = {15, 15, 16, 17, 17, 18};
    vitalCostBasic = linkVitalCost[colorNum];

    for (int a = 0; a < 5; a++)
    {
      int pid = personDistribution[t][a];
      if (pid < 0)break;//没人
      if (pid >= 6)continue;//不是卡
      cardNum += 1;
      const Person& p = persons[pid];
      bool isThisCardShining = isCardShining_record[pid];//这张卡闪没闪
      bool isThisTrainingShining = trainShiningNum[t];//这个训练闪没闪
      CardTrainingEffect eff = cardEffectCalculated ? cardEffects[pid] :
        p.cardParam.getCardEffect(*this, isThisCardShining, t, p.friendship, p.cardRecord, cardNum_record[t], trainShiningNum[t]);
      if (!cardEffectCalculated)cardEffects[pid] = eff;

      for (int i = 0; i < 6; i++)//基础值bonus
      {
        if (basicValueLower[i] > 0)
          basicValueLower[i] += eff.bonus[i];
      }
      if (isCardShining_record[pid])//闪彩，友情加成和智彩回复
      {
        totalYouqingMultiplier *= (1 + 0.01 * eff.youQing);
        if (t == TRA_wiz)
          vitalCostBasic -= eff.vitalBonus;
      }
      totalXunlian += eff.xunLian;
      totalGanjing += eff.ganJing;
      vitalCostMultiplier *= (1 - 0.01 * eff.vitalCostDrop);
      failRateMultiplier *= (1 - 0.01 * eff.failRateDrop);

    }

    //体力，失败率

    if (vitalCostBasic < 0)//uaf训练不会加体力，即使是很多智彩
      vitalCostBasic = 0;
    int vitalChangeInt = -int(vitalCostBasic * vitalCostMultiplier);
    if (vitalChangeInt > maxVital - vital)vitalChangeInt = maxVital - vital;
    if (vitalChangeInt < -vital)vitalChangeInt = -vital;
    trainVitalChange[t] = vitalChangeInt;
    failRate[t] = frame.failureRates[t] >= 0
      ? frame.failureRates[t] : calculateFailureRate(t, failRateMultiplier);

    //人头 * 训练 * 干劲 * 友情    //支援卡倍率
    double cardMultiplier = (1 + 0.05 * cardNum) * (1 + 0.01 * totalXunlian) * (1 + 0.1 * (motivation - 3) * (1 + 0.01 * totalGanjing)) * totalYouqingMultiplier;
    trainValueCardMultiplier[t] = cardMultiplier;

    //下层可以开始算了
    for (int i = 0; i < 6; i++)
    {
      bool isRelated = basicValueLower[i] != 0;
      double bvl = basicValueLower[i];
      double umaBonus = i < 5 ? 1 + 0.01 * fiveStatusBonus[i] : 1;
      valueLowerDouble[i] = bvl * cardMultiplier * umaBonus;
      valueDouble[i] = valueLowerDouble[i];
      //加上link训练
      if (i != t)
      {
        valueDouble[i] += linkBasicValueBonus[color][i] * cardMultiplier * (isRelated ? umaBonus : 1);
      }

      trainValueLower[t][i] = std::min(int(valueLowerDouble[i]),100);

    }

    //主属性link数加成
    int linkNumTrainingRate = isXiahesu() ? GameConstants::UAF_LinkNumBonusXiahesu[colorNum] : GameConstants::UAF_LinkNumBonus[colorNum];
    valueDouble[t] *= 1.0 + 0.01 * linkNumTrainingRate;

    //剧本加成
    for (int i = 0; i < 6; i++)
    {
      valueDouble[i] *= 1.0 + 0.01 * uaf_trainingBonus;
    }

    //红buff倍率只乘在当前训练的主属性上
    if (uaf_buffNum[1] > 0)
    {
      double redBuffMultiplier = 1 + 0.01 * GameConstants::UAF_RedBuffBonus[colorNum];
      valueDouble[t] *= redBuffMultiplier;
    }

    //蓝buff
    if (uaf_buffNum[0] > 0)
    {
      for (int i = 0; i < 5; i++)
      {
        int levelGain = uaf_trainLevelGain[i];
        //int maxLevelGain = 100 - uaf_trainingLevel[uaf_trainingColor[i]][i];
        //if (levelGain > maxLevelGain)levelGain = maxLevelGain;
        valueDouble[i] += int(levelGain / 2) + 1;
      }
      valueDouble[5] += 20;
    }

    //上层=总数-下层

    for (int i = 0; i < 6; i++)
    {
      // Split the two packet layers before reducing gains beyond 1200.
      // Each layer rounds independently, starting at the previous balance.
      const int current = i < 5 ? fiveStatus[i] : 0;
      const int room = i < 5 ? std::max(0, fiveStatusLimit[i] - current) : 200;
      const int base = trainValueLower[t][i];
      const int upper = std::clamp(int(valueDouble[i]) - base, 0, 100);
      const int first = calculateRealStatusGain(current, base);
      trainValueLower[t][i] = std::min(room, first);
      trainValue[t][i] = std::min(room, first + calculateRealStatusGain(current + first, upper));
    }

  }
  cardEffectCalculated = true;
}
int Game::calculateRealStatusGain(int current, int value)
{
  if (value <= 0 || current + value <= 1200) return value;
  const int before = std::max(0, 1200 - current);
  return before + std::max(2, (value - before) / 2 * 2);
}
void Game::addStatus(int idx, int value)
{
  int t = fiveStatus[idx] + value;

  if (t > fiveStatusLimit[idx])
    t = fiveStatusLimit[idx];
  if (t < 1)
    t = 1;
  if (idx < 5 && t > 1200)
    t = (t / 2) * 2;
  fiveStatus[idx] = t;
}
void Game::addVital(int value)
{
  vital += value;
  if (vital > maxVital)
    vital = maxVital;
  if (vital < 0)
    vital = 0;
}
void Game::addMotivation(int value)
{
  if (value < 0)
  {
    if (isPositiveThinking)
      isPositiveThinking = false;
    else
    {
      motivation += value;
      if (motivation < 1)
        motivation = 1;
    }
  }
  else
  {
    motivation += value;
    if (motivation > 5)
      motivation = 5;
  }
}
void Game::addJiBan(int idx, int value)
{
  auto& p = persons[idx];
  if (p.personType == PersonType_card || p.personType == PersonType_lianghuaCard ||
      p.personType == PersonType_otherFriend || p.personType == PersonType_groupCard)
  {
    if (isAiJiao)value += 2;
  }
  else if (p.personType == PersonType_lishizhang || p.personType == PersonType_jizhe)
  {
    if (isCharmingToStaff && value > 0) value += 2;
  }
  else if (p.personType != PersonType_lianghuaNonCard)
    return;
  // Clamp before narrowing to int8_t. A single event can give up to 100.
  p.friendship = clamp(p.friendship + value, 0, 100);
}
void Game::addAllStatus(int value)
{
  for (int i = 0; i < 5; i++)addStatus(i, value);
}
int Game::calculateFailureRate(int trainType, double failRateMultiply) const
{
  //粗略拟合的训练失败率，二次函数 A*(x0-x)^2+B*(x0-x)
  //误差应该在2%以内
  static const double A = 0.025;
  static const double B = 1.25;
  double x0 = 0.1 * GameConstants::FailRateBasic;

  double f = 0;
  double dif = x0 - vital;
  if (dif > 0)
  {
    f = A * dif * dif + B * dif;
  }
  if (f < 0)f = 0;
  if (f > 99)f = 99;//无练习下手，失败率最高99%
  f *= failRateMultiply;//支援卡的训练失败率下降词条
  int fr = round(f);
  fr += failureRateBias;
  if (fr < 0)fr = 0;
  if (fr > 100)fr = 100;
  return fr;
}
int Game::uaf_competitionFinishedNum() const
{
  if (turn < 24)
    return 0;
  else if (turn < 36)
    return 1;
  else if (turn < 48)
    return 2;
  else if (turn < 60)
    return 3;
  else if (turn < 72)
    return 4;
  return 5;
}
bool Game::isXiangtanLegal(int x) const
{
  if (x == XT_none)return true;
  if (Action::XiangtanNumCost[x] > uaf_xiangtanRemain)return false;//相谈次数不够
  bool haveColor[3] = { false,false,false };
  for (int i = 0; i < 5; i++)
    haveColor[uaf_trainingColor[i]] = true;
  if (x <= 6)//一次相谈
  {
    if (!haveColor[Action::XiangtanFromColor[x]])
      return false;
    else return true;
  }
  else if (x == XT_b)
    return haveColor[1] && haveColor[2];
  else if (x == XT_r)
    return haveColor[0] && haveColor[2];
  else if (x == XT_y)
    return haveColor[0] && haveColor[1];
  else
    assert(false);
  return false;
}
void Game::xiangtanAndRecalculate(int x, bool forHandwrittenLogic)
{
  if (x == 0)return;
  int targetC = Action::XiangtanToColor[x];
  int sourceC = Action::XiangtanFromColor[x];
  for (int i = 0; i < 5; i++)
  {
    if (sourceC == -1 || sourceC == uaf_trainingColor[i])
      uaf_trainingColor[i] = targetC;
  }
  uaf_xiangtanRemain -= Action::XiangtanNumCost[x];
  assert(uaf_xiangtanRemain >= 0);
  if (!forHandwrittenLogic)
    cardEffectCalculated = false;//保险起见，重新计算，比如速司机之类的固有可能会改变
  calculateTrainingValue();
}
void Game::runRace(int basicFiveStatusBonus, int basicPtBonus)
{
  double raceMultiply = 1 + 0.01 * saihou;
  int fiveStatusBonus = floor(raceMultiply * basicFiveStatusBonus);
  int ptBonus = floor(raceMultiply * basicPtBonus);
  addAllStatus(fiveStatusBonus);
  skillPt += ptBonus;
}

void Game::addStatusFriend(int idx, int value)
{
  value = int(value * lianghua_statusBonus);
  if (idx == 5)skillPt += value;
  else addStatus(idx, value);
}

void Game::addVitalFriend(int value)
{
  value = int(value * lianghua_vitalBonus);
  addVital(value);
}

bool Game::preferSpeedOnThirdOuting() const
{
  const int recovery = min<int>(maxVital - vital, int(50 * lianghua_vitalBonus));
  const int speed = clamp(fiveStatusLimit[0] - fiveStatus[0], 0, int(45 * lianghua_statusBonus));
  return speed * retainedGain(0, fiveStatus[0], speed) * 0.65 >
    min(recovery, (TOTAL_TURN - turn - 1) / 2 * 17);
}

void Game::handleFriendOutgoing(std::mt19937_64& rand)
{
  assert(lianghua_type!=0 && persons[lianghua_personId].friendOrGroupCardStage>=2 && lianghua_outgoingUsed < 5);
  int pid = lianghua_personId;
  if (lianghua_outgoingUsed == 0)
  {
    addVitalFriend(35);
    addMotivation(1);
    addStatusFriend(0, 15);
    addJiBan(pid, 5);
  }
  else if (lianghua_outgoingUsed == 1)
  {
    addVitalFriend(30);
    addMotivation(1);
    addStatusFriend(0, 10);
    addStatusFriend(4, 10);
    addJiBan(pid, 5);
  }
  else if (lianghua_outgoingUsed == 2)
  {
    // The third outing offers either recovery or speed. Compare the
    // usable gains, discounting recovery near the last race.
    const bool speed = preferSpeedOnThirdOuting();
    if (speed)
      addStatusFriend(0, 45);
    else
      addVitalFriend(50);
    addMotivation(1);
    // 809044007 choice 1 gives five before the charm bonus.
    addJiBan(pid, lianghua_type == 1 && !speed ? 5 : 7);
  }
  else if (lianghua_outgoingUsed == 3)
  {
    addVitalFriend(30);
    addMotivation(1);
    addStatusFriend(0, 25);
    addJiBan(pid, 5);
  }
  else if (lianghua_outgoingUsed == 4)
  {
    //有大成功和成功
    if (rand() % 4 != 0)//粗略估计，75%大成功
    {
      addVitalFriend(40);
      addMotivation(1);
      addStatusFriend(0, 30);
      addJiBan(pid, 5);
      hintPt += 72;//金技能等价
    }
    else
    {
      addVitalFriend(35);
      addMotivation(1);
      addStatusFriend(0, 15);
      addJiBan(pid, 5);
      hintPt += 40;//金技能等价
    }
  }
  else assert(false && "未知的出行");

  //全体等级+1
  for(int i=0;i<3;i++)
    for (int j = 0; j < 5; j++)
    {
      uaf_trainingLevel[i][j] += 1;
      if (uaf_trainingLevel[i][j] > 100)
        uaf_trainingLevel[i][j] = 100;
    }

  lianghua_outgoingUsed += 1;
}
void Game::handleFriendUnlock(std::mt19937_64& rand)
{
  printEvents("友人外出解锁！");
  maxVital += 4;
  if (maxVital > 120)maxVital = 120;
  addVitalFriend(20);
  addMotivation(1);
  addJiBan(lianghua_personId, 5);
  persons[lianghua_personId].friendOrGroupCardStage = 2;
}
void Game::handleFriendClickEvent(std::mt19937_64& rand, int atTrain)
{
  assert(persons[lianghua_personId].personType == PersonType_lianghuaCard);
  if (persons[lianghua_personId].friendOrGroupCardStage == 0)
  {
    printEvents("第一次点友人");
    events.friendFirstTurn = turn;
    persons[lianghua_personId].friendOrGroupCardStage = 1;
    // SSR Ryoka story 809044002 raises the cap without restoring energy.
    if (lianghua_type == 1)
      maxVital = min(120, maxVital + 4);
    addStatusFriend(0, 5);
    addStatusFriend(4, 5);
    addJiBan(lianghua_personId, 10);
    addMotivation(1);
  }
  else
  {
    // 809044003: 40% after a successful repeat training. The reported
    // 609 / 6516 is conditional on this event, approximated as 10%.
    // Keep a separate roll even at max mood, where the +1 is invisible.
    if (rand() % 5 < 3) return;
    const bool greatSuccess = rand() % 10 == 0;
    addJiBan(lianghua_personId, 5);
    addVitalFriend(7);
    if (greatSuccess) addMotivation(1);
  }

}
void Game::handleFriendFixedEvent()
{
  if (lianghua_type == 0)return;//没友人卡
  if (persons[lianghua_personId].friendOrGroupCardStage < 2)return;//出行没解锁就没事件
  if (turn == 23)
  {
    maxVital += 4;
    if (maxVital > 120)maxVital = 120;
    addVitalFriend(10);
    addMotivation(1);
    addStatusFriend(0, 10);
    addJiBan(lianghua_personId, 5);
    hintPt += 40;//三级末脚，考虑到最后会给全身全灵，而且有进化，因此这个hint是有效的
  }
  else if (turn == 77)
  {
    if (lianghua_outgoingUsed >= 5)//走完出行
    {
      addStatusFriend(0, 30);
      addStatusFriend(4, 30);
      addStatusFriend(5, 45);
    }
    else
    {
      addStatusFriend(0, 25);
      addStatusFriend(4, 25);
      addStatusFriend(5, 35);
    }

  }
  else
  {
    assert(false && "其他回合没有友人固定事件");
  }
}
void Game::checkLianghuaGuyou()
{
  if (lianghua_type == 1)
  {
    if ((!lianghua_guyouEffective) && persons[lianghua_personId].friendship >= 60)
    {
      lianghua_guyouEffective = true;
      for (int card = 0; card < 6; card++)
      {
        Person& p = persons[card];
        auto probs = p.distribution.probabilities();
        probs[5] /= 2;
        p.distribution = std::discrete_distribution<>(probs.begin(), probs.end());
      }
    }
  }
}
bool Game::applyTraining(std::mt19937_64& rand, Action action)
{
  if (isRacing)
  {
    assert(false && "所有剧本比赛都在checkEventAfterTrain()里处理，不能applyTraining");
    uaf_lastTurnNotTrain = true;
    return false;//所有剧本比赛都在checkEventAfterTrain()里处理（相当于比赛回合直接跳过），不在这个函数
  }
  if (action.train == TRA_rest)//休息
  {
    if (isXiahesu())
    {
      addVital(40);
      addMotivation(1);
    }
    else
    {
      // Reported ordinary rest counts: 1949/4778/1223 for 70/50/30.
      // Use the requested rounded rates of 25% / 60% / 15%.
      const int roll = rand() % 100;
      addVital(roll < 25 ? 70 : roll < 85 ? 50 : 30);
    }
    uaf_lastTurnNotTrain = true;
  }
  else if (action.train == TRA_cure)
  {
    if (!isIll || isXiahesu()) return false;
    addVital(20);
    if (randBool(rand, 0.8)) {
      isIll = false;
      if (failureRateBias > 0) failureRateBias = 0;
    }
    uaf_lastTurnNotTrain = true;
  }
  else if (action.train == TRA_race)//比赛
  {
    if (!canRace || turn < 12 || turn >= 72)
    {
      printEvents("Cannot race now.");
      return false;
    }
    uaf_race_events::prepare(*this, rand);
    const int grade = raceGrades[turn];
    if (grade > 0)
    {
      const int stat = grade == 1 ? 10 : grade <= 3 ? 8 : 5;
      const int pt = grade == 1 ? 45 : grade <= 3 ? 35 : 30;
      addStatus(rand() % 5, stat * (100 + saihou) / 100);
      skillPt += pt * (100 + saihou) / 100;
    }
    else
      runRace(2, 35);

    uaf_race_events::settle(*this, rand, uaf_race_events::projectedRank);
    uaf_lastTurnNotTrain = true;
  }
  else if (action.train == TRA_outgoing)//外出
  {
    if (isXiahesu())
    {
      printEvents("夏合宿只能休息，不能外出");
      return false;
    }

    //凉花出行
    if (lianghua_type != 0 &&  //带了凉花卡
      persons[lianghua_personId].friendOrGroupCardStage >= 2 &&  //已解锁外出
      lianghua_outgoingUsed < 5  //外出没走完
      )
    {
      handleFriendOutgoing(rand);
    }
    else //普通出行
    {
      //懒得查概率了，就50%加2心情，50%加1心情10体力
      if (rand() % 2)
        addMotivation(2);
      else
      {
        addMotivation(1);
        addVital(10);
      }
    }
    uaf_lastTurnNotTrain = true;
  }
  else if (action.train <= 4 && action.train >= 0)//常规训练
  {
    if (action.xiangtanType != XT_none)
      xiangtanAndRecalculate(action.xiangtanType, false);

    if (rand() % 100 < failRate[action.train])//训练失败
    {
      if (failRate[action.train] >= 20 && (rand() % 100 < failRate[action.train]))//训练大失败，概率是瞎猜的
      {
        printEvents("训练大失败！");
        addStatus(action.train, -10);
        if (fiveStatus[action.train] > 1200)
          addStatus(action.train, -10);//游戏里1200以上扣属性不折半，在此模拟器里对应1200以上翻倍
        //随机扣2个10，不妨改成全属性-4降低随机性
        for (int i = 0; i < 5; i++)
        {
          addStatus(i, -4);
          if (fiveStatus[i] > 1200)
            addStatus(i, -4);//游戏里1200以上扣属性不折半，在此模拟器里对应1200以上翻倍
        }
        addMotivation(-3);
        addVital(10);
      }
      else//小失败
      {
        printEvents("训练小失败！");
        addStatus(action.train, -5);
        if (fiveStatus[action.train] > 1200)
          addStatus(action.train, -5);//游戏里1200以上扣属性不折半，在此模拟器里对应1200以上翻倍
        addMotivation(-1);
      }
    }
    else
    {
      //先加上训练值
      for (int i = 0; i < 5; i++)
        addStatus(i, trainValue[action.train][i]);
      skillPt += trainValue[action.train][5];
      addVital(trainVitalChange[action.train]);

      vector<int> hintCards;//有哪几个卡出红感叹号了
      bool clickRyoka = false;
      for (int i = 0; i < 5; i++)
      {
        int p = personDistribution[action.train][i];
        if (p < 0)break;//没人
        int personType = persons[p].personType;

        if (personType == PersonType_lianghuaCard || personType == PersonType_otherFriend)
        {
          addJiBan(p, 4);
          if (personType == PersonType_lianghuaCard) clickRyoka = true;
        }
        else if (personType == PersonType_groupCard)
        {
          // Match the model's group-card bond feature. Group cards have no
          // ordinary specialty hint and cannot unlock Ryoka's outings.
          addJiBan(p, 7);
        }
        else if (personType== PersonType_card)//普通卡
        {
          addJiBan(p, 7);
          if(persons[p].isHint || uaf_buffNum[2] > 0)
            hintCards.push_back(p);
        }
        else if (personType == PersonType_npc)//npc
        {
          assert(false);
        }
        else if (personType == PersonType_lishizhang || personType == PersonType_jizhe)
        {
          // single_mode_evaluation (9002/9003) uses the bond after the
          // successful command, before the separate check_event reward.
          addJiBan(p, 2);
          const int bond = persons[p].friendship;
          const int gain = bond < 40 ? 2 : bond < 70 ? 3 : bond < 90 ? 4 : 5;
          if (personType == PersonType_lishizhang) // 400000009–012
          {
            skillPt += gain;
            addJiBan(p, 5);
          }
          else // 400000031–034
          {
            addStatus(action.train, calculateRealStatusGain(fiveStatus[action.train], gain));
            addJiBan(p, 7);
          }
        }
        else if (personType == PersonType_lianghuaNonCard)//无卡友人
        {
          int jiban = persons[p].friendship;
          int g = jiban < 40 ? 2 : jiban < 60 ? 3 : jiban < 80 ? 4 : 5;
          skillPt += g;
          addJiBan(p, 7);
        }
        else
        {
          assert(false);
        }
      }

      if (hintCards.size() > 0)
      {
        int hintCard = hintCards[rand() % hintCards.size()];//随机一张卡出hint

        addJiBan(hintCard, 5);
        // Yellow heat draws twice from the same card. The bundled database
        // represents a skill hint by its PT-equivalent, not spendable PT.
        const auto& card = persons[hintCard].cardParam;
        static constexpr int statHints[5][5] = {
          {6,0,2,0,0}, {0,6,0,2,0}, {0,2,6,0,0}, {1,0,1,6,0}, {2,0,0,0,6}
        };
        const int draws = uaf_buffNum[2] > 0 ? 2 : 1;
        for (int draw = 0; draw < draws; ++draw)
        {
          if (card.hintBonus[5] > 0 && rand() % 6 != 0)
            hintPt += int(round(card.hintBonus[5]));
          else
            for (int i = 0; i < 5; i++)
              addStatus(i, statHints[card.cardType][i]);
        }
      }

      if (clickRyoka)
        handleFriendClickEvent(rand, action.train);

      //训练等级提升
      int thisColor = uaf_trainingColor[action.train];
      const auto gains = linkedRankGains(action.train);
      for (int i = 0; i < 5; i++)
        uaf_trainingLevel[thisColor][i] += gains[i];

    }

    //buff次数-1
    for (int color = 0; color < 3; color++)
    {
      if (uaf_buffNum[color] > 0)uaf_buffNum[color] -= 1;
    }
    uaf_lastTurnNotTrain = false;
  }
  else
  {
    printEvents("未知的训练项目");
    uaf_lastTurnNotTrain = true;
    return false;
  }
  return true;
}

bool Game::isLegal(Action action) const
{
  const int id = action.toInt();
  if (id >= 0 && id < int(blockedActions.size()) && blockedActions[id]) return false;
  if (isRacing)
  {
    assert(false && "所有剧本比赛都在checkEventAfterTrain()里处理，不能applyTraining");
    return false;//所有剧本比赛都在checkEventAfterTrain()里处理（相当于比赛回合直接跳过），不在这个函数
  }
  if (action.xiangtanType != XT_none && (!(action.train >= 0 && action.train <= 4)))
    return false;//相谈但不训练
  if (action.train == TRA_rest)
  {
    return true;
  }
  else if (action.train == TRA_outgoing)
  {
    if (isXiahesu())
    {
      return false;//我将夏合宿的外出称为休息
    }
    return true;
  }
  else if (action.train == TRA_cure)
  {
    return isIll && !isXiahesu();
  }
  else if (action.train == TRA_race)
  {
    if (!canRace || turn < 12 || turn >= 72)
    {
      return false;
    }
    return true;
  }
  else if (action.train >= 0 && action.train <= 4)
  {
    if (!enabledTrainings[action.train]) return false;
    if (!isXiangtanLegal(action.xiangtanType))
      return false;
    //检查相谈是否有意义
    //大部分情况已经在isXiangtanLegal里排除，只剩下一种情况没排除：只相谈一种a改色b，而这个训练是c
    if (action.xiangtanType >= 1 && action.xiangtanType <= 6)
    {
      int c = uaf_trainingColor[action.train];
      if (c != Action::XiangtanFromColor[action.xiangtanType] && c != Action::XiangtanToColor[action.xiangtanType])
        return false;
    }
    return true;
  }
  else
  {
    assert(false && "未知的训练项目");
    return false;
  }
  return false;
}

float Game::getSkillScore() const
{
  // The observed whole-career rate already includes discounts. Keep hints
  // out of both the spendable balance and the score, including on tree leaves.
  return float(ptScoreRate * skillPt + skillScore);
}

void Game::setTargets(const json& values)
{
  if (!values.is_array() || values.size() != 5)
    throw invalid_argument("Expected five UAF targets");
  for (int i = 0; i < 5; ++i) {
    const auto& x = values.at(i);
    if (!x.is_number_integer() || (x != 0 &&
        !(((i == 1 && x >= 600 && x <= 1400) || (i == 3 && x >= 1000 && x <= 1500)) &&
          x.get<int>() % 100 == 0)))
      throw invalid_argument("UAF targets: stamina 600..1400, guts 1000..1500 in steps of 100, or 0");
  }
  for (int i = 0; i < 5; ++i) {
    const auto& x = values.at(i);
    fiveStatusTarget[i] = x.get<int>();
  }
}

// Integrate marginal score, not stat points. The score table is nonlinear,
// and 100 displayed points above 1200 span 200 internal units.
double Game::statUtility(int raw, int target)
{
  const auto& table = GameConstants::FiveStatusFinalScore;
  const int end = clamp(raw, 0, int(size(table)) - 1);
  if (!target || end <= internalStat(target)) return table[end];
  int start = internalStat(target);
  int tenths = 10 * table[start];
  for (int rate = 5; start < end; rate = max(1, rate - 1)) {
    target += 100;
    const int next = rate == 1 ? end : min(end, internalStat(target));
    tenths += rate * (table[next] - table[start]);
    start = next;
  }
  return tenths / 10.;
}

double Game::retainedGain(int i, int from, int gain) const
{
  const int target = fiveStatusTarget[i];
  if (!target || gain <= 0) return 1.;
  const double base = statUtility(from + gain, 0) - statUtility(from, 0);
  return base > 0 ? (statUtility(from + gain, target) - statUtility(from, target)) / base : 1.;
}

int Game::statusScore(int index) const
{
  return int(round(statUtility(min(fiveStatus[index], fiveStatusLimit[index]), fiveStatusTarget[index])));
}

int Game::finalScore() const
{
  int total = 0;
  for (int i = 0; i < 5; i++)
    total += statusScore(i);

  total += int(std::lround(getSkillScore()));
  // Meet rewards are already in the five stats and skill score.
  return total;
}

bool Game::isEnd() const
{
  return turn >= TOTAL_TURN;
}

int Game::getTrainingLevel(int item) const
{
  if (isXiahesu())return 4;

  int splevel = uaf_trainingLevel[uaf_trainingColor[item]][item];
  return convertTrainingLevel(splevel);
}

void Game::checkEventAfterTrain(std::mt19937_64& rand)
{

  checkFixedEvents(rand);

  checkRandomEvents(rand);

  //回合数+1
  turn++;
  if (turn < TOTAL_TURN)
  {
    isRacing = isRacingTurn[turn];
    if (isRacing)
      checkEventAfterTrain(rand);//跳过这个回合
  }
  else
  {
    printEvents("育成结束!");
    printEvents("你的得分是：" + to_string(finalScore()));
  }

}
void Game::uaf_checkNewBuffAfterLevelGain()
{
  for (int color = 0; color < 3; color++)
  {
    int leveltotal = 0;
    for (int i = 0; i < 5; i++)
      leveltotal += uaf_trainingLevel[color][i];

    int buffNumTotal = leveltotal / 50;
    int buffNumUsed = uaf_buffActivated[color];
    if (buffNumTotal > buffNumUsed)
    {
      uaf_buffNum[color] += 2 * (buffNumTotal - buffNumUsed);
      uaf_buffActivated[color] = buffNumTotal;
    }
    else if (buffNumTotal < buffNumUsed)//可能是其他地方篡改了训练等级，比如Selfplay/GameGenerator
    {
      uaf_buffActivated[color] = buffNumTotal;
    }
  }
}
void Game::uaf_runCompetition(int n)//第n次uaf大会
{
  uaf_xiangtanRemain = 3;
  int winCount = 0;
  int levelRequired = 10 + n * 10;
  for (int color = 0; color < 3; color++)
  {
    for (int i = 0; i < 5; i++)
    {
      if (uaf_trainingLevel[color][i] >= levelRequired)
      {
        uaf_winHistory[n][color][i] = true;
        winCount++;
      }
    }

  }

  if (winCount < 12)// <12win 突破/入赏
  {
    //依次是3，5，10，15，20
    int statusGain = n * 5;
    if (statusGain == 0)statusGain = 3;
    addAllStatus(statusGain);
    skillPt += 30 + 10 * n;
  }
  else // >=12win 综合优胜或优胜
  {
    addJiBan(6, 5);//理事长羁绊
    int statusGain = 5 + n * 5;
    if (isLinkUma)statusGain += 3;
    addAllStatus(statusGain);
    skillPt += 40 + 10 * n;
    addMotivation(1);
    addVital(15);
  }
}
namespace {
void eventStat(Game& game, int stat, int value);

bool applyOfflineStage(Game& game, int slot, int left, const std::mt19937_64& rng)
{
  static constexpr EventEffect::Forecast rows[] = {
#include "../GameDatabase/SupportEvents.inc"
  };
  const int card = game.persons[slot].cardParam.cardID / 10;
  const auto key = std::make_pair(card, left);
  auto row = std::lower_bound(std::begin(rows), std::end(rows), key,
    [](const auto& r, const auto& k) { return std::make_pair(r.card, r.left) < k; });
  if (row == std::end(rows) || row->card != card || row->left != left) return false;
  if (row->probability < 1.) {
    // As in EventChain::applyStage, leave the rest of the rollout RNG paired.
    auto copy = rng;
    double draw = std::generate_canonical<double, 53>(copy);
    while ((draw -= row->probability) >= 0. && row + 1 != std::end(rows) &&
           row[1].card == card && row[1].left == left) ++row;
  }
  EventEffect(*row, slot).apply(game, slot);
  return true;
}

void closeSummerCamp(Game& game, std::mt19937_64& rand)
{
  // 501xxx300 / 301. All ten distinct triples occurred in the game logs.
  // Sample one triple uniformly, without rerolling capped attributes.
  static constexpr int triples[][3] = {
    {0,1,2}, {0,1,3}, {0,1,4}, {0,2,3}, {0,2,4},
    {0,3,4}, {1,2,3}, {1,2,4}, {1,3,4}, {2,3,4}
  };
  std::uniform_int_distribution<int> draw(0, int(size(triples)) - 1);
  for (int stat : triples[draw(rand)]) eventStat(game, stat, 5);
}
} // namespace

void Game::checkFixedEvents(std::mt19937_64& rand)
{
  //处理各种固定事件
  uaf_checkNewBuffAfterLevelGain();
  if (isRacing)//生涯比赛
  {
    // Goal and URA stories pay their own rewards, without a free-race draw.
    uaf_race_events::record(*this, uaf_race_events::projectedRank);
    if (turn < 72)
    {
      // A goal race grants stats to all five attributes, without a free
      // race's energy cost. Grade 0 keeps the legacy G1 estimate.
      const int grade = raceGrades[turn];
      int pt = 45;
      if (turn == 11 || grade == 4) pt = 30;
      else if (grade == 2 || grade == 3) pt = 35;
      runRace(3, pt);
      addJiBan(6, 4);
    }
    //否则是ura比赛，在后面有单独的处理
    uaf_lastTurnNotTrain = true;
  }

  if (turn == 11)//相谈刷新
  {
    assert(isRacing);
    uaf_xiangtanRemain = 3;
  }
  else if (turn == 23)//第一年年底
  {
    uaf_runCompetition(0);
    //年底事件，体力低选择体力，否则选属性
    {
      int vitalSpace = maxVital - vital;//还差多少体力满
      handleFriendFixedEvent();
      if (vitalSpace >= 20)
        addVital(20);
      else
        addAllStatus(5);
    }
    printEvents("uaf大会1结束");
  }
  else if (turn == 29)//第二年继承
  {

    for (int i = 0; i < 5; i++)
      addStatus(i, zhongMaBlueCount[i] * 6); //蓝因子典型值

    double factor = double(rand() % 65536) / 65536 * 2;//剧本因子随机0~2倍
    for (int i = 0; i < 5; i++)
      addStatus(i, int(factor*zhongMaExtraBonus[i])); //剧本因子
    hintPt += int((0.5 + 0.5 * factor) * zhongMaExtraBonus[5]);//乱七八糟技能的等效pt

    for (int i = 0; i < 5; i++)
      fiveStatusLimit[i] += zhongMaBlueCount[i] * 2; //属性上限--种马基础值。18蓝两次继承共加大约36上限，每次每个蓝因子+1上限，1200折半再乘2

    for (int i = 0; i < 5; i++)
      fiveStatusLimit[i] += rand() % 8; //属性上限--后两次继承随机增加

    printEvents("第二年继承");
  }
  else if (turn == 35)//uaf2
  {
    uaf_runCompetition(1);
    printEvents("uaf大会2结束");
  }
  else if (turn == 38)
  {
    // 501xxx104 opens packet day 40, before selecting that day's training.
    // Project choice 1 (power), as in all 74 observed careers.
    eventStat(*this, TRA_power, 10);
  }
  else if (turn == 39 || turn == 63)
  {
    // The two closing stories follow the actions on packet days 40 and 64.
    closeSummerCamp(*this, rand);
  }

  else if (turn == 47)//第二年年底
  {
    uaf_runCompetition(2);
    //年底事件，体力低选择体力，否则选属性
    {
      int vitalSpace = maxVital - vital;//还差多少体力满
      if (vitalSpace >= 30)
        addVital(30);
      else
        addAllStatus(8);
    }
    printEvents("uaf大会3结束");
  }
  else if (turn == 48)//抽奖
  {
    int rd = rand() % 100;
    if (rd < 16)//温泉或一等奖
    {
      addVital(30);
      addAllStatus(10);
      addMotivation(2);

      printEvents("抽奖：你抽中了温泉/一等奖");
    }
    else if (rd < 16 + 27)//二等奖
    {
      addVital(20);
      addAllStatus(5);
      addMotivation(1);
      printEvents("抽奖：你抽中了二等奖");
    }
    else if (rd < 16 + 27 + 46)//三等奖
    {
      addVital(20);
      printEvents("抽奖：你抽中了三等奖");
    }
    else//厕纸
    {
      addMotivation(-1);
      printEvents("抽奖：你抽中了厕纸");
    }
  }
  else if (turn == 49)
  {
    skillScore += 170;
    printEvents("固有等级+1");
  }
  else if (turn == 53)//第三年继承
  {
    for (int i = 0; i < 5; i++)
      addStatus(i, zhongMaBlueCount[i] * 6); //蓝因子典型值

    double factor = double(rand() % 65536) / 65536 * 2;//剧本因子随机0~2倍
    for (int i = 0; i < 5; i++)
      addStatus(i, int(factor * zhongMaExtraBonus[i])); //剧本因子
    hintPt += int((0.5 + 0.5 * factor) * zhongMaExtraBonus[5]);//乱七八糟技能的等效pt

    for (int i = 0; i < 5; i++)
      fiveStatusLimit[i] += zhongMaBlueCount[i] * 2; //属性上限--种马基础值。18蓝两次继承共加大约36上限，每次每个蓝因子+1上限，1200折半再乘2

    for (int i = 0; i < 5; i++)
      fiveStatusLimit[i] += rand() % 8; //属性上限--后两次继承随机增加

    printEvents("第三年继承");

    if (persons[6].friendship >= 60)
    {
      skillScore += 170;//固有技能等级+1
      addMotivation(1);
    }
    else
    {
      addVital(-5);
      skillPt += 25;
    }
  }
  else if (turn == 59)//uaf4
  {
    uaf_runCompetition(3);
    printEvents("uaf大会4结束");
    }
  else if (turn == 65)//心情+1，决死的觉悟hint+1
  {
    addMotivation(1);
    hintPt += 5;//这个hint一般不点
  }
  else if (turn == 70)
  {
    skillScore += 170;//固有技能等级+1
  }
  else if (turn == 71)//uaf5
  {
    uaf_runCompetition(4);
    printEvents("uaf大会5结束");
  }
  else if (turn == 73)//ura1
  {
    assert(isRacing);
    runRace(10, 40);
    printEvents("ura1结束");
  }
  else if (turn == 75)//ura2
  {
    assert(isRacing);
    runRace(10, 60);
    printEvents("ura2结束");
  }
  else if (turn == 77)//ura3，游戏结束
  {
    assert(isRacing);
    runRace(10, 80);

    // 400000091 uses the reporter's final evaluation.
    const int reporter = persons[7].friendship;
    skillPt += reporter < 40 ? 5 : reporter < 90 ? 10 : 20;
    if (reporter >= 70)
      for (int i = 0; i < 5; ++i)
        addStatus(i, calculateRealStatusGain(fiveStatus[i], reporter < 90 ? 3 : 5));

    bool allWin = true;//每一场都15win
    bool allTotallyWin = true;//每一场都12win以上

    for (int c = 0; c < 5; c++)
    {
      int thisWinNum = 0;
      for (int color = 0; color < 3; color++)
      {
        for (int j = 0; j < 5; j++)
        {
          if (uaf_winHistory[c][color][j])
            thisWinNum++;
        }
      }
      if (thisWinNum < 15)allWin = false;
      if (thisWinNum < 12)allTotallyWin = false;
    }
    if (allWin)
    {
      addAllStatus(55);
      skillPt += 140;
    }
    else if (allTotallyWin)
    {
      addAllStatus(30);
      skillPt += 90;
    }
    else
    {
      addAllStatus(20);
      skillPt += 70;
    }
    // Story 400007024 pays stats and PT from past meet results. The separate
    // group 21030 hint uses current sport ranks, including URA training.
    bool highHint = true;
    for (const auto& color : uaf_trainingLevel)
    {
      int total = 0;
      for (int rank : color) total += rank;
      if (total < 350) highHint = false;
    }
    hintPt += highHint ? 60 : 20;

    //友人卡事件
    handleFriendFixedEvent();

    // 501xxx111 is separate from the meet, reporter and friend rewards.
    for (int stat = 0; stat < 5; ++stat) eventStat(*this, stat, 5);
    skillPt += 20;

    printEvents("ura3结束，游戏结算");
  }
}

namespace {
// Internal stats use two units per displayed point above 1200. A penalty can
// cross that boundary too, e.g. displayed 1202 - 5 becomes 1197.
void eventStat(Game& game, int stat, int value)
{
  int current = game.fiveStatus[stat];
  int delta = Game::calculateRealStatusGain(current, value);
  if (value < 0 && current > 1200)
    delta -= min(-value, (current - 1200) / 2);
  game.addStatus(stat, delta);
}

bool fixedStoryDay(int day)
{
  // Packet coordinates. Mandatory and optional races are not fixed stories.
  return day == 25 || day == 31 || day == 35 || day == 49 ||
         day == 51 || day == 55 || day == 59 || day == 72;
}

void scenarioReward(Game& game, uint64_t roll)
{
  // 207200. Three five-point gains, 0..4 = stats, 5 = PT, 6 = energy.
  // Uniform proxy for the observed outcomes, not a server story weight table.
  static constexpr int gains[][3] = {
    {6,6,6}, {0,0,0}, {0,0,6}, {1,1,3}, {1,1,4}, {2,2,4}, {2,3,4},
    {0,3,3}, {3,3,3}, {0,4,4}, {1,4,4}, {3,3,3}, {0,0,3}, {0,0,0},
    {0,1,1}, {2,2,4}, {2,5,6}, {3,3,3}, {3,3,4}, {6,6,6}, {0,0,1},
    {1,1,1}, {0,1,4}, {2,3,6}, {2,2,4}, {3,3,3}, {1,3,3}, {3,4,4}, {0,4,4}
  };
  int totals[7] = {};
  for (int stat : gains[roll % size(gains)]) totals[stat] += 5;
  for (int stat = 0; stat < 5; ++stat)
    if (totals[stat]) eventStat(game, stat, totals[stat]);
  game.skillPt += totals[5];
  game.addVital(totals[6]);
}

void characterReward(Game& game, int day, uint64_t roll)
{
  // Conditional model from 45 complete careers (scripts/uaf_event_frequency.py).
  // These are empirical subtype weights, not client-defined odds. Once-only
  // effects leave the pool when observed. 7019 can recur. Unknown exact story
  // effects use a representative gain until a real choice packet is available.
  auto& mask = game.events.otherMask;
  const int fan = day >= 13 && !(mask & 1) ? 22 : 0;
  const int setback = day >= 13 && (mask & 14) != 14 ? 53 : 0;
  const int needle = day >= 13 && !(mask & 16) ? 5 : 0;
  const int guts = day >= 25 && !(mask & 32) ? 19 : 0;
  const int head = day >= 25 && !(mask & 64) ? 15 : 0;
  int draw = int(roll % (fan + setback + needle + guts + head + 41 + 88 + 228 + 16));
  const int stat = (roll >> 32) % 5;
  if ((draw -= fan) < 0) { // 10001
    mask |= 1;
    game.skillPt += 30;
    game.addMotivation(1);
  } else if ((draw -= setback) < 0) { // 10012, stories ending 517/518/519
    int remaining[3], n = 0;
    for (int bit : {2, 4, 8})
      if (!(mask & bit)) remaining[n++] = bit;
    const int bit = remaining[(roll >> 16) % n];
    mask |= bit;
    game.addMotivation(-1);
    if (bit == 4) game.addVital(-10);
    if (bit == 8) eventStat(game, stat, -5);
  } else if ((draw -= needle) < 0) { // 7020, decline treatment (choice 5)
    mask |= 16;
    game.addVital(10);
  } else if ((draw -= guts) < 0) { // 7022
    mask |= 32;
    game.addVital(15);
    eventStat(game, 3, -5);
    game.addMotivation(-1);
  } else if ((draw -= head) < 0) { // 7023
    mask |= 64;
    eventStat(game, 4, -5);
    game.addMotivation(-1);
  } else if ((draw -= 41) < 0) { // 7019, small meal
    game.addVital(10);
    game.skillPt += 5;
  } else {
    eventStat(game, stat, draw < 88 ? 20 : 10);
  }
}
} // namespace

Game::Draw Game::checkRandomEvents(std::mt19937_64& rand)
{
  // Called before turn++: current zero-based turn 0 leads to packet day 2.
  const int day = turn + 2;
  if (day < 2 || day > 72 || (day >= 37 && day <= 40) || (day >= 61 && day <= 64))
    return Draw::None;

  // Event 7000 occurred alone, with a fixed story and alongside a normal draw.
  // 10 / 2067 estimated exposed days in 45 finished runs, from debut onward.
  const uint64_t extra = rand();
  if (day >= 13 && !events.extraSeen && extra % 2067 < 10) {
    events.extraSeen = true;
    for (int stat = 0; stat < 5; ++stat) eventStat(*this, stat, 5);
    skillPt += 30;
    // Effect 7 accompanied 2 of 20 observed event-7000 results. Reuse the
    // high bits so this estimate does not shift other paired event draws.
    if ((extra >> 32) % 10 == 0) setPtScoring(basePtScoreRate, true);
  }
  if (fixedStoryDay(day) || events.fixedTurns[day - 1]) return Draw::None;

  // Consume the same random stream for paired event rollouts, even when one
  // choice has exhausted a chain or declined the invitation.
  const uint64_t invite = rand(), category = rand() % 100, target = rand(), reward = rand();
  if (lianghua_type && !events.friendDeclined &&
      (events.friendFirstTurn < 0 || day - 1 >= events.friendFirstTurn + 2)) {
    const auto& p = persons[lianghua_personId];
    // Empirical 1..24 invitation observations. The later dates use the same
    // estimate. An invitation replaces the regular draw (including id 10002).
    if (p.friendOrGroupCardStage == 1 &&
        (p.friendship >= 60 ? invite % 471 < 108 : invite % 756 < 40)) {
      handleFriendUnlock(rand);
      return Draw::Invitation;
    }
  }

  // Mutually exclusive probabilities, not independent Bernoulli checks.
  // Model assumptions: 30/3/6/1/4/20 percent, remainder no event. An exhausted
  // pool loses its mass to "none", with no synthetic replacement or reroll.
  if (category < 40) {
    const bool chain = category < 33;
    const bool outside = (category >= 30 && category < 33) || category == 39;
    if (outside) {
      eventStat(*this, target % 5, 10); // Never grant deck bond for an off-deck story.
      return chain ? Draw::OutsideChain : Draw::OutsideSingle;
    }
    auto& remaining = chain ? events.chainRemaining : events.singleRemaining;
    int candidates[6], count = 0;
    for (int i = 0; i < 6; ++i)
      // Other friends and groups start with no random chain. Only a supplied
      // remaining count or an explicit continuation can put one in the pool.
      if (remaining[i] > 0 && (!chain || persons[i].personType != PersonType_lianghuaCard))
        candidates[count++] = i;
    if (!count) return Draw::None;
    const int card = candidates[target % count];
    --remaining[card];
    if (chain && eventChain && eventChain->slot == card) {
      eventChain->advance(*this, rand);
    } else if (chain && (deckEvents
        ? deckEvents->apply(*this, card, remaining[card], rand)
        : applyOfflineStage(*this, card, remaining[card], rand))) {
      // Already awarded this stage. Never add a generic event on top.
    } else if (card == lianghua_personId) {
      // 809044001 is Ryoka's one-off event, not an outing or chain stage.
      addJiBan(card, 5);
      eventStat(*this, 0, int(15 * lianghua_statusBonus));
    } else {
      // Generic future rewards only. Known continuations above use their exact
      // branch effects and cannot receive this fallback in addition.
      addJiBan(card, 5);
      const int base = chain ? eventStrength : 10;
      const int gain = base > 0 ? base * (100 + eventStatusBonus[card]) / 100 : base;
      eventStat(*this, reward % 5, gain);
      // eventStrength is a network feature, not spendable skill points.
    }
    return chain ? Draw::DeckChain : Draw::DeckSingle;
  }
  if (category < 44) {
    if (events.scenarioEvents >= 2) return Draw::None;
    ++events.scenarioEvents;
    scenarioReward(*this, reward);
    return Draw::Scenario;
  }
  if (category < 64) {
    characterReward(*this, day, reward);
    return Draw::Other;
  }
  return Draw::None;
}

void Game::applyTrainingAndNextTurn(std::mt19937_64& rand, Action action)
{
  if (isEnd()) return;
  //assert(turn < TOTAL_TURN && "Game::applyTrainingAndNextTurn游戏已结束");
  assert(!isRacing && "比赛回合都在checkEventAfterTrain里跳过了");
  bool suc = applyTraining(rand, action);
  assert(suc && "Game::applyTrainingAndNextTurn选择了不合法的训练");
  std::fill_n(enabledTrainings, 5, true);
  frame = {};
  canRace = true;

  checkEventAfterTrain(rand);
  if (isEnd()) return;

  assert(!isRacing && "比赛回合都在checkEventAfterTrain里跳过了");

  // 如果要支持在游戏中改变得意率，需要在这里更新得意率的值
  randomDistributeCards(rand);
}

bool Game::isCardShining(int personIdx, int trainIdx) const
{
  const Person& p = persons[personIdx];
  if(p.personType==PersonType_card)
  {
    return p.friendship >= 80 && trainIdx == p.cardParam.cardType;
  }
  else if (p.personType == PersonType_groupCard)
  {
    return p.friendOrGroupCardStage == 3;
  }
  return false;
}
