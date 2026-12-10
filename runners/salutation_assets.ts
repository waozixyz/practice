import {
  frameDirectories,
  frameSources,
  stepFrames,
  stepX,
  stepY,
  stepW,
  stepH
} from "../content/salutation-data";
import {
  phaseIntro,
  phaseRounds,
  salutationBreathSeconds,
  salutationOtherSide
} from "./salutation_rules";
import type { SalutationState, SalutationGuide } from "./salutation_rules";

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Math.floor(value)));
}

/** The original transition occupies at most three quarters of a breath;
    the final 30 frames let the hair settle before holding the pose. */
export function salutationFrameIndex(
  ticks: number,
  breathTicks: number,
  frames: number
): number {
  if (frames <= 1) {
    return 0;
  }
  const transition = Math.max(1, Math.min(360, Math.floor((breathTicks * 3) / 4)));
  ticks = Math.max(0, ticks);
  return Math.min(
    frames - 1,
    ticks < transition
      ? Math.floor((ticks * 90) / transition) - 1
      : 89 + Math.floor((ticks - transition) / 2)
  );
}

export function salutationFramePath(set: number, step: number, index: number): string {
  set = clamp(set, 0, 3);
  step = clamp(step, 0, 11);
  index = clamp(index, 0, stepFrames[step] - 1);
  const perCharacter = 1321;
  const timeline = set * perCharacter + (step > 0 ? 1 + (step - 1) * 120 + index : 0);
  let stored = frameSources[timeline];
  set = Math.floor(stored / perCharacter);
  stored %= perCharacter;
  step = stored > 0 ? 1 + Math.floor((stored - 1) / 120) : 0;
  index = stored > 0 ? (stored - 1) % 120 : 0;
  const pose = step + 1,
    frame = index + 1;
  return (
    frameDirectories[set] +
    (pose < 10 ? "0" : "") +
    String(pose) +
    "-" +
    (frame < 100 ? "0" : "") +
    (frame < 10 ? "0" : "") +
    String(frame) +
    ".png"
  );
}

export interface SalutationPicture {
  path: string;
  pose: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function salutationPicture(
  state: SalutationState,
  guide: SalutationGuide
): SalutationPicture {
  const set = state.character + (salutationOtherSide(state) ? 2 : 0);
  let step =
    guide.phase === phaseIntro ? 0 : guide.phase === phaseRounds ? state.step : 11;
  let frame =
    guide.phase === phaseRounds
      ? salutationFrameIndex(
          state.stepTicks,
          salutationBreathSeconds(state) * 60,
          stepFrames[step]
        )
      : stepFrames[step] - 1;
  if (frame < 0 && step > 0) {
    step--;
    frame = stepFrames[step] - 1;
  }
  const pose = set * 12 + step;
  return {
    path: salutationFramePath(set, step, frame),
    pose,
    x: stepX[pose],
    y: stepY[pose],
    width: stepW[pose],
    height: stepH[pose]
  };
}
