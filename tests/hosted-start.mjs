// Exercise the actual account poll on each side of an offscreen runner launch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
function functions(path, names) {
  const file = ts.createSourceFile(path, readFileSync(new URL("../" + path, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
  return file.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name.text))
    .map(n => n.getText(file).replace(/^export /, "")).join("\n");
}
const source = functions("state.ts", ["connectPracticeHost", "startPractice", "accepted", "finishStoring", "storingSession"]) + "\n" +
  functions("embedded.tsx", ["openHosted", "startHostedExercise"]);
const js = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText;
const api = new Function(`
let selected = "", host, storing;
const snapshot = { value: {} };
const screen = { value: "home" }, activeAccount = {}, writeStatus = {}, syncStatus = {};
function now() { return 10; }
function stop() { screen.value = "home"; }
function connectPracticeSettings() {}
function setSnapshot(value) { snapshot.value = value; return false; }
function finishDiscard() {}
function launchRunner(key) {
  if (screen.value !== "home" || key !== "whm") return false;
  screen.value = "runner";
  return true;
}
${js}
return { mount(session) { connectPracticeHost(session); startPractice()(); }, screen,
  accepted, storingSession, start: startHostedExercise };`)();
let account = "a", change = false;
let status = "ok";
const days = [];
const session = {
  frame() { if (change) account = "c"; return false; },
  scope: () => ({ owner: account, node: "local" }),
  unlockContext() { const key = account; return {key, current: () => key === account}; },
  read: () => ({ data: { days } }), writeStatus: () => status, syncStatus: () => "ok"
};
for (const owner of ["a", "b"]) {
  account = owner;
  assert(api.start(session, "whm"));
  api.mount(session);
  assert.equal(api.screen.value, "runner", "first mounted frame discarded the guided exercise");
  assert(!api.start(session, "whm"));
  api.screen.value = "home";
}
// Keep recovery data until storage acknowledges the specific run.
status = "unavailable";
api.accepted(status, "run", true);
api.mount(session);
status = "ok";
days.push({ id: "other" });
api.mount(session);
assert(api.storingSession("run"));
days.push({ id: "run" });
api.mount(session);
api.mount(session);
assert(!api.storingSession("run"));
for (const failure of ["failed", "conflict"]) {
  api.accepted("unavailable", "retry", true);
  status = failure;
  api.mount(session);
  assert(!api.storingSession("retry"), "failed save blocked recovery");
}
change = true;
assert(!api.start(session, "whm"));
assert.equal(api.screen.value, "home");
console.log("PASS first mount, account reselection and binding change during hosted launch");
