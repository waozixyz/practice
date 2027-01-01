import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const storage = new Map();
let event, bells = 0, rejectClear = false;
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
      if (rejectClear && !text) {
        rejectClear = false;
        return {done: () => false, failed: () => true, conflict: () => false};
      }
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

// Exercise the standalone frame pump with a controllable local receipt. No
// sync can complete, and a fresh reader must see only durable checkpoints.
let serial = 0, revision = 1, pending, mode = "pending", deletes = 0;
const days = [];
const receipt = commit => {
  if (mode === "ok") commit();
  if (mode !== "pending") return { status: mode };
  assert(!pending, "overwrote an outstanding write");
  let status;
  pending = value => {
    if (value === "ok") commit();
    status = value;
    pending = undefined;
  };
  return { status: "unavailable", poll: () => status && { status } };
};
const replica = {
  alertsEnabled: () => true, reconcileAwards: noop, settle: noop,
  read: () => ({ status: "ok", data: { revision: String(revision), days: days.slice() } }),
  create: id => receipt(() => { days.push({id}); revision++; }),
  discard(id) {
    deletes++;
    const index = days.findIndex(day => day.id === id);
    return index < 0 ? {status: "missing"} : receipt(() => { days.splice(index, 1); revision++; });
  }
};
services.ziran.randomId = () => String(++serial);
services["ziran/storage/documents"].documents = () => ({ready: () => true, failed: () => false});
services["waozi/entity/profile"] = {
  accountOwner: {value: ""}, accountStatus: {value: "ok"}, refreshAccount: noop,
  startStandaloneAccounts: () => () => false
};
services["./account"] = {practiceAccount: () => replica};
services["./picture-progress"] = restart;
services["./runners/cues"] = {stopSessionSounds: noop};
services["ziran/app/links"] = {createLinkService: noop};
services["./host-service"] = {createPracticeService: noop};
services["./legacy-service"] = {createLegacyService: noop};
const state = load("state.ts");
const pump = state.startPractice();
pump();
const reader = load("picture-progress.ts");
const read = () => reader.beginProgress("sunsalutation");
function finish(savable = true) {
  restart.beginProgress("sunsalutation");
  restart.trackProgress(10, false, () => ({step: 4}));
  assert.equal(read().step, 4);
  return state.finishSession(2, 100, [1], {}, savable);
}
for (mode of ["failed", "unavailable", "invalid"]) {
  assert.equal(finish(), "");
  assert(read());
  state.discardSession("");
  assert.equal(state.screen.value, "home");
  assert.equal(read(), undefined);
}
assert.equal(finish(false), "");
state.discardSession("");
assert.equal(deletes, 0);
mode = "pending";
let id = finish();
state.goHome();
pending("failed"); pump();
assert(read(), "Done lost recovery after a rejected write");
id = finish();
state.discardSession(id);
state.discardSession(id);
state.goHome(); pump();
assert.equal(state.screen.value, "results");
assert(read());
assert.equal(deletes, 0);
pending("ok"); pump();
assert.equal(deletes, 1);
assert.equal(days.length, 1);
assert.equal(read(), undefined);
pending("failed"); pump();
assert.equal(state.screen.value, "results");
state.discardSession(id);
pending("ok"); pump();
assert.equal(days.length, 0);
assert.equal(state.screen.value, "home");
id = finish();
state.discardSession(id);
pending("failed"); pump();
assert.equal(read(), undefined);
assert.equal(state.screen.value, "home");
const firstId = state.saveSession(1, 100, [], {});
id = finish();
pending("ok"); pump();
assert(read(), "unrelated receipt retired recovery");
pending("ok"); pump();
assert.deepEqual(days.map(day => day.id), [firstId, id]);
assert.equal(read(), undefined);
console.log("PASS desktop recovery, rejected saves, queued completion, pending discard and deletion retry");

mode = "failed";
finish();
rejectClear = true;
state.discardSession("");
assert(read());
pump();
assert.equal(read(), undefined, "a rejected draft deletion revived explicit Discard");
finish();
rejectClear = true;
state.discardSession("");
restart.beginProgress("sunsalutation");
restart.trackProgress(15, false, () => ({step: 8}));
pump();
assert.equal(read().step, 8, "discard retry removed a later run");
console.log("PASS rejected draft deletion and replacement protection");
