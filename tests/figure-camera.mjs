// Exercise the shared camera with fresh native-style input arrays each tick.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../runners/framing.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
}}).outputText;
let trig = 0;
const math = Object.create(Math);
for (const name of ["sin", "cos"]) math[name] = value => { trig++; return Math[name](value); };
const api = {};
new Function("exports", "Math", js)(api, math);
const view = {yaw: -.4, tilt: .12, center: [.031, 0, .2], viewCenter: .96, viewHeight: 2.28};
const first = api.frameCamera(view, 450);
for (let i = 0; i < 120; i++) {
  assert.equal(api.frameCamera(structuredClone(view), 450), first);
}
assert.equal(trig, 4);
const original = structuredClone(first);
for (let i = 0; i < 3; i++) {
  const moving = structuredClone(view);
  const prior = api.frameCamera(moving, 450);
  moving.center[i] += .5;
  const next = api.frameCamera(moving, 450);
  assert(Math.abs(next.lookAt[i] - prior.lookAt[i] - .5) < 1e-12);
  assert.equal(api.frameCamera(moving, 450), next);
}
assert.equal(trig, 4);
assert.equal(api.frameCamera(view, 225).zoom, first.zoom / 2);
for (const key of ["viewCenter", "viewHeight", "tilt", "yaw"]) {
  const changed = {...view, [key]: view[key] + .1};
  api.frameCamera(view, 450);
  assert.notDeepEqual(api.frameCamera(changed, 450), first);
  assert.deepEqual(api.frameCamera(view, 450), original);
}
assert.deepEqual(first, original);
for (let index = 0; index < 4; index++) {
  const stage = api.stageView(index, [-1, 1, -.5, .75], .2, .8);
  const before = trig;
  api.frameCamera(stage, 420);
  assert.equal(trig, before, "Tai Chi uses the direction calculated for its stage");
}
console.log("PASS fixed camera, pan, zoom, resize, yaw, tilt and four Tai Chi views");
