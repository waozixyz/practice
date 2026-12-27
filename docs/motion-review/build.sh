#!/bin/sh
# From the Practice root, run sh docs/motion-review/build.sh [output.html]
set -eu
src=docs/motion-review
out=build/motion-review
mkdir -p "$out"
"${EMCC:-$HOME/.local/emsdk/upstream/emscripten/emcc}" "$src/paint.c" -O3 \
  -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_NAME=PracticeArt -sENVIRONMENT=web,node \
  -sEXPORTED_FUNCTIONS=_render -sEXPORTED_RUNTIME_METHODS=HEAPU8 -o "$out/paint.js"
node "$src/check.cjs"
node --check "$src/review.js"
python3 - "$src" "$out" "${1:-$out/index.html}" <<'PY'
from pathlib import Path
import sys
src, out, dest = map(Path, sys.argv[1:])
html = (src / 'index.html').read_text()
for file in [out / 'paint.js', src / 'review.js']:
    js = file.read_text()
    assert '</script' not in js.lower()
    html = html.replace(f'<script src="{file.name}"></script>', '<script>\n' + js + '\n</script>')
assert '<script src=' not in html
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(html)
print(dest, dest.stat().st_size, 'bytes')
PY
