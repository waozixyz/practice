#!/bin/sh
# Build Practice as a relocatable Linux package: the image, its runner and the figures.
#     linux/package.sh [DIRECTORY]
# Start it with DIRECTORY/ziran-ui --config DIRECTORY/launch.json DIRECTORY/app.zx.
set -eu
cd "$(dirname "$0")/.."
package=${1:-build/taiji}
../../ziran/ziran/ziran package app.tsx -o "$package"
python3 figure/pack-models.py assets/figure "$package/assets/figure"
