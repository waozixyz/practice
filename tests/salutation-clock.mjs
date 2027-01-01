// Exercise the runner with its real rules and a deterministic display clock.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
function compile(name) {
  const source = readFileSync(new URL("../runners/" + name, import.meta.url), "utf8");
  return ts.transpileModule(source, { fileName: name, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
  }}).outputText;
}
const rules = {};
new Function("exports", compile("salutation_rules.ts"))(rules);
const runner = new Function("exports", "require", "React", compile("salutation.tsx") + `
return {figure, prepareSalutationOpening, breathBindings, salutationStart, salutationFrame, figureFrame, stepForward, pauseToggle, setCharacter,
  guide: () => guide, state: () => state, paint: () => paint.value};`);
function session(firstFrame = 100, background = 0) {
  const cues = [], awards = [], models = [];
  let poses = 0, breathReads = 0, streams = 0;
  const tracked = {...rules, salutationGuideBreathAt(guide, state, target) {
    breathReads++;
    const result = rules.salutationGuideBreathAt(guide, state, target);
    if (target !== undefined) assert.equal(result, target);
    return result;
  }, salutationBreathAt(state, target) {
    breathReads++;
    const result = rules.salutationBreathAt(state, target);
    if (target !== undefined) assert.equal(result, target);
    return result;
  }};
  const rigs = [{}, {}], scenes = [];
  const host = {
    FigureScene(props) {
      const scene = {...props, first: props.frame()};
      scenes.push(scene);
      return scene;
    },
    figureBackground: () => background, viewport: () => ({width: 392, height: 812}), yogaMat() {}, t: (locale, key) => `${locale}:${key}`, inPicture: {value: false},
    signal: value => ({value}), numberSetting: (_, value) => value, now: () => 42,
    native(name) {
      if (name === "practice.salutationFrame") return () => ({pose: ++poses});
      assert.equal(name, "practice.salutationStream");
      return () => {
        const id = ++streams;
        return () => ({pose: ++poses, stream: id});
      };
    },
    viewFrame: record => record,
    figureModel(character, wardrobe, frame) { models.push([character, wardrobe, frame]); return rigs[character]; },
    figureFileReady() {}, figureRead: () => true, sessionMusic() {},
    pauseNarration() {}, resumeNarration() {}, stopNarration() {},
    say: (_, key) => cues.push(key), finishSession: (...args) => awards.push(args)
  };
  const app = runner({}, path => path === "./salutation_rules" ? tracked : host, {createElement: (fn, props) => fn(props)});
  app.salutationStart();
  const pose = () => app.figureFrame(360, 450);
  pose();
  app.salutationFrame(firstFrame);
  return {...app, pose, models, scenes, streams: () => streams, breathReads: () => breathReads, poses: () => poses, cues, awards};
}
const playback = session();
const mountain = playback.pose();
assert.equal(playback.streams(), 0);
for (let i = 1; i <= 2; i++) {
  playback.stepForward();
  assert.equal(playback.pose().stream, i);
  playback.stepForward();
  assert.equal(playback.pose().stream, i);
  playback.salutationStart();
  assert.equal(playback.pose(), mountain);
  assert.equal(playback.streams(), i);
}
const fast = session();
fast.stepForward();
fast.salutationFrame(200);
fast.pose();
const start = fast.poses();
const liveClock = fast.state();
const heldClock = rules.salutationAdvance(liveClock, 1).state;
assert.equal(liveClock.stepTicks, 0, "snapshot advance preserves its input");
for (let frame = 1; frame <= 120; frame++) {
  fast.salutationFrame(200 + frame * 1000 / 120);
  fast.pose();
}
console.log("120 frames, ticks", fast.state().stepTicks, "pose solves", fast.poses() - start);
const late = session();
const rounds = rules.salutationDurationSeconds(late.state());
const breath = rules.salutationGuideBreathSeconds(late.state());
const closing = 100 + (rounds + rules.introBreaths * breath) * 1000;
late.salutationFrame(closing + 250);
console.log("250 ms into closing, ticks", late.guide().ticks);
const seek = session();
seek.pauseToggle();
seek.stepForward();
seek.setCharacter(1);
seek.pauseToggle();
seek.pose();
seek.salutationFrame(500);
console.log("cues after paused seek and replacement", seek.cues);
assert.equal(fast.state(), liveClock, "ordinary ticks keep the live clock");
assert.equal(heldClock.stepTicks, 60);
assert.equal(fast.state().stepTicks, 60);
assert.equal(fast.poses() - start, 60);
assert.equal(late.guide().ticks, 15);
late.salutationFrame(closing + rules.closingBreaths * breath * 1000);
assert.equal(late.awards.length, 1);
const ended = session();
ended.salutationFrame(closing + 20000);
ended.salutationFrame(closing + 21000);
assert.equal(ended.awards.length, 1);
assert.deepEqual(ended.cues, ["sun_salutation_voice_intro_1"]);
assert.deepEqual(seek.cues, ["sun_salutation_voice_intro_1", "sun_salutation_voice_mountain_start"]);

const rest = session();
rest.salutationFrame(closing + 1500);
const moving = rest.pose();
rest.salutationFrame(closing + 1600);
const still = rest.pose();
assert.notEqual(still, moving);
rest.salutationFrame(closing + 1590);
rest.salutationFrame(closing + 2600);
assert.equal(rest.guide().ticks, 156, "a stale frame must not rewind the clock");
assert.equal(rest.pose(), still, "resting Mountain remains still as breath advances");
rest.setCharacter(1);
assert.notEqual(rest.pose(), still);
console.log("PASS closing transition, stationary rest, stale frame and guide switch");

const zero = session(0);
zero.salutationFrame(250);
assert.equal(zero.guide().ticks, 15, "first frame at zero must count toward the intro");
assert.equal(fast.breathReads(), 0, "steady Mountain narration needs no breath progress reads");
const voice = session();
for (const at of [8000, 16000, 24000, 32000, 40000, 48000, 56000, 63999, 64000, 64001, 72000]) {
  voice.salutationFrame(100 + at);
}
assert.deepEqual(voice.cues, ["intro_1", "intro_2", "intro_3", "mountain_start", "salute", "fold",
  "lunge_right", "plank", "plank_hold", "knees_chest_chin"].map(key => "sun_salutation_voice_" + key));
const skipped = session();
skipped.salutationFrame(100 + 32000); // First salute.
assert.equal(skipped.salutationFrame(100 + 128000), true, "same step in next round updates the controls");
assert.equal(skipped.state().repetition, 1);
assert.deepEqual(skipped.cues.slice(-2), ["sun_salutation_voice_salute", "sun_salutation_voice_salute"]);
skipped.salutationFrame(100 + 140000);
assert.equal(skipped.cues.at(-1), "sun_salutation_voice_lunge_left");
console.log("PASS zero timestamp, steady narration, plank hold and skipped round");

const prepared = session();
prepared.salutationStart();
prepared.prepareSalutationOpening(1);
prepared.prepareSalutationOpening(0);
const preparedCount = prepared.poses();
prepared.prepareSalutationOpening(0);
assert.deepEqual(prepared.models.map(([id, wardrobe]) => [id, wardrobe]),
  [[1, "salutation"], [0, "salutation"]], "only prepare changed guides");
assert.equal(prepared.models[1][2]().pose, preparedCount);
prepared.salutationFrame(200);
assert.equal(prepared.cues.length, 1, "preparation must not start narration");
prepared.pose();
assert.equal(prepared.poses(), preparedCount, "mount uses the prepared pose");
prepared.salutationFrame(300);
assert.equal(prepared.cues.length, 2);

const repeat = session();
const opening = repeat.pose();
repeat.stepForward();
assert.notEqual(repeat.pose(), opening);
const solves = repeat.poses();
const priorCues = repeat.cues.length;
for (let i = 0; i < 30; i++) {
  repeat.salutationStart();
  repeat.salutationFrame(100);
  assert.equal(repeat.cues.length, priorCues + i, "cached pose must not start narration before mount");
  assert.equal(repeat.pose(), opening);
  repeat.salutationFrame(200);
  assert.equal(repeat.cues.length, priorCues + i + 1);
}
assert.equal(repeat.poses(), solves, "unchanged starts reuse Mountain");
assert.notEqual(repeat.figureFrame(450, 360), opening);
assert.equal(repeat.poses(), solves + 1);
repeat.setCharacter(1);
repeat.figureFrame(450, 360);
assert.equal(repeat.poses(), solves + 2);
console.log("PASS 30 repeat starts without new pose solves, fresh framing on resize and guide change");

const sampled = session();
let language = 0;
const region = sampled.breathBindings(() => language);
let samples = 1;
for (const elapsed of [0, 16, 17, 7999, 8000, 16000, 24000, 32000, 63999, 64000, 72000, closing]) {
  const revision = sampled.paint();
  sampled.salutationFrame(100 + elapsed);
  const advanced = revision !== sampled.paint();
  const priorEdge = Math.round(region.value() * 180 / 100);
  const priorLabel = region.label();
  const update = region.frame();
  const visible = priorEdge !== Math.round(region.value() * 180 / 100) || priorLabel !== region.label();
  assert.deepEqual(update, visible ? { bindings: true } : false);
  if (advanced) samples++;
  const expected = sampled.guide().phase === rules.phaseRounds
    ? rules.salutationBreathAt(sampled.state())
    : rules.salutationGuideBreathAt(sampled.guide(), sampled.state());
  for (language = 0; language < 2; language++) {
    const direction = expected.direction === rules.breathIn ? "in" : "out";
    assert.equal(region.label(), `${language}:sun_salutation_breathe_${direction}`);
    for (let read = 0; read < 8; read++) assert.equal(region.value(), expected.progress / 10);
  }
  assert.equal(region.frame(), false);
  assert.equal(sampled.breathReads(), samples);
}
console.log("PASS one breath sample per revision across intro, rounds, plank and closing");

// The native flex row assigns integer widths. Every changed edge or breath
// direction must be delivered even when the animation clock skips ticks.
const css = readFileSync(new URL("../practice.css", import.meta.url), "utf8");
const width = Number(css.match(/\.salutation-breath\s*\{[^}]*?\bwidth:\s*(\d+)px/)[1]);
const introSession = session();
const bar = introSession.breathBindings(() => 0);
const otherBar = introSession.breathBindings(() => 0);
let edge = 0, updates = 0;
for (let tick = 1; tick <= 480; tick++) {
  introSession.salutationFrame(100 + tick * 1000 / 60 + .01);
  const expected = rules.salutationGuideBreathAt(introSession.guide(), introSession.state());
  const next = Math.round(width * expected.progress / 1000);
  const changed = bar.frame();
  assert.equal(otherBar.value(), 0);
  if (changed) updates++;
  assert.equal(!!changed, next !== edge || tick === 480);
  assert.equal(bar.value(), expected.progress / 10);
  edge = next;
}
assert.equal(updates, width); // 179 filled positions, then the next breath resets to zero.
assert.equal(bar.label(), '0:sun_salutation_breathe_out');
console.log('PASS all visible breath edges and direction reset in', updates, 'updates');

// Compare the summary with actual step durations at every supported tempo,
// including the shorter second round and partial saves after settings edits.
for (let repetitions = 2; repetitions <= 12; repetitions++) {
  for (let startSeconds = 3; startSeconds <= 12; startSeconds++) {
    for (let endSeconds = 3; endSeconds <= 12; endSeconds++) {
      const state = rules.salutationInit({ character: 0, repetitions, startSeconds, endSeconds });
      assert.equal(state.endSeconds, Math.min(startSeconds, endSeconds));
      let elapsed = 0;
      for (let round = 0; round < repetitions; round++) {
        state.repetition = round;
        const tempo = round === 0 ? Math.max(6, startSeconds) : startSeconds +
          Math.trunc((Math.min(startSeconds, endSeconds) - startSeconds) * round / (repetitions - 1));
        assert.equal(rules.salutationBreathSeconds(state), tempo);
        for (state.step = round ? rules.repeatStep : 0; state.step < rules.stepCount; state.step++) {
          elapsed += rules.salutationStepSeconds(state);
        }
        assert.equal(rules.salutationDurationSeconds(state, round + 1), elapsed);
      }
    }
  }
}
console.log('PASS duration and tempo for all 1100 round and breath settings');

const android = session();
android.salutationStart();
android.prepareSalutationOpening(0, true);
android.salutationFrame(250);
assert.equal(android.cues.length, 1, "preparing the canvas leaves narration idle");
const stage = android.figure(360, 450, true);
assert.equal(stage, android.scenes[0], "mount uses the prepared scene");
assert.equal(stage.first, android.pose());
android.salutationFrame(300);
assert.equal(android.cues.length, 2);
android.stepForward();
assert.notEqual(stage.frame(), stage.first, "mounted canvas follows movement");
assert.equal(stage.frame(), android.models.at(-1)[2]());
assert.notEqual(android.figure(360, 450, true), stage, "a mounted canvas is never reused");
android.salutationStart();
android.prepareSalutationOpening(0, true);
assert.equal(android.figure(240, 240, false).width, 240, "mini player uses its own canvas");
console.log('PASS Android prepared canvas, live poses, single mount and picture size');

const room = session(100, 2);
room.salutationStart();
room.prepareSalutationOpening(0, true);
const garden = room.figure(360, 450, true, 2, true);
assert.equal(garden, room.scenes[0]);
assert.deepEqual([garden.width, garden.height, garden.place], [392, 812, 2]);
room.prepareSalutationOpening(0, true);
const warmed = room.scenes.at(-1);
assert.notEqual(room.figure(360, 450, true, 3, true), warmed);
assert.equal(room.figure(240, 240, false, 3).width, 240);

const changed = session();
changed.salutationStart();
changed.prepareSalutationOpening(0, true);
changed.setCharacter(1);
assert.notEqual(changed.figure(360, 450, true), changed.scenes[0]);
changed.salutationStart();
changed.prepareSalutationOpening(0, true);
const portrait = changed.scenes.at(-1);
assert.notEqual(changed.figure(450, 360, true), portrait);
console.log('PASS prepared stage rejected on guide change and rotation');

// Run the two complete rounds at a regular cadence and across long frames.
// Structural updates remain necessary when Back first becomes available,
// when the summary changes, and at the boundaries of the guided phases.
for (const cadence of [[1000 / 60], [17.3, 34.6, 52, 17.3, 86.6, 104, 225, 17.3]]) {
  const run = session();
  const breath = run.breathBindings(() => 0);
  const steps = new Set();
  let elapsed = 0, frame = 0, rebuilds = 0;
  while (run.awards.length === 0 && elapsed < 220000) {
    elapsed += cadence[frame++ % cadence.length];
    const prev = run.state(), phase = run.guide().phase;
    const rebuild = run.salutationFrame(100 + elapsed);
    if (rebuild) rebuilds++;
    run.pose();
    breath.frame();
    if (run.guide().phase === rules.phaseRounds) {
      const current = run.state();
      steps.add(current.repetition * rules.stepCount + current.step);
      if (current.step !== prev.step || phase !== rules.phaseRounds) {
        assert.equal(rebuild, phase !== rules.phaseRounds || current.repetition !== prev.repetition ||
          (prev.step === 0 && prev.repetition === 0));
      }
    }
  }
  assert.equal(steps.size, 23);
  assert.equal(rebuilds, 5);
  assert.equal(run.cues.length, 29);
  assert.ok(Math.abs(elapsed - 216000) <= Math.max(...cadence) + 1);
  run.salutationFrame(1100 + elapsed);
  assert.equal(run.awards.length, 1);
  assert.deepEqual(run.awards[0][2], [2]);
  assert.equal(run.awards[0][3].duration_seconds, 176);
}
console.log('PASS two full rounds with regular and delayed frames, 5 structural updates and one completion');
