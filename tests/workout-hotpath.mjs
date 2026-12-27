// Exercise the actual private functions with deterministic clock/store boundaries.
// Pass the saved pre-change workout.tsx to compare write traces as well.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../../ziran/ziran/package.json", import.meta.url));
const ts = require("typescript");
const source = new URL("../runners/workout.tsx", import.meta.url);

function functions(text, state) {
  const file = ts.createSourceFile(
    "workout.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const code = file.statements
    .filter(
      (node) =>
        (ts.isFunctionDeclaration(node) &&
          ["identity", "checkpoint"].includes(node.name?.text)) ||
        (ts.isVariableStatement(node) &&
          node.declarationList.declarations.some((d) =>
            /^identity(?:Scope|Owner|Node|Text)$/.test(d.name.getText(file))
          ))
    )
    .map((node) => node.getText(file))
    .join("\n");
  assert(code.includes("function identity") && code.includes("function checkpoint"));
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return new Function(
    "activeAccount",
    "practiceSettingsScope",
    "now",
    "changeWorkoutCheckpoint",
    "JSON",
    'let spoken = "";\n' + js + "\nreturn {identity, checkpoint};"
  )(
    state.account,
    () => state.scope,
    () => state.time,
    (...args) => {
      state.writes.push(structuredClone(args));
      return String(state.writes.length);
    },
    {
      stringify: (...args) => {
        state.serializations++;
        return JSON.stringify(...args);
      }
    }
  );
}

function exercise(text) {
  const state = {
    account: { value: undefined },
    scope: "practice",
    time: 10,
    writes: [],
    serializations: 0
  };
  const api = functions(text, state);
  const current = {
    identity: api.identity(),
    savedAt: -1,
    checkpointText: "",
    id: "practice-test",
    mode: 0,
    definition: "",
    title: "Workout",
    character: 0,
    openedAt: 10,
    elapsed: 0,
    spoken: "",
    coverage: { ready: [0], work: [0], played: 0 },
    finishing: false
  };
  const ids = [];
  for (let i = 0; i < 600; ++i) {
    state.time = 10 + i / 60;
    current.elapsed = Math.floor((i * 1000) / 60);
    current.coverage.played = current.elapsed;
    api.checkpoint(current, i === 47 || i === 283);
  }
  for (const [scope, owner, node] of [
    ["practice", "", ""],
    ["local-one", "", ""],
    ["local-two", "", ""],
    ["account-one", "owner-one", "node-one"],
    ["account-one", "owner-one", "node-two"],
    ["account-one", "owner-two", "node-two"],
    [undefined, "owner-two", "node-two"],
    ["practice", "", ""]
  ]) {
    state.scope = scope;
    state.account.value ??= {};
    state.account.value.owner = owner;
    state.account.value.node = node;
    const expected = JSON.stringify([scope ?? "", owner, node]);
    assert.equal(api.identity(), expected);
    ids.push(api.identity());
    state.time++;
    const count = state.writes.length;
    api.checkpoint(current, true);
    if (expected !== current.identity || scope === undefined)
      assert.equal(state.writes.length, count);
    current.identity = expected;
    api.checkpoint(current, true);
  }
  const start = state.serializations;
  for (let i = 0; i < 10000; ++i) assert.equal(api.identity(), '["practice","",""]');
  return {
    writes: state.writes,
    savedAt: current.savedAt,
    checkpointText: current.checkpointText,
    ids,
    stableSerializations: state.serializations - start
  };
}

const result = exercise(readFileSync(source, "utf8"));
assert.equal(result.stableSerializations, 0);
if (process.argv[2]) {
  const before = exercise(readFileSync(process.argv[2], "utf8"));
  assert.equal(before.stableSerializations, 10000);
  const { stableSerializations: oldCount, ...oldState } = before;
  const { stableSerializations: newCount, ...newState } = result;
  assert.deepEqual(newState, oldState);
}
console.log(
  JSON.stringify({
    writes: result.writes.length,
    identities: result.ids.length,
    ticks: 600,
    stableIdentityCalls: 10000,
    stableSerializations: result.stableSerializations,
    comparedBefore: !!process.argv[2]
  })
);
