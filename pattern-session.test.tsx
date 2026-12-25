import { canSavePattern } from "./runners/pattern-actions";
import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startExercise } from "./view";
import { screen, snapshot, startPractice } from "./state";
import { countFontSize } from "./runners/pattern-face";
import { patternShowsTimer } from "./runners/patterns";
import { numberSetting } from "./settings";

if (documents("practice").read("isolated-test").text !== "1")
  throw "Run tests/minimize-button.py pattern-session";
if (
  countFontSize(240, false) !== 36 ||
  countFontSize(240, true) !== 40 ||
  countFontSize(112, false) !== 16
)
  throw "Invalid countdown sizing";
if (canSavePattern(59) || !canSavePattern(60)) throw "Invalid save threshold";
const pump = startPractice();
const steps = [
  "start",
  "pause",
  "skip",
  "back",
  "pause",
  "config",
  "preset-cycle",
  "show-timer",
  "duration-plus",
  "config-done",
  "exit",
  "exit-cancel",
  "exit",
  "exit-discard",
  "home"
];
let step = 0;
let since = Date.now();
function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data || step >= steps.length) return changed;
  const elapsed = Date.now() - since;
  if (elapsed < 850) return true;
  const action = steps[step];
  print("STEP " + action);
  if (action === "start") {
    if (!startExercise("patterns")) throw "Cannot start patterns";
  } else if (action === "home") {
    if (screen.value !== "home") {
      if (elapsed < 6000) return true;
      throw "Discard did not return home";
    }
    print("DONE all");
  } else {
    const id = "practice-patterns-" + action;
    const box = bounds(id);
    if (!box || box.width <= 0 || box.height <= 0) {
      if (elapsed < 6000) return true;
      throw "Missing " + id;
    }
    if (
      step === 1 &&
      (!bounds("practice-patterns-circle") || !bounds("practice-patterns-cycle"))
    )
      throw "No pattern face or cycle";
    if (step === 7 && numberSetting("patterns_preset", 0, 0, 4) !== 1)
      throw "Preset did not change";
    if (action === "duration-plus" && !patternShowsTimer(1))
      throw "Timer did not change";
    if (action === "config-done" && numberSetting("patterns_minutes", 5, 0, 120) !== 10)
      throw "Duration did not change";
    if (action === "exit" && !bounds("practice-patterns-timer")) throw "Timer missing";
    if (action === "exit-cancel" && bounds("practice-patterns-exit-save"))
      throw "Save offered before one minute";
    print(
      "CLICK " +
        id +
        " " +
        Math.round(box.x + box.width / 2) +
        " " +
        Math.round(box.y + box.height / 2)
    );
  }
  step++;
  since = Date.now();
  return true;
}
export default (
  <window title="Pattern session test" w={390} h={844}>
    <App frame={frame} locale={() => 0} />
  </window>
);
