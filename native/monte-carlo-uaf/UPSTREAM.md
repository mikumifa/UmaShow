# UAF recommendations

The simulator, support card effects, policy features, and search come from
[hzyhhzy/UmaAi, branch UAF](https://github.com/hzyhhzy/UmaAi/tree/5c310ddc3d4acccfdfbc6b94c2e53aa64907b33d/UmaSimulator)
at commit `5c310ddc3d4acccfdfbc6b94c2e53aa64907b33d`. Its MIT license is
reproduced in [LICENSE.txt](LICENSE.txt). The Windows and Linux builds use
`assets/native/UAF-V3-D256-ppo.onnx` from the active branch exploration run,
step 3,200, selected on the fixed evaluation set. Its SHA-256 is
`206a7d209b1dee57b4038048ef4bdf42bee9de7a7b61490f43b116fb6e25ec43`.
This model has 2,289 inputs and 56 outputs. See the [training notes](../../training/README.md)
for the V3 feature layout. The original model and the 2,249-input residual
model are available in `training/teachers/` for offline training only.

The original 1,121-input model used as a training baseline is
[db/model.onnx](https://github.com/hzyhhzy/UmaAi/blob/5c310ddc3d4acccfdfbc6b94c2e53aa64907b33d/db/model.onnx)
from that revision, with SHA-256
`b26e41d6cae2a350ffd9be0d97f9c1a7617769f81b5b3abad1d9407bc780c7f3`.
The upstream tree includes no separate model license.

UmaShow uses its generated `assets/data/monte_carlo.json` for characters,
support cards and fixed races. The worker reuses the JSON header and inverse
normal distribution helper from `../monte-carlo-larc/External`. Sources
were converted to UTF-8 and trimmed to the evaluation path. Changes include
frame validation, exact current command gains, locked training, summer links,
race grades, clinic visits and target-aware scoring. The UAF mechanics
[reference](https://github.com/LaplaceTor/umaai-uaf/blob/c3e2ac8/docs/mechanism.md)
was used for comparison. The solver remains the C++ UmaAi implementation.
The supported deck is ordinary training cards plus optional SSR or R Ryoka
(30188 or 10104). Other friend and group cards return a diagnostic.

## Building and checking

Run these commands from the UmaShow repository root with CMake 3.21 or later.

```sh
python python/build_monte_carlo.py --target uaf
cmake --build tmp/native/monte-carlo-uaf-cmake --config Release --target UAFGameTest UAFSupportTest
```

Run both test executables from the repository root. Visual Studio puts them
in `tmp/native/monte-carlo-uaf-cmake/Release/`. Single-configuration Linux
generators put them in `tmp/native/monte-carlo-uaf-cmake/`. The packet-to-worker
smoke tests live in `src/main/handle/MonteCarloState.test.ts`.

`UAFSupportTest` uses `assets/data/monte_carlo.json` by default and accepts
an alternate path as its first argument. It checks the six deck templates'
44 distinct support cards and three extra regression cases at all five
limit breaks. The simulator uses the maximum level for each break. When
refreshing the shared database, run `python python/generate_uaf_card_unlocks.py`
with the same `master.mdb` before rebuilding. Pass `--check` to check that
`GameDatabase/CardUnlocks.h` is current. This table handles delayed unlocks
and fixed hint frequency bonuses for UAF.

Packets can supply `uaf_skillCounts` in speed, acceleration, recovery order.
Conditional support bonuses use those counts throughout the projection,
including zero. The simulator estimates counts from the turn number when
the packet omits this field and for offline careers without purchase data.

## Desktop inference

The worker loads the adjacent V3 model or a V3 replacement supplied through
`options.modelPath`. The float tensors `input` and `output` have dynamic batch
size and widths 2,289 and 56. Every normal turn, including the last playable
decision, uses one D256 forward pass. The worker filters illegal actions and
returns the highest of the remaining 53 action logits as a single recommendation
with `uafSearchMode: policy` and zero simulations. The final three outputs
describe the current board. They do not rank alternative actions.

The UAF tab sends `uafTargets`, by default `[0,0,0,1300,0]`. Stamina accepts
600–1,400 and guts 1,000–1,500 in steps of 100. Zero disables the corresponding
discount. The other entries stay zero.

Event choices have no action logits. The [event evaluator](NeuralNet/EventValue.h)
applies each outcome to a copy of the live board and keeps the observed training
values plus the simulated change. After a completed command or mandatory race,
all outcomes use the same seed to reach the next decision. One V3 batch gives
the mean terminal score for each live board. Finished careers use exact scores.
The existing `state.uafEventSearch` request returns `eventScores` in outcome
order and `eventBatchSize` counts the boards evaluated by V3. The client averages
random variants and weights known probabilities. With unknown probabilities it
uses the lowest branch mean. Future chain rewards are represented by remaining
event counts, without any rollout.

The offline [tree implementation](Search/UafTree.cpp) draws on the public-state search
described in [AlphaDefect](https://github.com/hmty-CHEN/AlphaDefect-Public/blob/e7b9e721301563f6058285f637e0052b7708c17e/docs/25_live_fool_search_and_engine.md).

Clinic visits (action 53) are outside the policy output. Illness, unsupported
legacy targets, missing or incompatible models and Android use the handwritten
full-simulation fallback for turn recommendations. Event recommendations
require a working V3 model.

### Extended model inputs

The extended input preserves the original 1,121 values including the legal
action mask at offsets 6 through 58. It appends 50 previews of 20 values,
indexed by `5 * consultation + training`. Illegal previews are zero. Each
legal preview describes the board after changing colors, using the same
link, locked training and rank cap rules as the panel. Both the desktop
worker and the batch environment use `Game::getNNInputV2`.

| Preview offsets | Feature | Scale |
| --- | --- | --- |
| 0–5 | Five stats and skill points | 0.02 |
| 6 | Energy change | 0.05 |
| 7 | Failure chance in percent | 0.01 |
| 8–10 | Blue, red or yellow after consultation | One-hot |
| 11–15 | Rank gains by linked sport, capped at rank 100 | 0.1 |
| 16 | Newly qualified sports | 0.2 |
| 17 | Qualified fraction after training | 1 after the final meet |
| 18 | Number of 50-rank heat thresholds crossed | 1 |
| 19 | Consultations spent | 0.5 |

The final 128 V2 inputs describe the six supports and the remaining career.
All offsets below are zero-based.

| Input offsets | Contents |
| --- | --- |
| 2,121–2,216 | Six slots of 16 values. Each contains nine active bonus deltas, five bond and unlock indicators, the limit break divided by four and the scenario link flag. |
| 2,217–2,226 | Five remaining stat margins and the respective score gain for the next 20 internal stat points. |
| 2,227–2,232 | Remaining playable turns, decisions before the meet and consultation reset, remaining fixed races, today's race grade and camp flag. |
| 2,233–2,247 | Five locations each for the director, reporter and guest Ryoka. |
| 2,248 | Fraction of sports currently qualified for the next meet. |

V3 retains the full V2 prefix. Inputs 2,249–2,278 are five groups of
six features (enabled, target, displayed stat, remaining margin, retained
gain and accumulated score discount). Inputs 2,279–2,288 describe PT,
skill scoring and event progress. See [training](../../training/README.md)
for the supported stamina and guts settings.
