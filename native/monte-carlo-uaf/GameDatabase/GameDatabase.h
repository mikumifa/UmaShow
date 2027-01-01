#pragma once
#include <unordered_map>
#include "GameConstants.h"
#include "../SupportCard/SupportCard.h"

struct UmaData
{
  bool races[TOTAL_TURN] = {};
  int fiveStatusInitial[5] = {};
  int fiveStatusBonus[5] = {};
};

struct GameDatabase
{
  inline static std::unordered_map<int, UmaData> AllUmas;
  inline static std::unordered_map<int, SupportCard> AllCards;
};
