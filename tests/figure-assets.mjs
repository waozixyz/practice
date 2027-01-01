// Count service calls across preparation, mount, redraw and guide changes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../runners/figure.tsx", import.meta.url), "utf8");
const js = ts.transpileModule(source, {fileName: "figure.tsx", compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React, jsxFactory: "element"
}}).outputText;
let available = false, parsed = false;
const checks = [], opens = [], polls = [];
const host = {
  assetReady(path) { checks.push(path); return available; },
  asset(path) { opens.push(path); return {path}; },
  modelReady(resource) { polls.push(resource); return parsed; }
};
const api = {};
new Function("exports", "require", "element", js)(api, () => host, (_, props) => props);
assert.equal(api.figureRead(0), false);
assert.equal(opens.length, 0);
available = true;
for (let i = 0; i < 8; ++i) assert.equal(api.figureRead(0), false);
parsed = true;
assert.equal(api.figureRead(0), true);
const first = api.figureModel(0, "salutation", () => undefined);
assert.equal(polls.length, 9);
assert(polls.every(resource => resource === first.bytes));
assert.equal(checks.length, 2);
assert.equal(opens.length, 1);
assert.equal(api.figureRead(1), true);
const second = api.figureModel(1, "salutation", () => undefined);
assert.notEqual(second.bytes, first.bytes);
const pose = { head: [1, 0, 0] };
const workout = api.figureModel(1, "workout", () => ({ pose }));
assert.equal(workout.pose(), pose);
api.releaseFigureFrame("workout");
assert.deepEqual(workout.pose(), {});
const next = { neck: [0, 1, 0] };
assert.equal(api.figureModel(1, "workout", () => ({pose: next})), workout);
assert.equal(workout.pose(), next);
const yoga = api.figureModel(1, "salutation", () => ({pose}));
api.releaseFigureFrame("workout");
assert.equal(yoga.pose(), pose);
parsed = false; // A handle alone cannot establish model readiness after eviction.
assert.equal(api.figureRead(0), false);
assert.equal(polls.at(-1), first.bytes);
assert.deepEqual(opens, ["assets/figure/woman.vrm", "assets/figure/man.vrm"]);
console.log("PASS one open per guide, pending parse, mount and readiness after eviction");

// The canvas reads the revision before the next sample mutates its frame.
const scene = {};
const sceneSource = readFileSync(new URL("../runners/scene.tsx", import.meta.url), "utf8");
const sceneJs = ts.transpileModule(sceneSource, {fileName: "scene.tsx", compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React, jsxFactory: "element"
}}).outputText;
new Function("exports", "require", "element", sceneJs)(scene, () => host, (_, props) => props);
let live = true, current = {revision: 1};
const canvas = scene.FigureScene({frame: () => current, active: () => live});
assert.equal(canvas.onFrame(), false);
current.revision++;
assert.deepEqual(canvas.onFrame(), {scene: true});
assert.equal(canvas.onFrame(), false);
current = {};
assert.deepEqual(canvas.onFrame(), {scene: true});
assert.equal(canvas.onFrame(), false);
current = {};
assert.deepEqual(canvas.onFrame(), {scene: true});
live = false;
current = {revision: 3};
assert.equal(canvas.onFrame(), false);
console.log("PASS mutable and snapshot scene redraws, stopped canvas");
