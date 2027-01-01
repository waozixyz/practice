import { readData } from "ziran";
import { accountDocuments } from "ziran/storage/accounts";
import { documents } from "ziran/storage/documents";
import type { DocumentWrite } from "ziran/storage/documents";

// An unfinished exercise, saved often while it plays.
export interface Draft {
  // Undefined means that the store cannot answer yet.
  text: () => string | undefined;
  // Replace the text only if the store still holds the previous one. Returns
  // the text that the store now holds for the caller.
  change: (previous: string, text: string) => string;
  // Poll the last accepted change without waiting for the storage worker.
  settled: () => boolean;
}

// The storage worker syncs each change to disk, so saving never holds a frame.
// Reads see an accepted change at once. Closing or pausing the app waits for it.
// A document, even an empty one, replaces the draft that earlier versions kept
// in the app data under oldKey.
export function openDraft(owner: string, kind: string, oldKey: string): Draft {
  const storage = accountDocuments(documents("practice"), { owner, node: kind });
  // Several updates can be accepted before the first reaches disk. Track
  // each outcome so a later failure can resume from the last durable text.
  const pending: { text: string; write: DocumentWrite }[] = [];
  let latest: string | undefined;
  let kept = "";

  function stored(): string | undefined {
    const saved = storage.read("draft");
    if (!saved.ok) {
      return undefined;
    }
    return saved.missing ? readData("practice", oldKey, "") : saved.text;
  }

  function change(previous: string, text: string): string {
    const held = stored();
    if (held === undefined) {
      return previous;
    }
    while (pending.length) {
      const job = pending[0];
      if (job.write.done()) kept = job.text;
      else if (!job.write.failed() && !job.write.conflict()) break;
      pending.shift();
    }
    const lost = !pending.length && latest === previous && kept === held;
    if (held !== previous && !lost) return previous;
    const write = storage.write("draft", text);
    if (write === undefined) {
      return previous;
    }
    if (!pending.length) kept = held;
    pending.push({ text, write });
    latest = text;
    return text;
  }

  function settled(): boolean {
    const job = pending[pending.length - 1];
    return !job || job.write.done() || job.write.failed() || job.write.conflict();
  }

  return { text: stored, change, settled };
}
