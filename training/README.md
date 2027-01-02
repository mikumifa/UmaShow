# 策略训练与 Scaling

本目录提供一套通用的回合制策略训练框架，支持**纯 PPO 从零训练**，也支持从**任意兼容的 ONNX 教师模型蒸馏后继续独立 PPO Scaling**，并通过适配器与具体模拟器解耦（默认内置 UAF 环境）。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| [train.py](train.py) | 训练主入口：阶段调度、多卡 DDP、评测、断点续训与 ONNX 导出 |
| [ppo.py](ppo.py) | 完整轨迹采样、合法动作掩码、GAE、策略蒸馏与 PPO 更新 |
| [uaf/](uaf/) | UAF C++ 批量模拟器、Transformer 网络与默认适配器（`uaf.adapter`） |
| [benchmark_uaf.py](benchmark_uaf.py) | 多模型同种子配对评测（支持直接策略与树搜索） |
| [teachers/](teachers/) | 仅供离线训练和评测使用的原版 UmaAi 与 V1 冻结主干权重 |
| [uaf_legacy/](uaf_legacy/)、[larc_graph/](larc_graph/) | 早期实验归档，与当前主训练流程独立 |

## 1. 环境准备

需要 Python 3.10+、CMake 与 C++17 编译器；生成 UAF 事件预测表还需项目的 Node 依赖（训练机无 Node 时可在开发机生成 `tmp/uaf-forecasts.json` 后拷贝过去）。以下命令均在**仓库根目录**执行：

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r training/requirements.txt

mkdir -p tmp
node -r ts-node/register/transpile-only training/uaf/forecasts.ts > tmp/uaf-forecasts.json
node -r ts-node/register/transpile-only .erb/scripts/generate-uaf-offline-events.ts --check

cmake -S training/uaf -B tmp/build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/build -j8
python -m unittest discover -s training -v
```

默认读取 `tmp/build/libuaf_env.so`（非 Linux 平台用 `--library` 指定动态库路径）。有 CUDA 时默认启用 GPU 与 BF16，可用 `--device cpu`、`--no-bf16` 覆盖。

## 2. 训练流程

### 快速冒烟测试（纯 PPO）

从随机权重跑通全流程，无需任何已有模型：

```bash
python training/train.py \
  --width 64 --layers 1 --games 8 --chunks 2 \
  --updates 2 --interval 1 --eval-games 8 \
  --out training/runs/smoke
```

### 模式 A：纯 PPO 从零训练 / Scaling

不传 `--teacher` 时直接以随机权重进行纯 PPO 训练，可通过增大模型容量（`--width` 须为 64 的倍数、`--layers`）和 `torchrun` 多卡并行进行 Scaling：

```bash
OMP_NUM_THREADS=4 torchrun --standalone --nproc-per-node=8 training/train.py \
  --width 256 --layers 6 --games 128 --eval-games 256 \
  --updates 4096 --interval 32 --seed 23010000000 \
  --out training/runs/ppo-d256
```

### 模式 B：任意模型蒸馏 + 独立 PPO Scaling

`--teacher` 接受**任意兼容输入/输出接口的 ONNX 策略模型**——可以是更小/更旧的自训模型、不同架构模型，也可以是外部预训练策略模型（如 UmaAi 等）。

- 仅传 `--teacher`：直接从蒸馏开始，停滞后自动切入独立 PPO。
- 同时传 `--pretrain N`：先做 `N` 步前置 PPO 预热，再蒸馏，最后切入独立 PPO。

```bash
OMP_NUM_THREADS=4 torchrun --standalone --nproc-per-node=8 training/train.py \
  --teacher training/teachers/UmaShowMonteCarloUAF.onnx --pretrain 512 --updates 4096 \
  --width 256 --layers 6 --games 128 --eval-games 256 \
  --interval 32 --patience 5 --min-gain 25 --seed 23010000000 \
  --targets 800/1200,800/1400,1300/1200,1300/1400,0/0 --grid-share 0.25 \
  --out training/runs/distill-scale-d256
```

单卡运行将 `torchrun --standalone --nproc-per-node=8` 替换为 `python`。`--games` 与 `--eval-games` 为**单进程**数量，多卡时自动按进程数倍增。训练进度可通过 TensorBoard 查看：

```bash
tensorboard --logdir training/runs/distill-scale-d256 --port 6007
```

| `train/phase` | 阶段 | 训练方式 | 自动切换条件 |
| --- | --- | --- | --- |
| `0` | 预热 PPO（可选） | 随机初始化后用完整终分做 PPO | 完成 `--pretrain` 步 |
| `1` | 策略蒸馏（可选） | 学生自主交互，教师仅在当前合法动作上提供策略标签（75% 低温分布 + 25% Top-1，默认温度 `0.12`），价值头学习实际终分 | 固定集连续 `--patience` 次评测相对基准提升不足 `--min-gain` |
| `2` | 独立 PPO Scaling | 恢复蒸馏最佳权重并重建 Adam，**彻底脱离教师**（无教师损失或 KL 约束），全参数继续终分 PPO | 完成 `--updates` 步 |

> 教师模型仅在蒸馏阶段提供动作标签，并在评测时作为可选对照；导出的学生模型完全独立推理，无需再加载教师。

## 3. Scaling、迁移与续训

- **跨代 / 跨容量 Scaling**：将任意现有策略导出为 ONNX 作为 `--teacher`，配合更大的 `--width`（如 `256` / `512`）、`--layers` 与多卡采样，先蒸馏冷启动再由独立 PPO 突破教师上限。
- **同架构迁移（`--transfer`）**：模拟器、评分或目标分布变更后，使用新目录与新种子仅加载权重并重建优化器（UAF 旧版 2249 维权重会自动零初始化新增的 40 维条件投影）：
  ```bash
  python training/train.py --transfer training/runs/prev/best.pt \
    --width 256 --layers 6 --seed 27000000000 --updates 512 \
    --out training/runs/new-env
  ```
- **断点续训（`--resume`）**：使用与原训练一致的配置、进程数和 `--out`，传入 `--resume <out>/latest.pt`（移除 `--transfer`；若仍在蒸馏/续训阶段需保留同目录的 `distilled.pt`）。续训时允许调大 `--updates`。

## 4. 评测与产物

### 训练产物

每次运行的 `--out` 目录下会自动维护：

- `best.onnx` / `best.pt`：全阶段固定集最高分模型；导出时自动校验 ONNX Runtime 与 PyTorch 的单条及批量输出一致性。
- `pretrained.pt` / `distilled.pt`：预热末步与蒸馏最佳权重。
- `latest.pt`、`progress.jsonl`、`config.json`、`tensorboard/`：最新断点与完整训练日志。

### 关键指标与多模型对照

- `fixed/score`：固定种子贪心评测，用于选模与蒸馏早停判定。
- `fresh/score`：每次换新种子的贪心评测，用于观察泛化。
- `vs_teacher` / `half95`：配置 `--teacher` 时的同种子配对分差及 95% 置信区间半宽。

使用 [benchmark_uaf.py](benchmark_uaf.py) 对多个 ONNX 模型做独立同种子配对评测（首个模型为基线，可用 `--tree-budget 64..4096` 开启树搜索）：

```bash
python training/benchmark_uaf.py \
  --out training/runs/bench --count 2048 \
  baseline=path/to/model_a.onnx candidate=path/to/model_b.onnx
```

## 5. UAF 适配器说明

- **目标软上限**：`--targets` 控制每局耐力（600–1400）与毅力（1000–1500，步长 100，0 为关闭）的面板软上限。默认为 `grid`（均匀覆盖全部 70 组），可用 `off` 关闭，或指定重点组合并配合 `--grid-share` 混入全网格样本。
- **模型 I/O 约定**：UAF 学生模型输入为 `float32 [B, 2289]`（由 [Game::getNNInputV3](../native/monte-carlo-uaf/NeuralNet/NNInput.cpp) 编码），输出为 `float32 [B, 56]`（前 53 维动作 logits 按 `input[:, 6:59]` 屏蔽非法动作，后 3 维为估值）。教师模型兼容 `1121`、`2249`、`2289` 三种输入宽度与 56 维输出。原生组件构建与推理集成见 [native/monte-carlo-uaf/UPSTREAM.md](../native/monte-carlo-uaf/UPSTREAM.md)。

## 6. 接入自定义环境

在 `training/` 下新建模块并通过 `--adapter <pkg>.adapter` 加载，参照 [uaf/adapter.py](uaf/adapter.py) 实现以下接口即可复用整套蒸馏与多卡 PPO Scaling 流程：

1. `arguments(parser)`：注册环境与网络专属参数。
2. `Environment`：提供 `files`、`horizon`、`scale`，以及 `reset(count, seed)`、`step(actions)`（全部结束时观测返回 `None`）、`mask(x)`、`normalize(scores)`、`critic(aux, final)`。
3. `Network`：`forward(x)` 返回 `(logits, value, aux)`，并提供 `parameters_for`、`transfer` 与 `net.export`。
4. `Teacher(path)`（可选）：接受模型路径，返回与学生动作顺序一致的 logits。
