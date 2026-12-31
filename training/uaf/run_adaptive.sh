#!/usr/bin/env bash
# Same starting policy, main trajectories and total continuation budget as run_paired_2048.
set -euo pipefail
out=${1:?New output directory}
shift
exec bash "$(dirname "$0")/run_paired_2048.sh" "$out" \
    --adaptive-pairs --pair-roots 128 --repeats 1024 \
    --pair-gpus 8 --pair-streams 2 --pair-threads 4 --pair-batch 1024 "$@"
