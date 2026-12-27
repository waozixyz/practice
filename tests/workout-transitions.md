# Workout transitions

Built-in and custom workouts use `workout_sequence_frame`. Each rest leaves the
previous exercise on its support surface, returns to standing, exchanges the
camera and equipment, and enters the next exercise. The first preparation starts
standing. The final departure stays visible before the result opens, without
adding exercise or coverage time. Pausing freezes that departure too. If a seek
is still in progress when the last exercise ends, the result waits until the
rendered figure is standing and its equipment is hidden.

Expected picture changes:

- Floor exercises step their feet under the body while the hands remain planted,
  then rise. The knees stay forward through the crouch.
- Dips place both hands on the bench before lowering the hips. Step-ups retain
  the supporting foot on the bench while the other foot moves.
- Wall-sit equipment fades in while standing, followed by stepping into position
  and lowering against the wall. It remains until the figure has stood and left.
- Push-ups and planks pivot about the toes. The workout rig caps elbow and
  knee flexion at 155° to prevent the meshes folding into each other. This is
  a model constraint. [Measured joint ranges](https://pubmed.ncbi.nlm.nih.gov/21070485/)
  vary between people.
- In long holds and standing rests, look for chest movement without the
  supporting hand or feet drifting. The ponytail settles clear of the wall
  and mat. `python3 tests/workout-contact.py` checks both preset timelines
  and all 18 exercises against the shipped guide mesh.
- The side-plank switch rolls through a supported face-down position, with a
  continuous body rotation and a supported return at the end of the block.
- Repetitions fit whole cycles into the block so that the last pose matches the
  departure anchor. Holds ease breathing back to that same anchor.
- A seek continues from the rendered motion using a separate playback clock.
  Equipment and framing follow that motion instead of jumping to the new block.
  Picture-in-picture shares the same playback state.
- After a skip, rest time can continue while the figure moves. The next work
  interval and its Go cue wait until the figure reaches its start, so a short
  custom exercise gets its full duration. The visual clock freezes during pause
  even when the paused picture is cached.

Run these commands through `desktop_run` in the canonical Practice checkout.
They use one build job and never copy a source tree:

```sh
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 python3 figure/workout-transition-check.py --baseline --output /tmp/practice-transitions
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 python3 tests/figure-frames.py --output /tmp/practice-figure-frames
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 env MAKEFLAGS=-j1 python3 tests/workout-recovery.py
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 node tests/workout-hotpath.mjs
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 node tests/workout-transition-runner.mjs
flock /home/wao/.cache/ziran/breeze.lock nice -n 15 python3 benchmarks/workout-transitions.py
```

The standalone C check samples at 60 Hz, including exact borders. It checks
finite joint positions, segment lengths, bend direction, joint displacement,
camera displacement, prop opacity, support, and floor/bench/wall penetration.
It covers both whole presets, allowed custom pairs and variants, first/last
poses, side switching, forward/backward and repeated skips, and pause/resume.
Both character rigs are checked; cached and stateless active frames must agree.
Foot contact is checked from the solved heel, ball and toe positions, independently
of the authored contact targets: a foot touching the same surface must retain a
contact point within 2 mm per sample and 5 mm over its planted interval. A
separate near-surface check bounds motion within 1 mm of the surface to 5 mm per
sample and over the whole interval, including soft IK lift-off and landing.
The stationary-target check also catches IK drift. Skip-camera samples at
30, 60 and 120 Hz must agree at matching times.
The baseline source streams directly from Git into the compiler and must expose
the original discontinuities. Diagnostic PNG strips show the solved joints,
scene camera, and actual equipment boxes, making contacts visible offscreen.

The runner boundary test invokes the production clock and seek functions. It
checks that the result waits for the native completion signal, native elapsed
time stays bounded during that wait, pause/resume and picture-in-picture retain
the same player, and visual departure adds no credited exercise time.

The native figure fixture also checks retained UI rebuild counts, moving scene
and presented pixels, frozen paused frames, resume, resize, picture-in-picture,
wall opacity, and completion after the final departure. Its former historical
camera-migration pixel-equality comparison used copied source trees. The current
test builds the canonical fixture once and exercises all 12 cases privately.
Workout pixels intentionally differ for the motion changes above; the numerical
test supplies the joint/contact regression limits instead of accepting the old
teleporting pose as a visual reference.

The benchmark alternates original and current scene evaluation on the same host.
Its checked-in JSON records source hashes and all five runs for the long preset,
active frames, rest frames, and repeated skips through all 18 movements. The skip
comparison includes the new supported route and work-entry wait; the original
renderer jumps straight into work. Playback retains two access poses and bounded
repetition keys, allocated once, to avoid rebuilding them on every frame.
The benchmark measures scene CPU only; it does not measure phone frame latency
or GPU completion.
