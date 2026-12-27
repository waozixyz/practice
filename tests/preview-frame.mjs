// Start with a cold marker cache while a different content download is busy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const file = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const js = ts.transpileModule(file("content/preview-pack.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const packs = ["one", "two", "three"].map(sha256 => ({sha256, size: 10}));
let reads = 0, ready = false, failed = false;
const services = {
  ziran: { signal: value => ({value}), native: () => undefined },
  "waozi/grants/grants": { parseCatalog: () => packs },
  "ziran/storage/documents": { documents: () => ({
    ready: () => ready, failed: () => failed,
    read() { reads++; return {ok: true, missing: true}; }
  }) }
};
const preview = {};
new Function("exports", "require", js)(preview, key => services[key] ?? {});
const view = file("view.tsx");
const poll = view.slice(view.lastIndexOf("const ", view.indexOf("= packsFrame()")), view.indexOf("const voiceStarted ="));
const tick = new Function("packsFrame", "previewPacksFrame", poll + "return downloadsChanged;");
assert(tick(() => true, preview.previewPacksFrame));
assert.equal(reads, 0);
ready = true;
assert.equal(preview.previewStatus(packs[2]), "pending");
assert(tick(() => true, preview.previewPacksFrame));
assert.equal(reads, 1, "preview scan must make bounded progress even when a full pack changed");
assert.equal(preview.previewStatus(packs[2]), "missing");
assert.equal(preview.previewStatus(packs[1]), "pending");
assert(tick(() => false, preview.previewPacksFrame));
assert.equal(reads, 2);
failed = true;
assert(tick(() => false, preview.previewPacksFrame));
assert.equal(preview.previewStatus(packs[0]), "failed");
assert(!tick(() => false, preview.previewPacksFrame));
console.log("PASS independent preview progress and one marker read per frame");

// Cache scans report a change for each language. The runner only displays
// their status in the open settings dialog.
const controls = view.slice(view.indexOf("const packControlsChanged ="), view.indexOf("const musicChanged ="));
const redraw = new Function("screen", "configured", "salutationPackControlsVisible", "downloadsChanged", "voiceStarted",
  `const breathing = false; ${controls} return packControlsChanged;`);
const runner = {value: "runner"}, yoga = {value: "sunsalutation"};
assert.equal(redraw(runner, yoga, () => false, true, false), false, "unrelated language marker during Yoga");
assert.equal(redraw(runner, yoga, () => false, false, true), false, "background voice transfer during Yoga");
assert.equal(redraw(runner, yoga, () => true, true, false), true, "open pack settings");
assert.equal(redraw(runner, yoga, () => true, false, false), false);
assert.equal(redraw({value: "customize"}, yoga, () => false, true, false), true);
console.log("PASS Yoga redraws pack status only when its controls are visible");
