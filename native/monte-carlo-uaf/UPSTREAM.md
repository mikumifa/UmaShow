# UAF recommendations

The simulator, support card effects, policy features, and search come from
[hzyhhzy/UmaAi, branch UAF](https://github.com/hzyhhzy/UmaAi/tree/5c310ddc3d4acccfdfbc6b94c2e53aa64907b33d/UmaSimulator)
at commit `5c310ddc3d4acccfdfbc6b94c2e53aa64907b33d`. Its MIT license is
reproduced in [LICENSE.txt](LICENSE.txt). The Windows and Linux builds use
`assets/native/UAF-V1-residual-frozen128.onnx` by default. Its SHA-256 is
`1d6e3ace3b4e09620873faed60852002f51b507852a3e7eb8f26045ddf273fe4`.
This residual model has 2,249 inputs and 56 outputs. Automatic mode
selects tree search based on the input width, independent of the filename.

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

For PPO training, build the shared library using the [training instructions](../../training/uaf/README.md).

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

## Search settings

The desktop executable loads the adjacent ONNX model by default.
`options.modelPath` can select a compatible replacement. The model uses
float tensors named `input` and `output` with dynamic batch size. Input width
selects the original UmaAi features (1,121), extended UAF features (2,249)
or target-conditioned features (2,289). Output width is 56. The first 53 outputs are action logits. The last three are
value predictions. The clinic action has ID 53 and is scored by full
simulation. Android, illness, unavailable models and active targets with
legacy models use full simulations for action recommendations.

`options.uafTargets` contains five displayed thresholds in speed, stamina,
power, guts and wisdom order. Only stamina (600–1400) and guts (1000–1500)
can be set, in steps of 100. Zero disables each independently and is required
for the other three fields. Above the threshold the next four 100-point ranges
retain 50%, 40%, 30% and 20% of the original marginal score. All higher
increments retain 10%. Only physical caps constrain the simulated stats.
The V3 suffix holds six fields per stat (enabled, target, current, signed
headroom, marginal retention and accumulated discount), then ten skill
and event progress features. The V2 prefix preserves physical headroom.

### Multi-turn tree search

`uafSearchMode` accepts `auto` (classic for a 1,121-input model and tree for
2,249 or 2,289), `classic`, `tree` or `endgame`. Endgame mode uses the top
legal policy action until at most six decisions remain, then searches through
the terminal score. Mandatory races do not count as decisions.
The [C++ implementation](Search/UafTree.cpp) is shared with the training
environment. Its design draws on the public-state search described in
[AlphaDefect](https://github.com/hmty-CHEN/AlphaDefect-Public/blob/e7b9e721301563f6058285f637e0052b7708c17e/docs/25_live_fool_search_and_engine.md).

The root probes every legal action on a shared chance draw. With enough
legal choices and budget, eight candidates retain the top four neural
priors, three additional high probe scores and one random remaining action.
Sequential halving pairs the draws within each round. Only surviving
finalists can win. The ranking uses mean terminal score, with no meet-win
bonus or optimism factor. The network supplies both the action prior and
the leaf distribution's mean and standard deviation. A terminal state
supplies its exact simulated score with zero conditional variance.

For internal decisions PUCT mixes 95% masked policy probability with 5%
uniform exploration. Chance branches sample training outcomes, support
locations and events using independent streams. The tree revisits sampled
boards and gradually increases the number of outcomes. Nodes are local to
each action history. There is no global merging of equivalent boards.
Rollouts follow the model for two or three decisions, extending around
meet or camp boundaries. Repeated visits can grow deeper. A path entering
the final four decisions continues through settlement. Fixed races are skipped.

| Option | Range | Default |
| --- | --- | --- |
| `uafTreeBudget` | 64–4,096 | 192 simulations per root |
| `uafTreeCandidates` | 2–16 | 8 after screening |
| `uafTreeDepth` | 1–16 | 8 decisions before terminal rollouts |

The response includes each action's `prior` and `treeFinalist` flag.
`searchStats.maxDepth` includes rollout decisions. `searchStats.terminal`
counts simulations that reached the actual end. The desktop worker uses
the supplied race calendar for future race availability. The offline
environment also tracks fan requirements.

### Classic search

The handwritten policy prices consultations by playable decisions left before reset,
tracks qualification for this meet and progress toward the next one, and
discounts heat, vitality and bond once the remaining schedule cannot use
them. Stat headroom accounts for the deck, inheritance and fixed rewards.
These estimates guide rollouts and adjust the exploration multiplier
between 0.85 and 1.25 at the root. The first batch starts from the same
random stream for every legal choice. Only simulated or model-predicted
scores enter the final ranking.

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

The final 128 inputs describe the six supports and the remaining career.
All offsets below are zero-based.

| Input offsets | Contents |
| --- | --- |
| 2,121–2,216 | Six slots of 16 values. Each contains nine active bonus deltas, five bond and unlock indicators, the limit break divided by four and the scenario link flag. |
| 2,217–2,226 | Five remaining stat margins and the respective score gain for the next 20 internal stat points. |
| 2,227–2,232 | Remaining playable turns, decisions before the meet and consultation reset, remaining fixed races, today's race grade and camp flag. |
| 2,233–2,247 | Five locations each for the director, reporter and guest Ryoka. |
| 2,248 | Fraction of sports currently qualified for the next meet. |

### Classic search budgets

Each legal action gets an initial batch. UmaAi then directs additional
batches to promising actions. With ONNX, `searchSingleMax` defaults to
4,096 simulations shared across the board. The default group size is 64 at
that budget, and `maxDepth` defaults to two subsequent policy decisions
before value prediction. Budgets round up to whole batches and always cover
all legal actions. Full simulations use `searchSingleMax` as the leading
action's cap, with a default group of 128. An explicit `searchTotalMax`
overrides the total budget for either backend. A value of 0 removes that
cap. Setting a root-level `seed` makes repeat runs comparable.

On a local Windows x64 test with 8 threads and 43 legal actions at turn 40,
the 4,096-sample ONNX search took roughly 1–2 seconds. Timing depends on
hardware and board state. Each response reports actual counts and elapsed
time in `searchStats`.
