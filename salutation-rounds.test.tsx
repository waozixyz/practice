import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startAhead } from "./view";
import { goHome, result, screen, snapshot, startPractice, writeStatus } from "./state";

// "tests/minimize-button.py salutation-rounds" clicks what each CLICK line names.
if (documents("practice").read("isolated-test").text !== "1") {
  throw "Run tests/minimize-button.py salutation-rounds";
}
const pump = startPractice();
const exit = "practice-salutation-exit";
const save = exit + "-save";
const discard = exit + "-discard";
const cancel = exit + "-cancel";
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
const runs: { name: string; clicks: string[]; rounds: number; seconds?: number; rest?: number }[] = [
  { name: "2 rounds to begin with", clicks: skips(25), rounds: 2 },
  // The closing rest is two breaths of 8 seconds and ends without a click.
  { name: "the closing rest runs out", clicks: skips(24), rounds: 2, rest: 18000 },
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
    clicks: [...skips(13), exit, save],
    rounds: 1
  },
  {
    name: "save two of three",
    clicks: [open, more, done, ...skips(24), exit, save],
    rounds: 2,
    seconds: 188
  },
  { name: "discard two of three", clicks: [...skips(24), exit, discard], rounds: 0 },
  { name: "restart with no completed rounds", clicks: [exit, discard], rounds: 0 },
  {
    name: "cancel at two of three and finish normally",
    clicks: [...skips(24), exit, cancel, ...skips(12)],
    rounds: 3,
    seconds: 260
  }
];
const saved: string[] = [];
let run = 0;
let at = -1;
let since = Date.now();
let savingSince = 0;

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
    const action = clicks[at];
    if (action === save || action === discard || action === cancel) {
      const hasRounds = clicks.includes(skip);
      if (!!bounds(save) !== hasRounds || !!bounds(exit + "-summary") !== hasRounds) {
        throw name + ": wrong exit options";
      }
    }
    click(action);
    at++;
    if (at === clicks.length) since += runs[run].rest ?? 0;
    return true;
  }
  const summary = result.value;
  const history = snapshot.value.data.days;
  if (rounds === 0) {
    if (screen.value !== "home" || summary) throw name + ": discard left a result";
  } else {
    if (screen.value !== "results" || !summary || !summary.sessionId) throw name + ": no saved result";
    // A session ID is allocated before the asynchronous receipt is settled.
    if (writeStatus.value === "unavailable") {
      if (savingSince === 0) savingSince = Date.now();
      if (Date.now() - savingSince > 5000) throw name + ": save still pending";
      return changed;
    }
    savingSince = 0;
    if (writeStatus.value !== "ok") throw name + ": save failed";
    const row = history.find((item) => item.id === summary.sessionId);
    const seconds = runs[run].seconds ?? summary.details.duration_seconds;
    if (!row) throw name + ": saved session missing from history";
    if (row.rounds[0] !== rounds || row.details.repetitions !== rounds ||
        row.details.duration_seconds !== seconds || summary.rounds[0] !== rounds ||
        summary.details.repetitions !== rounds || summary.details.duration_seconds !== seconds) {
      throw name + " incorrect rounds or duration " + JSON.stringify({
        rounds, seconds, stored: row.details, result: summary.details,
        storedRounds: row.rounds, resultRounds: summary.rounds
      });
    }
    saved.push(summary.sessionId);
  }
  if (history.length !== saved.length || saved.some((id) => !history.some((row) => row.id === id))) {
    throw name + ": history changed unexpectedly";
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
