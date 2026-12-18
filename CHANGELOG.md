# Changelog

## Unreleased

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
