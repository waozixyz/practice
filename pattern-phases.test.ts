// Phase boundaries and their cues: ziran run pattern-phases.test.ts
import { print } from "ziran";
import {
  cueExhale,
  cueHold,
  cueInhale,
  cueNone,
  phaseCue,
  phaseExhale,
  phaseHoldIn,
  phaseHoldOut,
  phaseInhale,
  stepPhase
} from "./runners/pattern-phases";

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw message;
  }
}

// The cues heard over SECONDS of a pattern, as "second:cue" in order.
function schedule(parts: number[], holdCue: boolean, seconds: number): string {
  let phase = phaseInhale;
  let cycle = 0;
  let phaseSecond = 0;
  let heard = "0:" + String(phaseCue(phase, holdCue));
  for (let second = 1; second <= seconds; second++) {
    phaseSecond++;
    if (phaseSecond >= parts[phase]) {
      const next = stepPhase(phase, cycle, parts, 1);
      phase = next.phase;
      cycle = next.cycle;
      phaseSecond = 0;
      const cue = phaseCue(phase, holdCue);
      if (cue !== cueNone) {
        heard += " " + String(second) + ":" + String(cue);
      }
    }
  }
  return heard;
}

function same(actual: string, expected: string, name: string): void {
  expect(actual === expected, name + ": " + actual + " expected " + expected);
}

const i = String(cueInhale);
const e = String(cueExhale);
const h = String(cueHold);

// Box 4-4-4-4: both holds sound, exactly at seconds 4 and 12 of each cycle.
same(
  schedule([4, 4, 4, 4], true, 32),
  `0:${i} 4:${h} 8:${e} 12:${h} 16:${i} 20:${h} 24:${e} 28:${h} 32:${i}`,
  "box"
);
// The option off leaves the breaths as they were.
same(schedule([4, 4, 4, 4], false, 16), `0:${i} 8:${e} 16:${i}`, "box off");
// 4-7-8 has only the hold after the inhale.
same(schedule([4, 7, 8, 0], true, 23), `0:${i} 4:${h} 11:${e} 19:${i} 23:${h}`, "478");
// A custom pattern with only the hold after the exhale.
same(schedule([4, 0, 6, 2], true, 12), `0:${i} 4:${e} 10:${h} 12:${i}`, "hold out");
// No holds, no hold cue (coherent and extended exhale).
same(schedule([5, 0, 5, 0], true, 20), `0:${i} 5:${e} 10:${i} 15:${e} 20:${i}`, "coherent");
same(schedule([4, 0, 6, 0], true, 10), `0:${i} 4:${e} 10:${i}`, "extended");

// Skip and back cross the same boundaries.
expect(stepPhase(phaseInhale, 0, [4, 4, 4, 4], 1).phase === phaseHoldIn, "skip");
expect(stepPhase(phaseInhale, 0, [4, 4, 4, 4], -1).phase === phaseInhale, "start");
const back = stepPhase(phaseInhale, 2, [4, 4, 4, 4], -1);
expect(back.phase === phaseHoldOut && back.cycle === 1, "back a cycle");
expect(stepPhase(phaseExhale, 0, [4, 0, 4, 0], -1).phase === phaseInhale, "back gap");
const wrap = stepPhase(phaseExhale, 0, [4, 7, 8, 0], 1);
expect(wrap.phase === phaseInhale && wrap.cycle === 1, "wrap");

print("PASS pattern phases and hold cues");
