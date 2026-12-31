#!/usr/bin/env bash
# Ordinary PPO on actual returns plus the current iteration's search teacher.
set -euo pipefail
out=${1:?New output directory}
shift
exec bash "$(dirname "$0")/run_adaptive.sh" "$out" \
    --search-distill --pair-weight 0.5 --search-temperature 50 --search-se-penalty 2 \
    --pair-gpus 4 --pair-streams 2 --pair-threads 8 "$@"
