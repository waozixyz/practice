import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startAhead } from "./view";
import { configured, screen, snapshot, startPractice } from "./state";

// "tests/minimize-button.py start-ahead" clicks what each CLICK line names.
if (documents("practice").read("isolated-test").text !== "1") {
  throw "Run tests/minimize-button.py start-ahead";
}
const pump = startPractice();

// Every card, from the first kind to the last.
const cards = [
  "whm",
  "meditation",
  "patterns",
  "astral_projection",
  "sunsalutation",
  "taichi",
  "workout",
  "workout-short",
  "workout-custom"
];
const pages = [
  "practice-whm-stage",
  "practice-meditation-exit",
  "practice-patterns-exit",
  "practice-session-back",
  "practice-salutation-exit",
  "practice-session-back",
  "practice-session-back",
  "practice-session-back",
  "practice-session-back"
];
const kinds: Record<string, number> = {
  sunsalutation: 2,
  taichi: 3,
  workout: 4
};
let at = 0;
let since = Date.now();
let clicked = false;
let back: (() => void) | undefined;

function click(id: string): void {
  const box = bounds(id);
  if (!box) {
    throw "No " + id;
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
  if (back !== undefined) {
    // The page is up, as when a host builds it ahead.
    if (!bounds(pages[at])) {
      if (Date.now() - since > 5000) {
        throw cards[at] + ": no " + pages[at];
      }
      return true;
    }
    back();
    back = undefined;
    if (screen.value !== "home" || configured.value !== "") {
      throw cards[at] + ": the home page did not come back";
    }
    if (snapshot.value.data?.days.length) {
      throw cards[at] + ": a session was saved";
    }
    print("PASS " + cards[at]);
    at++;
    clicked = false;
    since = Date.now();
    if (at === cards.length) {
      print("DONE all");
    }
    return true;
  }
  if (!snapshot.value.data || at === cards.length || Date.now() - since < 1200) {
    return changed;
  }
  const card = cards[at];
  const start = startAhead();
  if (start === undefined) {
    throw card + ": the home page is gone";
  }
  if (start.id !== card) {
    if (clicked && Date.now() - since < 5000) {
      return changed;
    }
    if (clicked) {
      throw card + ": the card in view is " + start.id;
    }
    const kind = kinds[card];
    click(
      kind === undefined
        ? "practice-home-carousel-next"
        : "practice-kinds-tab-" + String(kind)
    );
    clicked = true;
    since = Date.now();
    return true;
  }
  back = start.show();
  if (screen.value !== "runner" || configured.value === "") {
    throw card + ": its page did not open";
  }
  since = Date.now();
  return true;
}

export default (
  <window title="Practice start ahead test" w={390} h={844}>
    <div onFrame={frame}>
      <App frame={() => false} locale={() => 0} />
    </div>
  </window>
);
