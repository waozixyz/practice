// Load the production pattern timing module as stock TypeScript in node —
// the same file the app compiles — and hold it to the schedule, stepping and
// disc expectations of the Breeze React Native benchmark's pattern.test.ts.
// Shared benchmarks import this module; this file is the proof that the
// import works outside the app runtime.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))(
  "typescript"
);
const module_ = {};
new Function(
  "exports",
  ts.transpileModule(
    readFileSync(new URL("../runners/pattern-phases.ts", import.meta.url), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS
      }
    }
  ).outputText
)(module_);
const {
  canStepBack,
  patternBreathSize,
  patternParts,
  patternPaceStart,
  patternPhaseCountdown,
  patternSeconds,
  patternTick,
  preset478,
  presetBox,
  presetCoherent,
  presetCustom,
  presetExtendedExhale
} = module_;

const custom = [4, 4, 4, 4];

function schedule(preset, seconds) {
  const parts = patternParts(preset, custom);
  const pace = patternPaceStart();
  const starts = ["0:" + pace.phase];
  for (let second = 1; second <= seconds; second++) {
    const phase = pace.phase;
    patternTick(pace, parts, 0, false);
    if (pace.phase !== phase) {
      starts.push(second + ":" + pace.phase);
    }
  }
  return starts.join(" ");
}

// Breeze pattern.test.ts: "each pattern enters its phases on time".
assert.equal(
  schedule(presetBox, 32),
  "0:0 4:1 8:2 12:3 16:0 20:1 24:2 28:3 32:0"
);
assert.equal(schedule(preset478, 19), "0:0 4:1 11:2 19:0");
assert.equal(schedule(presetCoherent, 10), "0:0 5:2 10:0");
assert.equal(schedule(presetExtendedExhale, 10), "0:0 4:2 10:0");

// Breeze pattern.test.ts: "skipping moves between phases without earning time".
// One counted second, then a skip: the phase moves, the second stays counted.
const box = patternParts(presetBox, custom);
const start = patternPaceStart();
assert.equal(canStepBack(start), false);
const held = patternPaceStart();
patternTick(held, box, 0, false);
const skipped = module_.stepPhase(held.phase, held.cycle, box, 1);
assert.equal(skipped.phase, 1);
assert.equal(skipped.cycle, 0);
assert.equal(held.elapsedSeconds, 1);

// Breeze pattern.test.ts: "the disc grows, holds, shrinks and stays small",
// sampled at whole seconds with no running fraction.
assert.equal(patternBreathSize(0, 1, 0, 4), 0.25);
assert.equal(patternBreathSize(1, 1, 0, 4), 1);
assert.equal(patternBreathSize(2, 1, 0, 4), 0.75);
assert.equal(patternBreathSize(3, 1, 0, 4), 0);

// The preset tables agree part for part with the Breeze benchmark's FIXED
// pattern record.
assert.deepEqual(patternParts(presetBox, custom), [4, 4, 4, 4]);
assert.deepEqual(patternParts(preset478, custom), [4, 7, 8, 0]);
assert.deepEqual(patternParts(presetCoherent, custom), [5, 0, 5, 0]);
assert.deepEqual(patternParts(presetExtendedExhale, custom), [4, 0, 6, 0]);
assert.deepEqual(patternParts(presetCustom, [3, 4, 5, 6]), [3, 4, 5, 6]);
assert.equal(patternSeconds(presetBox, custom, 0), 4);

console.log("PASS pattern timing matches the shared benchmark schedule");

// The native live face publishes a new resource ID on its retained handle.
// Rebinding at a timer tick must preserve the handle, even during a hold.
const live = { __ziranImage: 0 };
let latest = 0;
const host = {
  ziran: { native: () => () => () => { live.__ziranImage = ++latest; return live; } },
  "./controls": { bindingFrames: () => () => false }
};
const circle = {};
const source = readFileSync(new URL("../runners/breath-circle.tsx", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React,
    jsxFactory: "element"
  }
}).outputText;
new Function("exports", "require", "element", js)(
  circle,
  (name) => host[name] ?? {},
  (tag, props, ...children) => ({ tag, props, children })
);
for (const preset of [presetBox, preset478, presetCoherent, presetExtendedExhale, presetCustom]) {
  const parts = patternParts(preset, [3, 4, 5, 6]);
  const total = parts.reduce((a, b) => a + b, 0);
  for (const style of [0, 1, 2, 3]) {
    const pace = patternPaceStart();
    let fraction = 0;
    const remaining = () => patternPhaseCountdown(pace.phaseSecond, parts[pace.phase]);
    const face = circle.BreathCircle({
      size: 300,
      look: { style, center: 1 }, // previously saved seconds preference
      dark: () => true,
      ticks: () => total,
      radius: () => patternBreathSize(pace.phase, pace.phaseSecond, fraction, parts[pace.phase]),
      progress: () => module_.patternRingValue(pace, fraction, parts) / 100,
      value: remaining
    });
    const [image, label] = face.children;
    for (let frame = 0; frame <= total * 120; frame++) {
      if (frame && frame % 60 === 0) patternTick(pace, parts, 0, false);
      fraction = (frame % 60) / 60;
      const update = image.props.onFrame();
      if (update !== false) assert.equal(update, image.props.src);
      assert.equal(image.props.src.__ziranImage, latest, `stale image at frame ${frame}`);
      assert.equal(label.children[0](), String(remaining()));
    }
  }
}
console.log("PASS current circle image and plain digits across five patterns and four ring styles");
