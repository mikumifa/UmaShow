#include "Person.h"
#include "../GameDatabase/GameDatabase.h"
using namespace std;
Person::Person()
{
  cardParam = SupportCard();
  personType = 0;
  //cardId = 0;
  charaId = 0;

  friendship = 0;
  //for (int i = 0; i < 5; i++)atTrain[i] = false;
  isHint = false;
  cardRecord = 0;

  friendOrGroupCardStage = 0;
  groupCardShiningContinuousTurns = 0;

  std::vector<int> probs = { 1,1,1,1,1,1 }; //速耐力根智鸽
  distribution = std::discrete_distribution<>(probs.begin(), probs.end());
}

void Person::setCard(int cardId)
{
  cardParam = GameDatabase::AllCards.at(cardId);

  friendship = cardParam.initialJiBan;
  isHint = false;
  cardRecord = 0;
  friendOrGroupCardStage = 0;
  groupCardShiningContinuousTurns = 0;

  int cardType = cardParam.cardType;
  if (cardType == 5 || cardType == 6)//友人卡、团队卡
  {
    int realCardId = cardId / 10;

    std::vector<int> probs = { 100,100,100,100,100,100 }; //基础概率，速耐力根智鸽
    distribution = std::discrete_distribution<>(probs.begin(), probs.end());

    if (cardType == 6)
      personType = PersonType_groupCard;
    else if (realCardId == 30188 || realCardId == 10104)
      personType = PersonType_lianghuaCard;
    else
      personType = PersonType_otherFriend;
  }
  else if (cardType >= 0 && cardType <= 4)//速耐力根智卡
  {
    personType = PersonType_card;
    // Multiplying a fixed specialty bonus into the level bonus can yield
    // fractional weights, e.g. 30005 at one limit break has +83.6.
    std::vector<double> probs = { 100,100,100,100,100,50 }; //基础概率，速耐力根智鸽
    probs[cardType] += cardParam.deYiLv;
    distribution = std::discrete_distribution<>(probs.begin(), probs.end());
  }

}

void Person::setNonCard(int pType)
{
  personType = pType;
  if (personType != PersonType_lishizhang && personType != PersonType_jizhe && personType != PersonType_lianghuaNonCard)
  {
    assert(false && "setNonCard只用于非支援卡人头的初始化");
  }

  friendship = 0;
  isHint = false;
  cardRecord = 0;
  friendOrGroupCardStage = 0;
  groupCardShiningContinuousTurns = 0;
  std::vector<int> probs = { 100,100,100,100,100,200 }; //基础概率，速耐力根智鸽
  if (pType == PersonType_lianghuaNonCard) probs[5] = 100;
  distribution = std::discrete_distribution<>(probs.begin(), probs.end());
}
