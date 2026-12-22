# Runner frame checks

`figure-frames.py --output PATH` builds the canonical fixture and checks moving
scene and presented pixels, pause/resume, resize, remount and Workout wall fade.
Both workout presets and characters run in normal and compact views, including
the final supported departure. Retained runners rebuild only at state or
whole-clock transitions. The test creates build outputs and isolated test data;
it does not copy source trees. See `workout-transitions.md` for the numerical
transition checks and expected workout picture changes.

`normal-frames.mk` builds a second harness against the same SDK host and runtime.
Run it from the canonical SDK with `PRACTICE_NORMAL_TEST` set to an output path
outside the checkout. The executable takes an actual full `app.tsx` image,
`salutation`, `taichi` or `workout`, and a baseline marker (`0` or `1`). Supply
that image's real provider configuration through `ZIRAN_RUN_CONFIG`.

Use a private Xvfb display with desktop/session variables cleared,
`HARMONY_DESKTOP_RECOVERY=0`, fresh XDG storage per process and the shared
benchmark lock. Both variants must use the same database seed, including the
selected avatar. Capture sources, toolchain and providers before running; compare
all 365 JSON samples exactly across each before/after pair. The hashes cover
complete 2D paint primitives, text/accessibility/bounds and Three render inputs
by value. They do not establish rendered 3D pixel equality or GPU performance.

The normal harness starts the real exported Practice service and activates the
real runner controls. Its 240 primary frames are followed by pause/resume,
resize and a runner transition. Thread CPU includes synchronous native painting
inside `zx_ui_frame`, excluding other threads/processes and GPU completion.
Default runs have no per-phase draw timers. `PRACTICE_DRAW=1` enables a separate
native-draw diagnostic; `PRACTICE_HEAP=1` records VM allocations (excluding native
provider allocations); `PRACTICE_ENTRIES=1` records actual compiled/interpreted
body entries. Keep these measurements in separate runs. These desktop checks
do not verify phone painting, installation or user-visible latency on a phone.
