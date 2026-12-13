import type { Resource } from "ziran";
import taichiPosture from "./lessons/taichi-posture.webp";
import taichiWarmUp from "./lessons/taichi-warm-up.webp";
import taichiStandingMeditation from "./lessons/taichi-standing-meditation.webp";
import taichiStances from "./lessons/taichi-stances.webp";
import taichiStepping from "./lessons/taichi-stepping.webp";
import taichiHandShapes from "./lessons/taichi-hand-shapes.webp";
import taichiLesson1 from "./lessons/taichi-lesson-1.webp";
import taichiLesson2 from "./lessons/taichi-lesson-2.webp";
import taichiLesson3 from "./lessons/taichi-lesson-3.webp";
import taichiLesson4 from "./lessons/taichi-lesson-4.webp";
import taichiLesson5 from "./lessons/taichi-lesson-5.webp";
import taichiLesson6 from "./lessons/taichi-lesson-6.webp";
import taichiLesson7 from "./lessons/taichi-lesson-7.webp";
import taichiLesson8 from "./lessons/taichi-lesson-8.webp";
import taichiFullForm from "./lessons/taichi-full-form.webp";
import astralFoundation from "./lessons/astral-foundation.webp";
import astralCurrent from "./lessons/astral-current.webp";
import astralElevator from "./lessons/astral-elevator.webp";
import astralSpin from "./lessons/astral-spin.webp";
import astralRope from "./lessons/astral-rope.webp";
import astralRollOut from "./lessons/astral-roll-out.webp";

// Artwork for the lesson choosers. Each function maps a stable content id
// to its illustration; an id without artwork shows a plain tile.

const taiChi: [string, Resource][] = [
  ["foundations/standing-posture", taichiPosture],
  ["foundations/neck", taichiWarmUp],
  ["foundations/hug-the-tree", taichiStandingMeditation],
  ["foundations/horse-stance", taichiStances],
  ["foundations/forward-stepping", taichiStepping],
  ["foundations/palm", taichiHandShapes],
  ["lesson-1/all", taichiLesson1],
  ["lesson-2/all", taichiLesson2],
  ["lesson-3/all", taichiLesson3],
  ["lesson-4/all", taichiLesson4],
  ["lesson-5/all", taichiLesson5],
  ["lesson-6/all", taichiLesson6],
  ["lesson-7/all", taichiLesson7],
  ["lesson-8/all", taichiLesson8],
  ["full/normal", taichiFullForm]
];

const astral: [string, Resource][] = [
  ["bruce_foundation_touch", astralFoundation],
  ["bruce_full_body_current", astralCurrent],
  ["bruce_elevator_trance", astralElevator],
  ["bruce_spin_loosening", astralSpin],
  ["bruce_rope_exit", astralRope],
  ["bruce_roll_out_exit", astralRollOut]
];

// In the order of exerciseNames in runners/workout_rules.ts.
const workout: (Resource | undefined)[] = [
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined
];

function find(list: [string, Resource][], id: string): Resource | undefined {
  for (let index = 0; index < list.length; index++) {
    if (list[index][0] === id) {
      return list[index][1];
    }
  }
  return undefined;
}

/** `id` is the course id of the lesson's first item, such as lesson-1/all. */
export function taiChiLessonArt(id: string): Resource | undefined {
  return find(taiChi, id);
}

/** `id` is the practice id from the Astral catalogue. */
export function astralLessonArt(id: string): Resource | undefined {
  return find(astral, id);
}

export function workoutExerciseArt(exercise: number): Resource | undefined {
  return workout[exercise];
}
