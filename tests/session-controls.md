# WHM gesture and active-session host requests

Double-tap remains opt-in. The breathing stage captures each contact, requires
release within 500 ms and at most 12 scene pixels of movement per axis, then pairs
completed taps 50–500 ms apart. The two taps may land anywhere on the stage.
An excursion that returns to its starting point still invalidates the contact
and earlier tap. Cancel, pinch, pause, settings, exit, hiding and host removal
discard incomplete contacts. The manual Breath action remains available.

`node tests/session-controls.mjs` invokes the production runner's handlers with
a controlled clock and an explicit host boundary. It checks opt-in, settings,
timing boundaries, 100 retry cycles, invalid contacts, distant taps, pause and
exit, hidden preference changes and rejected host acquire/configure/release
requests. Its host boundary does not establish actual Android window flags or
PowerManager behavior.

`python3 tests/hold-gesture.py --artifacts /absolute/path/outside/the/repository`
builds the production Practice app fixture and sends real native pointer input
on a private Xvfb display. A private HOME and network namespace isolate generated
preferences. All processes are joined on success and failure. `--image` permits
explicit image reuse only while developing the Python input runner; omit it to
verify changed application sources. This verifies Linux native dispatch, not
physical touchscreen recognition or sleep-mask usability.

Screen-on is requested for a visible, unpaused eligible runner. Hidden playback
uses the existing Android session service only when the background preference
permits it. Refused requests are not cached as accepted; cleanup retries failed
releases, and foreground visibility reasserts the current window's flags.
The Android host stops its playback service when detaching the runtime and the
service releases its partial wake lock during destruction. Physical device
policy overrides, service termination and actual power behavior need separate
Android host/device verification.
