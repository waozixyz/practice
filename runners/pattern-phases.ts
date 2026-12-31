// The breathing pattern's phases, clock and the cue each boundary earns.
// Kept apart from the runner so the schedule can be checked without sound or
// UI, and written in stock TypeScript so shared benchmarks can load the same
// file without the app runtime.

export const phaseInhale = 0;
export const phaseHoldIn = 1;
export const phaseExhale = 2;
export const phaseHoldOut = 3;

export const cueNone = 0;
export const cueInhale = 1;
export const cueExhale = 2;
export const cueHold = 3;

export interface PhaseStep {
  phase: number;
  cycle: number;
}

// Automatic and manual transitions skip every zero-length phase, including
// consecutive gaps in a custom pattern. Stepping back stops at the start.
export function stepPhase(
  phase: number,
  cycle: number,
  parts: number[],
  direction: number
): PhaseStep {
  for (let distance = 1; distance <= 4; distance++) {
    const index = phase + distance * direction;
    const next = (index + 4) % 4;
    if (parts[next] <= 0) {
      continue;
    }
    if (index < 0) {
      return cycle === 0 ? { phase, cycle } : { phase: next, cycle: cycle - 1 };
    }
    return { phase: next, cycle: index >= 4 ? cycle + 1 : cycle };
  }
  return { phase, cycle };
}

// The sound that marks entering PHASE. Holds stay silent unless asked for.
export function phaseCue(phase: number, holdCue: boolean): number {
  if (phase === phaseInhale) {
    return cueInhale;
  }
  if (phase === phaseExhale) {
    return cueExhale;
  }
  return holdCue ? cueHold : cueNone;
}

// The presets and their fixed seconds of inhale, hold, exhale and hold. The
// custom preset reads the saved steppers instead.
export const presetBox = 0;
export const preset478 = 1;
export const presetCoherent = 2;
export const presetExtendedExhale = 3;
export const presetCustom = 4;
export const presetCount = 5;

export const patternMaxSeconds = 60;

/** A breath needs an inhale and an exhale; holds may stay empty. Imported
 * legacy values can still carry a zero there, so every reader clamps first. */
export function patternPartMinimum(part: number): number {
  return part === phaseInhale || part === phaseExhale ? 1 : 0;
}

export function clampPatternPart(part: number, value: number): number {
  return Math.min(patternMaxSeconds, Math.max(patternPartMinimum(part), value));
}

/** Seconds of one part under PRESET, with CUSTOM as the custom pattern. */
export function patternSeconds(
  preset: number,
  custom: number[],
  part: number
): number {
  if (part < 0 || part >= 4) {
    return 0;
  }
  if (preset < 0 || preset >= presetCount) {
    preset = presetBox;
  }
  let value: number;
  if (preset === presetCustom) {
    value = custom[part];
  } else if (preset === presetBox) {
    value = 4;
  } else if (preset === preset478) {
    value = part === 0 ? 4 : part === 1 ? 7 : part === 2 ? 8 : 0;
  } else if (preset === presetCoherent) {
    value = part === 0 || part === 2 ? 5 : 0;
  } else {
    value = part === 0 ? 4 : part === 2 ? 6 : 0;
  }
  if (value < 0) {
    return 0;
  }
  if (value > patternMaxSeconds) {
    return patternMaxSeconds;
  }
  return value;
}

/** The four part seconds of PRESET, with CUSTOM as the custom pattern. */
export function patternParts(preset: number, custom: number[]): number[] {
  return [0, 1, 2, 3].map((part) => patternSeconds(preset, custom, part));
}

// Match the four phase values shown in Customize, including empty holds.
export function patternRatio(parts: number[]): string {
  return parts.map((part) => String(part)).join("-");
}

// The per-second clock. The runner keeps its own accumulator for the fraction
// of the running second, so the drawing helpers take that fraction separately.
export interface PatternPace {
  phase: number;
  cycle: number;
  /** Whole seconds spent in the current phase. */
  phaseSecond: number;
  /** Whole seconds the clock has run. Skipping a phase earns none of them
   * back: every tick of the clock counts. */
  elapsedSeconds: number;
}

export function patternPaceStart(): PatternPace {
  return { phase: phaseInhale, cycle: 0, phaseSecond: 0, elapsedSeconds: 0 };
}

/** The previous button stays off until there is somewhere to go back to. */
export function canStepBack(pace: PatternPace): boolean {
  return pace.cycle > 0 || pace.phase !== phaseInhale || pace.phaseSecond > 0;
}

/** One second of the clock: advances the pace in place, passes to the next
 * phase when it has run long enough and names the cue the boundary earns.
 * DURATIONSECONDS ends the session; zero or less runs open-ended. */
export function patternTick(
  pace: PatternPace,
  parts: number[],
  durationSeconds: number,
  holdCue: boolean
): { cue: number; completed: boolean } {
  let total = 0;
  for (let i = 0; i < 4; i++) {
    total += parts[i];
  }
  if (total <= 0) {
    return { cue: cueNone, completed: false };
  }
  if (pace.phase < phaseInhale || pace.phase > phaseHoldOut) {
    pace.phase = phaseInhale;
    pace.phaseSecond = 0;
  }
  pace.elapsedSeconds += 1;
  pace.phaseSecond += 1;
  let cue = cueNone;
  if (pace.phaseSecond >= parts[pace.phase]) {
    const next = stepPhase(pace.phase, pace.cycle, parts, 1);
    pace.phase = next.phase;
    pace.cycle = next.cycle;
    pace.phaseSecond = 0;
    cue = phaseCue(pace.phase, holdCue);
  }
  const completed = durationSeconds > 0 && pace.elapsedSeconds >= durationSeconds;
  return { cue, completed };
}

/** Fraction 0..1 through the current phase, FRACTION being the running
 * second. A phase with no seconds makes no progress. */
export function patternPhaseProgress(
  phaseSecond: number,
  fraction: number,
  seconds: number
): number {
  return seconds > 0 ? Math.min(1, (phaseSecond + fraction) / seconds) : 0;
}

/** The disc's size for the pace: 0 is empty, 1 is full. A hold stays where
 * the breath left it: held full after the inhale, empty after the exhale. */
export function patternBreathSize(
  phase: number,
  phaseSecond: number,
  fraction: number,
  seconds: number
): number {
  if (phase === phaseHoldIn) {
    return 1;
  }
  if (phase === phaseHoldOut) {
    return 0;
  }
  const progress = patternPhaseProgress(phaseSecond, fraction, seconds);
  return phase === phaseExhale ? 1 - progress : progress;
}

/** Percent 0..100 through the whole cycle, FRACTION being the running
 * second of the phase. */
export function patternRingValue(
  pace: PatternPace,
  fraction: number,
  parts: number[]
): number {
  let total = 0;
  let elapsed = pace.phaseSecond + fraction;
  for (let part = 0; part < 4; part++) {
    const seconds = parts[part];
    total += seconds;
    if (part < pace.phase) {
      elapsed += seconds;
    }
  }
  return (100 * elapsed) / Math.max(1, total);
}

/** Whole seconds left in the phase, at least one while it is still running. */
export function patternPhaseCountdown(phaseSecond: number, seconds: number): number {
  return Math.max(1, seconds - phaseSecond);
}
