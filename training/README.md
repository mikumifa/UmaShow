# 独立策略训练

[train.py](train.py) 管理训练阶段、分布式同步、评测、断点和导出。[ppo.py](ppo.py) 只处理完整轨迹、合法动作、GAE、策略蒸馏和 PPO。环境、模型和评分在 [uaf/](uaf/) 中。已有的 [larc_graph/](larc_graph/) 独立使用。

## UAF V3 D256 模型接入

[UAF-V3-D256-ppo.onnx](../assets/native/UAF-V3-D256-ppo.onnx) 是六层独立 Transformer 的推理模型，ONNX opset 17，无需加载教师。现有桌面默认模型仍为 V1。请使用支持 2289 维输入的[原生组件源码](../native/monte-carlo-uaf/UPSTREAM.md)重新构建，旧二进制可能回退到手写策略。

- 从 `d256-scratch-umaai-ppo-pt22` 的固定集最高分断点导出，训练步数 2242。固定集均分 32678.28，新种子均分 32577.47，比原版 UmaAi 高 355.42 分。每组 2048 局，双方直接贪心决策，混合目标与种子见下方八卡命令。
- SHA-256 为 `f638344ef863cfe8baea16596439a441d153e6c536734ff3f3233c7174a57666`。
- 在请求的 `options` 中传入 `modelPath` 绝对路径、`uafSearchMode` 取 `auto` 以及 `uafTargets` 数组，例如 `[0,800,0,1200,0]`。耐力和毅力按面板值填写，0 关闭，其余三项始终为 0。用健康、非固定比赛的盘面验证响应中 `backend` 为 `onnx`、`resolvedModelPath` 指向新文件、`fallbackReason` 为空。
- 输入 `input` 为 float32 `[B,2289]`，由 [Game::getNNInputV3](../native/monte-carlo-uaf/NeuralNet/NNInput.cpp) 编码。前 2249 维保留 V2 特征，最后 40 维包含目标、折扣、PT 和事件状态。
- 输出 `output` 为 float32 `[B,56]`。前 53 项是动作 logits，按输入 `[6:59]` 屏蔽非法动作。下标从 0 开始，终分均值为 `38000 + 300 × y[53]`，标准差为 `150 × y[54]`，第 84 百分位预测为 `38000 + 300 × y[55]`。批大小 B 可变。

## 准备 UAF 环境

在仓库根目录执行。使用 Python 3.10 以上、CMake 和 C++17 编译器。生成事件表需要项目的 Node 依赖。在训练机不装 Node 时，可在开发机生成并复制同一版本的 JSON。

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

默认读取 Linux 的 `tmp/build/libuaf_env.so`。其他系统用 `--library` 指定编译出的动态库。每进程使用一个批量环境，默认有 CUDA 就使用 GPU，支持 `--device cpu` 和 `--no-bf16`。

## 从零跑通

这个命令从随机权重开始，只做 PPO，无需任何旧模型。用新输出目录开始每次训练。正式训练可设置 `--width 256 --layers 6` 或 `--width 512 --layers 6`。宽度是 64 的倍数。

```bash
python training/train.py --width 64 --layers 1 --games 8 --chunks 2 \
  --updates 2 --interval 1 --eval-games 8 --out training/runs/smoke
```

## 先 PPO，再蒸馏，最后独立 PPO

教师接受 [UAF 的 1121、2249 或 2289 维输入](../native/monte-carlo-uaf/UPSTREAM.md)，需要动态 batch 和 56 维输出。将有权使用的原版 UmaAi ONNX 放到 `tmp/teacher.onnx`，也可将 `--teacher` 换成自己的 UAF ONNX，例如 `assets/native/UAF-V1-residual-frozen128.onnx`。仅指定 `--teacher` 会直接从蒸馏开始。

```bash
OMP_NUM_THREADS=4 torchrun --standalone --nproc-per-node=8 training/train.py \
  --teacher tmp/teacher.onnx --pretrain 512 --updates 4096 \
  --width 256 --layers 6 --games 128 --eval-games 256 \
  --interval 32 --patience 5 --min-gain 25 --seed 23010000000 \
  --targets 800/1200,800/1400,1300/1200,1300/1400,0/0 --grid-share 0.25 \
  --out training/runs/independent
tensorboard --logdir training/runs/independent --port 6007
```

在另一个终端启动 TensorBoard。单卡运行可将 `torchrun --standalone --nproc-per-node=8` 换成 `python`。每步局数和每次评测局数均按进程数相乘，示例每步采集 1024 局，每套验证使用 2048 局。

| train/phase | 优化目标 | 切换条件 |
| --- | --- | --- |
| 0 | 随机初始化后用完整育成终分做 PPO | 达到 `--pretrain` 步 |
| 1 | 学生自己走，教师只标注当前合法动作，价值头学习实际终分 | 学生固定集分数连续 `--patience` 次评测没有累计超过 `--min-gain` 的提升 |
| 2 | 恢复蒸馏阶段固定集最高分权重，重建 Adam，重新采样，全部参数做 PPO | 本阶段完成 `--updates` 步 |

蒸馏使用 75% 低温分布与 25% 教师首选动作，温度默认 0.12。第一次蒸馏评测建立基准，超过基准 25 分才重置停滞计数，期间每个新高都会保存。示例中基准之后至少再评 5 次。判断只看学生自身的固定集走势，追平教师不会触发切换。两个 PPO 阶段都没有教师损失、教师 KL 或配对推演。教师仅在评测时作对照，导出的学生独立推理。

## 目标和评测

每局固定同一组耐力、毅力软上限。输入为面板值，耐力 600–1400，毅力 1000–1500，每 100 一档，0 表示关闭。超出目标后每 100 点新增属性评分依次保留 50%、40%、30%、20%、10%，此后维持 10%。训练涨幅不变。PT 普通局每点 2.20 分，切者 2.42 分。训练、终局结算和原生推理共用 C++ 代码。

- `--targets grid` 默认均衡覆盖 70 种组合。`off` 关闭两项，也可以指定一个或多个组合。示例的 75% 局数均衡分配到四个重点组合和无上限，其余 25% 覆盖全网格。组别和配卡独立打乱。
- `train/score` 来自采样策略。`fixed/score` 用同一批种子贪心决策，负责选模。`fresh/score` 每次换新种子。评测双方的马娘、配卡、突破、目标和初始种子一致。`vs_teacher` 是学生减教师，`half95` 是配对分差的近似 95% 置信区间半宽。正式比较用未参与选模的独立种子。
- `best.pt`、`best.onnx` 保存所有阶段固定集最高分模型。导出检查 ONNX Runtime 与 PyTorch 的单局和批量输出。`pretrained.pt` 和 `distilled.pt` 分别是前置 PPO 末步与蒸馏最佳。部署 2289 维模型前要从本版源代码重建 UAF 组件。
- `latest.pt` 每次评测后保存优化器、模型和阶段计数。中断恢复用原命令和原目录，加入 `--resume training/runs/independent/latest.pt`，移除 `--transfer`。同一目录需保留 `distilled.pt`。允许增大最终 PPO 总步数，其他训练配置、进程数和数据指纹保持一致。

## 换环境或版本

同一结构更换模拟器或评分后，重建动态库和事件表，用 `--transfer` 仅加载权重，在新目录和新种子上重建 Adam。旧版 2249 维 D256 权重会零初始化新增的两个条件投影。架构不同可以改用 ONNX 教师。

```bash
python training/train.py --transfer training/runs/independent/best.pt \
  --width 256 --layers 6 --seed 27000000000 --updates 512 \
  --targets 800/1200,800/1400,1300/1200,1300/1400 --out training/runs/new-env
```

接入另一套模拟器时，在 `training/` 下新建包，用 `--adapter 新包名.adapter` 导入。参照 [uaf/adapter.py](uaf/adapter.py) 实现以下接口。

1. `arguments(parser)` 注册专用参数。环境提供 `files`、`horizon`、`scale`。每个进程内 `reset(count, seed)` 返回首批观测，`step(actions)` 返回下一批观测和各局终分，全部结束后观测为 None。提前结束的行保持空动作掩码并保留终分。
2. `mask(x)` 返回合法动作布尔矩阵，`normalize(scores)` 统一终分和估值单位，`critic(aux, final)` 返回价值损失和均方误差。
3. `Network` 返回动作 logits、归一化均值和价值头辅助输出。提供 `parameters_for`、`transfer` 与 `net.export`。可选 `Teacher(path)` 只返回与学生动作顺序相同的 logits。
