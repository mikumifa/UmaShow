# UAF 训练与评测

本文所有训练和评测实验仅在远端 Linux 主机运行。以下命令均从 **UmaShow 仓库根目录** 执行。每次运行给 `--out` 指定一个新目录，产物保存在该目录，不会替换客户端内置模型。

## V3 属性软上限与校准环境

PT 按整局购技后的评分估值。普通局每点 2.20 分，切者乘 1.1，即 2.42 分。普通局的基准来自 70 局实机记录，扣去五维与固有评分后为 546730 分，共花费 248912 PT。这个比值已经包含提示折扣和进化收益，因此不再额外加提示分。训练日志的 `skill_pt` 只统计可用余额，属性软上限只影响对应属性的评分。

更新后请重新编译 `uaf_env`。沿用旧环境的 V3 权重时用 `--transfer` 开新目录，`--resume` 只用于环境和参数一致的中断续跑。V3 使用下方命令生成的事件表。未传事件表的离线模拟使用内置支援事件表，可用 `node -r ts-node/register/transpile-only .erb/scripts/generate-uaf-offline-events.ts --check` 核对。

初始迁移以 V1 残差模型第 256 步的 `model` 权重初始化学生。学生从第一步起更新全部参数，原主干、旧残差、新分支的初始学习率分别为 3e-6、7e-5、1.5e-3。前 16 步用旧模型在学生访问的合法盘面上做低温策略蒸馏。随后新分支学习率改为 4e-4，切换到同策略 PPO，教师只参与评估。价值头学习校准模拟器的实际折扣终分。耐力和毅力专训沿用上一阶段第 512 步的全部权重和优化器，直接进行 PPO，采集新轨迹。

每局的 `targets` 固定为 `[0, 耐力, 0, 毅力, 0]`。耐力取 600 到 1400，毅力取 1000 到 1500，每 100 一档，任一项可用 0 表示无上限。超过目标后，每 100 面板点对应的评分增量分别按 50%、40%、30%、20% 计入，再往上按 10% 计入。其余三维及技能分保持原评分。物理上限和训练实际涨幅保持原样。V3 追加 40 项输入，教师只读取前 2249 项。每 128 局覆盖全部 70 种组合，含 21 局无上限、53 局单项及 54 局双项。评估双方使用相同角色、卡组、突破数、上限及初始种子。

在仓库根目录准备原版 UmaAi ONNX、旧权重以及与客户端同版本的数据库和事件表。生成事件表需要项目的 Node 依赖。分机运行时把生成的 JSON 一起拷到训练目录。

```sh
mkdir -p tmp/v3-input
cp assets/data/monte_carlo.json src/constant/raceGradeCalendar.json \
  src/renderer/data/race_planner_data.json tmp/uaf-input/UmaShowMonteCarloUAF.onnx tmp/v3-input/
node_modules/.bin/ts-node --transpile-only training/uaf/forecasts.ts > tmp/uaf-forecasts.json
cmake -S training/uaf -B tmp/build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/build --target uaf_env -j8
OMP_NUM_THREADS=6 .venv/bin/python -m torch.distributed.run --standalone --nproc-per-node=8 \
  training/uaf/train_softcaps.py --inputs tmp/v3-input --forecasts tmp/uaf-forecasts.json \
  --library tmp/build/libuaf_env.so --teacher /path/to/frozen256.pt \
  --transfer /path/to/v3-step-512.pt --distill 0 --games 128 --updates 256 \
  --seed 9700000000 --eval-games 256 --interval 32 --out training/uaf/runs/tree-v1/v3-stamina-guts-256
```

每卡 128 局，八卡合计 1024 局。若只有旧 V1，移除 `--transfer` 并改成 `--distill 16` 即可直接在双项设置上做初始迁移。每 16 步保存 `latest.pt`，每 256 步保留快照。续训指定新的输出目录并将 `--transfer` 换为 `--resume 旧目录/latest.pt`，`--updates` 是目标总步数。按 `fixed/score` 选择本次运行的 `best.pt` 并验证导出 `best.onnx`。使用支持 2289 维输入的新版 UAF 组件加载。

* `fresh/vs_v1` 为随机设置在新种子上相对 V1 第 256 步的折扣分差，`off/vs_v1` 为全部关闭的分差。
* `typical/vs_blind` 使用耐力 900、毅力 1200，双方均按这组目标结算，只隐藏对照侧的模型目标输入。以上均为模型直接决策，`half95` 是对应与 V1 配对分差的 95% 区间半宽，`blind_half95` 对应隐藏目标的对照。
* `score` 是折扣后终分，`raw_score` 是相同轨迹按原公式结算的分数。应在同一组配置内比较。

## 快速启动 64 × 4 × 2,048 配对 PPO

使用 Python 3.10、支持 BF16 的 NVIDIA GPU、C++17 和 OpenMP。训练从历史最佳 `update-3072.pt` 恢复权重、Adam 和随机数状态，重新从第 0 步记录指标。`distilled.pt` 仅用于评测，蒸馏 KL 权重始终为 0。普通 PPO 的裁剪和 KL 提前停止仍然生效。

初始模型和输入需单独迁移。将下列六个文件按相对路径放到仓库根目录下。若有打包好的 `uaf-start.tar` 和 `SHA256SUMS`，在新工作区执行 `tar -xf /path/to/uaf-start.tar` 和 `sha256sum -c /path/to/SHA256SUMS`。启动时会校验训练输入与检查点指纹。

* `training/uaf/runs/tree-v1/distill-d256/` 下的 `update-3072.pt` 和 `distilled.pt`。
* `tmp/uaf-input/` 下的 `monte_carlo.json`、`raceGradeCalendar.json`、`race_planner_data.json` 和 `UmaShowMonteCarloUAF.onnx`。

```bash
python3.10 -m venv .venv
.venv/bin/python -m pip install -r training/uaf/requirements.txt
cmake -S training/uaf -B tmp/uaf-pair-four-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-pair-four-build --target uaf_env -j 8
UAF_INPUTS=tmp/uaf-input UAF_LIBRARY=tmp/uaf-pair-four-build/libuaf_env.so \
  OMP_NUM_THREADS=2 .venv/bin/python -m unittest discover -s training/uaf -p 'test_*.py'

# 8 张 A800，64 个物理核、128 个硬件线程。按实际资源调节。
parallel=(--pair-gpus 8 --pair-streams 2 --pair-threads 8 --pair-batch 1024)
bash training/uaf/run_paired_2048.sh tmp/uaf-smoke "${parallel[@]}" \
  --smoke --seed 215648000 --updates 1 --eval-games 24 --tree-games 6
# 检查 tmp/uaf-smoke/progress.jsonl 和 complete.jsonl 后启动正式训练。
bash training/uaf/run_paired_2048.sh training/uaf/runs/tree-v1/paired-64x4x2048-d256 "${parallel[@]}"
```

每轮先采集 192 局。每局提前指定一个候选决策位置，从仍在育成的候选中随机取 64 个。每个盘面保留概率最高的三个合法动作，再按剩余概率分布抽一个，按整段剩余概率加权。若可选动作不足四个，重复合法动作并赋零权重。每个候选都在同组随机条件下独立推演 2,048 次到结算。只有第一步强制执行候选动作，其余步骤从当轮策略采样。新增决策样本数、候选数和每个候选的重复次数分别由 `--pair-roots`、`--pair-candidates` 和 `--repeats` 设置。

### 多卡并行与验证

* 每批 32 次重复，固定随机流偏移，按批次分给 GPU。每条 CUDA 流有独立的推理缓冲区和一组 OpenMP 模拟线程。多条流让模拟与推理重叠。每轮同步当前策略，汇总所有终分后只在主卡上优化一次 PPO 批次。GPU 数变化不会增加推演总量。单卡可设 `--pair-gpus 1 --pair-streams 2 --pair-threads 4`。不传并行参数时使用普通单卡推理。
* `paired/rollout_seconds` 包括模型同步、推演和结果汇总。`paired/mean_worker_*` 是并行任务各自耗时的平均值。每轮应看到 `paired/rollouts=524288`、`paired/roots=64`、`paired/optimizer_steps>0` 和 `train/anchor_weight=0`。每轮保存 `latest.pt`。恢复时指定新输出目录并追加 `--resume 旧目录/latest.pt`，保留原环境库、输入、最佳检查点和推理批大小。
* [bench_paired.py](bench_paired.py) 固定盘面、动作和随机种子，逐项比较不同并行配置下的终分，统计纯推演耗时。完整一轮耗时可对比不同卡数的单轮试跑日志 `elapsed_seconds`，不含进程启动和初始评测。
* [bench_depth.py](bench_depth.py) 单独评测树搜索深度。两种深度共享盘面和搜索种子，用另一组随机种子对首步选择配对复评，后续按模型贪心选择至终局。未改选的盘面分差为零。区间按盘面计算。这项实验不改变 PPO 的采样策略。

```bash
OMP_WAIT_POLICY=PASSIVE .venv/bin/python training/uaf/bench_paired.py \
  --devices 1 2 4 8 --threads 8 --streams 2 --repeats 512 --trials 2
.venv/bin/python training/uaf/bench_depth.py --depths 1 2 --boards 1536 \
  --seed 4200000000 --out tmp/uaf-depth-1-2
CUDA_VISIBLE_DEVICES=-1 .venv/bin/python training/uaf/serve_tensorboard.py \
  --host 127.0.0.1 --port 6007 --logdir training/uaf/runs/tree-v1 --reload_interval 10
```

### 自适应配对 PPO

[run_adaptive.sh](run_adaptive.sh) 从相同起点采集 192 局，抽取 128 个不同育成的决策盘面。每轮总预算为 128 × 4 × 1,024 = 524,288 次推演。这里的 4 是一次配对推演的槽位数，1,024 是平均预算。实际参评动作数由每个盘面的 53 维合法动作掩码决定。每条分支仍按当轮策略采样至结算。

1. **初筛**时每个合法动作跑 32 次。同盘面所有动作使用相同的随机流，按四个一组打包。不满一组时用首选补齐，补位消耗预算但不重复计入统计。
2. **分配预算**时保留策略前两名、前三名之外初筛均分最高的动作，以及剩余动作中初筛均分最高的一项。按候选中前两名的配对分差和标准误判断难度。每个有备选的盘面至少追加四组，每组 32 次，剩余组数按难度排名分配。分差小且波动大的盘面分得更多。
3. **独立复评**时所有合法动作换一组种子再跑 32 次，入围动作按分配结果继续加样。初筛分数不进入训练目标。各动作均分按当轮策略概率加权得到价值目标。策略优势使用对首选的配对分差，再减去该分差的策略期望。每个盘面的损失权重与复评次数无关。
4. **PPO 更新**保留原主轨迹。对初筛选出的前三名之外的动作，若独立复评领先首选超过 2.58 个配对标准误，额外加入裁剪后的成对偏好损失。强度按扣除阈值后的分差归一化，上限为 1，系数为配对损失的 0.25。配对项仍在主策略损失中占 5%。该阈值用于控制学习信号，不能当作多重比较校正后的统计结论。
5. **训练后搜索**沿用定期树搜索和最终检查点评测。用 `tree/vs_greedy` 检查全程搜索相对同一模型直接选动作的得分变化。初筛结果不会替代 PPO 实际执行的动作。

```bash
# 八卡机器并行跑两个实验。以下命令分别在两个终端执行。
CUDA_VISIBLE_DEVICES=0,1,2,3 bash training/uaf/run_paired_2048.sh \
  training/uaf/runs/tree-v1/paired-64x4x2048-d256 --pair-gpus 4 --pair-streams 2 --pair-threads 8
CUDA_VISIBLE_DEVICES=4,5,6,7 bash training/uaf/run_adaptive.sh \
  training/uaf/runs/tree-v1/adaptive-128-d256 --pair-gpus 4 --pair-streams 2 --pair-threads 8
```

| TensorBoard 指标 | 含义 |
| --- | --- |
| `paired/decision_coverage` | 获得额外推演的盘面占全部主轨迹决策的比例。 |
| `paired/legal_actions` | 选中盘面上合法的盘面与动作组合总数，排除补位。 |
| `paired/screened_fraction`、`paired/confirmed_fraction` | 选中盘面的合法动作初筛和复评覆盖率，均应为 1。 |
| `paired/screen_rollouts`、`paired/refine_rollouts` | 初筛和追加的推演次数。复评的基础预算与初筛相等。 |
| `paired/min_final_repeats`、`paired/max_final_repeats` | 各盘面入围动作复评次数的最小值和最大值。 |
| `paired/outsider_confirmed_rate` | 具备四个或更多合法动作的盘面中，第三名以外的挑战者通过独立复评阈值的比例。 |

比较两组时使用相同步数的 `fresh/vs_start` 及配对区间。重新启动后的 `progress.jsonl` 中，首条 `elapsed_seconds` 是启动基线评测之后的首轮训练时间，后续相邻两条之差还包含上一轮的存盘和定期评测。

### 普通 PPO 与搜索策略蒸馏

使用 [run_search_distill.sh](run_search_distill.sh) 从同一个历史检查点启动。默认用四张卡，推演预算和自适应配对组相同。

```bash
CUDA_VISIBLE_DEVICES=0,1,2,3 bash training/uaf/run_search_distill.sh \
  training/uaf/runs/tree-v1/ppo-search-distill-128-d256
```

每轮先由当前策略采集 192 局完整育成。普通 PPO 的采样动作、行为概率、优势和价值目标全部沿用真实主轨迹。另从 128 局各抽一个盘面，对所有合法动作初筛、独立复评并按难度追加预算。分支只产生策略标签。更新前策略保持不变，下一轮重新生成标签。旧的 `distilled.pt` 仅作评测参照，训练中没有固定教师的 KL 约束。

复评用相同随机条件比较每个动作和模型首选的终分。以配对均分差 Δ 和标准误 SE 构造软标签 `softmax((Δ - 2 × SE) / 50)`，非法动作的目标概率为零。初筛结果只影响预算分配。惩罚系数和温度是可调的启发式参数，首选对自身的差值和标准误均为零。这个规则会偏向首选，不能用来宣称动作显著胜出。交叉熵不再按行为概率加权，因此模型原本很少选的动作也能收到梯度。

策略损失默认使用 0.5 倍 PPO 裁剪项和 0.5 倍搜索交叉熵，实际梯度贡献取决于各项的尺度。价值损失和熵奖励单独计算，所有项共用 Adam 更新、梯度裁剪和 PPO 的 KL 提前停止。可用 `--pair-weight`、`--search-temperature`、`--search-se-penalty` 调参。续训时需要匹配检查点中的训练目标和参数。

* `search_distill/teacher_entropy` 和 `teacher_kl` 衡量搜索标签的熵及其相对采样策略的 KL 散度。`cross_entropy` 记录优化时的交叉熵。
* `search_distill/change_rate` 是搜索标签首选与模型首选不同的盘面比例。`outside_top3_rate` 和 `outside_top3_mass` 分别统计搜索首选落在模型前三名之外的频率和这些动作的总目标概率。
* `paired/confirmed_fraction` 只统计选中盘面的合法动作复评覆盖率。用 `paired/decision_coverage` 看所有主轨迹决策中有多少接受了搜索。

### 八卡推演与 CPU 亲和性

`--fast-rollouts` 只改变分支推理。每张卡上的多条 CUDA 流共用一份只读策略副本，线性层权重以 BF16 常驻显存，归一化层保留 FP32。推演只计算 53 个动作的 logits，返回给模拟器的后三列补零。主轨迹和 PPO 仍使用完整模型。每批推演开始前先同步权重，全部分支结束后再更新模型。

不同盘面和不同随机流可以并行。分配任务时按照抓取盘面的回合数，把长短不同的育成分给各条流。每条流有独立的输入输出缓冲区和 CUDA 图，CPU 模拟可以和其他流的推理重叠。初筛结束后才能分配复评预算，复评完成后才能生成本轮的策略标签。

以下示例适用于两颗各 32 个物理核的 CPU，超线程编号比对应物理核大 64，GPU 0–3 靠近第一颗 CPU，GPU 4–7 靠近第二颗 CPU。先用 `lscpu -e=CPU,CORE,NODE` 和 `nvidia-smi topo -m` 核对机器拓扑。可省略 `--pair-cpu-sets` 由系统调度。指定时按可见 GPU 顺序填写每张卡的 Linux CPU 列表，用分号分隔，列表不能重叠。

```bash
groups='0-7,64-71;8-15,72-79;16-23,80-87;24-31,88-95;32-39,96-103;40-47,104-111;48-55,112-119;56-63,120-127'
CUDA_VISIBLE_DEVICES=0,1,2,3,4,5,6,7 bash training/uaf/run_search_distill.sh \
  training/uaf/runs/tree-v1/ppo-search-distill-128-d256-fast8 \
  --pair-gpus 8 --pair-streams 4 --pair-threads 4 --pair-batch 1024 \
  --fast-rollouts --pair-cpu-sets "$groups"
```

续训时另选新目录并追加 `--resume 旧目录/latest.pt --tensorboard 原始目录/tensorboard`。硬件配置可调整，推理批大小会影响数值复现，需与检查点一致。使用相邻 `progress.jsonl` 记录的 `elapsed_seconds` 差值评估整步速度。单独统计定期评测和进程恢复的耗时。每个工作线程的推理和模拟时间会与其他线程重叠，不能把这些时间相加作为整步耗时。

### 五档保留率训练

[train_goals.py](train_goals.py) 以均分策略初始化共享模型，100%、80%、60%、40%、20% 五档每步一起更新。100% 学全局均分，80% 学同一套资源下最高 80% 的平均终分，20% 最激进。旧模型只用于初始化和评测。五档都更新主干、策略和价值头，优化器从新状态开始。保留率在每局开局确定，所有育成均跑到终局。

每步抽取六套配置，每套用八个开局分别跑五档，共 240 局。共享同一开局的五行只有目标编码不同。模型的预留输入通道 1–5 和动作打分层都使用目标，训练和搜索分支保留当前目标。默认用 128 个盘面、每步 524,288 次推演，所有合法动作先初筛再独立复评。PPO 权重 0.9，搜索策略交叉熵权重 0.1，搜索温度 20，标准误惩罚系数 2。所有动作都没有过线的盘面不贡献搜索梯度。

* 每套配置固定马娘版本、六张支援卡及各自突破数、继承与初始加成。选马要求草地、模板距离和跑法适性至少 B。支援卡按技能提示筛选，某个跑法或距离标签出现至少三次并占提示数一半以上时，视为专用卡，只保留匹配模板的卡。这是对技能适配的近似，未模拟具体技能的赛场收益。
* 设保留率为 p，终分为 S。按配置、档位独立跑 128 局估计分位点 q，100% 直接取 q=0。训练最大化上尾均分 q + E[max(S−q, 0)] / p。每局决策和所有候选动作共享同一个 q，PPO 和搜索用 max(S−q, 0) / p。PPO 使用完整终局回报和状态基线，价值头仍预测实际终分分布。
* 第 4 步和之后每 128 步用新种子评测。默认每种策略用 48 套配置，每套 128 局。按各自终分排序，边界不足一局时按比例加权，先在每套内计算再等权汇总。原始结果在 `matched-步数.npz`，逐配置结果在同名 JSON。分数差的近似 95% 区间以配置为单位估计。
* 看 `matched_80/vs_top100` 判断 80% 档相对同一步的均分策略是否提高了前 80% 的均分。`matched_80/vs_start` 是相对旧模型的同口径差值。`mean_delta` 和 `discarded_delta` 分别是全局均分和被放弃部分均分相对旧模型的变化。其他档替换数字即可。`train_80/retained_score` 每配置只有八局且使用采样，仅作训练诊断。

先按上面的步骤准备输入，在独立目录编译带目标编码和搜索接口的模拟器。下面的 `groups` 沿用八卡亲和性示例。

```bash
cmake -S training/uaf -B tmp/uaf-goals-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-goals-build --target uaf_env -j 8
start=training/uaf/runs/tree-v1/ppo-search-distill-128-d256-fast8/update-1024.pt
out=training/uaf/runs/tree-v1/ppo-goals-5x128-d256
OMP_WAIT_POLICY=PASSIVE .venv/bin/python training/uaf/train_goals.py \
  --start "$start" --out "$out" --gpus 8 --streams 4 --threads 4 --cpu-sets "$groups"
.venv/bin/python training/uaf/goal_eval.py --checkpoint "$out/latest.pt" \
  --top-percent 80 --depth 0 --out tmp/uaf-goal80
```

续训时保持相同的起点文件，换新目录并指定 `--resume 旧目录/latest.pt`。评测不指定 `--top-percent` 时跑全部五档。`--depth 0` 直接选动作，1–16 限制树搜索的最大决策深度，`--budget` 独立控制每次决策的模拟预算。树搜索用独立的直接策略校准局近似分数线，非终局按同一根节点的剩余波动估算过线收益。预计超线收益不足一分时回退到该档策略。树搜索开销较大，可先用 `--lineups 1 --games 8 --budget 64` 试运行。此接口用于离线育成，客户端仍使用原有内置模型。

### 区分采样表现和贪心表现

训练时每步按策略概率采样，`train/score` 是每轮 192 局的均分。熵降低时，单靠减少随机选错动作，采样分就可能提高。贪心评测每步选择最高概率动作。两者应分别与起点在相同选法下比较。

* `fixed` 复用同一批 3,072 局选择检查点。起点也曾通过这批局筛选，`fixed/vs_start` 有选择偏差。
* `fresh` 每次用新种子。相同步数的各组复用相同的 3,072 局，模型与起点在相同角色、配卡和环境种子下配对。查看 `fresh/vs_start`、`fresh/vs_start_low95`、`fresh/vs_start_high95`。不要用最高的 fresh 分数选模型。
* [policy_eval.py](policy_eval.py) 针对指定检查点额外抽取 12,288 局，六套卡组各 2,048 局。采样与贪心都使用 FP32 推理，采样温度为 1，并在模型间共享动作采样随机流。训练使用 BF16。每个里程碑使用独立种子，和最终测试分开。输出 `pairs.npz` 和 `metrics.json`，含分卡组、原卡组和换卡结果，以及分数的第 10、90 百分位。胜率按候选终分高于起点的局数占比计算。`greedy_minus_sample.vs_start` 是贪心提升减去采样提升。区间以一局为单位，按单次比较计算，不覆盖多次挑选最优结果带来的偏差。
* 另取 1,536 局起点策略采样的决策，比较两模型在相同状态上的平均熵。只调起点温度，使其平均熵匹配候选，保持动作排序不变。再用同一批 12,288 局测候选相对这个对照的采样分差 `sample_vs_matched.vs_start`。平均熵匹配仅对校准集成立，不能保证两者在各自实际访问的每个盘面上熵都相等。
* 正式训练结束后再用 12,288 局独立测试验证 fixed 选出的检查点。另用 1,536 局测全程树搜索和集成。`test_tree/vs_greedy` 衡量同一模型加搜索的收益。

```bash
CUDA_VISIBLE_DEVICES=3 .venv/bin/python training/uaf/policy_eval.py \
  training/uaf/runs/tree-v1/ppo-search-distill-128-d256/update-32.pt \
  --out training/uaf/runs/policy-eval/ppo-search-distill-128-d256/32
```

### 固定推演量的实测结果

在 A800 80 GB 和双路 Xeon Platinum 8358 上按上述单轮试跑命令改变卡数。每卡 2 条流，每条流 8 个模拟线程，推理批大小 1,024。每档实际推演 524,288 次，包括首步共 17,367,040 个分支决策。每档执行 14 次 Adam 更新，更新后的全部模型参数和 Adam 状态逐项相同。

| GPU 数 | 推演耗时 | 采集、推演和 PPO 更新合计 | 合计加速比 |
| ---: | ---: | ---: | ---: |
| 1 | 98.48 秒 | 101.10 秒 | 1.00× |
| 2 | 52.39 秒 | 55.00 秒 | 1.84× |
| 4 | 27.48 秒 | 30.55 秒 | 3.31× |
| 8 | 15.69 秒 | 18.36 秒 | 5.51× |

每档各跑一轮，1、2、4 卡实验分用不同的卡，同时运行，8 卡单独运行。表中不含评测和存盘。速度随 CPU 负载、剩余育成长度和硬件变化。

独立树搜索对照使用相同起点、每盘 128 次预算、4 个入围候选，首步改选后另用 32 次配对推演复评。深度上限从 1 调到 2，在种子 4100000000 起的 768 个盘面上平均增加 13.02 分，在种子 4200000000 起的 1,536 个盘面上平均减少 3.36 分。合并均值为 +2.10 分，近似 95% 区间为 [−3.19, +7.39]。在后一批盘面将上限从 2 调到 4，平均实际最大深度为 2.41，分差为 +2.87 [ +0.11, +5.63 ]，搜索耗时增加 51%。这些比较只衡量首步选法，不能据此推断 PPO 增益。

## 环境与输入

使用 C++17、CMake、Python 3.10 及以上版本、NumPy、支持 CUDA 的 PyTorch、ONNX 和 ONNX Runtime。C++ 搜索评测另需将 Linux x64 版 ONNX Runtime 1.22.0 解压到 `tmp/deps/onnxruntime-linux-x64-1.22.0`，或在配置 CMake 时用 `-DUMASHOW_ONNXRUNTIME_ROOT=路径` 指定。GCC 8 构建时会自动链接 `stdc++fs`。

按上文准备四个固定输入文件。原版 V1 模型的来源和校验值见 [UmaAi 上游说明](../../native/monte-carlo-uaf/UPSTREAM.md)。以下为旧版实验的构建命令。

```bash
cmake -S training/uaf -B tmp/uaf-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-build --target uaf_env -j 4
UAF_INPUTS=tmp/uaf-input python training/uaf/test_uaf.py
UAF_INPUTS=tmp/uaf-input python training/uaf/test_transformer.py
```

### 配卡、固有和终分

- [decks.json](decks.json) 的 6 套模板覆盖英里前列、英里居中、长距离领头、长距离前列、中距离前列和中距离居中。主卡与替换卡合计 44 张，模板按种子轮换。默认有 35% 概率替换一个槽位。遇到同角色的不同卡，会再调整冲突槽位，无法组成合法卡组时会报错。
- 六张卡各自独立、等概率抽取 0–4 破，取该突破档的满级面板。育成角色从 178 个版本中排除与支援卡同角色的候选后随机抽取，固定五星。距离和跑法是模板名称，抽角色时不限定适性。跨列或叠放的替换槽位按截图推定。继承默认蓝因子为 9/3/3/3/0。
- 离线完整育成按场地和距离适性均达 B 及以上、当前估算粉丝数筛选自由赛。假设胜利，仅累计可匹配的固定赛和实际选择的自由赛的基础粉丝，未计支援加成。条件型赛程目标、低体力和连赛风险仍未完整模拟。搜索使用实况当回合的可比赛状态，未来赛程未做同样的逐场粉丝推演。
- 模拟器按各档等级判断固有是否解锁，并计算羁绊、编成、训练人数等条件。部分效果仍有近似，例如粉丝数和离线已学技能数按回合估计。实况包提供 `uaf_skillCounts` 时采用当前速度、加速、回复技能数，后续推演不模拟新购技能。分类依据正向自身效果，见[生成脚本](../../python/generate_uaf_skill_types.py)。
- **只优化模拟终分**。五项属性按上限和评分表计分，技能点按上面的整局比率折算，再加固有等已获得的技能分。大会奖励已计入结算，75 胜仅用于观察，不额外加分。继承、随机事件、技能购买收益等存在近似，模拟分差不能直接换算成实战提升。

### 模型接口

V1 输入为 1,121 个浮点值。V2 保留全部 V1 特征，再加入 50 个训练与相谈组合的预览（每个 20 项）、6 张卡的实际效果和解锁信息（每张 16 项）、32 项育成进度信息，共 2,249 项。两版输出均为 53 个行动分数和 3 个估值。只在合法行动中选择，固定比赛由模拟器跳过。治病由完整模拟处理。详细偏移见[输入约定](../../native/monte-carlo-uaf/UPSTREAM.md#search-settings)。

## 先蒸馏 UmaAi，再用终分强化学习

[run_distill.sh](run_distill.sh) 启动独立的对照实验。教师是固定的原版 UmaAi V1，学生从树搜索续训第 2,048 次新增更新保存的 d256 检查点加载权重。学生使用 V2 特征，导出的 ONNX 可以单独推理。蒸馏与 PPO 分别初始化 Adam，阶段内恢复时沿用对应的优化器、随机数状态和育成种子。

1. 前 2,048 次更新做策略蒸馏。教师和学生在同一盘面分别选择自己的最高分合法动作。由教师实际走下一步的概率从 1 线性降到 0，教师始终为双方遇到的盘面提供标签。标签由 75% 的低温策略分布和 25% 的教师首选动作组成。温度默认 0.12。首次拟合前把学生策略头的输出缩放至 0.2 倍，保持原有动作排序。价值头和终分分布只学实际结算分。
2. 按固定集平均终分选择蒸馏阶段的 `distilled.pt`。PPO 从该权重重新采集完整育成，混合策略轨迹不参与 PPO。前 4,096 次 PPO 更新对冻结的蒸馏策略加 KL 约束，系数从 0.1 线性降到 0。PPO 学习率默认 0.000015。树搜索仅参与评测，不生成训练标签。
3. 两阶段共 40,960 次更新，默认每次 192 局。训练种子从 200,000,000 开始。固定集与原树搜索实验共用，新种子验证从 `2,500,000,000 + 新增更新次数 × 3072` 开始，独立测试从 3,600,000,000 开始。

在已准备好 C++ 库和原检查点的远端运行。输出目录应与树搜索实验分开。

```bash
bash training/uaf/run_distill.sh training/uaf/runs/tree-v1/distill-d256
```

恢复时用同一脚本、新的输出目录，并添加 `--resume 上一目录/latest.pt`。保留上一目录中的 `best.pt` 和已生成的 `distilled.pt`。脚本会检查阶段参数、原始权重和环境输入。横轴从蒸馏开始计数。

| 曲线 | 用途 |
| --- | --- |
| `fresh/vs_v1` | 首选。新种子上学生相对原版 UmaAi 的平均终分差。 |
| `fresh/vs_distilled` | 进入 PPO 后相对蒸馏最佳检查点的平均终分差。 |
| `fresh/vs_start` | 相对载入的 d256 初始权重的平均终分差。 |
| `distill/agreement`、`distill/teacher_kl` | 训练盘面的首选一致率和策略分布差异，仅用于检查拟合过程。 |
| `train/anchor_weight` | PPO 对冻结蒸馏策略的约束系数。 |

## 多分支配对 PPO

[run_paired.sh](run_paired.sh) 从蒸馏实验 `distill-d256/update-3072.pt` 接续模型、Adam、随机数状态和下一个育成种子。前面已跑 2,048 步蒸馏和 1,024 步 PPO。新版横轴从 0 开始，剩余 37,888 步。每步采集 192 局主轨迹，树搜索只用于评测。

加上 `--distilled-eval-only` 时，`--distilled-anchor` 指向的 `distilled.pt` 只用于同局评测。从第 1 步起，PPO 优化器不接收蒸馏模型，`train/anchor_weight` 恒为 0。PPO 仍按当轮采样策略计算裁剪和 KL 提前停止。省略该选项可复现旧实验，蒸馏 KL 系数从 0.075 逐步降至 0。

- GAE 使用 γ=1、λ=0.99，终局奖励仍是模拟器结算分。每轮在 78 个可能的决策位置上分层抽取最多 64 个盘面，每局至多一个，跳过已结束的局。抽样位置在采集动作前确定。
- [paired.py](paired.py) 枚举原策略概率最高的两个动作，从剩余合法动作中按条件概率抽一个。第三项权重为剩余概率之和，动作概率比仍按其原始无条件概率计算。若不足三个可选动作，用零权重合法动作补齐。各候选都独立于主轨迹，按冻结的当轮策略续推到结算。
- 每个候选模拟 8 次。同组内各候选在每个决策步骤共用模拟器随机种子和各动作的 Gumbel 随机数。不同动作可能触发不同事件，配对无法保证未来完全相同。记录前两项终分差的抽样标准误，以及按独立采样估计的标准误。
- 每对续推使用前两项按相对概率加权的终分作共同基线。配对优势用于带概率权重的 PPO 裁剪损失，占策略损失 5%，和主轨迹共用一次优化器更新、KL 提前停止和梯度裁剪。
- 各候选的均分按策略概率加权，得到分支点的估值。分支点及之前的价值均值目标混入 75% 的该估值，分支点之前的 GAE 也混入该估值。分支点自身的主轨迹动作优势、后续决策和终分分布目标保留实际轨迹信息，避免把多次平均后的低方差学成单局的低方差。

在远端仓库根目录构建和测试，已运行的实验无需重复启动。

```bash
cmake -S training/uaf -B tmp/uaf-pair-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-pair-build --target uaf_env -j 3
UAF_INPUTS=tmp/uaf-input UAF_LIBRARY=tmp/uaf-pair-build/libuaf_env.so .venv/bin/python -m unittest discover -s training/uaf -p 'test_*.py'
bash training/uaf/run_paired.sh training/uaf/runs/tree-v1/paired-noanchor-d256 --distilled-eval-only
```

续跑时确认旧进程已退出，保持 `--distilled-eval-only` 的设置与原实验一致，用新目录并追加 `--resume 上一目录/latest.pt`。保留前一目录的 `best.pt`、原始蒸馏实验及编译好的环境库。若接续原曲线的最后一步，追加 `--tensorboard 上一目录/tensorboard`。从同一起点比较有无蒸馏约束时，使用不同输出目录，均不传 `--resume`。

| TensorBoard 指标 | 频率和含义 |
| --- | --- |
| `train/score` | 每步。主轨迹按策略采样的平均终分。 |
| `fixed/score`、`fresh/score` | 第 0、32、64 步和每 256 步，各 3,072 局。固定集选检查点，新种子集复核。 |
| `fresh/vs_start`、`fresh/vs_distilled`、`fresh/vs_v1` | 同局配对比较旧 PPO 第 3,072 步、纯蒸馏和原版 UmaAi。结合各自的 `_low95`、`_high95` 读数。 |
| `paired/variance_ratio` | 每步。前两个候选的配对分差方差与独立采样估计方差之比，小于 1 表示配对降低估计方差。终分收益需另外验证。 |
| `paired/roots`、`paired/rollouts`、`paired/optimizer_steps` | 每步。有效盘面数、额外续推数和实际参数更新次数。 |
| `tree/score`、`tree/vs_greedy` | 每 1,024 步，384 局全程树搜索及相对同模型直接选动作的分差。 |

## 从已有 Transformer 继续树搜索训练

[tree_scale.py](tree_scale.py) 从已有 PPO 检查点恢复 Transformer 的全部参数、Adam 状态和随机数状态。默认启动脚本选择 d256 验证最佳的第 768 步，训练使用新的育成种子。新实验独占自己的输出目录，横轴使用**新增更新次数**。第 0 步代表原检查点。原版 V1 只用于评测。

### 查看 TensorBoard

| 曲线 | 怎么读 |
| --- | --- |
| `fresh/vs_start` | 首选。当前模型在新抽的 3,072 局中比起始检查点平均多拿的终分。 |
| `fresh/vs_start_low95`、`fresh/vs_start_high95` | 按完整育成配对的分差区间。下界高于 0 表示本轮有改善的证据。 |
| `fresh/score`、`fresh/vs_v1` | 当前模型的平均终分、相对原版 UmaAi 直接选动作的分差。 |
| `fixed/score` | 每轮复用相同的 3,072 局，用于挑选检查点。`fixed/start` 和 `fixed/v1` 固定不动是预期行为。 |
| `tree/vs_greedy` | 每回合都开搜索，相对同一模型直接选动作的平均终分差。正数表示搜索提高了得分。 |
| `tree/score`、`tree/vs_v1` | 全程开搜索后的平均终分、相对 V1 直接选动作的分差。 |
| `search/overestimate` | 搜索与策略有分歧时，预计分差减去独立续推分差。越接近零，平均偏差越小。 |
| `search/gap_rmse`、`fresh/value_rmse` | 分歧动作的分差预测误差、验证集终分预测误差。前者也包含 4 组续推的抽样噪声。 |

看配对区间时将 TensorBoard 的平滑设为 0。区间按每局分差的样本标准差计算，半宽为 `1.96 × SD / √局数`。它只描述本次评测的抽样波动，不校正反复挑选检查点的影响，也不覆盖模拟器与实机的机制偏差。`train/score` 包含探索，`search/paired_career_score` 使用了独立续推择优，两者均不能代表直接部署的表现。

基准评测在起点、新增 32 步、64 步、其后每 256 步和训练结束时运行。固定集从 2,200,000,000 开始，新种子集从 `2,300,000,000 + 新增更新次数 × 3072` 开始。两侧按相同育成种子、角色、卡组和突破数配对，随行动不同，后续随机事件可能分叉。每轮保存逐局的 `.npz`。全程树搜索另取从 2,800,000,000 开始的 384 局，统一每回合 96 次预算。在新增 8 步时评测冻结的起点，随后每 1,024 步评测当前模型。评测期间训练会暂停，进度见 `evaluation-progress.jsonl`。

训练结束后只用固定集选出的最佳检查点，在独立的 12,288 局上测试纯模型，再用互斥的 1,536 局比较单模型搜索、最佳与起点等权集成搜索。集成对合法动作的概率取平均，估值合并模型内和模型间方差。最终测试种子从 3,500,000,000 开始。

### 每次更新

1. 以当前策略采样 192 局完整育成，用 PPO 联合更新共享编码器、策略、终分均值、方差、分位数和 128 桶分布。沿用原优化器，学习率改为 0.00005。
2. 再开独立的 48 局，在第 0–67 次可操作决策中分四段各抽一个位置调用 [C++ 树搜索](../../native/monte-carlo-uaf/Search/UafTree.cpp)。已结束的行跳过。先验和估值来自同一份刚更新的权重。前 2,048 步每个盘面最多 96 次模拟，到第 8,192 步用 128 次，此后用 192 次。
3. 搜索与直接选动作不一致时，从同一盘面分别执行两个动作，再按同一网络贪心续推到结算。每对动作使用 4 组新的配对随机数，搜索不能访问真实育成的随机数状态。按平均终分差的方向和大小学习动作偏好，用两边动作产生的盘面和实际终分校正估值。此批数据单独更新，不混入 PPO 的行为概率。没有手写动作标签或额外胜场奖励。

### 远端运行和恢复

在远端仓库根目录准备好上文的数据和 `.venv`，在 `umaai` 会话的独立标签中运行。默认用 GPU 0，PyTorch 分配器上限为显存的 10%。启动前检查现有进程，避免重复运行。

```bash
cmake -S training/uaf -B tmp/uaf-tree-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-tree-build --target uaf_env -j 4
UAF_INPUTS=tmp/uaf-input UAF_LIBRARY=tmp/uaf-tree-build/libuaf_env.so \
    .venv/bin/python -m unittest discover -s training/uaf -p 'test_*.py'
bash training/uaf/run_tree.sh training/uaf/runs/tree-v1/d256
```

用 `.venv/bin/python training/uaf/progress.py training/uaf/runs/tree-v1/d256` 查看进度。TensorBoard 的日志根目录为 `training/uaf/runs/tree-v1`。检查点每 16 次更新、评测和关键节点原子保存。长期保留 `update-*.pt`，另有 `latest.pt`、`best.pt` 与通过 ONNX Runtime 对齐检查的 `best.onnx`。若导出失败，查看 `export-errors.jsonl` 和 `export-update.txt`。

中断后保留旧目录，在新目录续训。这里的 `--updates` 是从最初 PPO 检查点起算的总新增更新数，默认 40,960，已完成的部分自动扣除。

```bash
run=training/uaf/runs/tree-v1/d256
bash training/uaf/run_tree.sh "$run-resume-1" --resume "$run/latest.pt" \
    --tensorboard "$run/tensorboard"
```

`--tensorboard` 用于向原曲线追加数据。只有在原进程结束且续训接着最后一个已记录的更新时才使用此选项。若从更早的快照重新试验，省略该参数以分开显示曲线。

### 区分切换目标的收益与筛选高分局的收益

[retained_eval.py](retained_eval.py) 在同一批马娘、支援卡、破数、因子和育成种子上对比五档模型与纯 PPO。默认 60 套配置，每套 160 局，所有模型贪心决策，不使用搜索。

```bash
root=training/uaf/runs/tree-v1
CUDA_VISIBLE_DEVICES=0 OMP_NUM_THREADS=2 .venv/bin/python training/uaf/retained_eval.py \
    --goal "$root/ppo-goals-5x128-d256/update-1606.pt" \
    --group d256-1024 "$root"/ppo-scratch-d256*/update-1024.pt \
    --group d256-2048 "$root"/ppo-scratch-d256*/update-2048.pt \
    --group d256-3072 "$root"/ppo-scratch-d256*/update-3072.pt \
    --group d512-1024 "$root"/ppo-scratch-d512*/update-1024.pt \
    --group d512-2048 "$root"/ppo-scratch-d512*/update-2048.pt \
    --out training/uaf/runs/policy-eval/retained-comparison
```

- `results.csv` 的每行在各模型、各配置内分别取前 X% 均分，再对训练种子和配置等权平均。`goal` 行比较 X% 档和 100% 档各自的前 X%。其他行比较纯 PPO 和五档训练前的均分模型各自的前 X%。`half95` 是按配置配对的近似 95% 区间半宽，不包含重新训练的随机性。
- `choices.json` 记录同一盘面切档后的改选次数。另取每套 8 局，只沿 100% 档轨迹推进，统计至少有两个合法动作的盘面。改选率只表示策略差异。
- `scores.npz` 保存逐局分数。`group0`、`group1` 等按命令行顺序对应各组检查点，具体路径和配置见 `config.json`。

## 六模型分歧搜索与分段倒推

`backward_mcts.py` 是单进程离线训练和评测入口。它以平均终分为目标，独立训练各段的策略和价值头，保留原有 PPO 训练及桌面推理行为。

每轮用冻结主干 256 采集一次完整轨迹，在六个模型意见不同的地方保存盘面。按马娘实际可操作的剩余次数分段，包含本次决策，跳过固定比赛。默认按剩余 1–3、4–6、7–12、13–24、25–48、49–78 次的顺序处理。每段内批量搜索，每段结束就保存断点。通过 `--bands 1,2,3,6,12,24,48,78` 可以把最后三步拆开训练。

每次实战评测遇到分歧都重新开树，包含已拟合的后段。六个模型在根和子节点各提一个合法动作，去重后构成候选集。一致时直接执行。分歧根逐一搜索所有候选，再用配对的随机样本逐轮淘汰。子节点重访时优先探索未试过的提案，随后用 PUCT 分配访问次数。树内有随机转移和深度上限，不保证穷举所有路径，也不会尝试六个模型均未提出的动作。

已拟合的模型给出策略先验和深度截断处的估值。能走到终局时用模拟器的真实终分，最后一步每次重新采样。尚未训练的段先复用最近的已拟合后段，第一段从冻结主干 256 开始。用搜索选出的候选和它的搜索均分拟合当前段，保持已完成的后段不变。新一轮沿用各段已有参数，换一批种子再次倒推。

### 运行与复现

从 `six-policy-teacher/weights` 读取 `frozen256.pt`、`frozen128.pt`、`distillPPO.pt`、`mean.pt` 和 `scratch.pt`。第六个模型是输入目录的 `UmaShowMonteCarloUAF.onnx`。使用项目的 UAF 输入、适性匹配目录和牌组文件。以下命令在仓库根目录用 Bash 运行。

```bash
cmake -S training/uaf -B tmp/uaf-backward-build -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-backward-build --target uaf_env -j6
export UAF_INPUTS=tmp/uaf-input UAF_LIBRARY=tmp/uaf-backward-build/libuaf_env.so
.venv/bin/python -m unittest discover -s training/uaf -p 'test_backward_mcts.py'

teacher=/path/to/six-policy-teacher
run=(.venv/bin/python training/uaf/backward_mcts.py --inputs "$UAF_INPUTS" --library "$UAF_LIBRARY"
     --weights "$teacher/weights" --out tmp/uaf-backward --games 32 --depth 6 --budget 64)
"${run[@]}" --sweeps 1 --eval-games 64
"${run[@]}" --unfitted --eval-games 64
"${run[@]}" --resume --sweeps 2
"${run[@]}" --eval-only --eval-games 64
```

- `--games` 是每轮采集的完整局数，范围 1–104。默认 `--roots 0` 处理所有分歧，正数限制每段抽样数。评测始终搜索全部分歧。默认在 CUDA 上复用推理图，`--eager` 关闭复用。
- `--budget` 为每个分歧盘面合计的搜索上限，范围 64–4096。为保持候选间平衡，可能少用一次访问。旧版六模型推演按每个候选单独计算预算，两者口径不同。深度 `--depth` 在 1–16 之间，包含当前动作。
- `--resume` 从 `latest.pt` 的下一段继续，`--sweeps` 指累计轮数。续训核对源权重、模拟器、输入和训练设置。仅评测可改搜索深度及预算，保持分段一致。评测种子与训练种子分开。
- `--eval-only` 加载断点并运行搜索，`--unfitted` 用同样的六模型候选和树，仅以冻结主干 256 提供先验和估值。两者都用相同马娘、支援卡和种子另跑冻结主干 256 的直接决策作对照。每局每个可操作回合有独立的搜索随机流，其他局是否发生分歧或是否分片都不会改变它。逐局结果分别写入 `eval.npz` 和 `unfitted.npz`，重复评测会更新对应文件。
- `progress.jsonl` 逐段记录训练和评测统计。评测的 `bands` 各列依次为实际决策数、分歧根数、模拟数、到达终局的模拟数和该段模型参与推理的节点数。最后一列按使用的模型归属，含其他段深入后访问的节点。

### 将六模型 MCTS 蒸馏到单个 D256

用 `--unfitted --save-trajectories` 保存六模型 MCTS 的完整实战轨迹。每次运行最多 96 局。六个专家一致时直接采纳共同动作，分歧时使用树搜索实际选中的动作。每次实际决策恰好产生一条训练或留出记录。一次实验固定六个专家的权重、搜索预算和深度。要更新纯 PPO 席位，在新的权重目录将选定的纯 PPO Transformer 检查点命名为 `scratch.pt`，其中需包含 `data` 和 `model`。

以下命令沿用上文的训练输入、共享库和 `teacher` 路径。在同一台 Linux 主机用八张卡各采集一个分片，学生只用一张卡训练。

```bash
job=tmp/uaf-distill-six
for gpu in {0..7}; do
  CUDA_VISIBLE_DEVICES=$gpu .venv/bin/python training/uaf/backward_mcts.py \
    --inputs "$UAF_INPUTS" --library "$UAF_LIBRARY" --weights "$teacher/weights" \
    --out "$job/data/shard$gpu" --unfitted --save-trajectories --depth 6 --budget 64 \
    --eval-games 96 --eval-seed $((9060000000 + gpu * 96)) &
done
wait
shards=("$job"/data/shard*/teacher.npz)
test "${#shards[@]}" -eq 8 && .venv/bin/python training/uaf/mcts_distill.py \
  --inputs "$UAF_INPUTS" --library "$UAF_LIBRARY" --weights "$teacher/weights" \
  --out "$job/student" --shards "${shards[@]}" --holdout 16 --start distillPPO \
  --epochs 4 --lr 1e-5 --val-games 3072 --val-seed 9070000000
```

学生为单个 256 宽的 Transformer。`--start` 可选 `distillPPO`、`mean` 或宽度为 256 的 `scratch`。训练时只输入公开盘面，在全部合法动作上拟合教师的实际选择，价值头学习同一局的真实终分。候选掩码只用于数据校验和分歧统计。每片最后 `--holdout` 局整体留出，用于比较蒸馏前后决策的一致率。各轮按独立验证集上单模型直接决策的平均终分选择 `best.pt`，另导出并校验 `best.onnx`。模型选择后应另取新种子复测。蒸馏产物是推理权重，不含 PPO 优化器状态。

#### 固定留出集，扩大教师轨迹规模

把原始 8 片继续传给 `--shards`，每片留出末尾 16 局。新增的完整轨迹通过 `--train-only-shards` 传入，全部用于训练。两个参数下的文件均检查开局种子、六个教师的权重指纹、深度和预算。每次训练均从同一个学生起点开始，固定训练轮数、批大小、学习率、验证集和留出集。数据增加时每轮的优化步数也会增加。

以下命令使用 640 局原始训练数据，新增 96 片各 96 局、2 片各 72 局，共 10,000 局训练、128 局留出。新增分片依次使用从 9,090,000,000 开始的连续种子。验证集与最终测试集分开。用 `--expect-games` 核对实际训练局数，可以发现遗漏的分片。

```bash
extra=("$expanded"/data/shard*/teacher.npz)
.venv/bin/python training/uaf/mcts_distill.py \
  --inputs "$UAF_INPUTS" --library "$UAF_LIBRARY" --weights "$teacher/weights" \
  --out "$expanded/students/n10000" --shards "${shards[@]}" --holdout 16 \
  --train-only-shards "${extra[@]}" --expect-games 10000 --start mean \
  --epochs 4 --batch-size 512 --lr 1e-5 --val-games 3072 --val-seed 9070000000 --seed 7788
```

若要控制训练计算量，用原始 640 局再次训练，去掉 `--train-only-shards`，将 `--expect-games` 改为 640，再把 `--epoch-boards` 设为大数据组 `config.json` 记录的 `epoch_boards`。每轮在原始训练集上反复随机打乱，直至达到指定的样本数。留出局从不参与打乱。两组的 `last.pt` 对应相同的优化步数，`best.pt` 和 `best.onnx` 仍按验证集均分选择。

## 从随机权重检验 PPO 的训练量和模型规模

本实验只训练均分。每张卡独立运行一条训练轨迹，使用新建的 Transformer 和 Adam。所有更新仅依赖自己的完整育成轨迹，关闭搜索、蒸馏和教师 KL。训练和评测都用 `Matched` 过滤适性。旧均分模型和原版 V1 只提供评测基准。

每个宽度跑四个独立训练种子。同组 D256 与 D512 使用相同的马娘、支援卡、破数、因子和初始环境种子。每步各采样 384 局，完整跑 40,960 步需 15,728,640 局。评测采用贪心决策，固定集用于选检查点，新开局集仅用于报告。每次评测各用 3,072 局。最后单独用 12,288 局测固定集选出的最佳检查点。

在训练机项目根目录运行下列命令。需提前备好原版输入、五档训练使用的模拟器库与旧均分模型。每个输出目录只能新建一次。

```bash
export MKL_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 OMP_WAIT_POLICY=PASSIVE
root=training/uaf/runs/tree-v1
for i in 0 1 2 3; do
    suffix=
    if (( i > 0 )); then suffix="-s$((i+1))"; fi
    for width in 256 512; do
        gpu=$((2*i))
        if (( width == 256 )); then gpu=$(((gpu+7)%8)); fi
        bash training/uaf/run_scale.sh "$gpu" "$width" "$root/ppo-scratch-d$width$suffix" \
            --library tmp/uaf-goals-build/libuaf_env.so \
            --matched-catalog assets/data/auto_research_catalog.json \
            --mean-reference "$root/ppo-search-distill-128-d256-fast8/update-1071.pt" \
            --micro-batch 1024 --seed "$((7100000000 + i*21000000))" \
            --eval-seed 7200000000 --fresh-seed 7300000000 --test-seed 7500000000 &
    done
done
wait
```

八组都写出 `config.json` 后，在另一个终端汇总结果。去掉 `--watch` 可以只处理当前的完整记录。

```bash
root=training/uaf/runs/tree-v1
CUDA_VISIBLE_DEVICES=-1 .venv/bin/python training/uaf/scaling_report.py \
    --out "$root/ppo-scaling" "$root"/ppo-scratch-d*/ --watch
```

开启 `--fresh-seed` 后，TensorBoard 横轴为 PPO 更新次数。`scaling/score_by_decisions` 单独以实际累计决策数为横轴。第 0、16、32、64、128 步、每 256 步和最后一步记录评测。新开局从 `fresh_seed + update * eval_games` 开始，各模型在相同步数上共享评测开局。每次训练量翻倍时额外保留断点，从第 32 步起在同一批新开局上重跑训练量减半的检查点。续跑到新目录时，缺少对应检查点会跳过这项比较。

| 位置 | 指标 | 读法 |
| --- | --- | --- |
| 单条训练 | `fresh/vs_half` 和 `_low95`、`_high95` | 相同开局下训练量翻倍带来的终分变化和配对区间。区间只反映评测开局的波动。 |
| 单条训练 | `fresh/vs_mean`、`fresh/vs_v1` | 比旧均分模型、原版 V1 直接决策高多少分。 |
| 汇总 | `score/d256`、`score/d512` | 每个宽度四个训练种子的新开局均分。各组到齐后更新。 |
| 汇总 | `vs_half/d256`、`vs_half/d512`、`improved_seeds/*` | 训练量翻倍的平均收益和改善的训练种子数。 |
| 汇总 | `width/d512_minus_d256`、`width/d512_wins` | 同样训练局数下扩大模型的平均分差和领先组数。大模型每步耗时更长，也要结合实际训练时间。 |

## 原始 Transformer PPO 实验

[transformer.py](transformer.py) 参考 [AlphaDefect 的实体编码与动作打分](https://github.com/hmty-CHEN/AlphaDefect-Public/blob/e7b9e721301563f6058285f637e0052b7708c17e/docs/04_observation_and_model.md#L68-L104)。每回合编码 6 张支援卡、5 个训练位、3 种竞技颜色和 1 个育成全局状态。把支援卡与所在位置关联，变换卡槽顺序不影响结果。训练增量、相谈后的颜色和连携效果由 C++ 直接计算。每个合法动作使用共享网络打分。价值网络估计终分均值、波动和第 84 百分位，另用 128 桶 HL-Gauss 辅助预测同一个终分。没有手写策略标签、原模型权重或额外胜数奖励。原版只用于评测。

| 参数 | 主模型 | 对照模型 |
| --- | ---: | ---: |
| 总参数 | 20,609,668 | 5,258,628 |
| 编码层数 | 6 | 6 |
| 隐藏宽度 / 注意力头 | 512 / 8 | 256 / 4 |
| 前馈宽度 | 2,048 | 1,024 |

[scale.py](scale.py) 使用 PPO，每次采集 384 局完整育成。合法动作按策略分布采样，终局回报为 `(终分 - 30000) / 5000`。GAE 使用 γ=1 和 λ=0.95，裁剪范围 0.8–1.2，熵系数 0.005。每批最多训练两轮，KL 过大时提前停止。使用 BF16、梯度累积和全局梯度裁剪。每组计划 40,960 次更新，共 15,728,640 局，约 10.4 亿次决策，以实际步数为准。两组使用相同的数据种子和优化设置，改变宽度和相应的头数。每个规模只有一条训练轨迹。

训练机还需 TensorBoard 和支持 BF16 的 GPU。以下命令在远端分别于两个终端运行，默认使用项目的 `.venv`。已启动时不要重复执行。

```bash
bash training/uaf/run_scale.sh 0 512 training/uaf/runs/scale-v1/d512
bash training/uaf/run_scale.sh 1 256 training/uaf/runs/scale-v1/d256
```

### 监控和恢复

```bash
.venv/bin/python training/uaf/progress.py training/uaf/runs/scale-v1/d{512,256}
CUDA_VISIBLE_DEVICES=-1 .venv/bin/tensorboard --host 127.0.0.1 --port 6007 --logdir training/uaf/runs/scale-v1
```

TensorBoard 横轴是累计决策数。看 `validation/candidate` 和 `validation/delta` 判断终分变化，结合配对区间和各套卡组分差。训练时的采样分数和预测误差无法代替评测。种子从 12000000 开始训练，在第 1、64 次及其后每 256 次更新用从 2200000000 开始的 3,072 个固定种子贪心评测。训练结束后用从 3300000000 开始的 12,288 个独立种子复核验证最佳检查点。两组应按相同决策数比较，再用实际搜索评测复核。

- `progress.jsonl`、`validation.jsonl` 和 `test.jsonl` 保存训练、验证和独立测试记录。`config.json` 含参数和输入文件校验值。
- `latest.pt` 每 32 次更新和每次评测前原子替换，`update-*.pt` 在第 1、64、256、512 次及随后每 1,024 次永久保留。含模型、Adam、随机数状态、累计步数和下一个育成种子。
- `best.pt` 和 `best.npz` 保存本次运行的最高验证均分及配对记录。`best.onnx` 通过 PyTorch 和 ONNX Runtime 一致性检查后才替换。核对 `export-update.txt` 和可能的 `export-errors.jsonl`。桌面端可在「助手 → 推荐设置 → ONNX 模型 → UAF」手动选择，默认仍为 V1。

发生中断时先确认对应进程已退出，再用原设置续跑到新目录。下例只继续剩余的更新，旧检查点和验证最佳结果保留在原目录。多段续训需比较各段验证最高分。

```bash
run=training/uaf/runs/scale-v1/d512
done_updates=$(.venv/bin/python -c 'import sys,torch; print(torch.load(sys.argv[1], map_location="cpu", weights_only=True)["update"])' "$run/latest.pt")
bash training/uaf/run_scale.sh 0 512 "$run-resume-1" --resume "$run/latest.pt" --updates "$((40960 - done_updates))"
```

## 复现旧版残差训练

[train.py](train.py) 从原版 V1 初始化，给策略和估值加上初始输出为零的残差分支。PPO 每次更新采集 192 局完整育成，终局奖励为 `(终分 - 38000) / 2000`。两组各更新 256 次，每 64 次保留检查点。

```bash
common=(--inputs tmp/uaf-input --updates 256 --games 192 --batch-size 2048
        --snapshot-every 64 --seed 420000 --eval-games 3072 --eval-seed 1100000000)
python training/uaf/train.py "${common[@]}" --out tmp/uaf-frozen
python training/uaf/train.py "${common[@]}" --out tmp/uaf-explore \
  --trunk-lr 0.000003 --anchor 0 --temperature 0.35 --entropy 0.01
```

第一组冻结原版主干，第二组允许主干小步更新。输出包含 `config.json`、`decks.json`、`latest.pt`、`update-*.pt`、`candidate.onnx`、`pairs.npz` 和 `metrics.json`。续训可用 `--resume` 指定检查点，沿用原输入和优化器配置。脚本会校验原版模型与数据库指纹。

## 评测

### 完整育成

两侧从相同角色、配卡和随机种子出发，分别用各自模型逐回合贪心选择，直至终局。这里不运行搜索。分差统一按候选减原版计算。独立复评使用未参与训练和筛选的新种子。`evaluate.py` 的 `--seed` 对应 `train.py` 的 `--eval-seed`。

```bash
python training/uaf/evaluate.py tmp/uaf-frozen/update-128.pt \
  --inputs tmp/uaf-input --games 12288 --seed 3100000000 --out tmp/uaf-holdout
```

| 旧版实验 | 配对局数 | 平均终分差 |
| --- | ---: | ---: |
| 冻结主干，第 256 次更新 | 3,072 | −2.51 |
| 联合更新主干，第 256 次更新 | 3,072 | −70.17 |
| 冻结主干，第 128 次更新，独立复评 | 12,288 | −4.99 ± 25.00 |

表中 ± 为配对均分差的近似 95% 置信区间半宽。独立复评区间包含零，旧版实验未证实候选可以提高平均终分。数值按当时的离线赛程和模拟规则记录，若更新赛程或模拟器，请在同一版本上重新评测两侧。

### 同盘面首步搜索

```bash
cmake -S training/uaf -B tmp/uaf-decision -DBUILD_DECISION_BENCH=ON -DCMAKE_BUILD_TYPE=Release
cmake --build tmp/uaf-decision --target decision_bench -j 4
python training/uaf/decision_bench.py --inputs tmp/uaf-input \
  --candidate tmp/uaf-frozen/candidate.onnx --candidate-radical 3 \
  --boards 512 --budget 512 --group-size 8 --rollouts 16 \
  --workers 4 --seed 4000000000 --out tmp/uaf-decisions
```

每局用 V1 贪心走到早、中、晚三个阶段之一的随机可操作回合。两侧在同一盘面、同一搜索种子下跑 C++ Search。选项不同时，两侧首步各用同一组独立于搜索的新种子，再由 V1 贪心续推到结算。选项相同时共用结果，分差记零。所有盘面都参与均值和标准误计算，每个盘面只算一个样本。

- 每次搜索单线程，批量 8，深度 2。每个合法行动至少分配一组，实际模拟量可能超过预算。用 `--budget 4096 --group-size 64` 可比较较大的采样预算。
- 基线搜索、前缀和续推固定使用 V1，激进系数为 3。将 `--candidate` 指向 `tmp/uaf-input/UmaShowMonteCarloUAF.onnx` 并设 `--candidate-radical 0`，可单独比较同模型下按均分选择的效果。
- `metrics.json` 记录两侧参数、分差、标准误、改选率、耗时和分阶段结果。`boards-*.json` 与 `pairs-*.jsonl` 保留配卡、种子、行动和各次续推分数。这项评测只衡量改变首步的影响，不能推断全程使用候选搜索的收益或桌面多线程延迟。
- 旧版冻结主干第 128 次更新的模型在上述 512 个盘面中改选 149 次，平均终分差 +5.52 ± 17.03。该实验使用 512 次预算，未证明在默认 4,096 次预算下会改善推荐。
