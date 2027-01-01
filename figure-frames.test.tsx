import { signal } from "ziran";
import {
  salutationStart,
  salutationFrame,
  SalutationRunner
} from "./runners/salutation";
import { taiChiStart, taiChiFrame, TaiChiRunner } from "./runners/taichi";
import { workoutStart, workoutFrame, WorkoutRunner } from "./runners/workout";
import { inPicture } from "./picture-in-picture";
import { Sound, closeSound } from "./customize";
import "./practice.css";

const runner = signal(0);
function frame(time: number) {
  if (runner.value === 1) return salutationFrame(time);
  if (runner.value === 2) return taiChiFrame(time);
  if (runner.value === 3) return workoutFrame(time, () => 0);
  return false;
}
export default (
  <window title="Practice figure frames" w={390} h={780}>
    <main onFrame={frame}>
      <button
        id="salutation"
        onClick={() => {
          salutationStart();
          runner.value = 1;
        }}
      >
        Salutation
      </button>
      <button
        id="taichi"
        onClick={() => {
          taiChiStart();
          runner.value = 2;
        }}
      >
        Tai Chi
      </button>
      <button
        id="workout"
        onClick={() => {
          workoutStart();
          runner.value = 3;
        }}
      >
        Workout
      </button>
      <button
        id="workout-short"
        onClick={() => {
          workoutStart(1);
          runner.value = 3;
        }}
      >
        Short
      </button>
      <button
        id="picture"
        onClick={() => {
          inPicture.value = !inPicture.value;
        }}
      >
        Picture
      </button>
      {runner.value === 1 ? (
        <SalutationRunner
          locale={() => 0}
          sound={() => <Sound practice="sunsalutation" locale={() => 0} live />}
          closeSound={closeSound}
        />
      ) : runner.value === 2 ? (
        <TaiChiRunner locale={() => 0} />
      ) : runner.value === 3 ? (
        <WorkoutRunner locale={() => 0} dark={() => false} />
      ) : null}
    </main>
  </window>
);
