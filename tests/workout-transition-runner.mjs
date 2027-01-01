// Exercise the production runner's clock, seek and native-player boundary.
// The C regression separately verifies the actual rendered motion.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS };
const rules = {};
new Function("exports", "require", ts.transpileModule(
  readFileSync(new URL("../runners/workout_rules.ts", import.meta.url), "utf8"),
  { compilerOptions: options }
).outputText)(rules, (name) => {
  if (name === "ziran/text/ascii") return { integer: Number, trim: (s) => s.trim() };
  assert.equal(name, "ziran/text/utf8");
  return { byteLength: (s) => Buffer.byteLength(s) };
});
const recovery = {};
new Function("exports", "require", ts.transpileModule(
  readFileSync(new URL("../runners/workout_recovery.ts", import.meta.url), "utf8"),
  { compilerOptions: options }
).outputText)(recovery, (name) => {
  if (name === "ziran") return { parseJson: text => ({ok: true, value: JSON.parse(text)}) };
  if (name === "ziran/json/json") return { isObject: value => value && typeof value === "object" };
  if (name === "../drafts") return {};
  assert.equal(name, "./workout_rules");
  return rules;
});

function restore(mode, definition, timeline, elapsed) {
  const coverage = rules.startCoverage(timeline);
  rules.credit(timeline, coverage, 0, elapsed);
  const value = { id: "practice-test", mode, definition, title: "Workout", character: 0,
    openedAt: 1, elapsed, spoken: "", coverage, finishing: false };
  return recovery.readWorkoutCheckpoint(JSON.stringify({version: 1, value}));
}

// A draft saved near the end of the previous four-minute preset must still resume.
const legacy = rules.presetTimeline(true, true);
const draft = restore(1, "", legacy, 213000);
assert.equal(draft.timeline.duration, 240000);
assert.equal(draft.data.coverage.played, 213000);
assert.equal(rules.positionAt(draft.timeline, draft.data.elapsed).phase, "rest");
assert.equal(restore(1, recovery.shortDefinition, legacy, 213000), undefined);

const oldLong = rules.presetTimeline(false, true);
const longDraft = restore(0, "", oldLong, 475000);
assert.equal(longDraft.timeline.duration, 480000);
assert.equal(longDraft.data.coverage.played, 475000);
assert.equal(longDraft.timeline.steps[11].work, 30000);
assert.equal(restore(0, recovery.longDefinition, oldLong, 475000), undefined);

const text = readFileSync(new URL("../runners/workout.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("workout.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const progressCode = file.statements.find(n => ts.isFunctionDeclaration(n) &&
  n.name?.text === "workoutProgress").getText(file);
let viewportWidth;
const progressFor = new Function("viewport", `
  ${ts.transpileModule(progressCode, { compilerOptions: options }).outputText}
  return workoutProgress;
`)(() => ({ width: viewportWidth }));
const workout = { elapsed: 0, timeline: rules.presetTimeline(false) };
const duration = workout.timeline.duration;
for (const width of [180, 328]) {
  workout.elapsed = 0;
  workout.departureMs = undefined;
  viewportWidth = width;
  const bar = progressFor(workout);
  assert.equal(bar.value(), 0);
  assert.equal(bar.id, "workout-progress");
  let edge = -1;
  for (; workout.elapsed < duration; workout.elapsed += 16) {
    if (bar.frame()) ++edge;
    assert.equal(edge, Math.round(width * workout.elapsed / duration));
  }
  assert.equal(edge, width);
  workout.elapsed = duration / 2;
  assert.equal(bar.value(), 50);
  assert.deepEqual(bar.frame(), { bindings: true });
  assert.equal(bar.frame(), false);
  workout.elapsed = duration - 1;
  workout.departureMs = 0;
  assert.equal(bar.value(), 100);
  assert.deepEqual(bar.frame(), { bindings: true });
}
const names = ["workoutFrame", "figureFrame", "seek", "setPause", "countDown", "switchSides",
  "releaseWorkout", "endWorkoutPreview", "summary", "finishWorkout", "leave"];
const code = file.statements.filter((n) => ts.isFunctionDeclaration(n) &&
  names.includes(n.name?.text)).map((n) => n.getText(file)).join("\n");
assert.equal(file.statements.filter((n) => ts.isFunctionDeclaration(n) &&
  names.includes(n.name?.text)).length, names.length);

// Check the on-screen and spoken cue against the native roll's midpoint.
const cues = file.statements.filter(n => ts.isFunctionDeclaration(n) &&
  ["workoutInstruction", "sayPosition", "switchSides"].includes(n.name?.text))
  .map(n => n.getText(file)).join("\n");
for (const timeline of [rules.presetTimeline(false), oldLong]) {
  const said = [];
  const guide = new Function("say", "exerciseNames", `
    let spoken = "", spokenRun, spokenIndex = -1, spokenPhase = "", spokenRemaining = -1, spokenHalf = false;
    ${ts.transpileModule(cues, { compilerOptions: options }).outputText}
    return { workoutInstruction, sayPosition };
  `)((_, key) => said.push(key), {11: "side_plank"});
  const current = {mode: 0, timeline};
  const halfway = timeline.duration - timeline.steps[11].work / 2;
  for (const offset of [-1, 0, 1]) {
    const position = rules.positionAt(timeline, halfway + offset);
    guide.sayPosition(current, position);
    assert.equal(guide.workoutInstruction(current, position),
      offset < 0 ? "workout_tip_side_plank" : "workout_switch_sides");
  }
  assert.deepEqual(said, ["workout_say_go", "workout_say_switch"]);
}

function player(timeline, elapsed) {
  const state = { releases: 0, moments: [], finished: false, transitioning: false,
    transitionQueries: 0, result: 0, checkpoints: 0, bells: 0, spoken: [] };
  state.current = {
    timeline, elapsed, identity: "test", id: "practice-run", checkpointText: "last-step", character: 1, mode: 2,
    coverage: rules.startCoverage(timeline), figurePlayer: {}, figureSeekPending: false,
    figureAt: (moment, p, clock, paused) => {
      assert.equal(p, state.current.figurePlayer);
      assert(moment.elapsed >= 0 && moment.elapsed <= moment.length);
      state.moments.push({ moment: { ...moment }, clock, paused });
      return { boxes: [], boxOpacity: 0 };
    },
    departureDuration: 0
  };
  rules.credit(timeline, state.current.coverage, 0, elapsed);
  const context = {
    releaseFigurePlayer: p => { assert.equal(p, state.current.figurePlayer); state.releases++; },
    releaseFigureFrame: w => assert.equal(w, "workout"),
    prepareWorkoutResults: (_, title, seconds) => { state.prepared = seconds; },
    ...rules, state, preparing: false, identity: () => "test", sessionMusic: () => {}, goHome: () => {},
    playBell: () => state.bells++,
    sayPosition: (_, p) => state.spoken.push(p.phase),
    checkpoint: () => state.checkpoints++, waitingForHistory: "",
    clearCheckpoint: (scope, text) => { state.cleared = [scope, text]; },
    finishSession: (activity, start, rounds, details, savable, id, discard) => {
      state.discard = discard;
      assert.equal(id, state.current.id);
      assert.equal(savable, true);
      assert.deepEqual(rounds, [Math.floor(state.current.coverage.played / 1000)]);
      state.result++;
    },
    resetWorkout: () => {},
    saveSession: (activity, start, rounds, details, id) => {
      assert.equal(id, state.current.id);
      state.result++;
    },
    figureFinishDuration: () => 3200, figurePlayerFinished: (p) => {
      assert.equal(p, state.current.figurePlayer); return state.finished;
    },
    figurePlayerTransitioning: (p) => {
      assert.equal(p, state.current.figurePlayer);
      state.transitionQueries++;
      return state.transitioning;
    },
    frameCamera: () => ({}), pauseNarration: () => {}, resumeNarration: () => {},
    stopNarration: () => {}
  };
  const js = ts.transpileModule(code, { compilerOptions: options }).outputText;
  state.api = new Function(...Object.keys(context), "exports", `
    const moment = {};
    let run=state.current, words=0, countdown=0, previousTime=-1, figureClock=0, spoken="";
    let spokenRun=run;
    const repaint={value:0}, paused={value:false}, exit={value:false}, inPicture={value:false};
    ${js}
    return {workoutFrame, figureFrame, seek, setPause, releaseWorkout, endWorkoutPreview, leave,
      preview: () => preparing = true,
      words:()=>words, countdown:()=>countdown, picture:(value)=>inPicture.value=value};
  `)(...Object.values(context), {});
  return state;
}

// A single borrowed frame per run, including resize and theme changes. A
// retiring canvas can still ask for its last pose after playback is freed.
for (const preview of [false, true]) {
  const s = player(rules.presetTimeline(true), 0);
  if (preview) s.api.preview();
  const frame = s.api.figureFrame(s.current, 390, 300, false);
  assert.equal(s.api.figureFrame(s.current, 390, 300, false), frame);
  assert.equal(frame.revision, 1);
  for (let i = 1; i <= 600; i++) {
    assert.equal(s.api.figureFrame(s.current, 390, 300 + i, i % 2 === 0), frame);
    assert.equal(frame.revision, i + 1);
    assert.equal(frame.boxes.length, 0);
  }
  s.api.endWorkoutPreview();
  assert.equal(s.releases, Number(preview));
  s.api.releaseWorkout();
  s.api.releaseWorkout();
  assert.equal(s.releases, 1);
  assert.equal(s.current.figureAt, undefined);
  assert.equal(s.api.figureFrame(s.current, 250, 100, true), frame);
  assert.equal(s.moments.length, 601);
}

for (const short of [false, true]) {
  const timeline = rules.presetTimeline(short);
  assert.equal(timeline.duration, short ? 180000 : 420000);
  assert.equal(timeline.steps.length, short ? 6 : 12);
  for (const [i, step] of timeline.steps.entries()) {
    assert.equal(step.exercise, (short ? 12 : 0) + i);
    assert.equal(step.ready, short ? 5000 : 10000);
    assert.equal(step.work, 25000);
    assert.equal(rules.positionAt(timeline, step.start).phase, i ? "rest" : "prepare");
    assert.equal(rules.positionAt(timeline, step.start + step.ready).phase, "work");
  }
  const resumed = restore(short ? 1 : 0, short ? recovery.shortDefinition : recovery.longDefinition,
    timeline, timeline.duration - 100);
  assert.deepEqual(resumed.timeline, timeline);
  assert.equal(resumed.data.coverage.played, timeline.duration - 100);
  const s = player(timeline, timeline.duration - 100);
  s.current.mode = short ? 1 : 0;
  const beforeCredit = s.current.coverage.played;
  s.api.workoutFrame(1000);
  const prepared = s.current.prepared;
  assert.equal(prepared.duration_seconds, timeline.duration / 1000 - 1);
  assert.equal(s.result, 0);
  s.api.workoutFrame(1100);
  assert.equal(s.current.prepared, prepared);
  assert.equal(s.prepared, timeline.duration / 1000);
  assert.equal(prepared.duration_seconds, s.prepared);
  assert.equal(s.current.departureMs, 0);
  assert.equal(s.current.elapsed, timeline.duration - 1);
  const credited = s.current.coverage.played;
  assert.equal(credited - beforeCredit, 100);
  s.api.figureFrame(s.current, 390, 300, false);
  assert.equal(s.moments.at(-1).moment.phase, 3);
  assert.equal(s.moments.at(-1).moment.previous, timeline.steps.at(-1).exercise);
  assert.equal(s.moments.at(-1).clock, 100);

  s.api.workoutFrame(5100);
  assert.equal(s.current.departureMs, 3200);
  assert.equal(s.result, 0, "Result must wait for actual visual departure");
  s.api.picture(true);
  s.api.figureFrame(s.current, 150, 108, true);
  assert.equal(s.moments.at(-1).moment.elapsed, 3200);
  assert.equal(s.moments.at(-1).moment.length, 3200);
  assert.equal(s.moments.at(-1).clock, 4100);
  assert.equal(s.current.coverage.played, credited);

  s.api.setPause(true);
  s.api.workoutFrame(20000);
  s.api.figureFrame(s.current, 151, 109, true);
  assert.equal(s.moments.at(-1).paused, true);
  assert.equal(s.moments.at(-1).clock, 4100);
  assert.equal(s.current.departureMs, 3200);
  assert.equal(s.result, 0);
  s.api.setPause(false);
  s.api.workoutFrame(21000);
  assert.equal(s.result, 0);
  s.finished = true;
  const writes = s.checkpoints;
  s.api.workoutFrame(21017);
  s.api.workoutFrame(21018);
  assert.equal(s.checkpoints, writes, "completion queued a final draft");
  assert.equal(s.cleared, undefined, "save must retain the checkpoint until confirmed");
  s.discard();
  assert.deepEqual(s.cleared, ["test", "last-step"]);
  assert.equal(s.result, 1);
  assert.equal(s.current.coverage.played, credited);
  assert.equal(s.transitionQueries, 0, "Normal playback has no transition query");
}

// Save and Exit shares the same single-write path after seeking out of departure.
{
  const plan = rules.presetTimeline(true);
  const run = player(plan, plan.duration - 100);
  run.api.workoutFrame(0);
  run.api.workoutFrame(100);
  run.api.seek(run.current, -1);
  assert.equal(run.current.departureMs, undefined);
  assert.equal(run.result, 0);
  const writes = run.checkpoints;
  run.api.leave(run.current, true);
  assert.equal(run.result, 1);
  assert.equal(run.checkpoints, writes);
}

// The countdown changes in place. Only picture mode asks for a tree each second.
for (const picture of [false, true]) {
  const timeline = rules.presetTimeline(false);
  const s = player(timeline, 0);
  s.current.mode = 0;
  s.api.picture(picture);
  s.api.workoutFrame(0);
  let trees = 0, seconds = 0, shown = s.api.countdown();
  for (let time = 50; time < timeline.duration; time += 50) {
    const tree = s.api.workoutFrame(time);
    const position = rules.positionAt(timeline, time);
    assert.equal(s.api.countdown(), Math.ceil((position.duration - position.elapsed) / 1000));
    if (s.api.countdown() !== shown) {
      shown = s.api.countdown();
      ++seconds;
      if (picture) assert.equal(tree, true);
    }
    trees += tree;
  }
  assert.equal(seconds, 419);
  // 23 phase changes plus the beginning and end of the side plank cue.
  assert.equal(s.api.words(), 25);
  assert.equal(trees, picture ? seconds : 0);
}

// A forward tick should only read its current step. Seeks and switching
// timelines must still find every boundary, including after completion.
{
  const plan = rules.presetTimeline(false);
  let visits = 0;
  const measured = { ...plan, steps: new Proxy(plan.steps, {
    get(steps, key) { if (key !== "length") visits++; return steps[key]; }
  }) };
  for (const time of [plan.duration - 1000, plan.duration, 0, 90000, 81000, plan.duration - 1000]) {
    const expected = rules.positionAt(plan, time);
    rules.positionAt(measured, plan.duration - 500);
    assert.deepEqual(rules.positionAt(measured, time), expected);
  }
  visits = 0;
  for (let i = 1; i <= 600; i++) rules.positionAt(measured, plan.duration - 1000 + i);
  assert.equal(visits, 600);
  rules.forgetPosition(measured);
  assert.equal(rules.positionAt(measured, 0).index, 0);
}

// Forward in the opening countdown goes to work, even for one exercise.
for (const timeline of [rules.presetTimeline(false), rules.presetTimeline(true), {
  steps: [{ exercise: 7, variant: 0, start: 0, ready: 8000, work: 5000 }],
  duration: 13000, active: 5000
}]) {
  const intro = player(timeline, 1000);
  intro.api.seek(intro.current, -1);
  assert.equal(intro.checkpoints, 0);
  intro.api.setPause(true);
  intro.api.seek(intro.current, 1);
  intro.api.workoutFrame(2000);
  assert.equal(intro.current.elapsed, timeline.steps[0].ready);
  assert.equal(intro.current.coverage.played, 1000);
  assert.equal(intro.bells, 0);
  intro.api.setPause(false);
  intro.api.workoutFrame(3000);
  intro.transitioning = true;
  intro.api.workoutFrame(3100);
  assert.equal(intro.current.elapsed, timeline.steps[0].ready);
  assert.equal(intro.bells, 0);
  intro.transitioning = false;
  intro.api.workoutFrame(3120);
  assert.equal(intro.current.elapsed, timeline.steps[0].ready + 20);
  assert.equal(intro.current.coverage.played, 1020);
  assert.equal(intro.bells, 1);
  assert.equal(intro.spoken.at(-1), "work");
}

const timeline = rules.presetTimeline(false);
const s = player(timeline, timeline.steps[4].start + timeline.steps[4].ready + 1250);
s.api.workoutFrame(1000);
const credited = s.current.coverage.played;
for (const move of [1, -1]) {
  const before = rules.positionAt(timeline, s.current.elapsed);
  s.current.departureMs = 100;
  const checkpoints = s.checkpoints;
  s.api.seek(s.current, move);
  assert.equal(s.checkpoints, checkpoints + 1);
  assert.equal(s.current.departureMs, undefined);
  assert.equal(s.current.elapsed, timeline.steps[before.index + move].start);
  s.api.workoutFrame(10000);
  s.api.figureFrame(s.current, 390 + move, 300, false);
  assert.equal(s.moments.at(-1).clock, 0);
  assert.equal(s.current.coverage.played, credited, "Seeking grants no coverage");
}

const shortTimeline = { steps: [
  { exercise: 11, variant: 1, start: 0, ready: 0, work: 5000 },
  { exercise: 17, variant: 0, start: 5000, ready: 0, work: 5000 }
], duration: 10000, active: 10000 };
const short = player(shortTimeline, 1250);
short.api.workoutFrame(1000);
short.api.figureFrame(short.current, 390, 300, false);
short.spoken = [];
short.api.seek(short.current, 1);
short.api.workoutFrame(2000);
short.api.figureFrame(short.current, 390, 300, false);
short.transitioning = true;
const played = short.current.coverage.played;
for (let time = 2017; time <= 7000; time += 17) short.api.workoutFrame(time);
assert.equal(short.current.elapsed, 5000, "Work waits at the new exercise's start");
assert.equal(short.current.coverage.played, played, "Transition grants no work credit");
assert.equal(short.bells, 0, "Go waits for the figure");
assert(!short.spoken.includes("work"), "Work narration waits for the figure");
short.api.figureFrame(short.current, 390, 300, false);
const activeClock = short.moments.at(-1).clock;
assert(activeClock > 4900, "The figure clock keeps moving while work waits");

// Do not render during pause: this exercises a cached picture's stale native
// clock, which must not turn the pause into a large first motion on resume.
short.api.setPause(true);
short.api.workoutFrame(50000);
short.api.setPause(false);
short.api.workoutFrame(51000);
short.api.figureFrame(short.current, 390, 300, false);
assert.equal(short.moments.at(-1).clock, activeClock);
short.transitioning = false;
short.api.workoutFrame(51017);
assert.equal(short.current.figureSeekPending, false);
assert.equal(short.current.elapsed, 5017);
assert.equal(short.current.coverage.played - played, 17);
assert.equal(short.bells, 1);
assert(short.spoken.includes("work"));
short.api.figureFrame(short.current, 390, 300, false);
assert.equal(short.moments.at(-1).clock, activeClock + 17);
assert.equal(short.moments.at(-1).moment.elapsed, 17);
console.log("PASS production workout runner: supported entry before work, pause clock, finish gate, shared PP player, skips and coverage");
