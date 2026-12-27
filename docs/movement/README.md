# Inner Breeze movement review

Run these commands from the Practice repository root with a C99 compiler, FFmpeg, EGL, Python, NumPy, SciPy, Pillow and ModernGL available. The packager uses Three.js and esbuild from `../../ziran/ziran/node_modules`.

```sh
sh docs/movement/build.sh --device 0
python3 docs/movement/library.py
python3 docs/movement/package.py
```

Choose the EGL device index for the machine. Append `portrait`, `sun`, `horse`, `crane`, `squat`, `jacks` or `push` to render individual clips. Use `--stills` for sample pairs under `build/movement`.

The library includes the bundled Tai Chi course by default. For the private studio review, pass `--course /path/to/course.tch` to `library.py` with the original full course export. Keep the course and generated review outside Git.

Open `~/Documents/Inner Breeze/Movement/index.html` locally. Keep the nine videos and `library` directory beside it. The review opens on the return lunge at 1:11–1:19. Choose a Tai Chi lesson group or select **Workouts** and then **Exercises** or **Routines**. The WebGL 2 player loads the selected motion from disk. Switch views without losing the frame, or use the arrow keys to step through a transition.

The left side uses Practice’s C pose solvers and the default VRM in a neutral scene. The right side retimes the same path and applies the proposed lighting and fabric shaders. This offline review does not alter the app renderer.

To compare a change to the Sun Salutation solver, run `build/movement/poses 0 0 3120 1 > build/movement/sun-original.txt` before editing it. Then pass `--sun-baseline build/movement/sun-original.txt` to the render command. The left figure will retain the original movement. The packager extracts both eight-second lunge replays from that comparison.

For squats, save `build/movement/poses 2 5 900 1 > build/movement/squat-original.txt` before editing the solver. Pass `--squat-baseline build/movement/squat-original.txt` to both `build.sh` and `library.py`.

Run `python3 tests/salutation-contact.py` to check both VRM hand surfaces at 60 Hz through the floor poses, including the holds. This checks the final joint rotations and vertex weights. The separate `tests/salutation-plank.c` check covers the knee path and breath durations.
