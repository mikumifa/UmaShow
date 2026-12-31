#include "Action.h"

const int Action::XiangtanFromColor[10] = { -1,0,0,1,1,2,2,-1,-1,-1 };
const int Action::XiangtanToColor[10] = { -1,1,2,0,2,0,1,0,1,2 };
const int Action::XiangtanNumCost[10] = { 0,1,1,1,1,1,1,2,2,2 };
const Action Action::Action_RedistributeCardsForTest = { TRA_redistributeCardsForTest,0 };

const std::string Action::trainingName[9] =
{
  "速度训练",
  "耐力训练",
  "力量训练",
  "毅力训练",
  "智力训练",
  "休息",
  "外出",
  "比赛",
  "治病"
};
const std::string Action::xiangtanName[10] =
{
  "无",
  "蓝→红",
  "蓝→黄",
  "红→蓝",
  "红→黄",
  "黄→蓝",
  "黄→红",
  "全转蓝",
  "全转红",
  "全转黄",
};

int Action::toInt() const
{
  if (train < 5)return xiangtanType * 5 + train;
  if (train == TRA_rest)return 50;
  if (train == TRA_outgoing)return 51;
  if (train == TRA_race)return 52;
  if (train == TRA_cure)return 53;
  return -1;
}

Action Action::intToAction(int i)
{
  Action a = { 0,0 };
  if (i == 50)a.train = TRA_rest;
  else if (i == 51)a.train = TRA_outgoing;
  else if (i == 52)a.train = TRA_race;
  else if (i == 53)a.train = TRA_cure;
  else
  {
    a.train = i % 5;
    a.xiangtanType = i / 5;
  }
  return a;
}

std::string Action::toString() const
{
  if (xiangtanType == XT_none) return trainingName[train];
  return xiangtanName[xiangtanType] + " · " + trainingName[train];
}
