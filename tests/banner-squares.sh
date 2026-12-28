#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 MAKEFLAGS=-j1 LP_NUM_THREADS=2 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
out=${1:?provide an output directory}
mkdir -p "$out"
echo "Images in $out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=../../ziran/ziran
python3 figure/pack-models.py assets/figure "$work/assets/figure"
sh "$sdk/tools/native-env" "$sdk/build/ziran-compile" build banner-squares.test.tsx --target native -o "$work/gallery"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none ZIRAN_ASSETS_BESIDE_EXECUTABLE=1 \
  "$sdk/tools/refuse-user-data" xvfb-run -a -s '-screen 0 1440x1000x24 -nolisten tcp' \
  unshare -Urn sh -eu -c '
    "$1" & pid=$!
    trap '\''kill "$pid"; wait "$pid" || true'\'' EXIT
    id=$(timeout 20 xdotool search --sync --onlyvisible --name "^Soft Square$")
    xdotool windowmove "$id" 0 0
    capture() {
      for attempt in $(seq 1 30); do
        sleep .3
        import -window "$id" "$1"
        if [ "$(identify -format %k "$1")" -gt 1000 ]; then return; fi
      done
      exit 1
    }
    capture "$2/day.png"
    xdotool windowsize "$id" 390 845
    sleep 1
    capture "$2/night.png"
    test "$(identify -format %h "$2/night.png")" = 845
  ' sh "$work/gallery" "$out"
