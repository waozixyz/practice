// Isolated checks of the portable patterns settings body. The component is
// compiled with the stock TypeScript compiler and a react-native stub; the
// element function renders function components eagerly so the tree can be
// walked by test ID and the presses driven directly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))(
  "typescript"
);

function compile(source, exports) {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: "element"
    }
  });
  return new Function("exports", "require", "element", result.outputText);
}

const phases = {};
compile(
  readFileSync(new URL("../runners/pattern-phases.ts", import.meta.url), "utf8")
)(phases);

// The react-native stub: host components stay plain tags, so the element
// helper keeps every node a {type, props, children} object.
const stub = {
  View: "view",
  Text: "text",
  Pressable: "pressable",
  Switch: "switch",
  StyleSheet: { create: (styles) => styles }
};

const settings = {};
const require_ = (name) => {
  if (name === "react-native") return stub;
  assert.equal(name, "./pattern-phases");
  return phases;
};
const element = (type, props, ...children) =>
  typeof type === "function"
    ? type({ ...props, children })
    : { type, props: props ?? {}, children };
compile(
  readFileSync(new URL("../runners/pattern-settings.tsx", import.meta.url), "utf8")
)(settings, require_, element);

const theme = {
  label: "#111",
  value: "#111",
  hint: "#777",
  button: "#eee",
  buttonText: "#111",
  buttonDisabled: "#ccc",
  buttonDisabledText: "#999"
};
const labels = {
  preset: "Preset",
  timer: "Show timer",
  custom: "Custom",
  savedHint: "Saved",
  duration: "Duration",
  durationOpen: "Open",
  phases: ["Inhale", "Hold in", "Exhale", "Hold out"]
};

function render(overrides) {
  const props = {
    presetName: "Box",
    labels,
    customVisible: true,
    showTimer: false,
    customParts: [4, 4, 4, 4],
    durationMinutes: 5,
    onCyclePreset: () => {},
    onShowTimerChange: () => {},
    onCustomPart: () => {},
    onDurationChange: () => {},
    theme,
    ...overrides
  };
  return settings.PatternSettings(props);
}

function flat(node) {
  return (node?.children ?? []).flat(Infinity);
}

function find(node, id) {
  if (node?.props?.testID === id) return node;
  for (const child of flat(node)) {
    const hit = find(child, id);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function text(node) {
  return flat(node)
    .map((child) => (typeof child === "string" ? child : text(child)))
    .join("");
}

function press(node) {
  assert.ok(node, "missing pressable");
  assert.ok(!node.props.disabled, "pressable should be enabled: " + node.props.testID);
  node.props.onPress();
}

// The rows and their test IDs all exist, preset through duration.
for (const id of [
  "practice-patterns-preset",
  "practice-patterns-preset-cycle",
  "practice-patterns-timer-setting",
  "practice-patterns-show-timer",
  "practice-patterns-custom",
  "practice-patterns-custom-0",
  "practice-patterns-custom-3",
  "practice-patterns-duration",
  "practice-patterns-duration-minus",
  "practice-patterns-duration-plus"
]) {
  assert.ok(find(render(), id) !== undefined, "missing " + id);
}

// Preset cycling hands over to the caller and names the current preset.
let cycled = 0;
const tree = render({ onCyclePreset: () => (cycled += 1) });
assert.equal(text(find(tree, "practice-patterns-preset-cycle")), "Box");
press(find(tree, "practice-patterns-preset-cycle"));
assert.equal(cycled, 1);

// The timer switch carries its value and its change.
let timer;
const switched = render({ showTimer: true, onShowTimerChange: (v) => (timer = v) });
assert.equal(find(switched, "practice-patterns-show-timer").props.value, true);
find(switched, "practice-patterns-show-timer").props.onValueChange(false);
assert.equal(timer, false);

// Custom steppers clamp like the runner: the inhale floor is one, holds can
// reach zero, the ceiling is the shared maximum, edits hand over part+value.
const edits = [];
const customParts = [1, 1, 60, 4];
const editing = render({
  customParts,
  onCustomPart: (part, value) => edits.push([part, value])
});
assert.equal(text(find(editing, "practice-patterns-custom-0")).includes("1"), true);
assert.equal(
  find(editing, "practice-patterns-custom-0-minus").props.disabled,
  true,
  "inhale at its floor disables minus"
);
press(find(editing, "practice-patterns-custom-0-plus"));
assert.deepEqual(edits, [[0, 2]]);
press(find(editing, "practice-patterns-custom-1-minus"));
assert.deepEqual(edits, [[0, 2], [1, 0]]);
assert.equal(find(editing, "practice-patterns-custom-2-plus").props.disabled, true);
press(find(editing, "practice-patterns-custom-2-minus"));
assert.deepEqual(edits, [[0, 2], [1, 0], [2, 59]]);
const holds = render({ customParts: [4, 4, 4, 4], onCustomPart: () => {} });
assert.equal(find(holds, "practice-patterns-custom-1-minus").props.disabled, false);
assert.equal(find(holds, "practice-patterns-custom-3-plus").props.disabled, false);

// Without the custom preset the steppers stay out of the tree.
assert.ok(find(render({ customVisible: false }), "practice-patterns-custom") === undefined);

// Duration steps by five between open and the ceiling, naming the open word.
const durations = [];
const timing = render({
  durationMinutes: 0,
  onDurationChange: (minutes) => durations.push(minutes)
});
assert.equal(
  text(find(timing, "practice-patterns-duration")).includes(labels.durationOpen),
  true,
  "the minimum names the open word"
);
assert.equal(find(timing, "practice-patterns-duration-minus").props.disabled, true);
press(find(timing, "practice-patterns-duration-plus"));
assert.deepEqual(durations, [5]);
const capped = render({ durationMinutes: 120, onDurationChange: (m) => durations.push(m) });
assert.equal(find(capped, "practice-patterns-duration-plus").props.disabled, true);
press(find(capped, "practice-patterns-duration-minus"));
assert.deepEqual(durations, [5, 115]);

// No sound or playback row lives in the portable body.
const full = JSON.stringify(render());
assert.ok(!full.includes("sound") && !full.includes("playback"), "app rows stay out");

console.log("PASS pattern settings portable body");
