#!/usr/bin/env bash
# Fixed-budget paired PPO from the same pre-paired best policy and Adam state.
set -euo pipefail
out=${1:?New output directory}
shift
if [[ -e "$out" || -e "$out.log" ]]; then
    echo "Run already exists: $out" >&2
    exit 1
fi
mkdir -p "$(dirname "$out")"
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0} OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=2
base=training/uaf/runs/tree-v1/distill-d256
nice -n 10 .venv/bin/python -u "$(dirname "$0")/tree_scale.py" \
    --library tmp/uaf-pair-four-build/libuaf_env.so --start "$base/update-3072.pt" \
    --distilled-anchor "$base/distilled.pt" --distilled-eval-only \
    --games 192 --pair-roots 64 --pair-candidates 4 --repeats 2048 --pair-weight 0.05 \
    --gae-lambda 0.99 --lr 0.000015 --updates 37888 --seed 200589824 \
    --out "$out" "$@" 2>&1 | tee -a "$out.log"
