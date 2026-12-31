import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const path = "runners/salutation.tsx";
const file = ts.createSourceFile(path, readFileSync(new URL("../"+path, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const names = ["salutationStart", "stepBack", "stepForward", "afterSeek", "figureFrame", "setCharacter", "salutationPackControlsVisible", "salutationFrame", "salutationCanPicture", "salutationRunnerBack", "pauseToggle"];
const functions = file.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name.text)).map(n => n.getText(file).replace(/^export /, ""));
const events = [];
const js = ts.transpileModule(functions.join("\n"), { compilerOptions: {target: ts.ScriptTarget.ES2022} }).outputText;
const createGuide = new Function("events", `
let state = {character:0}, shown = {}, lastTime = 100, startedAt = 1, finished = false, paused = false;
const exitOpen = {value:false}, paint = {value:0};
const appearanceOpen = {value:false}, configOpen = {value:false}, inPicture = {value:false};
let pendingCharacter = -1, ready = true;
function figureRead() {return ready;}
let movingPose;
function createPoseStream() {return poseAt;}
let opening, shownPaint = -1, shownWidth = 0, shownHeight = 0;
const phaseIntro = 0, phaseRounds = 1, phaseClosing = 2, phaseDone = 3;
let spokenPhase = phaseIntro, guide = {phase: phaseIntro, ticks: 0};
function salutationOtherSide() {return false;}
function salutationBreathSeconds() {return 4;}
function salutationStepSeconds() {return 6;}
function poseAt(...args) {return {character:args[6], width:args[7], height:args[8]};}
function viewFrame(record) {return record;}
function salutationSettings() {return {character:1};}
function figureFileReady(character) {events.push(["read", character]); return false;}
function now() {return 1234;}
function narrate() {spokenPhase = guide.phase; events.push("cue");}
function repaint() {paint.value++;}
function setNumberSetting() {}
function sessionMusic(key, active, held) { events.push(held); }
function pauseNarration() {events.push("pause");}
function resumeNarration() {events.push("resume");}
function salutationBack(state) { events.push("previous"); return state; }
function completedRounds() {return 0;}
function goHome() {throw Error("lost active session");}
${js}
return {salutationStart, stepBack, stepForward, figureFrame, appearanceOpen, guide, repaint, setCharacter, salutationPackControlsVisible, configOpen, inPicture, salutationFrame, salutationCanPicture, salutationRunnerBack, pauseToggle, exitOpen,
  start() {shown = undefined; startedAt = 0; lastTime = -1;},
  ready(value) {ready = value;}, current: () => state.character,
  pose() {shown = {};}, lastTime: () => lastTime};`);
const coldEvents = [];
const cold = createGuide(coldEvents);
cold.salutationStart();
assert.deepEqual(coldEvents.splice(0), [["read", 1]], "read selected file before layout");
assert.equal(cold.salutationFrame(50), false);
assert.deepEqual(coldEvents, []);
cold.pose();
assert.equal(cold.salutationFrame(100), false, "first pose already mounted");
assert.deepEqual(coldEvents, ["cue", false, "resume"]);
assert.equal(cold.lastTime(), 100);
assert(cold.salutationCanPicture());
const guide = createGuide(events);
assert(guide.salutationCanPicture());
assert(!guide.salutationPackControlsVisible());
guide.configOpen.value = true;
assert(guide.salutationPackControlsVisible());
guide.inPicture.value = true;
assert(!guide.salutationPackControlsVisible());
guide.inPicture.value = guide.configOpen.value = false;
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

const poses = createGuide([]);
poses.start();
const first = poses.figureFrame(360, 450);
poses.guide.ticks++;
poses.repaint();
assert.equal(poses.figureFrame(360, 450), first, "still pose during introduction");
assert.equal(poses.figureFrame(365, 450).width, 365);
assert.equal(poses.figureFrame(365, 460).height, 460);
poses.setCharacter(1);
const changed = poses.figureFrame(365, 460);
assert.equal(changed.character, 1);
poses.guide.phase = 1;
const moving = poses.figureFrame(365, 460);
assert.notEqual(moving, changed);
poses.repaint();
assert.notEqual(poses.figureFrame(365, 460), moving);
poses.guide.phase = 2;
poses.guide.ticks = 96;
const finalPose = poses.figureFrame(365, 460);
poses.guide.phase = 3;
poses.repaint();
assert.equal(poses.figureFrame(365, 460), finalPose, "keep the closing pose on completion");
console.log("PASS still introduction, resize, new character, moving poses and final rest");

const seeking = [];
const replacement = createGuide(seeking);
replacement.guide.phase = 1;
replacement.setCharacter(1);
replacement.stepBack();
replacement.stepForward();
assert.deepEqual(seeking, [], "neither seek may change the session during preparation");
replacement.pose();
replacement.stepBack();
assert.deepEqual(seeking, ["previous", "cue"]);

const picker = createGuide([]);
picker.appearanceOpen.value = true;
assert(!picker.salutationCanPicture());
assert.equal(picker.salutationFrame(4000), false);
assert.equal(picker.lastTime(), -1);
picker.salutationRunnerBack();
assert(!picker.appearanceOpen.value && !picker.exitOpen.value);
assert.equal(picker.salutationFrame(6000), false);
assert.equal(picker.lastTime(), 6000);

const delayed = createGuide([]);
delayed.ready(false);
delayed.setCharacter(1);
assert.equal(delayed.salutationFrame(200), false);
assert.equal(delayed.current(), 0, "keep the original guide visible during a read");
assert(!delayed.salutationCanPicture());
delayed.setCharacter(0);
assert(delayed.salutationCanPicture(), "reselecting the visible guide cancels a pending switch");
delayed.setCharacter(1);
delayed.ready(true);
assert(delayed.salutationFrame(400));
assert.equal(delayed.current(), 1);
assert(!delayed.salutationCanPicture());
delayed.pose();
assert(delayed.salutationCanPicture());
console.log("PASS delayed and cancelled guide switches");
