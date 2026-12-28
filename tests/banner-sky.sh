#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 MAKEFLAGS=-j1 LP_NUM_THREADS=2 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
out=$(mktemp -d "${TMPDIR:-/tmp}/practice-sky-XXXXXX")
echo "Images in $out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=../../ziran/ziran
python3 figure/pack-models.py assets/figure "$work/assets/figure"
"$sdk/ziran" build banner-sky.test.tsx --target native -o "$work/sky"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none ZIRAN_ASSETS_BESIDE_EXECUTABLE=1 \
  "$sdk/tools/refuse-user-data" xvfb-run -a -s '-screen 0 1920x1080x24 -nolisten tcp' \
  unshare -Urn sh -eu -c '
    "$1" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 20 xdotool search --sync --onlyvisible --name "^Practice sky regression$")
    xdotool windowmove "$id" 0 0
    for size in phone desktop; do
      if [ "$size" = phone ]; then w=390 h=780; else w=1911 h=864; fi
      for theme in day night; do
        xdotool windowsize "$id" "$w" "$h"
        sleep 1
        import -window "$id" "$2/$size-$theme.png"
        h=$((h+1))
      done
    done
  ' sh "$work/sky" "$out"
python3 tests/banner-sky.py "$out"
