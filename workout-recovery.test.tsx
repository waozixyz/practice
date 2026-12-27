import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { setMiniPlayerHost } from "./picture-in-picture";
import { App, startExercise } from "./view";
import { screen, snapshot, startPractice } from "./state";

// tests/workout-recovery.py runs this several times over one data folder and
// clicks what each CLICK line names. Killing it mid-workout interrupts the run.
const mode = documents("practice").read("recovery-test").text;
if (mode === "") throw "Run tests/workout-recovery.py";
const pump = startPractice();
// As inside Breeze, which floats a minimized session itself.
setMiniPlayerHost(() => undefined);
let phase = 0;
let waited = 0;
let top = 0;
let bottom = 0;

function click(id: string): boolean {
  const box = bounds(id);
  if (!box) return false;
  print(
    "CLICK " + id + " " + Math.round(box.x + box.width / 2) + " " +
      Math.round(box.y + box.height / 2)
  );
  return true;
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw message;
}

function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data) return changed;
  if (phase === 0) {
    expect(startExercise(mode === "short" ? "workout-short" : "workout"), "Workout did not open");
    phase = 1;
    return true;
  }
  // Let the new layout settle before reading it.
  if (++waited < 30) return true;
  const asked = !!bounds("workout-resume");
  const playing = !!bounds("workout-pause");
  if ((mode === "start" || mode === "short") && phase === 1) {
    expect(!asked, "Asked without an interrupted workout");
    expect(playing && !bounds("workout-begin"), "Preset did not start directly");
    print("DONE started " + mode);
    phase = 10;
  } else if (mode === "close" && phase === 1 && asked) {
    expect(!playing, "Started over an interrupted workout");
    print("KEY Escape");
    phase = 2;
  } else if (mode === "close" && phase === 2 && !asked) {
    expect(screen.value === "home", "Closing did not return home");
    expect(startExercise("workout-custom"), "Custom did not open");
    phase = 3;
  } else if (mode === "close" && phase === 3 && asked) {
    if (click("workout-recovery-discard")) phase = 4;
  } else if (mode === "close" && phase === 4 && !asked) {
    expect(!!bounds("workout-builder") && !!bounds("workout-save"), "No custom editor after discard");
    print("DONE closed and discarded");
    phase = 10;
  } else if (mode === "resume" && phase === 1 && asked) {
    if (click("workout-resume")) phase = 5;
  } else if (mode === "resume" && phase === 5 && playing) {
    expect(!asked, "Question left over the running workout");
    expect(!!bounds("practice-minimize"), "No minimize button while running");
    if (click("workout-pause")) phase = 6;
  } else if (mode === "resume" && phase === 6) {
    expect(!!bounds("practice-minimize"), "Pausing removed the minimize button");
    print("DONE resumed");
    phase = 10;
  } else if (mode === "customize" && phase === 1) {
    screen.value = "customize";
    phase = 7;
  } else if (mode === "customize" && phase === 7) {
    const back = bounds("custom-back");
    if (!back) return true;
    expect(!!bounds("custom-sound_volume"), "Workout sound controls missing");
    expect(!bounds("custom-workout_character-0"), "Workout guide picker still visible");
    top = back.y;
    bottom = bounds("custom-done")?.y ?? 0;
    print("SCROLL 195 350");
    phase = 8;
  } else if (mode === "customize" && phase === 8) {
    const back = bounds("custom-back");
    const done = bounds("custom-done");
    print("back " + (back ? back.y : -1) + " done " + (done ? done.y : -1));
    expect(!!done && done.y < bottom, "The page did not scroll");
    // It may move up to the top edge of the window, where it then stays.
    expect(!!back && back.y >= 0 && back.y <= top, "The back button scrolled away");
    print("DONE customize");
    phase = 10;
  } else return true;
  waited = 0;
  return true;
}

export default (
  <window title="Practice workout recovery test" w={390} h={mode === "customize" ? 480 : 760}>
    <App frame={frame} locale={() => 0} />
  </window>
);
