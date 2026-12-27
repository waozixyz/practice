# Inner Breeze movement review

From the Practice repository root, run the following with a C99 compiler, FFmpeg, EGL, Python, NumPy, SciPy, Pillow and ModernGL available.

```sh
sh docs/movement/build.sh --device 0
python3 docs/movement/package.py
```

Choose the EGL device index for the machine. Append `sun`, `horse`, `crane`, `squat`, `jacks` or `push` to render individual clips. Use `--stills` for four sample pairs per clip under `build/movement`.

Open `~/Documents/Inner Breeze/Movement/index.html` locally. Keep the six videos beside it. Each pair shares one video clock so switching the view preserves the frame.

The left side uses Practice’s C pose solvers and the default VRM in a neutral scene. The right side retimes the same path and applies the proposed lighting and fabric shaders. This offline review does not alter the app renderer.
