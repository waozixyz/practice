// Drive the production home frame with a controlled clock and write receipt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url))("typescript");
const source = readFileSync(new URL("../home.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("home.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const code = file.statements.filter(node =>
  ts.isFunctionDeclaration(node) && ["homeFrame", "warmSalutation"].includes(node.name?.text) ||
  ts.isVariableStatement(node) && node.declarationList.declarations.some(d =>
    ["warmCharacter", "warmAfter", "warmYoga"].includes(d.name.getText(file)))
).map(node => node.getText(file)).join("\n");
const reads = [], models = [];
let ready = false, failed = false, done = false;
const receipt = { done: () => done, failed: () => failed };
const prepared = [];
const create = new Function("prepareSalutationOpening", "figureFileReady", "figureRead", "homeWrite", `
  let homeOpening = false, homeSaveFailed = false;
  ${ts.transpileModule(code, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText}
  return {frame: homeFrame, failed: () => homeSaveFailed};
`);
const {frame} = create(c => prepared.push(c), c => reads.push(c), c => { models.push(c); return ready; }, receipt);
assert.equal(frame(0, -1), false);
assert.equal(frame(10, 0), false);
assert.equal(frame(259, 0), false);
assert.deepEqual(reads, [0]);
assert.deepEqual(models, []);
assert.equal(frame(260, 0), false); // Still polling the pending write.
assert.deepEqual(models, [0]);
done = true;
assert.deepEqual(frame(276, 0), {nextFrame: 308});
ready = true;
assert.equal(frame(308, 0), false);
assert.deepEqual(frame(324, 0), {nextFrame: 1324});
assert.deepEqual(models, [0, 0, 0]);
assert.deepEqual(frame(400, 1), {nextFrame: 650});
frame(450, -1); // Leave before the model deadline.
frame(700, -1);
assert.deepEqual(reads, [0, 1]);
assert.deepEqual(models, [0, 0, 0]);
done = false;
failed = true;
assert.deepEqual(prepared, []);
assert.deepEqual(frame(800, 1, true), {nextFrame: 1050});
assert.equal(frame(1050, 1, true), false);
frame(1100, 1, true);
assert.deepEqual(prepared, [1], "prepare Yoga once even when the previous card used the same guide");
frame(1200, 0, true);
frame(1300, 0, false);
frame(1600, 0, false);
assert.deepEqual(prepared, [1], "leaving Yoga cancels pending preparation");
const error = create(() => {}, () => {}, () => true, receipt);
assert.equal(error.frame(800, 1), true);
assert.equal(error.failed(), true);
console.log("PASS selected file read, pending save, delayed model, character switch, departure and save failure");
