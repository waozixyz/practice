#!/bin/sh
# Capture the production Hold out face at full contraction on a private display.
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS
export HARMONY_DESKTOP_RECOVERY=0
out=${1:?output PNG required}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
../../ziran/ziran/ziran build pattern-small.test.tsx --target native -o "$work/face"
HOME="$work" XDG_DATA_HOME="$work" XDG_CONFIG_HOME="$work" XDG_CACHE_HOME="$work" \
  xvfb-run -a -s '-screen 0 640x480x24 -nolisten tcp' unshare -Urn sh -eu -c '
    "$1" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 15 xdotool search --sync --onlyvisible --name "Pattern minimum breath" | head -1)
    test -n "$id"
    sleep 1
    import -window "$id" "$2"
  ' sh "$work/face" "$out"
# White cue ink must form two separate lines inside the contracted disc.
python3 - "$out" <<'PY'
import sys
from PIL import Image
image = Image.open(sys.argv[1]).convert('RGB')
width, height = image.size
rows = []
for y in range(height):
    for x in range(width):
        if min(image.getpixel((x, y))) > 220:
            assert (x + .5 - width/2)**2 + (y + .5 - height/2)**2 < 39**2, (x, y)
            if not rows or y > rows[-1]:
                rows.append(y)
assert rows and sum(b - a > 1 for a, b in zip(rows, rows[1:])) == 1, rows
print('PASS Hold out and count inside 96 px face')
PY
