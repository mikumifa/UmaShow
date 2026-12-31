#include <algorithm>
#include "GameDatabase.h"
#include "../Game/Game.h"

using namespace std;

CardTrainingEffect SupportCard::getCardEffect(const Game& game, bool isShining, int atTrain, int jiBan, int effectFactor, int trainingCardNum, int trainingShiningNum) const
{
    CardTrainingEffect effect(this);

    //printf("This card is :%d", cardID);

    if (isDBCard)  // 暂时使用effectFactor=-1表示验算模式
    {
        // 新的固有处理代码
        // 由于不能维护isFixed状态，每次都要重新计算
        double rate;
        int count, totalJiBan;
        double expectedVital;
        const auto& args = uniqueEffectParam;
        int type = uniqueEffectType;

        //已知的问题
        // 1.离线开局和旧数据包缺少已购技能数量时，按回合数近似
        // 2.根双涡轮等（友情训练次数），视为全开
        // 3.智太阳神等（某条件提升得意率），视为全开
        // 4.速成田路（粉丝数），按回合数估计
        // 5.智小栗帽（初始羁绊），暂时没写
        // 6.旧智中山（随机让失败率变成0），暂时没写
        // 不确定还有没有其他的
        switch (type)
        {
            case 0:
                break;
            case 1:   // 羁绊>=args[1]时生效
            case 2:
                if (jiBan >= args[1])
                {
                    if (args[2] > 0)
                        effect.apply(args[2], args[3]);
                    if (args[4] > 0)
                        effect.apply(args[4], args[5]);
                    if (cardID / 10 == 30137)    // 神团额外词条特判
                    {
                        effect.apply(1, 10).apply(2, 15);
                    }
                }
                break;
            case 3:   // 进王：羁绊+非擅长训练
                if (jiBan >= args[1] && cardType != atTrain)
                    effect.xunLian += 20;
                break;
            case 4:   // 成田路。没有粉丝数，用回合数估算
              rate = game.turn <= 33 ? 0 :
                game.turn <= 40 ? 0.2 :
                game.turn <= 42 ? 0.25 :
                game.turn <= 58 ? 0.7 :
                1.0;
                effect.xunLian += rate * (double)args[2];
                break;
            case 5:   // 编成支援卡类型的初始属性加成由 Game::newGame 处理
                break;
            case 6:   // 天狼星，需要用到effectFactor
                effect.apply(1, max(0, min(args[1], args[1] - effectFactor)) * args[3]);
                break;
            case 7:   // 青竹，等
                // 需要计算训练后的体力，暂时以-20估算
                expectedVital = game.vital + game.trainVitalChange[atTrain];
                rate = clamp(expectedVital / game.maxVital, 0.3, 1.0);
                // (0.3, 1) --> (1, 0)
                effect.apply(1, args[5] + args[2] * (1 - rate) / 0.7);
                break;
            case 8:   // 彩珠
                effect.xunLian += 5 + 3 * clamp((game.maxVital - 100) / 4, 0, 5);
                break;
            case 9:   // 地堡，需要计算总羁绊
                totalJiBan = 0;
                for (int i = 0; i < 6; ++i)
                    totalJiBan += game.persons[i].friendship;
                rate = double(totalJiBan) / 600;
                effect.xunLian += rate * 20;
                break;
            case 10:   // 根神鹰，需要计算同时训练的卡数量
                effect.xunLian += args[2] * min(5, trainingCardNum);
                break;
            case 11:   // 水司机，需要当前训练等级
                effect.xunLian += args[2] * min(5, 1 + game.getTrainingLevel(atTrain));
                break;
            case 12:   // 智中山
                break;
            case 13:   // B95，麻酱
                if (trainingShiningNum >= 1)
                    effect.apply(args[1], args[2]);
                break;
            case 14:   // 耐善信, 暂时按训练前体力算
                rate = clamp((double)game.vital / 100, 0.0, 1.0);    // >100也是满训练
                effect.xunLian += 5 + 15 * rate;
                break;
            case 15:   // 智帽，暂时不计
                break;
            case 16:   // x个xxx类型技能，获得xxx加成（例如智高峰）
                // Keep observed counts, including zero, for consultations and
                // subsequent turns. No skill purchases are simulated in UAF.
                if (args[1] >= 1 && args[1] <= 3 && game.learnedSkillCounts[args[1] - 1] >= 0)
                {
                  count = game.learnedSkillCounts[args[1] - 1];
                }
                else if (args[1] == 1)//速度技能
                {
                  count = 1 + game.turn / 6;
                }
                else if (args[1] == 2)//加速度技能
                {
                  count = game.turn < 12 ? 0 : game.turn < 18 ? 1 : game.turn < 24 ? 2 : args[4];
                }
                else if (args[1] == 3)//回体技能
                {
                  count = 0.4 + game.turn / 15.0;
                }
                else
                {
                  count = 0;
                  assert(false && "未知的购买技能型支援卡固有");
                }
                if (count > args[4])
                  count = args[4];
                effect.apply(args[2], args[3] * count);
                break;
            case 17:   // 根大和
                count = 0;
                for (int i = 0; i < 5; ++i)
                    count += min(5, 1+game.getTrainingLevel(i));
                effect.xunLian += (count / 25.0) * args[3];
                break;
            case 18:   // 佐岳
                break;
            case 19:    // 凉花
                break;
            case 20:    // 巨匠
              if (jiBan >= 80)
              {
                int cardTypeCount[7] = { 0,0,0,0,0,0,0 };
                for (int i = 0; i < 6; i++)
                {
                  int t = game.persons[i].cardParam.cardType;
                  assert(t <= 6 && t >= 0);
                  cardTypeCount[t]++;
                }
                cardTypeCount[5] += cardTypeCount[6];

                for (int i = 0; i < 6; i++)
                  if (cardTypeCount[i] > 2)cardTypeCount[i] = 2;
                for (int i = 0; i < 5; i++)
                  if (cardTypeCount[i] > 0)
                    effect.apply(i + 3, cardTypeCount[i]);  // 速耐力根智 = 0-4 = CardEffect词条3-7
                if (cardTypeCount[5] > 0)
                  effect.apply(30, cardTypeCount[5]); // pt = 30
              }
            break;
            case 21:   // 耐万籁，编入4种支援卡时+10训练
              {
                int cardTypeCount[7] = { 0,0,0,0,0,0,0 };
                for (int i = 0; i < 6; i++)
                {
                  int t = game.persons[i].cardParam.cardType;
                  assert(t <= 6 && t >= 0);
                  cardTypeCount[t]++;
                }
                int cardTypes = 0;
                for (int i = 0; i < 7; i++)
                  if (cardTypeCount[i] > 0)
                    cardTypes++;
                if (cardTypes >= args[1])
                  effect.apply(args[2], args[3]);
              }
              break;
            default: break;
        }   // switch
    }
   else
   {
     assert(false);
   }

    return effect;
}
