# Inner Breeze movement review

From the Practice repository root, run the following with a C99 compiler, FFmpeg, EGL, Python, NumPy, SciPy, Pillow and ModernGL available.

```sh
sh docs/movement/build.sh --device 0
python3 docs/movement/package.py
```

Choose the EGL device index for the machine. Append `portrait`, `sun`, `horse`, `crane`, `squat`, `jacks` or `push` to render individual clips. Use `--stills` for sample pairs under `build/movement`.

Open `~/Documents/Inner Breeze/Movement/index.html` locally. Keep the eight videos beside it. Each pair shares one video clock so switching the view preserves the frame.

The left side uses Practice’s C pose solvers and the default VRM in a neutral scene. The right side retimes the same path and applies the proposed lighting and fabric shaders. This offline review does not alter the app renderer.

To compare a change to the Sun Salutation solver, run `build/movement/poses 0 0 3120 1 > build/movement/sun-original.txt` before editing it. Then pass `--sun-baseline build/movement/sun-original.txt` to the render command. The left figure will retain the original movement. The packager also extracts the eight-second lunge-to-plank loop from that comparison.

Run `python3 tests/salutation-contact.py` to check both VRM hand surfaces at 60 Hz through the floor poses, including the holds. This checks the final joint rotations and vertex weights. The separate `tests/salutation-plank.c` check covers the knee path and breath durations.
