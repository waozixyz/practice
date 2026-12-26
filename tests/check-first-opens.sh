#!/bin/sh
# Exercise the production Practice view on a private display. Run from Practice.
set -eu
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS ZIRAN_RUN_CONFIG_FD ZIRAN_RUN_CONFIG
export HARMONY_DESKTOP_RECOVERY=0 XMODIFIERS=@im=none MAKEFLAGS=-j1 OMP_NUM_THREADS=1
sdk=$(cd ../../ziran && pwd)
work=${1:-$(mktemp -d)}
mkdir -p "$work"
work=$(cd "$work" && pwd)
if [ "$#" -eq 0 ]; then trap 'rm -rf "$work"' EXIT; fi
package=$work/package
sh "$sdk/tools/native-env" "$sdk/build/ziran-compile" package app.tsx -o "$package"
python3 - "$package" > "$work/providers.json" <<'PY'
import json, sys
from pathlib import Path
package = Path(sys.argv[1])
launch = json.loads((package / 'launch.json').read_text())
launch['root'] = str(Path.cwd())
launch['aot'] = str(package / launch['aot'])
for lib in launch['libraries']:
    if 'path' in lib:
        lib['path'] = str(package / lib['path'])
print(json.dumps(launch))
PY
build_opens() {
  (cd "$sdk" && sh tools/native-env make -s -j1 -f "../waozi/practice/tests/first-opens.mk" "PRACTICE_OPENS_TEST=$package/first-opens" "$package/first-opens")
}
run_case() {
  case_root=$(mktemp -d "$work/$1.XXXXXX")
  mkdir -p "$case_root/data" "$case_root/config" "$case_root/namespace"
  XDG_DATA_HOME=$case_root/data XDG_CONFIG_HOME=$case_root/config ZX_NAMESPACE_ROOT=$case_root/namespace \
    ZIRAN_RUN_CONFIG=$work/providers.json timeout 90 "$sdk/tools/refuse-user-data" xvfb-run -a \
    "$package/first-opens" "$package/app.zx"
}
build_opens
run_case lessons
PRACTICE_CAROUSEL=1 run_case carousel
for dwell in 0 249 251 2000; do
  PRACTICE_DWELL_MS=$dwell run_case "dwell-$dwell"
done
PRACTICE_SWITCH=1 PRACTICE_DWELL_MS=0 run_case switch
