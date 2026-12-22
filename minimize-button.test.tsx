import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { expandMiniPlayer, miniHidden, miniPlayer, setMiniPlayerHost } from "./picture-in-picture";
import { App, startExercise } from "./view";
import { setFlagSetting } from "./settings";
import { screen, snapshot, startPractice } from "./state";

// tests/minimize-button.py clicks what each CLICK line names.
if (documents("practice").read("isolated-test").text !== "1") throw "Run tests/minimize-button.py";
const pump = startPractice();
// As inside Breeze, which floats a minimized session itself.
setMiniPlayerHost(() => undefined);

const keys = [
  "whm", "meditation", "patterns", "workout", "taichi", "sunsalutation", "astral_projection"
];
const prefixes = ["whm", "meditation", "patterns", "", "", "salutation", ""];
// "tap" minimizes and comes back, a number waits for that second of the
// session, any other word is a button to press or a setting to change.
const usual = ["tap", "3", "tap", "pause", "tap", "pause", "8", "tap", "off", "tap"];
const plans = [
  usual,
  usual,
  usual,
  // Setup, countdown, exercise, rest, paused, resumed, floating switched off.
  ["tap", "workout-begin", "3", "tap", "18", "tap", "43", "tap", "pause", "tap", "pause", "tap",
   "off", "tap"],
  // Tai Chi and astral projection first ask what to play, in a dialog.
  ["practice-taichi-item-0", "tap", "3", "tap", "off", "tap"],
  usual,
  ["practice-astral-choice-start", "tap", "3", "tap", "off", "tap"]
];
let at = 0;
let next = -1;
let tapped = false;
let since = Date.now();
let started = Date.now();

function click(id: string): boolean {
  const box = bounds(id);
  if (!box) return false;
  print(
    "CLICK " + id + " " + Math.round(box.x + box.width / 2) + " " +
      Math.round(box.y + box.height / 2)
  );
  return true;
}

function button(): string {
  return prefixes[at] === "" ? "practice-minimize" : "practice-" + prefixes[at] + "-minimize";
}

function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data || at === keys.length) return changed;
  // Running pages draw far faster than a click arrives, so wait on the clock.
  if (Date.now() - since < 900) return true;
  const key = keys[at];
  if (next < 0) {
    if (!startExercise(key)) throw key + " did not open";
    next = 0;
    started = Date.now();
    since = Date.now();
    return true;
  }
  const action = plans[at][next];
  if (tapped) {
    // A click can take a while to arrive on a busy page.
    if (!miniPlayer.value && Date.now() - since < 5000) return true;
    if (!miniPlayer.value) throw key + ": the tap did not minimize at " + next;
    if (miniHidden.value) throw key + ": the small window is hidden at " + next;
    expandMiniPlayer();
    tapped = false;
    print("OK " + key + " " + next);
  } else if (action === "tap") {
    if (!click(button())) throw key + ": no minimize button at " + next;
    tapped = true;
    since = Date.now();
    return true;
  } else if (action === "off") {
    setFlagSetting("picture_in_picture", false);
  } else if (action === "pause") {
    const id = key === "workout" ? "workout-pause" : "practice-" + prefixes[at] + "-pause";
    if (!click(id)) print("NOTE " + key + " has no pause button here");
  } else if (action === "workout-begin" || action.startsWith("practice-")) {
    if (!click(action)) throw key + ": no " + action;
    started = Date.now();
  } else if (Date.now() - started < 1000 * Number(action)) {
    return true;
  }
  since = Date.now();
  if (++next === plans[at].length) {
    setFlagSetting("picture_in_picture", true);
    print("PASS " + key);
    screen.value = "home";
    at++;
    next = -1;
    if (at === keys.length) print("DONE all");
  }
  return true;
}

export default (
  <window title="Practice minimize button test" w={390} h={844}>
    <App frame={frame} locale={() => 0} />
  </window>
);
