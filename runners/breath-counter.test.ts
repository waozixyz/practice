// node --experimental-strip-types --test runners/breath-counter.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  animationInOut,
  breathCounter,
  breathEndHold,
  breathSessionInit,
  drawRadius,
  effectiveHalfTicks,
  phaseBreathe,
  phaseHold,
  phaseNext
} from "./breath.ts";

test("both counter modes follow the WHM phase clock", () => {
  const s = breathSessionInit();
  const read = () => [breathCounter(s, 0.5, false), breathCounter(s, 0.5, true)];
  assert.deepEqual(read(), [3, 3]);
  s.sectick = 120;
  assert.deepEqual(read(), [1, 1]);
  s.phase = phaseBreathe;
  assert.deepEqual(read(), [1, 3]);
  s.breathFrame = effectiveHalfTicks(s) - 60;
  assert.deepEqual(read(), [1, 1]);
  s.dir = 1;
  s.count = 10;
  s.breathFrame = 0;
  assert.deepEqual(read(), [11, 2]);
  s.phase = phaseHold;
  s.count = 123;
  assert.deepEqual(read(), [123, 123]);
  breathEndHold(s);
  assert.deepEqual(read(), [2, 2]);
  s.r = s.rmax;
  assert.deepEqual(read(), [15, 15]);
  s.count = 14;
  assert.deepEqual(read(), [1, 1]);
  s.phase = phaseNext;
  s.breathFrame = 90;
  assert.deepEqual(read(), [1, 1]);
});

test("the skin can sample linear progress without applying legacy easing twice", () => {
  const s = breathSessionInit();
  s.phase = phaseBreathe;
  s.breathAnimation = animationInOut;
  s.breathFrame = effectiveHalfTicks(s) / 4;
  const span = s.rmax - s.rmin;
  assert.equal(drawRadius(s, 0, true), s.rmin + span / 4);
  assert.equal(drawRadius(s, 0), s.rmin + span * 0.15625);
  s.dir = 1;
  assert.equal(drawRadius(s, 0, true), s.rmax - span / 4);
});
