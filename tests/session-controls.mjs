// Run the runner's actual JSX callbacks with a controlled clock and host boundary.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(
  new URL("../../../ziran/package.json", import.meta.url),
)("typescript");
const noop = () => {};
const nodes = new Map();
const flags = new Map();
const wake = [];
const media = [];
let visibility,
  time = 1000,
  breaths = 0;
const settings = {
  flagSetting: (key, fallback) => flags.get(key) ?? fallback,
  setFlagSetting: (key, value) => flags.set(key, value),
  numberSetting: (_, value) => value,
};
const services = {
  ziran: {
    signal: (value) => ({ value }),
    viewport: () => ({ width: 360, height: 720 }),
    native: (name) => {
      if (name === "window.keepScreenOn") return (value) => wake.push(value);
      assert.equal(name, "window.backgroundPlayback");
      return (_, title, callback) => {
        visibility = callback;
      };
    },
  },
  "ziran/time/time": { now: () => 1 },
  "ziran/text/format": { filled: noop },
  "../settings": settings,
  "./settings": settings,
  "../locale": { t: (_, key) => key },
  "../picture-in-picture": { inPicture: { value: false } },
  "./controls": { stepper: noop },
  "./cues": {
    prepareBreathCues: noop,
    stopCues: noop,
    playBreathIn: () => breaths++,
  },
  "./music": { sessionMusic: (...args) => media.push(args) },
  "./narration": {
    pauseNarration: () => media.push("pause"),
    resumeNarration: () => media.push("resume"),
  },
};
function load(path) {
  const text = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const js = ts.transpileModule(text, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: "element",
    },
  }).outputText;
  const exports = {};
  new Function("exports", "require", "Date", "element", js)(
    exports,
    (name) => services[name] ?? {},
    { now: () => time },
    (_, props) => {
      if (props?.id || props?.pauseId)
        nodes.set(props.id ?? props.pauseId, props);
    },
  );
  return exports;
}
services["./breath"] = load("runners/breath.ts");
services["./hold-taps"] = load("runners/hold-taps.ts");
services["./runners/hold-taps"] = services["./hold-taps"];
const runner = load("runners/whm.tsx");
const playback = load("background-playback.tsx");
function control(id) {
  nodes.clear();
  runner.WhmRunner({
    android: true,
    locale: () => 0,
    volume: noop,
    closeSound: noop,
  });
  return nodes.get("practice-whm" + id);
}
function start() {
  runner.whmStart();
  control("-pause-session").next();
  control("-pause-session").next();
  assert(runner.whmWaitingForBreath());
}
function tap(delay) {
  time += delay;
  return control("-stage").onClick();
}
function frame() {
  playback.syncBackgroundPlayback(
    runner.whmCanPicture() ? "whm" : undefined,
    "WHM",
  );
}
start();
assert(!tap(0) && !tap(180)); // opt-in
control("-breath").onClick();
assert.equal(breaths, 1);
start();
control("").settings();
control("-advanced").onClick();
control("-double-tap-toggle").onClick();
assert(flags.get("whm_double_tap"));
assert(!tap(100) && !tap(100)); // settings owns the input
control("-config-done").onClick();
assert(!tap(100) && !tap(49) && tap(1));
for (let i = 0; i < 100; i++) {
  start();
  assert(!tap(10) && !tap(501) && tap(i % 2 ? 500 : 150));
  assert(!tap(100) && !tap(100));
  control("-breath").onClick(); // stale callback cannot end recovery again
  assert.equal(breaths, i + 3);
}
start();
frame();
frame();
assert(!tap(100));
control("-pause-session").toggle();
frame();
assert(!runner.whmCanPicture());
control("-pause-session").toggle();
frame();
assert(!tap(100));
visibility(false, 10);
visibility(true, 20);
assert(!tap(100));
runner.whmBack();
frame();
assert(!tap(100) && !tap(100));
control("-exit-cancel").onClick();
frame();
playback.hideBackgroundPlayback();
visibility(false, 30);
visibility(true, 40);
assert.deepEqual(wake, [true, false, true, false, true, false, true, false]);
flags.set("play_in_background", false);
frame();
visibility(false, 50);
assert.equal(playback.backgroundRunnerTime(60), undefined);
visibility(true, 80);
assert.equal(playback.backgroundRunnerTime(90), 60);
playback.hideBackgroundPlayback();
assert.deepEqual(wake.slice(8), [true, false, true, false]);
console.log(
  "PASS hold timing, toggle, manual action, 100 retries, pause, visibility and exit",
);

// Hidden preferences take effect without another OS visibility callback.
flags.set("play_in_background", true);
frame();
visibility(false, 100);
assert.equal(playback.backgroundRunnerTime(110), 80);
media.length = 0;
flags.set("play_in_background", false);
assert.equal(playback.backgroundRunnerTime(120), undefined);
assert.equal(playback.backgroundRunnerTime(130), undefined);
assert.deepEqual(media, ["pause", ["whm", true, true]]);
flags.set("play_in_background", true);
assert.equal(playback.backgroundRunnerTime(150), 90);
assert.equal(playback.backgroundRunnerTime(160), 100);
assert.deepEqual(media, ["pause", ["whm", true, true], "resume", ["whm", true, false]]);
visibility(true, 170);
assert.equal(playback.backgroundRunnerTime(180), 120);
playback.hideBackgroundPlayback();
console.log("PASS hidden preference changes reconcile clock and media exactly once");
