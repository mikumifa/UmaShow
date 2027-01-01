#!/usr/bin/env bash
# Launch from the project root. Each process owns one run directory.
set -euo pipefail
gpu=${1:?GPU index}
width=${2:?Transformer width}
out=${3:?New output directory}
shift 3
if [[ -e "$out" ]]; then
    echo "Run already exists: $out" >&2
    exit 1
fi
mkdir -p "$(dirname "$out")"
export CUDA_VISIBLE_DEVICES="$gpu" OMP_NUM_THREADS=2
nice -n 10 .venv/bin/python -u training/uaf_legacy/scale.py --inputs tmp/uaf-input \
    --width "$width" --out "$out" "$@" 2>&1 | tee -a "$out.log"
