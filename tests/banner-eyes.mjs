// Sample the actual eyelid callbacks at the banner's 60 Hz cadence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../banner-people.tsx", import.meta.url), "utf8");
const js = ts.transpileModule(source, {fileName: "banner-people.tsx", compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React, jsxFactory: "element"
}}).outputText;
const api = {};
let eyes, alpha, model;
function loadFigure(character, wardrobe, frame, blink, opacity) {
  model = [character, wardrobe];
  eyes = blink;
  alpha = opacity;
}
new Function("exports", "require", "element", js)(api, () => ({loadFigure, native(name) {
  assert.equal(name, "practice.bannerPose");
  return () => ({});
}}), () => null);
let t = 0;
for (const card of [1, 2, 4, 6, 7, 8]) {
  api.BannerPerson({index: card === 8 ? 6 : card, custom: card === 8, seconds: () => t});
  t = 0;
  assert.equal(eyes(), 0);
  let closed = false, count = 0, partial = 0;
  for (let frame = 0; frame < 16.7 * 60; frame++) {
    t = frame / 60;
    const value = eyes();
    assert.ok(value >= 0 && value <= 1);
    if (value > 0 && value < 1) partial++;
    if (value === 1 && !closed) count++;
    closed = value === 1;
  }
  assert.equal(count, 4);
  assert.ok(partial >= 16);
}
api.BannerPerson({index: 3, custom: false, seconds: () => t});
assert.equal(eyes, 1);
api.BannerPerson({index: 0, custom: false, seconds: () => t});
assert.deepEqual([0, 7, 9, 11, 12].map(time => { t = time; return eyes(); }), [1, 1, 0, 1, 1]);
for (const spirit of [false, true]) {
  api.RecliningGuide({spirit});
  assert.deepEqual(model, [0, "workout"]);
  assert.equal(eyes, 1);
  assert.equal(alpha, spirit ? .64 : 1);
}
console.log("PASS six blinking guides, closed Patterns eyes, ice bath slow opening and closed Astral eyes");

// Exercise the real scene cache with a fixed card ID across guide switches.
const banner = {};
const scene = ts.transpileModule(readFileSync(new URL("../banner.tsx", import.meta.url), "utf8"), {
  fileName: "banner.tsx", compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React, jsxFactory: "element"
  }
}).outputText;
const deps = {
  ...api, practices: ["whm", "meditation", "sunsalutation"].map(key => ({key})),
  signal: value => ({value}), viewport: () => ({width: 390, height: 800}),
  practiceIsHosted: () => true, now: () => 0, localMinute: () => 0,
  Platform() {}, Landscape() {}, Equipment() {}
};
new Function("exports", "require", "element", scene)(banner, () => deps, () => ({}));
function card(practice, yogaCharacter) {
  return banner.Banner({practice, id: practice, yogaCharacter, active: true,
    dark: () => false, short: () => false});
}
const first = card("sunsalutation", 0);
assert.equal(first, card("sunsalutation", 0));
const second = card("sunsalutation", 1);
assert.notEqual(first, second);
assert.deepEqual(model, [1, "salutation"]);
assert.equal(second, card("sunsalutation", 1));
assert.notEqual(second, card("sunsalutation", 0));
assert.deepEqual(model, [0, "salutation"]);
assert.equal(card("meditation", 0), card("meditation", 1));
assert.deepEqual(model, [0, "workout"]);
console.log("PASS Yoga guide switches rebuild only the selected banner");
