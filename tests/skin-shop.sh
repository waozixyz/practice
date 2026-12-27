#!/bin/sh
# Exercise the real preview and the wallet without reading any user's profile.
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS
export HARMONY_DESKTOP_RECOVERY=0
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
../../ziran/ziran/ziran build skin-shop.test.tsx --target native -o "$work/shop"
mkdir -p "$work/ziran/practice"
printf 1 > "$work/ziran/practice/isolated-test"
HOME=$work XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work XDG_CACHE_HOME=$work \
XDG_RUNTIME_DIR=$work XDG_STATE_HOME=$work XMODIFIERS=@im=none \
  ../../ziran/ziran/tools/refuse-user-data xvfb-run -a -s '-screen 0 1024x800x24 -nolisten tcp' \
  unshare -Urn sh -eu -c '
    stdbuf -oL "$1/shop" > "$1/log" & pid=$!
    trap '\''kill "$pid" 2>/dev/null || true; wait "$pid" || true'\'' EXIT
    for i in $(seq 1 150); do
      if grep -q "PASS shop layout" "$1/log"; then cat "$1/log"; exit 0; fi
      kill -0 "$pid" || break
      sleep .1
    done
    cat "$1/log"; exit 1
  ' sh "$work"
