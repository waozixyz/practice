#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 MAKEFLAGS=-j1 LP_NUM_THREADS=2 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=../../ziran/ziran
python3 figure/pack-models.py assets/figure "$work/assets/figure"
sh "$sdk/tools/native-env" "$sdk/build/ziran-compile" build banner-people.test.tsx --target native -o "$work/people"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none ZIRAN_ASSETS_BESIDE_EXECUTABLE=1 \
  "$sdk/tools/refuse-user-data" xvfb-run -a unshare -Urn sh -eu -c '
    "$1/people" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 20 xdotool search --sync --onlyvisible --name "^Banner people$")
    for i in 0 1 2 3 4 6 7 8; do
      xdotool windowsize "$id" 400 $((600+i))
      sleep 1
      import -window "$id" "$1/$i.png"
    done
  ' sh "$work"
montage "$work"/*.png -tile 4x2 -geometry 300x450+1+1 "$1"
# Check each silhouette, including the reach of both arms and the floor line.
python3 - "$work" <<'PY'
from pathlib import Path
import sys
from PIL import Image

# Expected bounds of warm skin and hair, in pixels at the fixed test camera.
failures = []
for i, (top, bottom, width) in {
    0: (194, 319, 84), 1: (280, 494, 155), 2: (65, 475, 110),
    3: (258, 491, 200), 4: (120, 468, 155), 6: (155, 486, 135),
    7: (110, 470, 105), 8: (170, 475, 115)
}.items():
    image = Image.open(Path(sys.argv[1]) / f'{i}.png').convert('RGB')
    points = [(x, y) for y in range(600) for x in range(400)
              for r, g, b in [image.getpixel((x, y))]
              if r > b + 17 and r > g + 12]
    xs, ys = zip(*points)
    bounds = min(ys), max(ys), max(xs) - min(xs)
    print(i, bounds)
    if i == 0:  # Forearms enter the water inside the rim.
        assert bounds[2] < 105, bounds
    if abs(bounds[0] - top) >= 12 or abs(bounds[1] - bottom) >= 10 or bounds[2] < width:
        failures.append(i)
assert not failures, failures
PY
