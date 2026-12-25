// The portable face keeps its production contract:
// node --experimental-strip-types --test runners/pattern-face.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("./pattern-face.tsx", import.meta.url)),
  "utf8"
);

test("the portable face imports no Ziran", () => {
  const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(imports.length > 0, "the face imports its dependencies");
  for (const name of imports) {
    assert.ok(!name.startsWith("ziran"), `unexpected Ziran import: ${name}`);
  }
  assert.ok(imports.includes("react-native"), "the face is standard React Native");
});

test("the face keeps the production ids and accessibility", () => {
  assert.ok(source.includes("practice-patterns-circle"), "face test id");
  assert.ok(source.includes("practice-patterns-cycle"), "cycle test id");
  assert.ok(source.includes("practice-patterns-timer"), "timer test id");
  assert.ok(
    source.includes(
      'accessibilityRole={props.hostAccessibility ? undefined : "progressbar"}'
    ),
    "the face is a progressbar"
  );
  assert.ok(source.includes("accessibilityValue"), "the face carries the spoken value");
  assert.ok(
    source.includes("accessibilityElementsHidden={true}"),
    "the phase strip stays hidden from accessibility"
  );
});

test("the face injects the disc, text slots and phase styles", () => {
  for (const slot of [
    "disc: ReactNode",
    "phaseLabel?: ReactNode",
    "countText: ReactNode",
    "cycleText: ReactNode",
    "renderBar?: (part: number) => ReactNode",
    "timeText?: ReactNode"
  ]) {
    assert.ok(source.includes(slot), `missing slot ${slot}`);
  }
  assert.ok(
    source.includes("phaseStyles: PatternPhaseStyles"),
    "the strip takes injected phase styles"
  );
});
