#include <cassert>
#include <iostream>
#include "Evaluator.h"
#include "../Search/Search.h"

void Evaluator::evaluateSelf(int mode, const SearchParam& param)
{
  if (!model || gameInput.front().isEnd()) // 同批次局面使用相同的固定赛程
  {
    if (mode == 0)//value，必须终局才可计算
    {
      for (int i = 0; i < maxBatchsize; i++)
      {
        const Game& game = gameInput[i];
        assert(game.isEnd() && "无神经网络时，只有游戏结束后才可计算value");
        int score = game.finalScore();

        auto& v = valueResults[i];
        v.scoreMean = score;
        v.scoreStdev = 0; //单个已终局的样本，方差必为0
        v.value = score;
      }
    }
    else if (mode == 1)//policy，手写逻辑，最优的选择是1，其他的是0
    {
      for (int i = 0; i < maxBatchsize; i++)
      {
        actionResults[i] = handWrittenStrategy(gameInput[i]);
      }
    }
  }
#ifndef __ANDROID__
  else
  {
    const int width = model->inputWidth();
    for (int i = 0; i < maxBatchsize; i++)
    {
      const Game& game = gameInput[i];
      float* row = inputBuf.data() + i * width;
#ifdef UAF_TRAINING_LEGACY_INPUTS
      if (width == NNINPUT_CHANNELS_V1) { game.getNNInputV1(row, param); continue; }
      if (width == NNINPUT_CHANNELS_V2) { game.getNNInputV2(row, param); continue; }
#endif
      game.getNNInputV3(row, param);
    }
    model->evaluate(inputBuf.data(), outputBuf.data(), maxBatchsize);
    for (int i = 0; i < maxBatchsize; i++)
    {
      auto* row = outputBuf.data() + NNOUTPUT_CHANNELS_V1 * i;
      if (mode == 0) valueResults[i] = extractValueFromNNOutputBuf(row);
      else actionResults[i] = extractActionFromNNOutputBuf(row, gameInput[i]);
    }
  }
#endif
}

ModelOutputValueV1 Evaluator::extractValueFromNNOutputBuf(float* buf)
{
  ModelOutputValueV1 v;
  v.scoreMean = 38000 + 300 * buf[NNOUTPUT_CHANNELS_POLICY_V1 + 0];
  v.scoreStdev = 150 * buf[NNOUTPUT_CHANNELS_POLICY_V1 + 1];
  v.value = 38000 + 300 * buf[NNOUTPUT_CHANNELS_POLICY_V1 + 2];
  return v;
}

Action Evaluator::extractActionFromNNOutputBuf(float* buf, const Game& game)
{
  Action bestAction = { -1, 0 };
  float bestValue = -1e8;
  for (int actionInt = 0; actionInt < NNOUTPUT_CHANNELS_POLICY_V1; actionInt++)
  {
    Action action = Action::intToAction(actionInt);
    if (!game.isLegal(action))continue;
    if (buf[actionInt] > bestValue)
    {
      bestAction = action;
      bestValue = buf[actionInt];
    }
  }
  return bestAction;
}

Evaluator::Evaluator()
{
}

Evaluator::Evaluator(Model* model, int maxBatchsize):model(model), maxBatchsize(maxBatchsize)
{
  gameInput.resize(maxBatchsize);
#ifndef __ANDROID__
  if (model)
  {
    inputBuf.resize(model->inputWidth() * maxBatchsize);
    outputBuf.resize(NNOUTPUT_CHANNELS_V1 * maxBatchsize);
  }
#endif
  valueResults.resize(maxBatchsize);
  //policyResults.resize(maxBatchsize);
  actionResults.resize(maxBatchsize);

}
