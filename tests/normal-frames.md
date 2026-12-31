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
provider allocations) and prints each frame's bytes and tree builds. Add
`PRACTICE_SPANS=1` to list the bytes each function allocated itself over frames
101 to 110. `PRACTICE_ENTRIES=1` records actual compiled/interpreted
body entries. `PRACTICE_TEXT=1` prints the parts of each semantics digest.
Keep these measurements in separate runs. These desktop checks
do not verify phone painting, installation or user-visible latency on a phone.

## First opens and swipes

Run `ZIRAN_ZX01_AOT_CACHE=0 nice -n 10 sh tests/check-first-opens.sh` from
Practice. Each case uses a private Xvfb display and new data directories. The
harness drives `app.tsx` at 390×780. The dwell is the test frame clock interval
after the first Yoga frame. It does not measure the start of model loading,
which can also depend on pending settings writes. Timings below are two local
Linux runs on a shared machine on 2026-12-26. The repeat used new storage in
all cases. These are individual observations, not device acceptance results.

| Yoga dwell (ms) | Pause control (ms) | Scene with draws (ms) |
| --- | --- | --- |
| 0 | 71, 47 | 190, 185 |
| 249 | 47, 79 | 152, 221 |
| 251 | 26, 61 | 137, 185 |
| 2000 | 114, 138 | 114, 138 |
| 0 after selecting the second character | 43, 90 | 146, 200 |

The tap uses the center of the actual Start button. Wall time ends when the
UI tree first contains the control or a stage with draw commands. Neither
proves a visible pose, identity, narration timing or display continuity.
The two-second case missed 100 ms even for the control. Both Customize
models had draw commands after 145 and 737 ms respectively.

The first vertical pan on a visible Tai Chi lesson moved its enclosing scroll
box. The pan and first frame cost 5.33 and 3.40 ms of UI thread CPU. In a
separate process nine horizontal drags on the Meditation category carousel
selected the expected next card on frame nine after release. The first
selection frame used 4.92 and 5.06 ms of UI thread CPU, against repeat medians
of 2.67 and 2.24 ms. The measured frame includes the Start ID lookup and UI
work. Pointer release merely starts snapping. Neither interval isolates the
callback, GPU draw, image readiness or the first visible movement on Moto.

### Both figures and same-process restarts

For separate compilation and timing windows, give `--prepare` and `--run`
the same empty temporary directory, in that order. The default command still
runs both steps. Each pair below starts a fresh process and profile, pauses
for 12 frames with unchanged scene inputs, resumes, checks that Save is hidden
before a completed round, discards, then immediately starts again. The second
character is selected in Customize before the first tap.

One private Linux run on December 26 used Practice app code `37821a95` with
local dependencies, SDK `3a6297a1f` and Three `bf9d719e` at preparation start.
The ZX SHA-256 was `f3c325eb2fe5708276e5e8b04a1bd79e8501850d9917479fe187e4b10f8db3e3`.
Each cell gives milliseconds to the pause control and to a populated scene,
in that order. Dwell applies only to the first tap.

| Dwell (ms) | Default | Restart | Second figure | Restart |
| --- | --- | --- | --- | --- |
| 0 | 123 / 123 | 3 / 3 | 18 / 110 | 1 / 1 |
| 249 | 97 / 97 | 3 / 3 | 98 / 98 | 3 / 3 |
| 251 | 94 / 94 | 4 / 4 | 84 / 84 | 2 / 2 |
| 2000 | 91 / 91 | 2 / 2 | 97 / 97 | 1 / 1 |

The first Lessons pan took 2.22 ms UI CPU. All nine carousel selections
changed on frame nine. The first selection frame cost 2.50 ms versus a
1.23 ms repeat median. Statistics opened in 8.36 ms UI CPU. Both Customize
figures had draws by 86 ms. Immediate Start missed 100 ms for both scenes.
These samples do not establish display latency, actual figure identity or
a speedup relative to another build.

### Yoga startup redraws

Run `PRACTICE_STARTUP_CHECK=1 sh tests/check-first-opens.sh` for a functional
check without the swipe and dwell timings. It taps Start immediately with
both figure selections, then repeats in the same process after a pause,
resume and discard. It counts root builds after tap dispatch and scene
updates through the first 12 steady frames and 12 moving frames. The breath
progress value must advance while the opening pose stays unchanged.

On December 27, Practice `19dddef7` produced ZX SHA-256
`75af080b04aedf575bb09ce0c393351e630885e19b98e8931c32daf42be96754`.
The host used Ziran `src/zx/ui/tree.c` blob `6d09970a4b96`. Practice `f5065671`
removed one extra root build between tap dispatch and the first pose on a
warm restart. Successful narration, the first clock update and background
voice checks no longer request a new runner tree.

All four starts rebuilt the root 12 times during the introduction and 12
times during motion. Five of the 12 moving frames changed the scene hash
and none used a retained scene update. The two cold starts built the root
once between dispatch and pose, then zero times on the next frame. Both
warm starts recorded zero then one.

A separate diagnostic stopped at `zx_ui_bindings_frame` when the progress
bar requested a refresh. The previous 50-node Home tree still had cached
rows. The host requested a full rebuild while those rows were retained.
Ziran `638bb77e6` lets the progress bar update in the current tree while
keeping those rows available for a quick return. The host releases them
before recycling their storage or when their cache lifetime expires.

The rebuilt Linux host ran three times with fresh profiles, both figures
and immediate restarts. Practice `44646065` with the additional assertions
produced ZX SHA-256
`c785194ff951cfd14a2309780c02ee9c289b14bd19911464cf602e502f1d239e`.
All 12 starts gave the same counts within each phase.

| Per 12-frame interval | Previous host | Rebuilt host |
| --- | ---: | ---: |
| Root builds during introduction | 12 | 0 |
| Root builds during movement | 12 | 0 |
| Retained updates during movement | 0 | 12 |
| Changed pose hashes during movement | 5 | 5 |

The initial breath value advanced with a steady pose. Cold starts built
the root once between dispatch and pose. Restarts required no such build.
Neither rebuilt the root on the next frame. These checks cover renderer
inputs. Device presentation time and first visible pose still need Moto
verification.
