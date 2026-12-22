# Changelog

## Unreleased

- Toasts appear at the top right and close with a labelled × button.

- Show achievements and every other status or error message as a dismissible
  toast instead of a line inside the page.

- Breathing patterns show one plain circle that grows and shrinks, as the
  original app did, without the outer target ring and inner rings.

- The remaining time is hidden during breathing patterns unless "Show timer" is
  turned on for that pattern.

- Fix the stall at every second and phase change in breathing patterns: only
  the changed values update, and all cue sounds are decoded before the start.

- Add an optional soft tone to breathing patterns that marks the start of each
  hold, after the inhale and after the exhale. Turn it on in the pattern's
  sound settings; it is off by default and follows the cue volume.

- Use the same audio package for embedded and standalone Practice so quiet
  sessions can stop sending silent audio.

- Update the floating timer without rebuilding the entire app on each tick.
  Quiet meditation waits until the next timer or service check. Audio, downloads
  and animations keep their existing update rate.

- Handle End and Cancel taps in the floating player. Repeated taps cannot end
  a second session.

- Download paid Tai Chi packs from the node that issued their grant, reuse a
  grant while more than a minute remains and drop one the node refuses.

- Show the cached Tai Chi ownership until the node answers (it never
  authorizes a download), show 100 Dew before the price arrives and the
  regular price beside an offer.

- Show the exit confirmation inside the floating Practice player. Cancel keeps
  the session running and returns to the same timer.

- Use the embedded host's banner dimensions from the first Practice layout.

- Apply background playback preference changes while hidden without waiting
  for another visibility event, preserving the session clock and media pause.

- Restore the pinned ZX01 packages on a clean checkout. Keep checking for
  account changes during Wim Hof. New accounts can read and save their own
  sessions offline before the first sync.

- Open Sun Salutation directly and keep automatic download checks and voice
  preparation quiet. Explicit downloads still show progress and errors.

- Pair taps anywhere on the Wim Hof stage during a hold. Release the Android
  screen-on request while paused or hidden and restore it on resume.

- Stream session music from the checked archive instead of holding whole tracks
  in memory, and report a track that cannot start or stops on its own. Check for
  new achievements at most every 150 ms while the screen is idle.

- Frame Practice figures with the shared three.js module's standard camera
  (position, look-at and zoom) instead of the app's own camera matrices,
  stage views and mirror reflection: delete the C stage camera (figure/
  stage.c) and compute the studio views, fitting and front-view mirror in
  runners/framing.ts. Poses, lessons, timing and rendering are unchanged;
  the figure natives now return the studio view and framed foot extents as
  data.

- Store downloaded pack chunks as bytes through native storage instead of
  converting hex text in the app, keeping cached packs valid and the UI
  responsive while packs load.

- Keep the screen on during a practice session, restore double tap to breathe
  across the Wim Hof stage and bring back the translucent tab bar and banner
  buttons over the Home banner.

- Align audio and shared UI package pins with the current embedded app graph.

- Refresh normal runner clock, breath and progress bindings on their existing
  hosts between state changes, preserving figure motion and accessible output.

- Keep the Home banner animating while background packs are checked. Refresh
  the active card when its download status, progress or availability changes.

- Animate retained Salutation, Tai Chi and Workout figures between compact
  heading and clock updates; preserve live poses, camera motion and wall fades.

- Keep the Wim Hof breathing animation running without rebuilding the screen
  when background voice packs are checked or downloaded.

- Avoid full home-view rebuilds for stationary Workout artwork and repeated
  account-identity serialization during Workout frames.

- Remove the explanatory achievement-alert settings paragraph.

- Keep Start and Customize side by side on phones and use the shared theme throughout Practice, including home and results.

- Present the app in a concise product-first README and preserve technical details in linked documentation.

- Use Ziran's shared app-link protocol for discovery, provider operations and
  history edits. Remove the Habits package and its unused Lumi dependency;
  retain the installed v1 wire format and existing session records.
- Pin the complete SDK and Entity source graph, including the carousel API
  already used by Practices, for reproducible standalone builds.
