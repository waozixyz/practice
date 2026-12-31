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
const runner = new Function("exports", "require", compile("salutation.tsx") + `
return {prepareSalutationOpening, breathBindings, salutationStart, salutationFrame, figureFrame, stepForward, pauseToggle, setCharacter,
  guide: () => guide, state: () => state, paint: () => paint.value};`);
function session(firstFrame = 100) {
  const cues = [], awards = [], models = [];
  let poses = 0, breathReads = 0;
  const tracked = {...rules, salutationGuideBreathAt(guide, state) {
    breathReads++;
    return rules.salutationGuideBreathAt(guide, state);
  }, salutationBreathAt(state) {
    breathReads++;
    return rules.salutationBreathAt(state);
  }};
  const host = { viewport: () => ({width: 392, height: 812}), yogaMat() {}, t: (locale, key) => `${locale}:${key}`, inPicture: {value: false},
    signal: value => ({value}), numberSetting: (_, value) => value, now: () => 42,
    native: () => () => ({pose: ++poses}), viewFrame: record => record,
    figureModel(character, wardrobe, frame) { models.push([character, wardrobe, frame]); },
    figureFileReady() {}, figureRead: () => true, sessionMusic() {},
    pauseNarration() {}, resumeNarration() {}, stopNarration() {},
    say: (_, key) => cues.push(key), finishSession: (...args) => awards.push(args)
  };
  const app = runner({}, path => path === "./salutation_rules" ? tracked : host);
  app.salutationStart();
  const pose = () => app.figureFrame(360, 450);
  pose();
  app.salutationFrame(firstFrame);
  return {...app, pose, models, breathReads: () => breathReads, poses: () => poses, cues, awards};
}
const fast = session();
fast.stepForward();
fast.salutationFrame(200);
fast.pose();
const start = fast.poses();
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
let edge = 0, updates = 0;
for (let tick = 1; tick <= 480; tick++) {
  introSession.salutationFrame(100 + tick * 1000 / 60 + .01);
  const expected = rules.salutationGuideBreathAt(introSession.guide(), introSession.state());
  const next = Math.round(width * expected.progress / 1000);
  const changed = bar.frame();
  if (changed) updates++;
  assert.equal(!!changed, next !== edge || tick === 480);
  assert.equal(bar.value(), expected.progress / 10);
  edge = next;
}
assert.equal(updates, width); // 179 filled positions, then the next breath resets to zero.
assert.equal(bar.label(), '0:sun_salutation_breathe_out');
console.log('PASS all visible breath edges and direction reset in', updates, 'updates');
