// The breathing pattern's phase order and the cue each boundary earns. Kept
// apart from the runner so the schedule can be checked without sound or UI.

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
