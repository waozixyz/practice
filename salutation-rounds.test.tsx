import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startAhead } from "./view";
import { goHome, result, screen, snapshot, startPractice } from "./state";

// "tests/minimize-button.py salutation-rounds" clicks what each CLICK line names.
if (documents("practice").read("isolated-test").text !== "1") {
  throw "Run tests/minimize-button.py salutation-rounds";
}
const pump = startPractice();
const skip = "practice-salutation-skip";
const open = "practice-salutation-config";
const fewer = "practice-salutation-rounds-minus";
const more = "practice-salutation-rounds-plus";
const done = "practice-salutation-config-done";

function skips(count: number): string[] {
  return new Array<string>(count).fill(skip);
}

// The intro and the first round take 13 skips, a later round 11 and one more to
// go on. The app starts with 2 rounds and remembers the number chosen.
const runs = [
  { name: "2 rounds to begin with", clicks: skips(25), rounds: 2 },
  {
    name: "2 rounds chosen in the second",
    clicks: [open, more, done, ...skips(13), open, fewer, done, ...skips(12)],
    rounds: 2
  },
  {
    name: "2 rounds chosen in the third",
    clicks: [open, more, done, ...skips(24), open, fewer, done, ...skips(2)],
    rounds: 2
  },
  {
    name: "left in the second round",
    clicks: [...skips(13), "practice-salutation-exit", "practice-salutation-exit-exit"],
    rounds: 1
  }
];
let run = 0;
let at = -1;
let since = Date.now();

function click(id: string): void {
  const box = bounds(id);
  if (!box) {
    throw runs[run].name + ": no " + id + " at " + String(at);
  }
  print(
    "CLICK " +
      id +
      " " +
      Math.round(box.x + box.width / 2) +
      " " +
      Math.round(box.y + box.height / 2)
  );
}

function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data || run === runs.length || Date.now() - since < 450) {
    return changed;
  }
  since = Date.now();
  const { name, clicks, rounds } = runs[run];
  if (at < 0) {
    const start = startAhead();
    if (start === undefined) {
      throw name + ": the home page is gone";
    }
    if (start.id !== "sunsalutation") {
      click("practice-kinds-tab-2");
      return true;
    }
    start.show();
    since += 2000;
    at = 0;
    return true;
  }
  if (at < clicks.length) {
    click(clicks[at]);
    at++;
    return true;
  }
  if (screen.value !== "results") {
    throw name + ": no results, but " + screen.value;
  }
  const found = result.value?.rounds[0];
  if (found !== rounds || result.value?.details.repetitions !== rounds) {
    throw name + ": " + String(found) + " rounds";
  }
  if (result.value?.sessionId === "") {
    throw name + ": not saved";
  }
  print("PASS " + name);
  goHome();
  run++;
  at = -1;
  if (run === runs.length) {
    print("DONE all");
  }
  return true;
}

export default (
  <window title="Practice salutation rounds test" w={390} h={844}>
    <div onFrame={frame}>
      <App frame={() => false} locale={() => 0} />
    </div>
  </window>
);
