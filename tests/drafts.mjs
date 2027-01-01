// Exercise the real draft saver over a store whose writes settle by hand.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url));
const ts = require("typescript");
const source = readFileSync(new URL("../drafts.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;

function open(old = "") {
  const state = { ready: true, accept: true, disk: new Map(), queue: [] };
  const storage = (owner) => ({
    read() {
      if (!state.ready) return { ok: false, missing: false, text: "" };
      const queued = state.queue.filter((job) => job.owner === owner).at(-1);
      const text = queued?.text ?? state.disk.get(owner);
      return { ok: true, missing: text === undefined, text: text ?? "" };
    },
    write(_name, text) {
      if (!state.accept) return undefined;
      const job = { owner, text, state: "pending" };
      state.queue.push(job);
      return {
        done: () => job.state === "done",
        failed: () => job.state === "failed",
        conflict: () => false
      };
    }
  });
  state.settle = (ok) => {
    const job = state.queue.shift();
    job.state = ok ? "done" : "failed";
    if (ok) state.disk.set(job.owner, job.text);
  };
  const modules = {
    ziran: { readData: () => old },
    "ziran/storage/documents": { documents: () => ({}) },
    "ziran/storage/accounts": { accountDocuments: (_store, scope) => storage(scope.owner) }
  };
  const exports = {};
  new Function("exports", "require", js)(exports, (name) => modules[name]);
  const drafts = new Map();
  const draft = (owner) => {
    if (!drafts.has(owner)) drafts.set(owner, exports.openDraft(owner, "workout", "old"));
    return drafts.get(owner);
  };
  const save = (previous, elapsed) =>
    draft("a").change(previous, elapsed === undefined ? "" : String(elapsed));
  return { state, save, text: (owner) => draft(owner).text() };
}

{ // Accepted changes are readable before they reach the disk.
  const { state, save, text } = open();
  const one = save("", 1);
  assert.equal(text("a"), one);
  const two = save(one, 2);
  assert.notEqual(two, one);
  state.settle(true);
  state.settle(true);
  assert.equal(state.disk.get("a"), two);
  assert.equal(save(one, 3), one, "Replaced a draft it had not read");
  assert.equal(state.queue.length, 0);
  assert.equal(text("b"), "", "Read another account's draft");
}
{ // A failed write does not stop later ones.
  const { state, save } = open();
  const one = save("", 1);
  state.settle(true);
  const two = save(one, 2);
  state.settle(false);
  const three = save(two, 3);
  assert.notEqual(three, two);
  state.settle(true);
  assert.equal(state.disk.get("a"), three);
}
{ // Neither do two failures that overlap.
  const { state, save } = open();
  const one = save("", 1);
  state.settle(true);
  const two = save(one, 2);
  const three = save(two, 3);
  state.settle(false);
  state.settle(false);
  const four = save(three, 4);
  state.settle(true);
  assert.equal(state.disk.get("a"), four);
}
{ // The first overlapping write succeeds but the newest fails.
  const { state, save } = open();
  const one = save("", 1);
  const two = save(one, 2);
  state.settle(true);
  state.settle(false);
  assert.equal(save(two, undefined), "");
  state.settle(true);
  assert.equal(state.disk.get("a"), "");
}
{ // A store that is opening or refuses a change leaves the draft alone.
  const { state, save, text } = open();
  state.ready = false;
  assert.equal(text("a"), undefined);
  assert.equal(save("", 1), "");
  state.ready = true;
  state.accept = false;
  assert.equal(save("", 1), "");
  state.accept = true;
  assert.notEqual(save("", 1), "");
}
{ // An older version's draft is offered once and stays discarded.
  const { state, save, text } = open("old");
  assert.equal(text("a"), "old");
  assert.equal(save("old", undefined), "");
  state.settle(true);
  assert.equal(text("a"), "");
}
console.log("PASS drafts: order, failures, unavailable store and earlier versions");
