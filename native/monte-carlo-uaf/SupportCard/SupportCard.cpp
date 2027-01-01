#include <cassert>
#include <cmath>
#include "SupportCard.h"
#include "../GameDatabase/CardUnlocks.h"

using namespace std;

// Each cardValue row represents the maximum level at that limit break.
// The shared database already includes fixed unique bonuses. Remove them
// below the unlock level, leaving unrelated scenarios' databases unchanged.
static void applyCardUnlock(SupportCard& card)
{
    for (const auto& rule : uaf::cardUnlocks)
    {
        if (rule.id != card.cardID / 10) continue;
        const bool unlocked = card.cardID % 10 >= rule.minBreak;
        if (!unlocked)
        {
            card.uniqueEffectType = 0;
            card.uniqueEffectParam.clear();
        }
        for (const auto& [key, value] : rule.fixed)
        {
            // Hint frequency is absent from the shared unique-effect merge.
            if (key == 18 && unlocked) card.hintProbIncrease += value;
            if (unlocked) continue;
            if (key == 1)
                card.youQingBasic = round((100 + card.youQingBasic) * 100 / (100 + value) - 100);
            else if (key >= 3 && key <= 7) card.bonusBasic[key - 3] -= value;
            else if (key == 8) card.xunLianBasic -= value;
            else if (key >= 9 && key <= 13) card.initialBonus[key - 9] -= value;
            else if (key == 14) card.initialJiBan -= value;
            else if (key == 15) card.saiHou -= value;
            else if (key == 30) card.bonusBasic[5] -= value;
        }
        return;
    }
}

void SupportCard::load_from_json(json& j, int x) {

	cardID = j.value("cardId", 0);
	cardID = cardID * 10 + x;
	cardType = j.value("cardType", -1);
	cardName = j.value<std::string>("cardName", "");
	//j.at("cardSkill").get_to(cardSkill);	// 不载入技能，因为格式不同
	charaId = j.value("charaId", -1);
	// 载入固有。没有该key时用默认值
	uniqueEffectType = j.value("uniqueEffectType", 0);
	uniqueEffectParam = j.value("uniqueEffectParam", vector<int>());

	filled = j["cardValue"][x].value("filled", false);
	if (filled) {
        youQingBasic = j["cardValue"][x].value<double>("youQing", 0);
		ganJingBasic = j["cardValue"][x].value<double>("ganJing", 0);
		xunLianBasic = j["cardValue"][x].value<double>("xunLian", 0);
		wizVitalBonusBasic = j["cardValue"][x].value("wizVitalBonus", 0);
		initialJiBan = j["cardValue"][x].value("initialJiBan", 0);
		saiHou = j["cardValue"][x].value<double>("saiHou", 0);
		hintProbIncrease = j["cardValue"][x].value<double>("hintProbIncrease", 0);
		deYiLv = j["cardValue"][x].value<double>("deYiLv", 0);
		failRateDrop = j["cardValue"][x].value<double>("failRateDrop", 0);
		vitalCostDrop = j["cardValue"][x].value<double>("vitalCostDrop", 0);

		j["cardValue"][x].at("bonus").get_to(bonusBasic);
		j["cardValue"][x].at("initialBonus").get_to(initialBonus);
		j["cardValue"][x].at("hintBonus").get_to(hintBonus);
		applyCardUnlock(*this);
	}

	if (charaId > 0) {
		// 直接使用charaID判断是否为链接卡
		isLink = GameConstants::isLinkChara(charaId);
	}
	else
	{
		assert(false && "老数据淘汰了");
	}
	return;
}
