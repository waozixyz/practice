#!/bin/sh
# Both processes share one private profile. Neither can reach a live node.
set -eu
cd "$(dirname "$0")/.."
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS
export HARMONY_DESKTOP_RECOVERY=0
../../ziran/ziran/ziran build skin-dew-host.test.tsx --target native -o build/skin-dew-host
../../ziran/ziran/tools/private-app sh -eu -c '
  for stage in "Practice skin purchases" "offline process restart"; do
    stdbuf -oL build/skin-dew-host > "$HOME/log" & pid=$!
    trap '\''kill "$pid" 2>/dev/null || true; wait "$pid" || true'\'' EXIT
    for i in $(seq 1 100); do
      if grep -q "PASS $stage" "$HOME/log"; then break; fi
      kill -0 "$pid" || break
      sleep .1
    done
    cat "$HOME/log"
    grep -q "PASS $stage" "$HOME/log"
    kill "$pid"
    wait "$pid" || true
    trap - EXIT
  done
'
