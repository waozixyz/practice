#!/bin/sh
set -eu
mkdir -p build/movement
cc -std=c99 -O2 -Ifigure docs/movement/poses.c figure/solve.c figure/timeline.c figure/vrm.c figure/workout.c figure/salutation.c figure/course.c -lm -o build/movement/poses
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 LP_NUM_THREADS=3
PYTHONPATH="${PYTHONPATH:-}" python3 docs/movement/render.py "$@"
