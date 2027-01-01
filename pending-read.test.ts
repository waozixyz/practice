// History stays readable without touching a file that is being saved:
// ziran run pending-read.test.ts
import { print } from "ziran";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/client";
import { practiceAccount } from "./account";
import { emptyDetails } from "./sessions";

function expect(condition: boolean, message: string): void {
  if (!condition) throw message;
}

export function main(): void {
  const saved: Record<string, string> = {};
  let reads = 0;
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
      commit = () => {
        saved[name] = text;
      };
      return handle;
    }
  };
  const account = practiceAccount(storage, { owner: "owner", node: "node" });
  const days = (): number => {
    const view = account.read();
    return view.status === "ok" && view.data ? view.data.days.length : -1;
  };
  expect(days() === 0, "history starts empty");
  for (const end of ["conflict", "failed", "done"]) {
    state = "pending";
    const receipt = account.create("practice-synthetic", 6, 1700000000, [75], emptyDetails(), 0);
    expect(receipt.status === "unavailable", "the save is pending");
    const before = reads;
    expect(days() === 0 && account.alertsEnabled() === true, "the history from before the save");
    expect(reads === before, "read a file that is being saved");
    if (end === "done") commit();
    state = end;
    expect(days() === (end === "done" ? 1 : 0), "the history after the save: " + end);
    expect(reads > before, "a settled save is read again");
    account.settle();
  }
  print("PASS history during a save");
}
