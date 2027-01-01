// Exercise the home status binding with independent local and sync receipts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../home.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("home.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const binding = file.statements.find(s => ts.isFunctionDeclaration(s) && s.name.text === "statusText");
const read = new Function("writeStatus", "syncStatus", "savingSlowly", "homeSaveFailed", "t",
  ts.transpile(binding.getText(file)) + "\nreturn statusText(0);");
for (const value of ["failed", "unavailable", "ok"]) {
  function show(status, slow = false, failed = false) {
    return read({value: status}, {value}, {value: slow}, failed, (_, key) => key);
  }
  assert.equal(show("ok"), "");
  assert.equal(show("ok", false, true), "results_write_failed");
  assert.equal(show("failed"), "results_write_failed");
  assert.equal(show("conflict"), "practice_write_conflict");
  assert.equal(show("unavailable"), "");
  assert.equal(show("unavailable", true), "practice_write_pending");
}
console.log("PASS offline retries stay quiet while local failures and pending saves remain visible");
