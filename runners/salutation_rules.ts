// The sun salutation machine, ported from the original Practice rules:
// twelve poses reached on one breath each (two for plank), the tempo
// ramping from the first round to the last, the settling-in intro before
// the rounds and the rest after them.

export const stepCount = 12;
export const breathOut = 0;
export const breathIn = 1;
export const plankStep = 4;
export const repeatStep = 1;
export const phaseIntro = 0;
export const phaseRounds = 1;
export const phaseClosing = 2;
export const phaseDone = 3;
export const introBreaths = 3;
export const closingBreaths = 2;
export const firstRoundSeconds = 6;
export const sideNone = 0;
export const sideRight = 1;
export const sideLeft = 2;
export const lungeStep = 3;
export const returnLungeStep = 8;
export const secondsMin = 3;
export const secondsMax = 12;
export const defaultRepetitions = 2;
export const defaultStartSeconds = 8;
export const defaultEndSeconds = 6;

export interface SalutationState {
  character: number;
  step: number;
  repetition: number;
  repetitions: number;
  startSeconds: number;
  endSeconds: number;
  stepTicks: number;
  tickFraction: number;
}

export interface SalutationBreath {
  direction: number;
  progress: number;
}

export interface SalutationStepResult {
  state: SalutationState;
  completed: number;
  remaining: number;
}

export interface SalutationGuide {
  phase: number;
  ticks: number;
  tickFraction: number;
}

export interface SalutationGuideStep {
  guide: SalutationGuide;
  remaining: number;
}

export function salutationClamp(value: number, low: number, high: number): number {
  if (value < low) {
    return low;
  }
  if (value > high) {
    return high;
  }
  return value;
}

export function salutationOtherSide(state: SalutationState): boolean {
  return state.repetition % 2 === 1;
}

function validSeconds(seconds: number, fallback: number): number {
  return seconds < secondsMin || seconds > secondsMax ? fallback : seconds;
}

function roundCount(count: number): number {
  return count < 2 || count > 12 ? defaultRepetitions : count;
}

export function salutationInit(state: SalutationState): SalutationState {
  const start = validSeconds(state.startSeconds, defaultStartSeconds);
  return {
    character: salutationClamp(state.character, 0, 1),
    step: 0,
    repetition: 0,
    repetitions: roundCount(state.repetitions),
    startSeconds: start,
    endSeconds: Math.min(start, validSeconds(state.endSeconds, defaultEndSeconds)),
    stepTicks: 0,
    tickFraction: 0
  };
}

// How many breaths a step takes: plank has one to step back and one to
// hold it, every other pose one.
export function salutationStepBreaths(step: number): number {
  return step === plankStep ? 2 : 1;
}

const stepDirections = [
  breathOut,
  breathIn,
  breathOut,
  breathIn,
  breathOut,
  breathOut,
  breathIn,
  breathOut,
  breathIn,
  breathOut,
  breathIn,
  breathOut
];

// Whether the `breath`th breath of `step` (from 0) breathes in or out.
export function salutationBreathDirection(step: number, breath: number): number {
  const at = salutationClamp(step, 0, stepCount - 1);
  if (step === plankStep && breath >= 1) {
    return breathIn;
  }
  return stepDirections[at];
}

// The length of one breath in the current round: the start tempo in the
// first round, moving evenly to the end tempo in the last. The first
// round is never quicker than firstRoundSeconds.
export function salutationBreathSeconds(state: SalutationState): number {
  return roundSeconds(state.repetition, state.repetitions, state.startSeconds, state.endSeconds);
}

// The tempo is constant for every pose in a round. Keep the frame path
// allocation-free and use the same limits for the duration shown on exit.
function roundSeconds(round: number, count: number, start: number, end: number): number {
  start = validSeconds(start, defaultStartSeconds);
  if (round <= 0) return Math.max(start, firstRoundSeconds);
  count = roundCount(count);
  end = Math.min(start, validSeconds(end, defaultEndSeconds));
  return start + Math.trunc(((end - start) * Math.min(round, count - 1)) / (count - 1));
}

// How long the current step lasts: one breath, two for plank.
export function salutationStepSeconds(state: SalutationState): number {
  return salutationBreathSeconds(state) * salutationStepBreaths(state.step);
}

// Match actual playback: the first round has Mountain pose and thirteen
// breaths; later rounds start with the upward salute and have twelve.
export function salutationDurationSeconds(
  state: SalutationState,
  rounds = roundCount(state.repetitions)
): number {
  let total = 0;
  for (let repetition = 0; repetition < rounds; repetition++) {
    // Plank adds one breath. Later rounds omit the opening Mountain.
    const breaths = stepCount + 1 - (repetition === 0 ? 0 : repeatStep);
    total += breaths * roundSeconds(repetition, state.repetitions, state.startSeconds, state.endSeconds);
  }
  return total;
}

// The breath being taken stepTicks into the current step.
// The live progress bar owns a sample per mount. Other callers get a snapshot.
function breathSample(direction: number, progress: number, target?: SalutationBreath): SalutationBreath {
  if (target === undefined) return { direction, progress };
  target.direction = direction;
  target.progress = progress;
  return target;
}

export function salutationBreathAt(state: SalutationState, target?: SalutationBreath): SalutationBreath {
  let breathTicks = salutationBreathSeconds(state) * 60;
  if (breathTicks < 1) {
    breathTicks = 1;
  }
  const ticks = state.stepTicks < 0 ? 0 : state.stepTicks;
  let breath = Math.floor(ticks / breathTicks);
  const last = salutationStepBreaths(state.step) - 1;
  if (breath > last) {
    breath = last;
  }
  let progress = Math.floor(((ticks - breath * breathTicks) * 1000) / breathTicks);
  if (progress > 1000) {
    progress = 1000;
  }
  return breathSample(salutationBreathDirection(state.step, breath), progress, target);
}

export function salutationForward(state: SalutationState): SalutationStepResult {
  const next: SalutationState = {
    character: state.character,
    step: state.step,
    repetition: state.repetition,
    repetitions: state.repetitions,
    startSeconds: state.startSeconds,
    endSeconds: state.endSeconds,
    stepTicks: 0,
    tickFraction: 0
  };
  // Fewer rounds chosen on the way: enough are done, so this pose is the last.
  if (state.repetition >= state.repetitions) {
    return { state: next, completed: 1, remaining: 0 };
  }
  if (state.step >= stepCount - 1) {
    if (state.repetition >= state.repetitions - 1) {
      return { state: next, completed: 1, remaining: 0 };
    }
    // The round ended in Mountain pose; the next one rises from it.
    next.repetition += 1;
    next.step = repeatStep;
  } else {
    next.step += 1;
  }
  return { state: next, completed: 0, remaining: 0 };
}

export function salutationBack(state: SalutationState): SalutationState {
  const back: SalutationState = {
    character: state.character,
    step: state.step,
    repetition: state.repetition,
    repetitions: state.repetitions,
    startSeconds: state.startSeconds,
    endSeconds: state.endSeconds,
    stepTicks: 0,
    tickFraction: 0
  };
  const first = back.repetition > 0 ? repeatStep : 0;
  if (back.step > first) {
    back.step -= 1;
  } else if (back.repetition > 0) {
    back.repetition -= 1;
    back.step = stepCount - 1;
  }
  return back;
}

export function salutationAdvance(
  state: SalutationState,
  elapsedSeconds: number
): SalutationStepResult {
  if (!(elapsedSeconds > 0)) {
    return { state, completed: 0, remaining: 0 };
  }
  const current: SalutationState = {
    character: state.character,
    step: state.step,
    repetition: state.repetition,
    repetitions: state.repetitions,
    startSeconds: state.startSeconds,
    endSeconds: state.endSeconds,
    stepTicks: state.stepTicks,
    tickFraction: state.tickFraction
  };
  return advanceLiveStep(current, elapsedSeconds) ?? { state: current, completed: 0, remaining: 0 };
}

// A mounted runner owns its clock. Update it directly between boundaries.
// A step change still hands back a fresh state, including any overflow.
export function advanceLiveStep(
  state: SalutationState,
  elapsedSeconds: number
): SalutationStepResult | undefined {
  if (!(elapsedSeconds > 0)) return undefined;
  let current = state;
  // Even a full day away cannot exceed the longest possible session.
  let seconds = elapsedSeconds;
  const maximum = secondsMax * stepCount * 12;
  if (seconds > maximum) {
    seconds = maximum;
  }
  const ticks = state.tickFraction + seconds * 60;
  // Retain sub-tick time at any display rate, including 90/120 Hz.
  const whole = Math.floor(ticks + 0.000000001);
  let fraction = ticks - whole;
  if (fraction < 0) {
    fraction = 0;
  }
  let remaining = whole;
  while (remaining > 0) {
    const needed = salutationStepSeconds(current) * 60 - current.stepTicks;
    if (remaining < needed) {
      current.stepTicks += remaining;
      break;
    }
    remaining -= needed;
    const forward = salutationForward(current);
    if (forward.completed !== 0) {
      forward.remaining = (remaining + fraction) / 60;
      return forward;
    }
    current = forward.state;
  }
  current.tickFraction = fraction;
  if (current === state) return undefined;
  return { state: current, completed: 0, remaining: 0 };
}

// The intro and the rest breathe at the first round's gentle tempo.
export function salutationGuideBreathSeconds(state: SalutationState): number {
  return Math.max(firstRoundSeconds, validSeconds(state.startSeconds, defaultStartSeconds));
}

export function salutationGuideBreaths(phase: number): number {
  if (phase === phaseIntro) {
    return introBreaths;
  }
  if (phase === phaseClosing) {
    return closingBreaths;
  }
  return 0;
}

// Which breath of the intro or the rest is taken now, from 0.
export function salutationGuideBreathIndex(
  guide: SalutationGuide,
  state: SalutationState
): number {
  let breathTicks = salutationGuideBreathSeconds(state) * 60;
  if (breathTicks < 1) {
    breathTicks = 1;
  }
  const ticks = guide.ticks < 0 ? 0 : guide.ticks;
  return guideBreathIndex(guide.phase, ticks, breathTicks);
}

function guideBreathIndex(phase: number, ticks: number, breathTicks: number): number {
  let breath = Math.floor(ticks / breathTicks);
  let last = salutationGuideBreaths(phase) - 1;
  if (last < 0) {
    last = 0;
  }
  if (breath > last) {
    breath = last;
  }
  return breath;
}

// The breath taken now in the intro or the rest: both start with a breath
// in and turn on every breath.
export function salutationGuideBreathAt(
  guide: SalutationGuide,
  state: SalutationState,
  target?: SalutationBreath
): SalutationBreath {
  let breathTicks = salutationGuideBreathSeconds(state) * 60;
  if (breathTicks < 1) {
    breathTicks = 1;
  }
  const ticks = guide.ticks < 0 ? 0 : guide.ticks;
  const breath = guideBreathIndex(guide.phase, ticks, breathTicks);
  let progress = Math.floor(((ticks - breath * breathTicks) * 1000) / breathTicks);
  if (progress > 1000) {
    progress = 1000;
  }
  return breathSample(breath % 2 === 1 ? breathOut : breathIn, progress, target);
}

// Keeps the guide in step with the rounds: only a session at its very
// start settles in, and the rest follows only the last round's Mountain
// pose, so a session entered any other way goes on with its rounds.
export function salutationGuideFor(
  guide: SalutationGuide,
  state: SalutationState
): SalutationGuide {
  const fresh = state.step === 0 && state.repetition === 0 && state.stepTicks === 0;
  const last =
    state.step === stepCount - 1 && state.repetition >= state.repetitions - 1;
  if (guide.phase === phaseIntro && !fresh) {
    return { phase: phaseRounds, ticks: 0, tickFraction: 0 };
  }
  if ((guide.phase === phaseClosing || guide.phase === phaseDone) && !last) {
    return { phase: phaseRounds, ticks: 0, tickFraction: 0 };
  }
  if (guide.phase < phaseIntro || guide.phase > phaseDone) {
    return { phase: phaseRounds, ticks: 0, tickFraction: 0 };
  }
  return guide;
}

// The phase after this one: the intro gives way to the rounds, the rounds
// to the rest and the rest to the results.
export function salutationGuideNext(guide: SalutationGuide): SalutationGuide {
  let phase = phaseDone;
  if (guide.phase === phaseIntro) {
    phase = phaseRounds;
  } else if (guide.phase === phaseRounds) {
    phase = phaseClosing;
  }
  return { phase, ticks: 0, tickFraction: 0 };
}

// Moves the intro or the rest on by elapsedSeconds. Time past the end of
// the intro is handed on to the first round; during the rounds all of it
// is.
export function salutationGuideAdvance(
  guide: SalutationGuide,
  state: SalutationState,
  elapsedSeconds: number
): SalutationGuideStep {
  const result: SalutationGuideStep = { guide, remaining: 0 };
  if (guide.phase !== phaseIntro && guide.phase !== phaseClosing) {
    if (guide.phase === phaseRounds && elapsedSeconds > 0) {
      result.remaining = elapsedSeconds;
    }
    return result;
  }
  if (!(elapsedSeconds > 0)) {
    return result;
  }
  let seconds = elapsedSeconds;
  const maximum = secondsMax * stepCount * 12;
  if (seconds > maximum) {
    seconds = maximum;
  }
  const total =
    salutationGuideBreaths(guide.phase) * salutationGuideBreathSeconds(state) * 60;
  const ticks = guide.tickFraction + seconds * 60;
  const whole = Math.floor(ticks + 0.000000001);
  let fraction = ticks - whole;
  if (fraction < 0) {
    fraction = 0;
  }
  if (guide.ticks + whole < total) {
    result.guide = {
      phase: guide.phase,
      ticks: guide.ticks + whole,
      tickFraction: fraction
    };
    return result;
  }
  result.guide = salutationGuideNext(guide);
  if (guide.phase === phaseIntro) {
    result.remaining = (guide.ticks + whole - total + fraction) / 60;
  }
  return result;
}

// Which leg is back in this step: the first lunge steps one leg back and
// the return lunge brings that foot forward, leaving the other one back.
// The legs switch every other round, as the figure does.
export function salutationBackLeg(state: SalutationState): number {
  const firstSide = !salutationOtherSide(state);
  if (state.step === lungeStep) {
    return firstSide ? sideRight : sideLeft;
  }
  if (state.step === returnLungeStep) {
    return firstSide ? sideLeft : sideRight;
  }
  return sideNone;
}

const stepKeys = [
  "sun_salutation_step_1",
  "sun_salutation_step_2",
  "sun_salutation_step_3",
  "sun_salutation_step_4",
  "sun_salutation_step_5",
  "sun_salutation_step_6",
  "sun_salutation_step_7",
  "sun_salutation_step_8",
  "sun_salutation_step_9",
  "sun_salutation_step_10",
  "sun_salutation_step_11",
  "sun_salutation_step_12"
];

export function salutationStepKey(step: number): string {
  return stepKeys[salutationClamp(step, 0, stepCount - 1)];
}

const cueKeys = [
  "sun_salutation_cue_1",
  "sun_salutation_cue_2",
  "sun_salutation_cue_3",
  "sun_salutation_cue_4",
  "sun_salutation_cue_5",
  "sun_salutation_cue_6",
  "sun_salutation_cue_7",
  "sun_salutation_cue_8",
  "sun_salutation_cue_9",
  "sun_salutation_cue_10",
  "sun_salutation_cue_11",
  "sun_salutation_cue_12"
];

export function salutationCueKey(step: number): string {
  return cueKeys[salutationClamp(step, 0, stepCount - 1)];
}

export function salutationSideKey(side: number): string {
  if (side === sideRight) {
    return "sun_salutation_side_right";
  }
  if (side === sideLeft) {
    return "sun_salutation_side_left";
  }
  return "";
}
