# Practice technical documentation

[Back to the overview](../README.md)

`sessions.ts` reads Practice records from Breeze's `private.inbe.v1.sessions`
collection. It preserves activity IDs, the default activity order, local dates,
measured rounds, mood and session details. Older sessions with no measured
details remain readable. Replacing rounds updates Breeze's round hash and keeps
the original fields, including fields this port does not interpret.

Source behavior comes from `src/storage/sync_record_codec.zi`,
`src/storage/storage_sessions.zi`, `src/storage/storage_session_details.zi`
and `src/apps/habits_service_host.zi` in the [Breeze repository](https://git.waozi.xyz/waozi/breeze).

## Development build

From `Projects/waozi/practice`, restore the locked packages from the sibling
Entity, Grants and Ziran module repositories. A clean restore needs no
`ziran.local.toml` or development links.

```sh
../../ziran/ziran/ziran install
../../ziran/ziran/ziran check app.tsx
python3 tests/navigation.py
../../ziran/ziran/ziran run app.tsx
```

The Linux navigation regression uses private Xvfb, temporary storage and an
isolated network namespace. It writes a guest round, creates a local Entity
account during Wim Hof, opens Meditation through the links service, checks
Back and signs out to verify the original guest history.

## Frame checks

The Workout home illustration groups its figure and CSS shadow in one layout
layer. It keeps their existing layout and leaves parallax to the image layers'
paint-only frame callbacks. The container does not return image offsets: those
request a complete view rebuild without moving the container, even at zero.

Workout caches its account identity until scope, owner or node changes. The
once-per-second checkpoint guard precedes repeated identity checks; every actual
write, including forced pause and seek checkpoints, still checks ownership.

Run the native regression from the canonical Practice checkout through
`desktop_run`, under the coordinator's shared benchmark lock:

```sh
python3 tests/banner-frames.py
```

The test uses the actual Banner, native providers and UI frame dispatcher on a
private Xvfb display. It checks 120 idle frames for each Workout card and theme,
plus mouse parallax, return to rest and reduced motion. Optional
`--before-banner FILE` and `--before-workout FILE`
arguments compare saved original sources through the compiler overlay and
deterministic checkpoint write traces. The banner comparison also checks image
bytes and geometry. Artifacts stay outside Git; `--output DIRECTORY` selects
their location. CPU timings are local diagnostics, not phone performance results.

FigureScene reads pose, camera, boxes and opacity through live producers. The
runners solve a pose once for a given playback revision and canvas size, and
both scene transforms and model skinning read that same frame. Reusing a loaded
character updates its pose producer when the view mounts again.

Compact Salutation refreshes its heading when the phase or step changes; compact
Tai Chi and Workout refresh their displayed whole-second clocks when those
values change. The scene keeps animating between these UI updates. Full runner
views retain their original progress values and accessibility updates each tick.
Paused scenes stop requesting redraws.

`python3 tests/figure-frames.py --before DIRECTORY` compares the real runner
components, native pose solvers, released Tai Chi preview and VRM assets with
saved original sources. The directory contains `scene.before.tsx`,
`figure.before.tsx`, `salutation.before.tsx`, `taichi.before.tsx` and
`workout.before.tsx`, plus `character-cards.before.tsx` for the static previews.
It uses compiler overlays rather than modifying the
checkout. Normal and compact traces compare presented-frame pixel hashes, skinned
geometry keys, visible text, layout and semantic attributes, then exercise pause,
resume, resize and remount, and save PPM screenshots at fixed steps for review.
Workout also crosses into its real Wall Sit
transition, checking intermediate wall opacity and the added geometry. Root
builds are counted at the actual refresh entry; frame CPU diagnostics use the
thread clock. This fixture runs the portable image with real native providers;
production AOT and phone profiling and installation are separate.

## Independent app

Practice implements the neutral `ziran/app/links` protocol directly; it does
not depend on the Habits package. Each target advertises its own view and edit
capabilities. Habits is one consumer of that protocol. The existing contract
and endpoint names below remain stable for installed clients.

Practice runs as its own installed application (`ziran.toml`: id `practice`,
api 1, `ui = true`, capabilities `xyz.waozi.habits.links` 1 and
`xyz.waozi.practice.sessions` 1). `app.tsx` opens the
window, exports the default view and publishes `PracticeService`, the installed
link service entrypoint: the `api` identity probe plus the Habits links v1
operations (describe, read, edit with `habits.v1.links.edit-result` polling) of
the currently active Entity account.

`state.ts` connects the Entity active account independently, opens the
account-scoped replica (`documents("practice")` via `account.ts`) and drives the
signed sync through Mesh `accountSync` with the `acceptsPractice` collection
filter. In standalone Practice, tap the picture at the top right to open the
profile and restore the same Entity account used in Habits. Both apps must
select the same preferred node.
Durable operations are preserved:
an accepted edit returns an unavailable receipt whose `poll` reports the exact
outcome of that write once its snapshot is durable, overlapping edits stay
blocked (identical retries share the handle) until `settle()` resolves the held
write, stale bases get conflicts, and lost durable races report conflicts
without destroying data. Signed-out practices use a private, device-local history. The installed link
service requires a matching signed account. Local records stay separate from
accounts and hosted users.
The installed runtime uses `PracticeServiceFrame()` to advance a requested
read and to settle and upload accepted writes without opening the Android
window. It stops scheduling service work when those operations settle.

`android/manifest.xml` installs the ZxActivity launch entry (`singleTask`) and
the exported `com.ziran.app.InstalledServiceProvider` (authority
`org.ziranlang.installedapp.practice`, installed-api 1, and the
contract metadata); `android/build.sh` is the stable APK invocation
(package `xyz.waozi.practice`). The UI includes the ten released locales.

## Embedded Practice

For a self-contained host such as Breeze, import `createPracticeRuntime` from
`waozi/practice/embedded`. It returns the same `session` for `App`, a `frame`
callback, a direct `request` handler and the ordinary `links` provider. Drive
`frame()` even while the tab is hidden. The host initializes and drives Entity
once; Practice uses that selected account and its own durable store inside the
host's sandbox. Imports, achievements, history edits, runners and purchases use
the same services as standalone Practice, without an installed-app lookup.

Import `App` and `createPracticeTab` from `waozi/practice/embedded`.
Create one session with a callback that returns the host's current Entity
owner, node and `current()` account-generation guard. An existing device-local
Breeze user uses empty owner/node plus `localUser`; an unavailable selection
returns `undefined`. Render
`<App session={session} locale={locale} />` inside the host's theme, where
`locale` returns the current language index. This renders Practice's full
configuration, runners and results. Habits displays and edits sessions on the
linked habit’s day screen. The installed Practice
app owns session reads, durable writes and signed purchase operations through
`xyz.waozi.practice.sessions` version 1. The host keeps presentation state and
scoped preferences; it opens no Practice replica. Changing the account
generation stops the active runner and clears previous history and ownership.
Write receipts are polled by request ID without repeating uncertain writes.

The optional second `createPracticeTab` argument accepts
`{ legacySetting: (practiceKey) => string | undefined }`. Breeze can supply the
selected legacy user's preferences by mapping the original keys. Practice
validates them against its runner bounds. Explicit edits persist under the
exact owner/node or local-user namespace and take precedence over imported
preferences.

`waozi/practice/legacy` imports bounded batches of original session and award
rows through the installed provider. It preserves row IDs, timestamps and JSON
bytes, including session tombstones. Equal-timestamp semantic session duplicates
retain existing stored bytes. Different session documents conflict. Local-user
imports never enter a sync outbox.
The import operation polls the exact accepted receipt and never resends an
uncertain mutation.

### Export and import

`waozi/practice/backup` turns `runtime.rows()` into the files of one folder of a
backup and adds them again. `backup.ts` holds the files and the rules for merging,
`backup-settings.ts` the choices, workouts and own tracks, `backup-jobs.ts` the steps
an app runs once per frame. Rows go in with one conditional write: all of them or
none. Tracks are unpacked before it and get their names after it, so an interrupted
import leaves nothing visible. `backup.test.tsx` checks all of it.

The `music` option includes both music and cues. `tracks` and `trackBytes`
count both kinds. Pass the archive when either `music` or `sounds` has entries.
`sounds.json` maps each file in `sounds/1` through `sounds/8` to its title and
zero or more of `breath_in`, `breath_out` and `bell`. Restore remaps the slots
and preserves explicit local choices, including a choice of the built-in cue.

For legacy files, `waozi/practice/backup` exports `soundFiles()` and
`placeSound(title, size, taken, same, unpack)`. Pass the slots already staged,
a predicate that compares an existing file's SHA-256 with the source, and a
synchronous callback that copies the source to the supplied `(root, file)`.
An unavailable slot returns `undefined`. Set `placed.cues` using the original
index mapping. Poll `checkSound(placed)` as a Ziran `SoundLoad` and release
the ready sound. Cancel outstanding loads and call `dropSounds(items)` on
failure or cancellation. Call `publishSounds(items)` for validated items in
the same account. The caller records completion after successful publication.

## Achievement progress

The installed Practice sessions contract serves `practice.v1.achievement-progress`
for the same owner and node or device-local user as session reads. The request
body is `{"locale":0}` with an index from the Entity language list. The response
includes the committed Practice revision and the original 60 achievement IDs,
localized descriptions and current progress. It counts committed qualifying
sessions and distinct local days, including verified legacy history. A deleted
session contributes no progress. Unknown legacy Patterns presets do not earn
preset progress.

The response also includes `awarded`, `earned_at` in Unix seconds and
`earned_day` as YYYYMMDD. An award earned in a committed session is saved with
the session in the same account document. Imported and synced awards keep the
earliest known earned date. When only historical progress establishes that an
award was earned, both date fields are zero. Awards survive session deletion.
Practice registers its catalog with Entity Profile. Breeze registers each
embedded app in the same tabbed view. On an account change, the old ledger is
cleared before the new account's award cells are projected. The provider read
exposes no session IDs or account settings.

The rows use the released MingCute pictograms. The local path catalog comes
from the SVGs referenced by the legacy icon package at
`ecb030de834da7947f8f2b2746efb9ac6ba2f4d2`. Their Apache 2.0 license is in
[`content/achievement-icons.LICENSE`](../content/achievement-icons.LICENSE).

Practice and Breeze show the account’s Achievement alerts switch in their
shared Profile UI. The setting uses the released `notification_achievements`
cell and syncs with the owner’s achievements. A live save can return one
group of newly earned IDs with its durable write receipt. Alerts defer while a
practice is active. Startup, history import and sync restore awards silently.

## Lesson choosers

Tai Chi, Astral Projection and Workout open on an illustrated chooser. Tai Chi
lists every lesson as a card with its artwork, duration and a mark for
practised or locked lessons. The open card shows its items, each started by
its own row. Astral Projection shows the six guided lessons the same way with
the guide of the selected lesson. Workout shows the selected routine as a
strip of its exercises, then the character and the start action.
`runners/lessons.tsx` holds the shared cards, rows, tiles and segmented
choices.

The artwork in `content/lessons/` is 216 px WebP at quality 82, exported from
the untracked paintings in `design/lessons/` with
`convert SOURCE.png -resize 216x216 -quality 82 TARGET.webp`.
`content/lessons.ts` maps course item ids, Astral practice ids and exercise
numbers to the images. An entry without artwork shows a plain tile.

Tai Chi, Sun Salutation and Workout use the 3D figures in `assets/figure`.
The default character is the woman. Choose the man in Settings
([models and licence](../assets/figure/MODELS.md)). The natives in `figure/`
retarget the course timeline and the exercise keyframes to the models' VRM
bones and frame them with the same camera views as before. `SkinnedModel`
from `ziran/three` draws them. Practice opens the files by path with
`ziran/assets`, and `android/build.sh` packages them into the APK.

## Released media

All free core archives under 1 MB ship in `content/bundled/`. Wim Hof,
Meditation, Breathing Patterns, Astral Projection and all three Workout cards
start offline. Sun Salutation and the included Tai Chi lessons also start
immediately. Optional music and narration are separate. Settings edits the
selected practice before starting a session.

`content/catalog.txt` preserves the released 36-pack Practice catalog, including expected
sizes, SHA-256 hashes, languages, voices and purchase product IDs. Downloads use
the Grants authenticated pack reader. The device cache writes bounded chunks
before its completion marker, verifies content on every reopen and removes the
marker before deleting chunks. A downloaded or reopened pack stays one opened
archive in native memory; only single files and 32 KiB parts cross into the
app. The button shows one continuous Downloading percentage until the pack is
ready offline. The bundled Tai Chi preview contains the full lesson list and
the free timelines. Paid lessons use the course ZIP from the
authenticated download and require current ownership throughout playback.

Choose the language in Profile → Language. Narration follows that language,
with the voice selected in Settings. Free Tai Chi
foundations and lessons 1–3 include the original 3,680 Opus clips in one indexed
resource. PVP4 stores the common Opus headers once and indexes the stream serial,
gain, page positions and checksums per recording. Packet lengths, prefixes
and final bytes occupy separate columns for APK compression. Playback
reconstructs only the selected recording, byte for byte, before decoding.
Regenerate the resource with
`python3 content/pack-preview.py ORIGINAL_PREVIEW_DIRECTORY`. The browser native
bridge maps resources separately for each main or embedded program.

Workout bundles 24 cues each in English, German, Spanish and Japanese in
`content/preview/workout-default.bin`. The native PVO1 reader retrieves each
Opus clip by language and cue, bypassing older downloaded Workout archives.
The recordings use the same Bright Teacher reference as English Sun Salutation
with Qwen3-TTS-12Hz-1.7B-Base, revision `fd4b254389122332181a7c3db7f27e918eec64e3`.
Match active speech levels to Sun Salutation before encoding at 24 kHz mono.
Check decoded countdowns under one second and short exercise names under two
seconds to leave room for the countdown. `preview-slices.test.tsx` checks all
cue names against the workout exercise list.

Sun Salutation uses the twelve original 3D poses and transitions in
`figure/salutation.c`, with alternating lunges, a camera that turns into profile for floor poses, and breath-timed
holds. The session clock starts after the figure appears. Both character models
ship with the app. The previous PNG animation pack is no longer needed.
Narration ships as one indexed slice per language and voice, generated by
`python3 content/split-preview.py --from HISTORY_CHECKOUT_OF_CONTENT` into
`content/preview/` with `content/preview/catalog.txt` listing every slice's
sha256 and size. Only the default English guide is bundled; every other slice
downloads on first use through `content/preview-pack.ts` from the package
route, cached under the `practice-preview` storage namespace and re-verified
against the slice table when read. `content/preview.c` assembles a downloaded
slice in C, checks its SHA-256, and answers cue lookups from embedded
resources and assembled handles alike. The `voice` and `voice-male`
directories are read without re-encoding.

Background music keeps the released Elijah_K tracks in their original order
and recording format. The optional 18.7 MB archive downloads in bounded chunks;
its completion marker is durable only after ZIP validation and all three
recording hashes match. Reopened tracks are checked again before decoding.
Music follows each runner's pause, exit and account scope, with separate music
and cue volume preferences. The original attribution is preserved in
`content/music-LICENSE.md` and in the music controls (Free Music Archive,
CC BY 4.0). In Settings or during a session, use Music → Add music
for a personal MP3, FLAC, WAV, Ogg or Opus recording. Up to 16 recordings
of 128 MiB each can be stored in the local library. The selected track is
saved per practice. Deleting a recording clears its selections in this scope
without deleting the original file.

In Sound, add up to eight recordings in the same formats, preview them and
select separate inhale, exhale and bell cues. Removing a recording returns
its cues to their built-in sounds. The hold cue always uses the bundled clip.

Home banners compose independent landscape and figure layers. The 3-Minute
Workout, Tai Chi, Sun Salutation, Meditation and Astral Projection cards fit
the entire pose to the visible width. The active landscape pans gently with
time and pointer movement while the subject and contact shadow stay planted. The GLES fragment shader
in `content/banner_sky.c` shades the entire sky layer at its displayed size. The
native provider supplies clock-dependent lighting, two periodic cloud noise fields
and projected Hipparcos stars. The sun, moon and ice bath vapour remain separate
RGBA layers. The nine cards have their own
light placement, tint and travel. The lunar phase follows the date. Lighting
for Steady Box Breath stays outside the guide. The custom workout shares
its foreground with the regular workout and has a separate twilight sky.
Animation pauses while the home is hidden, keeps its phase on return and updates
cloud drift and star shimmer at 8 Hz. The system or profile
reduced motion setting freezes the same layers in place.

The Steady Box Breath banner keeps its original light and dark box geometry,
four glowing corners behind the figure and a marker in front. Its marker follows
the four four-second phases clockwise at 30 Hz, sharing the banner's pause and
reduced-motion preference while the sky keeps its lower painting rate.

The shared Material carousel crops the animated painting and its layers together
below the four category tabs. The active card animates while both neighbors
retain their layered previews. A horizontal drag moves this strip directly.
The counter shows the position within the selected category. Settings and
the current install or start action stay below the pager during transitions.
Each tab remembers its selected practice in the selected preference scope.
An unavailable guest keeps only temporary choices, cleared when that scope changes.
Arrow buttons, left/right keys and ordinary horizontal swipes cycle within the
selected category. Only tabs change categories. With a single practice the
carousel hides the entire pager, including the counter and both arrows.
Vertical gestures continue scrolling the page. The custom card opens the routine
library, with an unfinished Workout checkpoint taking precedence.
Until a scoped home choice is saved, the host's original `exercise_type` and
`workout_routine` preferences restore the selected practice and Workout variant.
Explicit home choices take precedence over those imported values. The active
card and the last choice in each category share one account-scoped document.
The storage worker saves each snapshot off the input thread. On first use,
Practice reads the previous individual settings for that same account.
