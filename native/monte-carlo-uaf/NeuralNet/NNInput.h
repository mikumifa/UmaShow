#pragma once
#include <cstdint>
#include "../config.h"
const int LATEST_NNINPUT_VERSION = 3;

//神经网络输入结构
//一个一维向量，依次为
//(全局信息)(支援卡人头1)...(支援卡人头6)，全局信息包含非支援卡人头
const int NNINPUT_CHANNELS_GAMEGLOBAL_V1 = 587;//Game里除了卡和人头的通道数
const int NNINPUT_CHANNELS_CARD_V1 = 77; //每个支援卡参数占多少通道，不包括这个人头的羁绊之类的
const int NNINPUT_CHANNELS_PERSON_V1 = 12; //每个人头多少通道，不包括支援卡参数
const int NNINPUT_CHANNELS_CARDPERSON_V1 = NNINPUT_CHANNELS_CARD_V1 + NNINPUT_CHANNELS_PERSON_V1; //每个支援卡人头多少通道，包括支援卡参数。 有npc的剧本不建议合并这两个
const int NNINPUT_CHANNELS_V1 = NNINPUT_CHANNELS_GAMEGLOBAL_V1 + NNINPUT_CHANNELS_CARDPERSON_V1 * 6;//总通道数

// V2 appends one preview for each (consultation, training) action to the V1 row.
const int NNINPUT_POLICY_OFFSET_V1 = 6;
const int NNINPUT_PREVIEW_CHANNELS_V2 = 20;
const int NNINPUT_EFFECT_OFFSET = NNINPUT_CHANNELS_V1 + 50 * NNINPUT_PREVIEW_CHANNELS_V2;
const int NNINPUT_CAREER_OFFSET = NNINPUT_EFFECT_OFFSET + 6 * 16;
const int NNINPUT_CHANNELS_V2 = NNINPUT_CAREER_OFFSET + 32;
const int NNINPUT_CHANNELS_V3 = NNINPUT_CHANNELS_V2 + 5 * 6 + 10;

inline bool supportedWidth(int64_t width)
{
#ifdef UAF_TRAINING_LEGACY_INPUTS
  if (width == NNINPUT_CHANNELS_V1 || width == NNINPUT_CHANNELS_V2) return true;
#endif
  return width == NNINPUT_CHANNELS_V3;
}

const int NNOUTPUT_CHANNELS_POLICY_V1 = 53;
const int NNOUTPUT_CHANNELS_VALUE_V1 = 3;
const int NNOUTPUT_CHANNELS_V1 = NNOUTPUT_CHANNELS_POLICY_V1 + NNOUTPUT_CHANNELS_VALUE_V1;
