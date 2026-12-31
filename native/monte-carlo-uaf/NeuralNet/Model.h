#pragma once
#include "NNInput.h"

struct ModelOutputValueV1
{
  float scoreMean;
  float scoreStdev;
  float value;
  static const ModelOutputValueV1 illegalValue;
};

class Model;
#ifndef __ANDROID__
#include <filesystem>
#include <memory>

class Model
{
public:
  explicit Model(const std::filesystem::path& path);
  ~Model();
  int inputWidth() const { return width; }
  void evaluate(float* input, float* output, int batchSize);

private:
  struct Runtime;
  std::unique_ptr<Runtime> runtime;
  int width;
};
#endif
