import { bounds, print } from "ziran";
import { accountSession } from "waozi/entity/profile";
import { documents } from "ziran/storage/documents";
import { App, practiceBack, startExercise } from "./view";
import { activeAccount, practiceService, saveSession, screen, snapshot, startPractice } from "./state";
import { emptyDetails } from "./sessions";

if (documents("practice").read("isolated-test").text !== "1") throw "Run tests/navigation.py";
const pump = startPractice();
let operation: { poll: () => { ok: true; owner: string } | { ok: false; error: string } | undefined } | undefined;
let phase = 0, owner = "", node = "";

function open(origin: string): string {
  return practiceService(JSON.stringify({
    endpoint: "habits.v1.links.open",
    scope: { owner, node: origin },
    request: JSON.stringify({ source: 1, id: "exercise_meditation", local_date: 20261220 })
  }));
}

function frame(): boolean {
  const changed = pump();
  const data = snapshot.value.data;
  const peer = accountSession()?.store;
  if (!peer) return changed;
  if (phase === 0 && data && peer.ready() && bounds("practice-profile")) {
    if (activeAccount.value || data.days.length) throw "Expected empty guest storage";
    if (!saveSession(0, 1797700000, [31], emptyDetails())) throw "Guest write failed";
    phase++;
  } else if (phase === 1 && data && data.days.length) {
    if (!startExercise("whm")) throw "Guest navigation failed";
    phase++;
  } else if (phase === 2 && bounds("practice-whm-stage")) {
    print("PASS guest runner");
    operation = peer.create("", false);
    phase++;
  } else if (operation) {
    const result = operation.poll();
    if (!result) return changed;
    if (!result.ok) throw "Local account operation failed";
    operation = undefined;
    if (phase === 3) owner = result.owner;
    phase++;
  } else if (phase === 4 && activeAccount.value && data) {
    if (activeAccount.value.owner !== owner || data.days.length || screen.value !== "home")
      throw "Guest state crossed into account";
    node = activeAccount.value.node;
    if (open(node + "/wrong") !== '{"status":"unavailable"}') throw "Wrong node accepted";
    if (!saveSession(0, 1797700000, [47], emptyDetails())) throw "Account write failed";
    phase++;
  } else if (phase === 5 && data && data.days.length) {
    const read = practiceService(JSON.stringify({
      endpoint: "habits.v1.links.read", scope: { owner, node }, request: "{}"
    }));
    if (!read.includes('"rounds":[47]') || read.includes('"rounds":[31]'))
      throw "Provider returned the wrong history";
    if (open(node) !== '{"status":"ok"}') throw "Linked open failed";
    phase++;
  } else if (phase === 6 && bounds("practice-meditation-exit")) {
    if (!practiceBack()) throw "Back failed";
    phase++;
  } else if (phase === 7 && bounds("practice-meditation-exit-discard")) {
    print("PASS linked meditation and back");
    operation = peer.signOut(owner);
    phase++;
  } else if (phase === 9 && !activeAccount.value && data && data.days.length) {
    if (screen.value !== "home" || open(node) !== '{"status":"unavailable"}')
      throw "Stale account retained";
    print("PASS navigation and account isolation");
    phase++;
  } else return changed;
  print("Navigation phase " + phase);
  return true;
}

export default (
  <window title="Practice navigation test" w={720} h={760}>
    <App frame={frame} locale={() => 0} />
  </window>
);
