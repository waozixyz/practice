import { bounds, print, readData, writeData } from "ziran";
import { accountDocuments } from "ziran/storage/accounts";
import { documents } from "ziran/storage/documents";
import { setMiniPlayerHost } from "./picture-in-picture";
import { App, startExercise } from "./view";
import { activeAccount, result, screen, snapshot, startPractice, writeStatus } from "./state";
import { resultTitle } from "./results";
import { t } from "./locale";
import { practiceSettingsScope } from "./settings";
import {
  changeWorkoutCheckpoint, readWorkoutCheckpoint, workoutCheckpointText
} from "./runners/workout_recovery";

// tests/workout-recovery.py runs this several times over one data folder and
// clicks what each CLICK line names. Killing it mid-workout interrupts the run.
const mode = documents("practice").read("recovery-test").text;
if (mode === "") throw "Run tests/workout-recovery.py";
const finishing = mode === "finish" || mode === "finish-full";
const pump = startPractice();
// As inside Breeze, which floats a minimized session itself.
setMiniPlayerHost(() => undefined);
let phase = 0;
let waited = 0;
let heldAt = 0;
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

function draftScope(): string {
  const account = activeAccount.value;
  return JSON.stringify([
    practiceSettingsScope() ?? "", account?.owner ?? "", account?.node ?? ""
  ]);
}

// Leave the interrupted run only where earlier versions kept it.
function moveToOldDraft(): void {
  const scope = draftScope();
  const text = workoutCheckpointText(scope);
  const key = "workout_draft_v1:" + scope;
  expect(text !== "", "No interrupted workout to move");
  expect(readData("practice", key, "") === "", "A new draft was saved in the app data");
  writeData("practice", key, text);
  const drafts = accountDocuments(documents("practice"), { owner: scope, node: "workout" });
  expect(drafts.remove("draft") !== undefined, "Draft was not removed");
  expect(workoutCheckpointText(scope) === text, "Old draft was not read");
}

// Turn the interrupted run into one that ended after 75 seconds.
function endRun(): void {
  const scope = draftScope();
  const text = workoutCheckpointText(scope);
  const saved = readWorkoutCheckpoint(text);
  if (!saved) throw "No interrupted workout to end";
  const data = saved.data;
  let left = 75000;
  data.coverage.played = 0;
  for (let i = 0; i < saved.timeline.steps.length; i++) {
    data.coverage.ready[i] = 0;
    data.coverage.work[i] = Math.min(left, saved.timeline.steps[i].work);
    left -= data.coverage.work[i];
    data.coverage.played += data.coverage.work[i];
  }
  data.finishing = true;
  expect(changeWorkoutCheckpoint(scope, text, data) !== text, "Run did not end");
}

function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data) return changed;
  // Not one frame may say that a stored workout failed to save.
  if (finishing && screen.value === "results") {
    expect(result.value?.sessionId !== "", "A save in progress was shown as failed");
    expect(writeStatus.value === "ok" || writeStatus.value === "unavailable", "Workout save failed");
  }
  if (phase === 0) {
    if (mode === "restart") {
      const draft = readWorkoutCheckpoint(workoutCheckpointText(draftScope()));
      expect(!!draft && draft.data.id === snapshot.value.data.completedWorkout,
        "Commit did not identify the surviving checkpoint");
      expect(snapshot.value.data.days.filter(day => day.id === draft?.data.id).length === 1,
        "Expected one saved session after process death");
    }
    if (mode === "customize") {
      // The app has restarted since each of the two saves.
      const workouts = snapshot.value.data.days.filter((day) => day.activity === 6);
      expect(workouts.length === 2, "Expected both workouts after restart");
      expect(workouts.some((day) => day.details.item === "workout_short" &&
        day.details.title === "3-Minute Workout"), "Missing short workout in history");
      expect(workouts.some((day) => day.details.item === "workout_full" &&
        day.details.title === "7-Minute Workout"), "Missing full workout in history");
    }
    if (finishing) endRun();
    if (mode === "old-draft") moveToOldDraft();
    expect(startExercise(mode === "short" ? "workout-short" : "workout"), "Workout did not open");
    phase = 1;
    return true;
  }
  // Let the new layout settle before reading it.
  // Observe the first receipt and its very next frame. Extra test-driven
  // rebuilds here would hide a missed update of the mounted controls.
  const watchReceipt = finishing && screen.value === "results" && (phase === 11 || phase === 17 || phase === 18);
  if (++waited < 30 && !watchReceipt) return true;
  const asked = !!bounds("workout-resume");
  const playing = !!bounds("workout-pause");
  if ((mode === "start" || mode === "short" || mode === "restart") && phase === 1) {
    expect(!asked, "Asked without an interrupted workout");
    expect(playing && !bounds("workout-begin"), "Preset did not start directly");
    print("DONE started " + mode);
    phase = 10;
  } else if (mode === "old-draft" && phase === 1 && asked) {
    expect(!playing, "Started over a workout from an earlier version");
    print("DONE old draft");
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
  } else if (finishing && phase === 1 && asked) {
    if (click("workout-resume")) phase = 11;
  } else if (finishing && phase === 11 && screen.value === "results" && bounds("practice-result-status")) {
    throw "A short save showed a message";
  } else if (finishing && phase === 11 && screen.value === "results" && writeStatus.value === "ok") {
    const stored = snapshot.value.data.days.filter((day) => day.id === result.value?.sessionId);
    expect(stored.length === 1, "The workout was not stored once");
    const summary = result.value;
    if (!summary) throw "Missing workout results";
    const expected = mode === "finish" ? "3-Minute Workout" : "7-Minute Workout";
    expect(resultTitle(summary, () => t(0, "exercise_workout")) === expected, "Wrong results title: " + expected);
    expect(stored[0].details.title === expected, "Wrong saved title: " + expected);
    // Standalone writes can finish synchronously. Hold this verified
    // receipt for one frame to exercise the embedded pending path too.
    writeStatus.value = "unavailable";
    phase = 18;
  } else if (finishing && phase === 18) {
    // Calling bounds on the hidden face here would register a size
    // observer and force another tree pass when the face appears.
    print("RECEIPT");
    writeStatus.value = "ok";
    phase = 17;
  } else if (finishing && phase === 11 && screen.value === "results") {
    return changed;
  } else if (finishing && phase === 17) {
    print("REVEALED");
    // The first successful receipt should reveal the mounted controls without
    // another event (or a later full rebuild) to make them visible.
    const face = bounds("practice-mood-1");
    expect(!!face && face.width > 0 && face.height > 0, "The saved workout did not reveal its mood picker");
    const offer = bounds("practice-habit-add");
    expect(!offer || !offer.width || !offer.height, "Standalone Practice offered a hosted habit");
    // The same page while a save hangs: silent at first, then a message. A frame has
    // seen the real save end, so its time does not count here.
    writeStatus.value = "unavailable";
    heldAt = Date.now();
    phase = 14;
  } else if (finishing && phase === 14) {
    const shown = !!bounds("practice-result-status");
    expect(writeStatus.value === "unavailable", "The held save was settled");
    expect(!shown || Date.now() - heldAt >= 900, "The message of a slow save came at once");
    if (!shown || !click("practice-results-discard")) return true;
    heldAt = Date.now();
    phase = 15;
  } else if (finishing && phase === 15) {
    expect(screen.value === "results", "Discard worked during a save");
    if (Date.now() - heldAt < 500) return true;
    writeStatus.value = "ok";
    phase = 16;
  } else if (finishing && phase === 16) {
    if (bounds("practice-result-status")) return true;
    if (!bounds("practice-mood-1")) return true;
    expect(
      snapshot.value.data.days.some((day) => day.id === result.value?.sessionId),
      "The workout was discarded during a save"
    );
    if (click("practice-results-done")) phase = 12;
  } else if (finishing && phase === 12 && screen.value === "home") {
    if (mode === "finish") {
      print("DONE kill after commit");
      phase = 10;
      return true;
    }
    expect(startExercise("workout"), "Workout did not open again");
    phase = 13;
  } else if (finishing && phase === 13) {
    expect(!asked && playing, "Asked to save a workout that is stored");
    print("DONE finished once " + mode);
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
