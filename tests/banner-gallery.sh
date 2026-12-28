#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 MAKEFLAGS=-j1 LP_NUM_THREADS=2 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
out=$(mktemp -d "${TMPDIR:-/tmp}/practice-gallery-XXXXXX")
echo "Images in $out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=../../ziran/ziran
python3 figure/pack-models.py assets/figure "$work/assets/figure"
sh "$sdk/tools/native-env" "$sdk/build/ziran-compile" build banner-gallery.test.tsx --target native -o "$work/gallery"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none ZIRAN_ASSETS_BESIDE_EXECUTABLE=1 \
  "$sdk/tools/refuse-user-data" xvfb-run -a -s '-screen 0 1440x1000x24 -nolisten tcp' \
  unshare -Urn sh -eu -c '
    "$1" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 20 xdotool search --sync --onlyvisible --name "^Practice gallery$")
    xdotool windowmove "$id" 0 0
    for w in 960 390; do
      for i in 0 2 4 6 8 10 12 14 16 18; do
        h=$((700+i))
        xdotool windowsize "$id" "$w" "$h"
        sleep .65
        for side in left right; do
          x=8
          if [ "$side" = right ]; then x=$((w-8)); fi
          xdotool mousemove --window "$id" "$x" 140
          sleep .9
          import -window "$id" "$2/$w-$i-$side.png"
        done
        xdotool windowsize "$id" "$w" "$((h+1))"
        sleep 1.1
        import -window "$id" "$2/$w-$i-night.png"
      done
    done
  ' sh "$work/gallery" "$out"
python3 tests/banner-gallery.py "$out"
