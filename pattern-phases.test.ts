// Phase boundaries and their cues: ziran run pattern-phases.test.ts
import { print } from "ziran";
import {
  canStepBack,
  clampPatternPart,
  cueExhale,
  cueHold,
  cueInhale,
  cueNone,
  patternBreathSize,
  patternMaxSeconds,
  patternParts,
  patternPartMinimum,
  patternPaceStart,
  patternPhaseCountdown,
  patternRatio,
  patternRingValue,
  patternSeconds,
  patternTick,
  phaseCue,
  phaseExhale,
  phaseHoldIn,
  phaseHoldOut,
  phaseInhale,
  preset478,
  presetBox,
  presetCoherent,
  presetCustom,
  presetExtendedExhale,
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

same(patternRatio(patternParts(presetCoherent, [])), "5-0-5-0", "empty holds");
same(patternRatio(patternParts(preset478, [])), "4-7-8-0", "no final hold");
same(patternRatio([4, 0, 6, 10]), "4-0-6-10", "ten-second final hold");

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

// The clock: presets, the per-second tick, stepping back and the disc.

// The phases entered over SECONDS of the clock, as "second:phase" in order.
function clockSchedule(preset: number, seconds: number): string {
  const parts = patternParts(preset, [4, 4, 4, 4]);
  const pace = patternPaceStart();
  const seen = ["0:" + String(pace.phase)];
  for (let second = 1; second <= seconds; second++) {
    const phase = pace.phase;
    patternTick(pace, parts, 0, false);
    if (pace.phase !== phase) {
      seen.push(second + ":" + String(pace.phase));
    }
  }
  return seen.join(" ");
}

same(clockSchedule(presetBox, 32), "0:0 4:1 8:2 12:3 16:0 20:1 24:2 28:3 32:0", "box clock");
same(clockSchedule(preset478, 19), "0:0 4:1 11:2 19:0", "478 clock");
same(clockSchedule(presetCoherent, 10), "0:0 5:2 10:0", "coherent clock");
same(clockSchedule(presetExtendedExhale, 10), "0:0 4:2 10:0", "extended clock");

// Every counted second is practice time, even the tick that completes.
const timed = patternPaceStart();
const parts = patternParts(presetBox, [4, 4, 4, 4]);
let done = false;
for (let second = 0; second < 30 && !done; second++) {
  done = patternTick(timed, parts, 30, false).completed;
}
expect(done && timed.elapsedSeconds === 30, "completes at the duration");
expect(patternTick(timed, parts, 30, false).completed, "stays complete");
const open = patternPaceStart();
for (let second = 0; second < 600; second++) {
  expect(!patternTick(open, parts, 0, false).completed, "open session runs on");
}
expect(open.elapsedSeconds === 600 && open.cycle === 37, "open session cycles");

// A pattern with no seconds at all keeps the clock still.
const empty = patternPaceStart();
const still = patternTick(empty, [0, 0, 0, 0], 30, false);
expect(
  !still.completed && still.cue === cueNone && empty.elapsedSeconds === 0,
  "empty pattern holds"
);

// The hold-cue option only changes the sound, never the schedule.
const silent = patternPaceStart();
const cued = patternPaceStart();
let lastCue = cueNone;
for (let second = 0; second < 4; second++) {
  patternTick(silent, parts, 0, false);
  lastCue = patternTick(cued, parts, 0, true).cue;
}
expect(silent.phase === cued.phase, "hold cue keeps the schedule");
expect(lastCue === cueHold, "hold cue sounds");

// The previous button unlocks after the first counted second and stays on.
expect(!canStepBack(patternPaceStart()), "start cannot step back");
const oneTick = patternPaceStart();
patternTick(oneTick, parts, 0, false);
expect(canStepBack(oneTick), "one tick can step back");

// The disc grows through the inhale, holds full, shrinks, holds empty.
expect(patternBreathSize(phaseInhale, 1, 0, 4) === 0.25, "inhale quarter");
expect(patternBreathSize(phaseInhale, 3, 1, 4) === 1, "inhale full");
expect(patternBreathSize(phaseHoldIn, 2, 0, 4) === 1, "hold in full");
expect(patternBreathSize(phaseExhale, 1, 0, 4) === 0.75, "exhale quarter left");
expect(patternBreathSize(phaseHoldOut, 3, 0, 4) === 0, "hold out empty");
expect(patternBreathSize(phaseInhale, 0, 0, 0) === 0, "no seconds, no size");

// The ring runs 0 up through the cycle and the countdown names 1..n.
expect(patternRingValue(patternPaceStart(), 0, parts) === 0, "ring empty");
const mid = patternPaceStart();
mid.phase = phaseExhale;
mid.phaseSecond = 2;
expect(patternRingValue(mid, 0, parts) === 62.5, "ring mid-cycle");
expect(patternPhaseCountdown(0, 4) === 4, "countdown full");
expect(patternPhaseCountdown(3, 4) === 1, "countdown last");
expect(patternPhaseCountdown(9, 4) === 1, "countdown floors at one");

// The presets and their clamps.
const customParts = patternParts(presetCustom, [3, 4, 5, 6]);
expect(
  customParts.join(",") === "3,4,5,6" &&
    patternParts(presetBox, customParts).join(",") === "4,4,4,4" &&
    patternParts(preset478, customParts).join(",") === "4,7,8,0" &&
    patternParts(presetCoherent, customParts).join(",") === "5,0,5,0" &&
    patternParts(presetExtendedExhale, customParts).join(",") === "4,0,6,0" &&
    patternParts(99, customParts).join(",") === "4,4,4,4" &&
    patternSeconds(presetBox, customParts, 3) === 4 &&
    patternSeconds(presetBox, customParts, 4) === 0 &&
    patternSeconds(presetBox, customParts, -1) === 0,
  "preset parts"
);
expect(
  clampPatternPart(0, 0) === 1 &&
    clampPatternPart(1, -9) === 0 &&
    clampPatternPart(2, 99) === patternMaxSeconds &&
    clampPatternPart(3, -5) === 0 &&
    patternPartMinimum(0) === 1 &&
    patternPartMinimum(1) === 0,
  "part clamps"
);

print("PASS pattern timing clock and disc");
