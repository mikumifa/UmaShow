#include "Model.h"
#include <onnxruntime_cxx_api.h>
#include <cmath>
#include <stdexcept>

struct Model::Runtime
{
  Ort::Env env{ORT_LOGGING_LEVEL_ERROR, "UmaShowUAF"};
  Ort::Session session{nullptr};
  Ort::MemoryInfo memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
};

Model::Model(const std::filesystem::path& path) : runtime(std::make_unique<Runtime>())
{
  // Search already runs multiple concurrent batches. Each Run owns its buffers.
  Ort::SessionOptions options;
  options.SetIntraOpNumThreads(1);
  options.SetInterOpNumThreads(1);
  runtime->session = Ort::Session(runtime->env, path.c_str(), options);
  const auto& session = runtime->session;
  auto tensorWidth = [](const Ort::TypeInfo& info) -> int64_t {
    if (info.GetONNXType() != ONNX_TYPE_TENSOR) return 0;
    auto spec = info.GetTensorTypeAndShapeInfo();
    const auto shape = spec.GetShape();
    return spec.GetElementType() == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT &&
      shape.size() == 2 && shape[0] == -1 ? shape[1] : 0;
  };
  const auto channels = session.GetInputCount() == 1 ? tensorWidth(session.GetInputTypeInfo(0)) : 0;
  if ((channels != NNINPUT_CHANNELS_V1 && channels != NNINPUT_CHANNELS_V2 && channels != NNINPUT_CHANNELS_V3) ||
      session.GetOutputCount() != 1 || tensorWidth(session.GetOutputTypeInfo(0)) != NNOUTPUT_CHANNELS_V1)
    throw std::runtime_error("模型与 UmaAi UAF 输入输出不兼容");
  width = static_cast<int>(channels);
}

Model::~Model() = default;

void Model::evaluate(float* input, float* output, int batchSize)
{
  constexpr const char* inputNames[] = {"input"};
  constexpr const char* outputNames[] = {"output"};
  const int64_t inputShape[] = {batchSize, width};
  const int64_t outputShape[] = {batchSize, NNOUTPUT_CHANNELS_V1};
  auto x = Ort::Value::CreateTensor<float>(
    runtime->memory, input, batchSize * width, inputShape, 2);
  auto y = Ort::Value::CreateTensor<float>(
    runtime->memory, output, batchSize * NNOUTPUT_CHANNELS_V1, outputShape, 2);
  runtime->session.Run(Ort::RunOptions{nullptr}, inputNames, &x, 1, outputNames, &y, 1);
  for (int i = 0; i < batchSize * NNOUTPUT_CHANNELS_V1; ++i)
    if (!std::isfinite(output[i]) || std::abs(output[i]) > 1e6f)
      throw std::runtime_error("UAF 模型输出异常");
}
