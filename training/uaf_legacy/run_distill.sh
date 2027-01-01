#!/usr/bin/env bash
# Only the training host has the pinned source weights and simulator.
set -euo pipefail
out=${1:?New output directory}
shift
if [[ -e "$out" ]]; then
    echo "Run already exists: $out" >&2
    exit 1
fi
mkdir -p "$(dirname "$out")"
export CUDA_VISIBLE_DEVICES=0 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=2
nice -n 10 .venv/bin/python -u training/uaf_legacy/tree_scale.py \
    --start training/uaf_legacy/runs/tree-v1/d256-resume-1/update-2048.pt \
    --distill-updates 2048 --teacher-temp 0.12 --lr 0.000015 --seed 200000000 \
    --out "$out" "$@" 2>&1 | tee -a "$out.log"
