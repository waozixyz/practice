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
const text = readFileSync(new URL("../runners/workout.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("workout.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ["workoutFrame", "figureFrame", "seek", "setPause"];
const code = file.statements.filter((n) => ts.isFunctionDeclaration(n) &&
  names.includes(n.name?.text)).map((n) => n.getText(file)).join("\n");
assert.equal(file.statements.filter((n) => ts.isFunctionDeclaration(n) &&
  names.includes(n.name?.text)).length, names.length);

function player(timeline, elapsed) {
  const state = { moments: [], finished: false, transitioning: false,
    transitionQueries: 0, result: 0, checkpoints: 0, bells: 0, spoken: [] };
  state.current = {
    timeline, elapsed, identity: "test", character: 1, mode: 2,
    coverage: rules.startCoverage(timeline), figurePlayer: {}, figureSeekPending: false,
    departureDuration: 0
  };
  rules.credit(timeline, state.current.coverage, 0, elapsed);
  const context = {
    ...rules, state, identity: () => "test", sessionMusic: () => {}, goHome: () => {},
    workoutInstruction: () => "", playBell: () => state.bells++,
    sayPosition: (_, p) => state.spoken.push(p.phase),
    checkpoint: () => state.checkpoints++, finishWorkout: () => state.result++,
    figureFinishDuration: () => 3200, figurePlayerFinished: (p) => {
      assert.equal(p, state.current.figurePlayer); return state.finished;
    },
    figurePlayerTransitioning: (p) => {
      assert.equal(p, state.current.figurePlayer);
      state.transitionQueries++;
      return state.transitioning;
    },
    figureAt: (moment, p, clock, paused) => {
      assert.equal(p, state.current.figurePlayer);
      assert(moment.elapsed >= 0 && moment.elapsed <= moment.length);
      state.moments.push({ moment, clock, paused });
      return { boxes: [], boxOpacity: 0 };
    },
    viewFrame: () => ({}), pauseNarration: () => {}, resumeNarration: () => {},
    stopNarration: () => {}
  };
  const js = ts.transpileModule(code, { compilerOptions: options }).outputText;
  state.api = new Function(...Object.keys(context), "exports", `
    let run=state.current, previousTime=-1, figureClock=0, spoken="";
    let shown, shownRun, shownPaint=-1, shownWidth=0, shownHeight=0, shownDark=false;
    const repaint={value:0}, paused={value:false}, exit={value:false}, inPicture={value:false};
    ${js}
    return {workoutFrame, figureFrame, seek, setPause,
      picture:(value)=>inPicture.value=value};
  `)(...Object.values(context), {});
  return state;
}

for (const short of [false, true]) {
  const timeline = rules.presetTimeline(short);
  const s = player(timeline, timeline.duration - 100);
  const beforeCredit = s.current.coverage.played;
  s.api.workoutFrame(1000);
  s.api.workoutFrame(1100);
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
  s.api.workoutFrame(21017);
  assert.equal(s.result, 1);
  assert.equal(s.current.coverage.played, credited);
  assert.equal(s.transitionQueries, 0, "Normal playback has no transition query");
}

const timeline = rules.presetTimeline(false);
const s = player(timeline, timeline.steps[4].start + timeline.steps[4].ready + 1250);
s.api.workoutFrame(1000);
const credited = s.current.coverage.played;
for (const move of [1, -1]) {
  const before = rules.positionAt(timeline, s.current.elapsed);
  s.current.departureMs = 100;
  const checkpoints = s.checkpoints;
  s.api.seek(s.current, before, move);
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
short.api.seek(short.current, rules.positionAt(shortTimeline, 1250), 1);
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
