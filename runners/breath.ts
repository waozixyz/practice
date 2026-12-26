// The Wim Hof session machine, ported from the original Practice module's
// breath timing. The machine keeps the original 60 ticks per second clock
// and integer radius animation so the pacing stays identical.

export const maxRounds = 12;

export const phaseStarting = 0;
export const phaseBreathe = 1;
export const phaseHold = 2;
export const phaseRecover = 3;
export const phaseNext = 4;

export const animationLinear = 0;
export const animationInOut = 1;

// One inhale or exhale half-breath in 60 Hz ticks per speed level.
const halfTicks = [180, 160, 144, 132, 120, 108, 93, 74];

export const defaultSpeedLevel = 6;
export const defaultMaxRounds = 4;
export const defaultMaxBreaths = 30;
export const defaultPauseSeconds = 2;
export const defaultProgressiveStartSpeed = 3;

export interface BreathSession {
  phase: number;
  round: number;

  r: number;
  rmin: number;
  rmax: number;
  dir: number;
  speedLevel: number;
  breathFrame: number;
  breathHalfTicks: number;
  breathtick: number;
  sectick: number;
  halftick: number;
  maxRounds: number;
  pauseSeconds: number;
  progressiveSpeed: number;
  progressiveStartSpeed: number;
  breathAnimation: number;

  count: number;
  maxBreaths: number;

  results: number[];
  completed: number;
}

export function breathSessionInit(): BreathSession {
  const results: number[] = [];
  for (let i = 0; i < maxRounds; i++) {
    results.push(0);
  }
  return {
    phase: phaseStarting,
    round: 0,
    r: 25,
    rmin: 25,
    rmax: 50,
    dir: 0,
    speedLevel: defaultSpeedLevel,
    breathFrame: 0,
    breathHalfTicks: 120,
    breathtick: 0,
    sectick: 0,
    halftick: 0,
    maxRounds: defaultMaxRounds,
    pauseSeconds: defaultPauseSeconds,
    progressiveSpeed: 1,
    progressiveStartSpeed: defaultProgressiveStartSpeed,
    breathAnimation: animationLinear,
    count: 0,
    maxBreaths: defaultMaxBreaths,
    results,
    completed: 0
  };
}

export function halfTicksForSpeed(speed: number): number {
  const level = Math.min(8, Math.max(1, speed));
  return halfTicks[level - 1];
}

// Round the scaled delta away from zero like the original BreathLerpInt.
function lerpInt(
  start: number,
  end: number,
  numerator: number,
  denominator: number
): number {
  let scaled = (end - start) * numerator;
  if (scaled >= 0) {
    scaled += denominator / 2;
  } else {
    scaled -= denominator / 2;
  }
  return start + Math.trunc(scaled / denominator);
}

export function effectiveHalfTicks(session: BreathSession): number {
  const target = halfTicksForSpeed(session.speedLevel);
  if (session.progressiveSpeed === 0 || session.round !== 0) {
    return target;
  }
  let startSpeed = session.progressiveStartSpeed;
  if (startSpeed < 1) {
    startSpeed = 1;
  }
  if (startSpeed > session.speedLevel) {
    startSpeed = session.speedLevel;
  }
  if (session.count < 5) {
    return halfTicksForSpeed(startSpeed);
  }
  if (session.count >= 10) {
    return target;
  }
  return lerpInt(halfTicksForSpeed(startSpeed), target, session.count - 4, 5);
}

// 0..100: the first half fills on the inhale, the second on the exhale.
export function breathProgress(session: BreathSession, fraction: number): number {
  if (session.phase !== phaseBreathe) {
    return 0;
  }
  const ticks = effectiveHalfTicks(session);
  if (ticks <= 0) {
    return 0;
  }
  let amount = (session.breathFrame + fraction) / ticks;
  if (amount < 0) {
    amount = 0;
  }
  if (amount > 1) {
    amount = 1;
  }
  return session.dir === 0 ? amount * 50 : 50 + amount * 50;
}

export function pauseSecondsFor(session: BreathSession): number {
  return session.round === 0 ? 3 : session.pauseSeconds;
}

// The display counts the current breath from one. Retention counts up and
// timed phases count down, including the recovery inhale and final release.
export function breathCounter(
  session: BreathSession,
  fraction: number,
  seconds: boolean
): number {
  if (session.phase === phaseStarting) {
    return Math.max(0, pauseSecondsFor(session) - Math.floor(session.sectick / 60));
  }
  if (session.phase === phaseHold) return session.count;
  if (session.phase === phaseRecover && session.r >= session.rmax) {
    return Math.max(0, 15 - session.count);
  }
  if (session.phase === phaseBreathe && !seconds) return session.count + 1;
  const length =
    session.phase === phaseBreathe ? effectiveHalfTicks(session) : session.breathHalfTicks;
  return Math.max(1, Math.ceil((length - session.breathFrame - fraction) / 60));
}

function smoothstep(value: number): number {
  let amount = value;
  if (amount < 0) {
    amount = 0;
  }
  if (amount > 1) {
    amount = 1;
  }
  return amount * amount * (3 - 2 * amount);
}

function animatedSpan(
  session: BreathSession,
  span: number,
  frame: number,
  ticks: number
): number {
  if (span <= 0 || ticks <= 0) {
    return 0;
  }
  if (session.breathAnimation === animationLinear) {
    return lerpInt(0, span, frame, ticks);
  }
  return Math.trunc(span * smoothstep(frame / ticks) + 0.5);
}

// The continuous circle radius the view paints; the machine keeps integer
// layout units while the eased curve is sampled for drawing.
export function drawRadius(
  session: BreathSession,
  fraction: number,
  linear = false
): number {
  const span = session.rmax - session.rmin;
  let ticks = session.breathHalfTicks;
  let shrinking = session.phase === phaseNext;
  if (session.phase === phaseBreathe) {
    ticks = effectiveHalfTicks(session);
    shrinking = session.dir !== 0;
  } else if (
    session.phase !== phaseNext &&
    (session.phase !== phaseRecover || session.r >= session.rmax)
  ) {
    return session.r;
  }
  if (span <= 0 || ticks <= 0) {
    return session.r;
  }
  let amount = (session.breathFrame + fraction) / ticks;
  if (amount < 0) {
    amount = 0;
  }
  if (amount > 1) {
    amount = 1;
  }
  if (!linear && session.breathAnimation !== animationLinear) {
    amount = smoothstep(amount);
  }
  if (shrinking) {
    amount = 1 - amount;
  }
  return session.rmin + span * amount;
}

// Carry fractional ticks directly; truncating each step to whole
// milliseconds makes the clock run fast.
export interface ClockStep {
  ticks: number;
  remainder: number;
}

export function clockAdvance(
  seconds: number,
  remainder: number,
  result: ClockStep
): ClockStep {
  let carried = remainder;
  if (!(carried >= 0) || carried >= 1) {
    carried = 0;
  }
  if (!(seconds > 0)) {
    result.ticks = 0;
    result.remainder = carried;
    return result;
  }
  const capped = seconds > 300 ? 300 : seconds;
  const ticks = capped * 60 + carried;
  const whole = Math.floor(ticks + 0.000000001);
  result.ticks = whole;
  result.remainder = Math.max(0, ticks - whole);
  return result;
}

export interface BreathCue {
  session: BreathSession;
  cue: number; // 0 none, 1 inhale start, 2 exhale start
  heldReminder: boolean;
  completed: boolean;
  roundFinished: boolean;
}

export function breathStart(session: BreathSession): BreathSession {
  const pauseTicks = pauseSecondsFor(session) * 60;
  if (pauseTicks <= 0) {
    session.sectick = 0;
    session.phase = phaseBreathe;
    return session;
  }
  session.sectick += 1;
  if (session.sectick < pauseTicks) {
    return session;
  }
  session.sectick = 0;
  session.phase = phaseBreathe;
  return session;
}

export function breathBreathe(session: BreathSession): {
  session: BreathSession;
  cue: number;
} {
  return { session, cue: advanceBreathe(session) };
}

function advanceBreathe(session: BreathSession): number {
  const span = session.rmax - session.rmin;
  const ticks = effectiveHalfTicks(session);
  if (span <= 0 || ticks <= 0) {
    return 0;
  }
  session.breathFrame += 1;
  if (session.breathFrame > ticks) {
    session.breathFrame = ticks;
  }
  const eased = animatedSpan(session, span, session.breathFrame, ticks);
  if (session.dir === 0) {
    session.r = session.rmin + eased;
  } else {
    session.r = session.rmax - eased;
  }
  let cue = 0;
  if (session.breathFrame >= ticks) {
    session.breathFrame = 0;
    if (session.dir === 0) {
      session.dir = 1;
      session.r = session.rmax;
      cue = 2; // the inhale finished, the exhale starts
    } else {
      session.dir = 0;
      session.r = session.rmin;
      session.count += 1;
      cue = 1; // the exhale finished, the inhale starts
    }
  }
  if (session.count >= session.maxBreaths) {
    session.count = 0;
    session.phase = phaseHold;
  }
  return cue;
}

export function breathHold(
  session: BreathSession,
  reminderInterval: number
): {
  session: BreathSession;
  reminder: boolean;
} {
  return { session, reminder: advanceHold(session, reminderInterval) };
}

function advanceHold(session: BreathSession, reminderInterval: number): boolean {
  session.sectick += 1;
  if (session.sectick < 60) {
    return false;
  }
  session.sectick = 0;
  session.count += 1;
  // Reminders follow the elapsed hold in 30 or 60 second buckets.
  if (reminderInterval === 30 || reminderInterval === 60) {
    const bucket = Math.floor(session.count / reminderInterval);
    if (bucket > 0 && session.count % reminderInterval === 0) {
      return true;
    }
  }
  return false;
}

export function breathRecover(session: BreathSession): BreathSession {
  const span = session.rmax - session.rmin;
  if (span <= 0 || session.breathHalfTicks <= 0) {
    return session;
  }
  if (session.r < session.rmax) {
    session.breathFrame += 1;
    if (session.breathFrame > session.breathHalfTicks) {
      session.breathFrame = session.breathHalfTicks;
    }
    const eased = animatedSpan(
      session,
      span,
      session.breathFrame,
      session.breathHalfTicks
    );
    session.r = session.rmin + eased;
    if (session.breathFrame >= session.breathHalfTicks) {
      session.breathFrame = 0;
      session.sectick = 0;
      session.r = session.rmax;
    }
    return session;
  }
  session.sectick += 1;
  if (session.sectick < 60) {
    return session;
  }
  session.sectick = 0;
  session.count += 1;
  if (session.count === 15) {
    session.count = 0;
    session.breathFrame = 0;
    session.phase = phaseNext;
  }
  return session;
}

export function breathNext(session: BreathSession): BreathSession {
  const span = session.rmax - session.rmin;
  if (span <= 0 || session.breathHalfTicks <= 0) {
    return session;
  }
  session.breathFrame += 1;
  if (session.breathFrame > session.breathHalfTicks) {
    session.breathFrame = session.breathHalfTicks;
  }
  const eased = animatedSpan(
    session,
    span,
    session.breathFrame,
    session.breathHalfTicks
  );
  session.r = session.rmax - eased;
  if (session.breathFrame >= session.breathHalfTicks) {
    session.breathFrame = 0;
    session.r = session.rmin;
    session.count = 0;
    if (session.round < session.maxRounds - 1) {
      session.round += 1;
      session.phase = phaseStarting;
    } else {
      session.completed = 1;
      session.phase = phaseStarting;
    }
  }
  return session;
}

export function emptyBreathCue(session: BreathSession): BreathCue {
  return {
    session,
    cue: 0,
    heldReminder: false,
    completed: false,
    roundFinished: false
  };
}

// One 60 Hz tick. CUES carry the half-breath sounds, ROUNDFINISHED marks
// the recover phase entry after a hold, and COMPLETED marks the session.
export function breathStep(
  session: BreathSession,
  reminderInterval: number,
  result: BreathCue
): BreathCue {
  result.session = session;
  result.cue = 0;
  result.heldReminder = false;
  result.completed = false;
  result.roundFinished = false;
  if (session.completed !== 0) {
    return result;
  }
  if (session.phase === phaseStarting) {
    result.session = breathStart(session);
    return result;
  }
  if (session.phase === phaseBreathe) {
    result.cue = advanceBreathe(session);
    return result;
  }
  if (session.phase === phaseHold) {
    result.heldReminder = advanceHold(session, reminderInterval);
    return result;
  }
  if (session.phase === phaseRecover) {
    result.roundFinished = session.r === session.rmin;
    result.session = breathRecover(session);
    return result;
  }
  if (session.phase === phaseNext) {
    result.session = breathNext(session);
    result.completed = result.session.completed !== 0;
    return result;
  }
  return result;
}

// The Breath action: record the hold, then recover.
export function breathEndHold(session: BreathSession): BreathSession {
  if (session.round >= 0 && session.round < maxRounds) {
    session.results[session.round] = session.count;
  }
  session.count = 0;
  session.phase = phaseRecover;
  session.r = session.rmin;
  session.breathFrame = 0;
  session.breathtick = 0;
  session.sectick = 0;
  return session;
}

// Back during a phase keeps the phase but restarts its clock when some of
// the phase has already run (the original WhmRestartPhase).
export function breathRestartsPhase(session: BreathSession): boolean {
  if (session.phase === phaseStarting) {
    return session.sectick >= 60;
  }
  if (
    session.phase === phaseBreathe ||
    session.phase === phaseHold ||
    session.phase === phaseRecover
  ) {
    return session.count > 0;
  }
  return false;
}

export function breathRestartPhase(session: BreathSession): BreathSession {
  session.dir = 0;
  session.r = session.rmin;
  session.breathFrame = 0;
  session.breathtick = 0;
  session.sectick = 0;
  session.halftick = 0;
  session.count = 0;
  return session;
}

// Manual controls use the same phase transitions as timed playback. Going
// back through a hold invalidates its result and any later rounds.
export function breathSeek(session: BreathSession, forward: boolean): void {
  if (session.completed) {
    return;
  }
  const phase = session.phase;
  if (forward) {
    if (phase === phaseHold) {
      breathEndHold(session);
      return;
    }
    if (phase === phaseNext) {
      session.breathFrame = session.breathHalfTicks - 1;
      breathNext(session);
      return;
    }
    breathRestartPhase(session);
    session.phase =
      phase === phaseStarting
        ? phaseBreathe
        : phase === phaseBreathe
          ? phaseHold
          : phaseNext;
    if (session.phase === phaseNext) {
      session.r = session.rmax;
    }
    return;
  }
  const restart = breathRestartsPhase(session);
  breathRestartPhase(session);
  if (restart && phase !== phaseBreathe && phase !== phaseHold) {
    return;
  }
  if (!restart && phase === phaseNext) {
    session.phase = phaseRecover;
    session.r = session.rmax;
    session.count = 14;
    return;
  }
  if (!restart && phase === phaseRecover) {
    session.phase = phaseHold;
    session.count = session.results[session.round];
  }
  for (let i = session.round; i < session.results.length; i++) {
    session.results[i] = 0;
  }
  if (restart || phase === phaseRecover) {
    return;
  }
  if (phase === phaseHold) {
    session.phase = phaseBreathe;
  } else if (phase === phaseBreathe && pauseSecondsFor(session) > 0) {
    session.phase = phaseStarting;
  } else if (session.round > 0) {
    session.round--;
    session.phase = phaseNext;
    session.r = session.rmax;
  }
}
