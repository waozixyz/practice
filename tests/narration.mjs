// Drive the production cue state machine across asynchronous pack and audio boundaries.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const js = ts.transpileModule(readFileSync(new URL("../narration.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const pack = { sha256: "slice" };
let status = "pending", starts = 0, reads = 0, closed = 0, busy = false;
const played = [];
const commands = [];
const services = {
  ziran: { signal: value => ({ value }) },
  "ziran/i18n/languages": { languageCodes: ["ja", "en"] },
  "./settings": { textSetting: () => "", numberSetting: () => 100, flagSetting: () => true },
  "./pack-cache": {
    readCachedPack: () => ({ cancel() {}, poll: () => ({ state: "failed" }) })
  },
  "./packs": { packBusy: { value: false }, packsChanged: { value: 0 } },
  "./content/preview": { previewVoice: (_, lang, voice, key) => key, previewClip: (_, lang, voice, key) => key },
  "./content/preview-pack": {
    previewPack: () => pack,
    previewStatus: () => status,
    previewBusy: { get value() { return busy; } },
    startPreviewDownload() {
      if (busy) return;
      starts++;
      status = "downloading";
    },
    readPreview() {
      reads++;
      return { cancel() {}, poll: () => ({ state: "ready", handle: { close() { closed++; } } }) };
    }
  },
  "ziran/audio/audio": {
    load: sound => ({ poll: () => ({ state: "ready", sound }), cancel() {} }),
    play: sound => played.push(sound), isPlaying: () => true,
    setVolume(id, value) { commands.push(["volume", id, value]); }, stop() {}, release() {},
    pause(id) { commands.push(["pause", id]); }, resume(id) { commands.push(["resume", id]); }
  }
};
const n = {};
new Function("exports", "require", js)(n, name => services[name] ?? {});
const cue = key => n.say("sunsalutation", key);
const tick = () => n.narrationFrame(0);
cue("intro");
tick();
assert.equal(starts, 0);
status = "missing";
busy = true;
tick();
assert.equal(starts, 0);
busy = false;
tick();
tick();
assert.equal(starts, 1, "a pending cache scan must not lose the first cue");
cue("next");
status = "installed";
// A new cue on the same frame as the install must not start a second read.
cue("latest");
assert.equal(tick(), false, "successful playback must not rebuild the runner");
assert.equal(reads, 1);
assert.deepEqual(played, ["latest"]);
for (let i = 0; i < 120; i++) { n.resumeNarration(); tick(); }
assert.deepEqual(commands, []);
n.pauseNarration(); n.pauseNarration();
services["./settings"].numberSetting = () => 50;
tick(); tick();
n.resumeNarration(); n.resumeNarration();
assert.deepEqual(commands, [["pause", 1], ["volume", 1, 0.5], ["resume", 1]]);
services["./settings"].numberSetting = () => 100;
n.stopNarration();
assert.equal(closed, 1);
status = "missing";
cue("offline");
status = "failed";
tick();
tick();
assert.equal(starts, 2, "no download loop on failure");
assert.equal(n.narrationFramePending(), false);
assert.equal(n.narrationNotice.value, "practice_pack_failed");
status = "installed";
tick();
assert.deepEqual(played, ["latest"]);
cue("retry");
tick();
assert.deepEqual(played, ["latest", "retry"]);
n.stopNarration();
status = "downloading";
cue("cancelled");
n.stopNarration();
status = "installed";
tick();
assert.equal(reads, 2);
// Change guides after the first cache read starts but before it can finish.
cue("first-pack");
services["./settings"].textSetting = () => "other";
services["./content/preview-pack"].previewPack = () => ({ sha256: "other" });
status = "downloading";
cue("second-pack");
tick();
assert.equal(played.at(-1), "retry", "do not narrate the next cue with the old voice");
status = "installed";
tick();
assert.deepEqual(played, ["latest", "retry", "second-pack"]);
n.stopNarration();
const paused = [];
services["ziran/audio/audio"].pause = voice => paused.push(voice);
cue("held");
n.pauseNarration();
assert.equal(tick(), false);
assert.equal(played.at(-1), "held");
assert.equal(paused.at(-1), played.length, "pause the voice that finished decoding while held");
n.stopNarration();
services["ziran/audio/audio"].play = () => 0;
cue("unavailable");
assert.equal(tick(), true, "failed playback must surface the notice");
assert.equal(n.narrationNotice.value, "practice_voice_failed");
n.stopNarration();
console.log("PASS voice retries, switch, cancellation, held playback and redraw only on failure");

// Bundled workout speech must take precedence over every legacy cache state.
const workout = { practice: "workout", language: "ja", voice: "", sha256: "workout" };
services["./packs"].catalog = [workout];
services["./packs"].downloadPack = () => assert.fail("obsolete Workout pack download");
services["./packs"].packAllowed = () => true;
services["./packs"].packStatus = () => status;
services["./settings"].practiceSettingsScope = () => "guest";
services["./settings"].textSetting = (_, fallback) => fallback;
services["ziran/audio/audio"].play = sound => played.push(sound);
services["./content/preview"].previewVoice = (practice, lang, voice, key) =>
  practice === "workout" && lang === "ja" && voice === "" ? "ja/" + key : undefined;
for (status of ["pending", "missing", "downloading", "failed", "installed"]) {
  n.prepareNarration(0, 5000);
  for (const key of ["workout_say_start", "workout_say_count_3", "workout_say_go"]) {
    n.say("workout", key);
    tick();
    assert.equal(played.at(-1), "ja/" + key);
    assert.equal(n.narrationNotice.value, "");
  }
}
assert.equal(n.narrationFrame(1), true, "language change stops current speech");
const count = played.length;
n.say("workout", "workout_say_go");
assert.equal(n.narrationNotice.value, "", "no reminder over the exercise heading");
services["./settings"].textSetting = () => "male";
n.say("workout", "workout_say_go");
assert.equal(n.narrationNotice.value, "practice_voice_missing");
n.stopNarration();
tick();
services["./settings"].textSetting = () => "";
services["./settings"].flagSetting = () => false;
n.say("workout", "workout_say_go");
tick();
assert.equal(played.length, count, "no wrong voice or speech while disabled");
console.log("PASS offline workout cues, cache precedence, language changes and mute");
