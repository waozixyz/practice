import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/package.json", import.meta.url))("typescript");
const path = "runners/salutation.tsx";
const file = ts.createSourceFile(path, readFileSync(new URL("../"+path, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const names = ["setCharacter", "salutationFrame", "salutationCanPicture", "salutationRunnerBack", "pauseToggle"];
const functions = file.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name.text)).map(n => n.getText(file).replace(/^export /, ""));
const events = [];
const js = ts.transpileModule(functions.join("\n"), { compilerOptions: {target: ts.ScriptTarget.ES2022} }).outputText;
const createGuide = new Function("events", `
let state = {character:0}, shown = {}, lastTime = 100, startedAt = 1, finished = false, paused = false;
const exitOpen = {value:false}, paint = {value:0};
function now() {return 1234;}
function narrate() {events.push("cue");}
function repaint() {paint.value++;}
function setNumberSetting() {}
function sessionMusic(key, active, held) { events.push(held); }
function pauseNarration() {events.push("pause");}
function resumeNarration() {events.push("resume");}
function completedRounds() {return 0;}
function goHome() {throw Error("lost active session");}
${js}
return {setCharacter, salutationFrame, salutationCanPicture, salutationRunnerBack, pauseToggle, exitOpen,
  start() {shown = undefined; startedAt = lastTime = 0;},
  pose() {shown = {};}, lastTime: () => lastTime};`);
const coldEvents = [];
const cold = createGuide(coldEvents);
cold.start();
assert.equal(cold.salutationFrame(50), false);
assert.deepEqual(coldEvents, []);
cold.pose();
assert.equal(cold.salutationFrame(100), false, "first pose already mounted");
assert.deepEqual(coldEvents, ["cue", false, "resume"]);
assert.equal(cold.lastTime(), 100);
assert(cold.salutationCanPicture());
const guide = createGuide(events);
assert(guide.salutationCanPicture());
guide.setCharacter(0);
assert.equal(guide.lastTime(), 100);
guide.setCharacter(1);
assert(!guide.salutationCanPicture());
assert.equal(guide.salutationFrame(5000), false);
assert.deepEqual(events, [true, "pause"]);
guide.pauseToggle();
guide.pauseToggle();
assert(!events.includes("resume"));
guide.salutationRunnerBack();
assert(guide.exitOpen.value);
guide.salutationRunnerBack();
guide.pose();
assert(guide.salutationCanPicture());
assert.equal(guide.salutationFrame(10000), false, "replacement pose already mounted");
assert.equal(guide.lastTime(), 10000);
assert.deepEqual(events.slice(-2), [false, "resume"]);
console.log("PASS character switch holds clock and playback, preserves Back and resumes at the new pose");
