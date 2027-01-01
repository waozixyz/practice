// History stays readable without touching a file that is being saved:
// ziran run pending-read.test.ts
import { print } from "ziran";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/client";
import { practiceAccount } from "./account";
import { workoutCommitted } from "./runners/workout_recovery";
import { emptyDetails } from "./sessions";

function expect(condition: boolean, message: string): void {
  if (!condition) throw message;
}

export function main(): void {
  const saved: Record<string, string> = {};
  let reads = 0, writes = 0;
  let state = "pending";
  const handle: DocumentWrite = {
    done: () => state === "done",
    failed: () => state === "failed",
    conflict: () => state === "conflict"
  };
  let commit = (): void => {};
  const storage: DocumentStorage = {
    ready: () => true,
    failed: () => false,
    read: (name) => {
      reads++;
      const text = saved[name];
      return text === undefined
        ? { ok: true, missing: true, text: "" }
        : { ok: true, missing: false, text };
    },
    write: () => undefined,
    remove: () => undefined,
    removeIf: () => undefined,
    writeIf: (name, text) => {
      writes++;
      commit = () => {
        saved[name] = text;
      };
      return handle;
    }
  };
  const reopen = (owner = "owner") => practiceAccount(storage, { owner, node: "node" });
  const account = reopen();
  const id = "practice-synthetic";
  const create = () => account.create(id, 6, 1700000000, [75], emptyDetails(), 0);
  const days = (): number => {
    const view = account.read();
    return view.status === "ok" && view.data ? view.data.days.length : -1;
  };
  expect(days() === 0, "history starts empty");
  for (const end of ["conflict", "failed", "done"]) {
    state = "pending";
    const count = writes;
    const receipt = create();
    expect(create().status === "unavailable" && writes === count + 1, "one conditional write per attempt");
    expect(!workoutCommitted(reopen().read(), id), "restart before commit lost recovery");
    expect(receipt.status === "unavailable", "the save is pending");
    const before = reads;
    expect(days() === 0 && account.alertsEnabled() === true, "the history from before the save");
    expect(reads === before, "read a file that is being saved");
    if (end === "done") commit();
    // Simulate a fresh process before the writer has polled its receipt.
    expect(workoutCommitted(reopen().read(), id) === (end === "done"), "restart: " + end);
    state = end;
    expect(receipt.poll?.()?.status === (end === "done" ? "ok" : end), "wrong receipt");
    expect(days() === (end === "done" ? 1 : 0), "the history after the save: " + end);
    expect(reads > before, "a settled save is read again");
    account.settle();
  }
  expect(!workoutCommitted(reopen("second").read(), id), "cross-account recovery");
  expect(!workoutCommitted(account.read(), "practice-newer"), "hid another draft");
  const count = writes;
  expect(create().status === "ok" && writes === count, "duplicate completion");
  expect(account.mood(id, 4).status === "ok", "mood edit");
  commit();
  expect(create().status === "conflict" && writes === count + 1, "overwrote edited session");
  expect(workoutCommitted(reopen().read(), id), "mood edit revived draft");
  expect(account.discard(id).status === "ok", "discard");
  commit();
  expect(days() === 0 && workoutCommitted(reopen().read(), id), "discard revived draft");
  print("PASS history and workout recovery across commit, failure, conflict, edit and discard");
}
