import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const storage = new Map();
let event, bells = 0;
const noop = () => {};
const services = {
  ziran: {
    signal: value => ({ value }),
    readData: (_, _key, initial) => initial,
    parseJson: text => ({ value: JSON.parse(text) }),
    native: name => name.endsWith("Available") ? () => true : (_, handler) => { event = handler; }
  },
  "ziran/json/json": { isObject: v => v && typeof v === "object" && !Array.isArray(v) },
  "ziran/storage/documents": { documents: () => undefined },
  "ziran/storage/accounts": { accountDocuments: (_, { owner, node }) => ({
    read: () => {
      const text = storage.get(node + owner);
      return { ok: true, missing: text === undefined, text: text ?? "" };
    },
    write: (_name, text) => {
      storage.set(node + owner, text);
      return { done: () => true, failed: () => false, conflict: () => false };
    }
  }) },
  "./settings": { practiceSettingsScope: () => "device" },
  "../settings": { numberSetting: (_, n) => n, flagSetting: (_, b) => b },
  "ziran/time/time": { now: () => 100 },
  "./cues": { playBell: () => bells++, stopCues: noop },
  "../music": { sessionMusic: noop }
};
function load(fileName) {
  const source = readFileSync(new URL("../" + fileName, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { fileName, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
  }}).outputText;
  const exports = {};
  new Function("exports", "require", js)(exports, name => services[name] ?? {});
  return exports;
}
services["./drafts"] = load("drafts.ts");
const app = { owner: "one", node: "node" };
const store = services["../picture-progress"] = load("picture-progress.ts");
const picture = load("picture-in-picture.tsx");
const runner = load("runners/meditation.tsx");
runner.meditationStart(store.beginProgress("meditation", app));
runner.meditationFrame(1000);
runner.meditationFrame(13500);
const save = () => store.trackProgress(0, true, runner.meditationProgress, true);
picture.onPictureTransition(save);
picture.pictureAvailable(true);
let pauses = 0;
picture.syncPicture(true, () => { pauses++; runner.meditationPause(); save(); });
event("picture");
assert.equal(storage.size, 1);
event("restore");
event("dismiss");
assert.equal(pauses, 0);
assert.equal(runner.meditationCanPicture(), true);
picture.minimizePractice(true);
event("picture");
event("dismiss");
event("dismiss");
assert.equal(pauses, 1);
assert.equal(picture.miniPlayer.value, true);
picture.expandMiniPlayer();
runner.meditationFrame(60000);
assert.equal(runner.meditationProgress().state.remaining, 888);
const restart = services["../picture-progress"] = load("picture-progress.ts");
assert.equal(restart.beginProgress("meditation", { ...app, owner: "two" }), undefined);
const next = load("runners/meditation.tsx");
next.meditationStart(restart.beginProgress("meditation", app));
assert.equal(bells, 1);
assert.equal(next.meditationCanPicture(), false);
assert.deepEqual(next.meditationProgress(), runner.meditationProgress());
next.meditationProgress().state.paused = false;
next.meditationFrame(500);
next.meditationFrame(1000);
assert.equal(next.meditationProgress().state.remaining, 887);
restart.endProgress();
assert.equal(restart.beginProgress("meditation", app), undefined);
console.log("PASS PiP restore, stale events, dismissal, pause, owner isolation, restart, fractional resume and End");
