// Isolated checks of the portable playback row and the shell wiring in
// runners/controls.tsx. The components are compiled with the stock TypeScript
// compiler and react-native stubs; the element function renders function
// components eagerly so the tree can be walked by test ID and the presses
// driven directly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))(
  "typescript"
);

function compile(source) {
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

// The react-native stub: host components stay plain tags, so the element
// helper keeps every node a {type, props, children} object.
const stub = {
  View: "view",
  Text: "text",
  Pressable: "pressable",
  StyleSheet: { create: (styles) => styles }
};
const svgStub = { __esModule: true, default: "svg", Path: "path" };

const row = {};
compile(readFileSync(new URL("../runners/playback-row.tsx", import.meta.url), "utf8"))(
  row,
  (name) => {
    if (name === "react-native") return stub;
    assert.equal(name, "react-native-svg");
    return svgStub;
  },
  element
);

function element(type, props, ...children) {
  return typeof type === "function"
    ? type({ ...props, children })
    : { type, props: props ?? {}, children };
}

const colors = {
  step: "#155fdf",
  stepDisabled: "#a8b3c2",
  center: "#1976d2",
  centerText: "#ffffff",
  centerPressed: "#0a3b69"
};
const labels = {
  previous: "Previous",
  pause: "Pause",
  resume: "Resume",
  next: "Next"
};

function render(overrides) {
  return row.PlaybackRow({
    ids: { previous: "test-back", pause: "test-pause", next: "test-skip" },
    labels,
    visible: true,
    paused: false,
    previous: () => {},
    toggle: () => {},
    next: () => {},
    colors,
    ...overrides
  });
}

// The visible, playing row: three buttons in the transport measures with the
// injected ids, labels and paints.
const playing = render({});
assert.equal(playing.type, "view");

assert.deepEqual(playing.props.style, {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  flexWrap: "wrap",
  alignSelf: "stretch",
  gap: 28
});
assert.deepEqual(playing.children.filter(Boolean).length, 3);
const [back, pause, skip] = playing.children;
assert.equal(back.props.testID, "test-back");
assert.equal(back.props.accessibilityLabel, labels.previous);
assert.equal(back.props.disabled, false);
assert.deepEqual(back.props.accessibilityState, { disabled: false });
assert.equal(back.children[0].type, "svg");
const backPath = back.children[0].children[0];
assert.equal(backPath.type, "path");
assert.equal(backPath.props.d, "M18 5L9 12L18 19ZM6 5V19");
assert.equal(backPath.props.fill, colors.step);
assert.equal(backPath.props.stroke, colors.step);
assert.equal(backPath.props.strokeWidth, 2);
assert.equal(pause.props.testID, "test-pause");
assert.equal(pause.props.accessibilityLabel, labels.pause);
assert.equal(typeof pause.props.onPress, "function");
const pausePath = pause.children[0].children[0];
assert.equal(pausePath.props.d, "M5 4H10V20H5ZM14 4H19V20H14Z");
assert.equal(pausePath.props.fill, colors.centerText);
// The pressed center paints its pressed background, playing icon and ink.
const pressedStyle = pause.props.style({ pressed: true });
assert.equal(pressedStyle[1].backgroundColor, colors.centerPressed);
assert.equal(pressedStyle[1].color, colors.centerText);
assert.equal(pause.props.style({ pressed: false })[1].backgroundColor, colors.center);

// Pausing swaps the resume label and the play icon without changing ids.
const paused = render({ paused: true });
const pausedPause = paused.children[1];
assert.equal(pausedPause.props.accessibilityLabel, labels.resume);
assert.equal(pausedPause.children[0].children[0].props.d, "M7 4L20 12L7 20Z");

// Hidden controls leave nothing while playing, and keep Resume reachable
// while paused: the row then carries the pause button alone.
assert.equal(render({ visible: false, paused: false }), null);
const only = render({ visible: false, paused: true });
assert.equal(only.type, "view");
const onlyButtons = only.children.filter(Boolean);
assert.deepEqual(
  onlyButtons.map((button) => button.props.testID),
  ["test-pause"]
);

// Disabled steps lose their press and paint their disabled icons, but the
// enabled one keeps its own.
const one = render({ disablePrevious: true });
assert.equal(one.children[2].children[0].children[0].props.stroke, colors.step);
const calls = [];
const buttons = render({
  previous: () => calls.push(-1),
  toggle: () => calls.push(0),
  next: () => calls.push(1)
});
for (const button of buttons.children) button.props.onPress();
assert.deepEqual(calls, [-1, 0, 1]);
const stuck = render({ disablePrevious: true, disableNext: true });
const [stuckBack, , stuckSkip] = stuck.children;
assert.equal(stuckBack.props.disabled, true);
assert.deepEqual(stuckBack.props.accessibilityState, { disabled: true });
assert.equal(stuckBack.children[0].children[0].props.fill, colors.stepDisabled);
assert.equal(stuckSkip.children[0].children[0].props.stroke, colors.stepDisabled);

// The shell wiring: localized labels by timed mode, the runner's ids, the
// hidden-preference gate and the app palette passed as paints.
const controls = {};
const rowModule = row;
const settings = {
  flagSetting: (key, fallback) => (key === "show_playback_controls" ? fallback : true),
  setFlagSetting: () => {},
  practiceSettingsScope: () => undefined
};
const words = new Map(
  readFileSync(new URL("../i18n/en.txt", import.meta.url), "utf8")
    .split("\n")
    .map((line) => line.split("|"))
);
const locale = 0;
const ziranStub = {
  signal: (value) => ({ value }),
  viewport: () => ({ width: 400, height: 800 })
};
const controlsRequire = (name) => {
  if (name === "react-native") return stub;
  if (name === "react-native-svg") return svgStub;
  if (name === "./playback-row") return rowModule;
  if (name === "../settings") return settings;
  if (name === "../locale") {
    return { t: (_, key) => words.get(key) };
  }
  if (name === "ziran") return ziranStub;
  if (name === "ziran/mui/switch") return { Switch: "switch" };
  if (name === "ziran/mui/circular-progress") return { CircularProgress: "ring" };
  if (name === "../practice.css") return {};
  assert.fail(name);
};
compile(readFileSync(new URL("../runners/controls.tsx", import.meta.url), "utf8"))(
  controls,
  controlsRequire,
  element
);

const forwarded = controls.PlaybackControls({
  locale,
  previousId: "practice-patterns-back",
  pauseId: "practice-patterns-pause",
  nextId: "practice-patterns-skip",
  paused: false,
  previous: () => {},
  toggle: () => {},
  next: () => {},
  disablePrevious: true
});
assert.equal(forwarded.type, "view");
assert.deepEqual(
  forwarded.children.filter(Boolean).map((button) => button.props.testID),
  ["practice-patterns-back", "practice-patterns-pause", "practice-patterns-skip"]
);
const fwdBack = forwarded.children[0];
assert.equal(fwdBack.props.accessibilityLabel, words.get("previous_step_button"));
assert.equal(fwdBack.props.disabled, true);
const fwdPause = forwarded.children[1];
assert.equal(fwdPause.props.accessibilityLabel, words.get("patterns_pause_button"));
const fwdStyle = fwdPause.props.style;
assert.equal(
  fwdStyle[1].backgroundColor,
  "var(--practice-playback-bg, var(--mui-primary-main))"
);
assert.equal(fwdStyle[1].color, "var(--mui-primary-contrast)");
assert.equal(fwdPause.children[0].children[0].props.fill, "currentColor");
const fwdPath = fwdBack.children[0].children[0];
assert.equal(fwdPath.props.fill, "currentColor");
assert.equal(fwdPath.props.stroke, "currentColor");

// A timed session names the seek actions instead of the step actions.
const timed = controls.PlaybackControls({
  locale,
  previousId: "p",
  pauseId: "q",
  nextId: "r",
  paused: true,
  previous: () => {},
  toggle: () => {},
  next: () => {},
  timed: true
});
const timedButtons = timed.children.filter(Boolean);
assert.equal(timedButtons[0].props.accessibilityLabel, words.get("seek_back_15"));
assert.equal(
  timedButtons[1].props.accessibilityLabel,
  words.get("patterns_resume_button")
);
assert.equal(timedButtons[2].props.accessibilityLabel, words.get("seek_forward_15"));

console.log(
  "PASS playback row: buttons, ids, paints, hidden-preference and shell wiring"
);
