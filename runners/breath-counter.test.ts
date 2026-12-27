// node --experimental-strip-types --test runners/breath-counter.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  animationInOut,
  breathBreathe,
  breathCounter,
  breathEndHold,
  breathSessionInit,
  drawRadius,
  effectiveHalfTicks,
  phaseBreathe,
  phaseHold,
  phaseNext
} from "./breath.ts";

test("Wim Hof advances the number once per completed breath at every speed", () => {
  for (let speed = 1; speed <= 8; speed++) {
    const s = breathSessionInit();
    s.phase = phaseBreathe;
    s.speedLevel = speed;
    for (let count = 0; count < s.maxBreaths; count++) {
      const frames = 2 * effectiveHalfTicks(s);
      for (let frame = 0; frame < frames; frame++) {
        assert.equal(breathCounter(s), count);
        breathBreathe(s);
      }
    }
    assert.equal(s.phase, phaseHold);
    assert.equal(breathCounter(s), 0);
  }
});

test("preparation, retention and recovery keep their original clocks", () => {
  const s = breathSessionInit();
  assert.equal(breathCounter(s), 3);
  s.sectick = 120;
  assert.equal(breathCounter(s), 1);
  s.phase = phaseHold;
  s.count = 123;
  assert.equal(breathCounter(s), 123);
  breathEndHold(s);
  assert.equal(breathCounter(s), 0);
  s.r = s.rmax;
  assert.equal(breathCounter(s), 15);
  s.count = 14;
  assert.equal(breathCounter(s), 1);
  s.phase = phaseNext;
  assert.equal(breathCounter(s), 0);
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
