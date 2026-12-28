// Compare the complete narrated session at a fixed cadence. Count operations
// at the runner boundary, without inferring device latency from Node timings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
const ts = createRequire(new URL('../../../ziran/ziran/package.json', import.meta.url))('typescript');
const baseline = '65d7cba76f7a204b5428073583d5ac566f0dfbe1';
const candidate = execFileSync('git', ['rev-parse', process.argv[2] ?? 'HEAD'], {encoding:'utf8'}).trim();
function compile(ref, fileName) {
  const source = execFileSync('git', ['show', `${ref}:runners/${fileName}`], {encoding:'utf8'});
  return ts.transpileModule(source, {fileName, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
  }}).outputText;
}
function run(ref, hz, start, end, rounds) {
  const rules = {}, cues = [], awards = [];
  new Function('exports', compile(ref, 'salutation_rules.ts'))(rules);
  let strings = 0, progress = 0, frame = 0;
  const settings = {sun_start:start, sun_end:end, sun_rounds:rounds};
  const host = {signal:value => ({value}), numberSetting:(key, value) => settings[key] ?? value,
    inPicture:{value:false}, native:() => () => ({}), viewFrame:record => record,
    now:() => 42, figureFileReady() {}, sessionMusic() {}, pauseNarration() {}, resumeNarration() {},
    say:(...args) => cues.push([frame, ...args]), finishSession:(...args) => awards.push([frame, ...args])};
  const tracked = {...rules, salutationBreathAt(state) {progress++; return rules.salutationBreathAt(state);}};
  const runner = new Function('exports','require','String',compile(ref, 'salutation.tsx') + `
    return {salutationStart, salutationFrame, figureFrame, salutationProgress};`)(
      {}, path => path === './salutation_rules' ? tracked : host, value => {strings++; return String(value);});
  runner.salutationStart();
  runner.figureFrame(360,450);
  const {state} = runner.salutationProgress();
  const seconds = rules.salutationDurationSeconds(state) +
    (rules.introBreaths + rules.closingBreaths) * rules.salutationGuideBreathSeconds(state);
  for (; frame <= seconds * hz + 1; frame++) runner.salutationFrame(100 + frame * 1000 / hz);
  assert.equal(awards.length, 1);
  assert.equal(awards[0][0], seconds * hz);
  return {cues, awards, strings, progress};
}
for (const input of [[58,8,6,2], [60,3,3,2], [120,12,3,12]]) {
  const before = run(baseline, ...input), after = run(candidate, ...input);
  assert.deepEqual(after.cues, before.cues);
  assert.deepEqual(after.awards, before.awards);
  assert(after.strings < before.strings && after.progress < before.progress);
  const counts = ({strings, progress}) => ({strings, progress});
  console.log(JSON.stringify({baseline,candidate,input, cues:after.cues.length,finishFrame:after.awards[0][0],
    sha256:createHash('sha256').update(JSON.stringify([after.cues,after.awards])).digest('hex'),
    before:counts(before),after:counts(after)}));
}
