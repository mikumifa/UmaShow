#!/usr/bin/env bash
# Run from the repository root. Keep the source PPO checkpoint immutable.
set -euo pipefail
out=${1:?New run directory}
shift
if [[ -e "$out" ]]; then
    echo "Run already exists: $out" >&2
    exit 1
fi
mkdir -p "$(dirname "$out")"
export CUDA_VISIBLE_DEVICES=0 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=2
nice -n 10 .venv/bin/python -u training/uaf_legacy/tree_scale.py \
    --start training/uaf_legacy/runs/scale-v1/d256/best.pt --out "$out" "$@" 2>&1 | tee -a "$out.log"
