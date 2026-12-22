import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startExercise } from "./view";
import { screen, snapshot, startPractice } from "./state";

// tests/minimize-button.py settings-back clicks what each CLICK line names.
if (documents("practice").read("isolated-test").text !== "1") throw "Run tests/minimize-button.py settings-back";
const pump = startPractice();
const sessions = [
  ["patterns", "patterns"], ["whm", "whm"], ["meditation", "meditation"],
  ["sunsalutation", "salutation"]
];
let at = 0;
let step = 0;
let since = Date.now();

function click(id: string): void {
  const box = bounds(id);
  if (!box) throw "No " + id;
  if (box.width < 44 || box.height < 44) throw id + " is too small to tap";
  print(
    "CLICK " + id + " " + Math.round(box.x + box.width / 2) + " " +
      Math.round(box.y + box.height / 2)
  );
}

function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data || at === sessions.length) return changed;
  if (Date.now() - since < 900) return true;
  const key = sessions[at][0], id = "practice-" + sessions[at][1] + "-config";
  const open = !!bounds(id + "-back");
  if (step === 0 && !startExercise(key)) throw key + " did not open";
  if (step === 1) click(id);
  if (step === 2) {
    if (!open && Date.now() - since < 20000) return true;
    click(id + "-back");
  }
  if (step === 3) {
    if (open && Date.now() - since < 20000) return true;
    if (open) throw key + ": the arrow did not close the settings";
    if (screen.value === "home") throw key + ": the arrow left the session";
    print("PASS " + key);
    screen.value = "home";
    if (++at === sessions.length) print("DONE all");
  }
  step = (step + 1) % 4;
  since = Date.now();
  return true;
}

export default (
  <window title="Practice settings back test" w={390} h={844}>
    <App frame={frame} locale={() => 0} />
  </window>
);
