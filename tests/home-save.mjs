// The shell can consult the selected card before Home mounts or while a swipe settles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../home.tsx", import.meta.url), "utf8");
const body = source.slice(source.indexOf("const homeCards:"), source.indexOf("function selectedIndex"));
const code = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
let scope, ready = false, failed = false;
const writes = [];
const env = {
  practices: ["whm", "meditation", "sunsalutation", "patterns", "taichi", "astral_projection", "workout"].map(
    (key, activity) => ({ key, activity, kind: [1, 1, 2, 1, 3, 1, 4][activity] })
  ),
  practiceSettingsScope: () => scope, signal: value => ({value}), carouselState: () => ({}),
  wakeBanner() {}, closeStatistics() {}, documents() {}, numberSetting: (_, value) => value,
  parseJson: text => ({ value: JSON.parse(text) }),
  accountDocuments: (_, {owner}) => ({
    ready: () => ready, failed: () => false,
    read: () => ({ ok: true, text: '["taichi","whm","sunsalutation","taichi","workout-short"]' }),
    write: (_, text) => {
      writes.push([owner, ...JSON.parse(text)]);
      return {done: () => !failed, failed: () => failed};
    }
  })
};
const api = new Function("exports", ...Object.keys(env), code + `
return {practiceStartId, homeBackup, homeFrame, chooseKind, swipe: () => chooseCard(homeCards[1]),
  failed: () => homeSaveFailed};`)({}, ...Object.values(env));
assert.equal(api.practiceStartId(), "");
scope = "a";
assert.equal(api.practiceStartId(), "");
ready = true;
assert.equal(api.practiceStartId(), "practice-start-taichi");
ready = false;
scope = "b";
api.practiceStartId();
api.swipe();
assert.equal(writes.length, 0);
ready = true;
failed = true;
assert.deepEqual(api.homeBackup(), ["meditation", "meditation", "sunsalutation", "taichi", "workout-short"]);
assert.deepEqual(writes, [["b", ...api.homeBackup()]]);
api.homeFrame(10, -1);
assert(api.failed());
failed = false;
api.swipe();
api.homeFrame(20, -1);
assert(!api.failed());
assert.equal(writes.length, 2);
api.chooseKind("4");
assert.equal(api.practiceStartId(), "practice-start-workout-short");
assert.equal(writes.length, 3);
console.log("PASS launch before mount, late card merge, write failure, retry and saved category");
