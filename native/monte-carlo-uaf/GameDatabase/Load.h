#pragma once
#include <filesystem>
#include <fstream>
#include "GameDatabase.h"

inline void loadUmaShowDatabase(const std::filesystem::path& path)
{
  decltype(GameDatabase::AllUmas) umas;
  decltype(GameDatabase::AllCards) cards;
  std::ifstream input(path, std::ios::binary);
  if (!input) throw std::runtime_error("无法读取 UmaShow 蒙特卡洛数据");
  auto data = json::parse(input);
  for (const auto& entry : data.at("umas").items())
  {
    auto& uma = umas[std::stoi(entry.key())];
    const auto& stats = entry.value();
    for (int i = 0; i < 5; ++i)
    {
      uma.fiveStatusInitial[i] = stats.at("fiveStatusInitial").at(i);
      uma.fiveStatusBonus[i] = stats.at("fiveStatusBonus").at(i);
    }
    for (const auto& race : stats.at("races"))
    {
      const int turn = race.get<int>();
      if (turn >= 0 && turn < TOTAL_TURN) uma.races[turn] = true;
    }
    uma.races[11] = true;
  }
  for (auto& entry : data.at("supportCards").items())
  {
    for (int level = 0; level < 5; ++level)
    {
      SupportCard card;
      card.load_from_json(entry.value(), level);
      card.isDBCard = true;
      cards[card.cardID] = std::move(card);
    }
  }
  if (umas.empty() || cards.empty())
    throw std::runtime_error("UmaShow 蒙特卡洛数据为空");
  GameDatabase::AllUmas.swap(umas);
  GameDatabase::AllCards.swap(cards);
}
