#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 MAKEFLAGS=-j1 ZIRAN_BUILD_JOBS=1 LP_NUM_THREADS=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=../../ziran/ziran
"$sdk/ziran" build banner-breath.test.tsx --target native -o "$work/guide"
python3 figure/pack-models.py assets/figure "$work/assets/figure"
out="$work/frames"
mkdir "$out"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none ZIRAN_ASSETS_BESIDE_EXECUTABLE=1 \
  "$sdk/tools/refuse-user-data" xvfb-run -a unshare -Urn sh -eu -c '
    "$1/guide" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 25 xdotool search --sync --onlyvisible --name "^Guide breathing$")
    for i in 0 1 2 3 4; do
      xdotool windowsize "$id" 600 $((660+i))
      sleep 1.5
      import -window "$id" "$2/$i.png"
    done
  ' sh "$work" "$out"
python3 - "$out" <<'PY'
from pathlib import Path
import sys
from PIL import Image, ImageChops


def frame(index):
    with Image.open(Path(sys.argv[1]) / f'{index}.png') as image:
        return image.convert('RGB').crop((0, 0, 600, 660))


# At this fixed camera angle, only the abdomen and waistband should move.
for index, top, bottom in [(0, 415, 555), (2, 335, 505)]:
    delta = ImageChops.difference(frame(index), frame(index + 1))
    bounds = delta.getbbox()
    assert bounds, f'no visible breath for frame {index}'
    x0, y0, x1, y1 = bounds
    assert 190 <= x0 < x1 <= 360 and top <= y0 < y1 <= bottom, bounds
    assert 600 * 660 - delta.convert('L').histogram()[0] > 1000, bounds
    print('PASS visible abdominal movement', index, bounds)
PY
