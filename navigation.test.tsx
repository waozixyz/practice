import { bounds, print } from "ziran";
import { accountSession } from "waozi/entity/profile";
import { documents } from "ziran/storage/documents";
import { App, practiceBack, startExercise } from "./view";
import { activeAccount, discardSession, result, writeStatus, practiceService, saveSession, screen, snapshot, startPractice } from "./state";
import { salutationLeave, salutationProgress, salutationRestore } from "./runners/salutation";
import { trackProgress } from "./picture-progress";
import { practiceAccount } from "./account";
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
    if (!startExercise("sunsalutation")) throw "Signed-in Sun Salutation did not open";
    const progress = salutationProgress();
    progress.startedAt = 1797700100;
    progress.guide.phase = 1;
    progress.state.repetition = 1;
    if (!salutationRestore(progress)) throw "Could not resume the second round";
    trackProgress(5000, false, salutationProgress);
    salutationLeave();
    phase++;
  } else if (phase === 6 && writeStatus.value !== "unavailable") {
    const id = result.value?.sessionId;
    if (!id || writeStatus.value !== "ok") throw "Offline Sun Salutation save failed";
    const reopened = practiceAccount(documents("practice"), { owner, node });
    const saved = reopened.read().data?.days.some(day =>
      day.id === id && day.activity === 2 && day.rounds[0] === 1);
    if (!saved || !reopened.store.uploads(20).writes.some(row => row.id === id))
      throw "Missing durable session or signed outbox entry";
    if (!bounds("practice-results-discard")) return changed;
    discardSession(id);
    phase++;
  } else if (phase === 7 && screen.value === "home") {
    const reopened = practiceAccount(documents("practice"), { owner, node });
    if (reopened.read().data?.days.length !== 1) throw "Offline discard lost another session";
    print("PASS signed-in offline Sun Salutation save, outbox and discard");
    if (open(node) !== '{"status":"ok"}') throw "Linked open failed";
    phase++;
  } else if (phase === 8 && bounds("practice-meditation-exit")) {
    if (!practiceBack()) throw "Back failed";
    phase++;
  } else if (phase === 9 && bounds("practice-meditation-exit-discard")) {
    print("PASS linked meditation and back");
    operation = peer.signOut(owner);
    phase++;
  } else if (phase === 11 && !activeAccount.value && data && data.days.length) {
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
