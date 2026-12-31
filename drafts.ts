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
}

// The storage worker syncs each change to disk, so saving never holds a frame.
// Reads see an accepted change at once. Closing or pausing the app waits for it.
// A document, even an empty one, replaces the draft that earlier versions kept
// in the app data under oldKey.
export function openDraft(owner: string, kind: string, oldKey: string): Draft {
  const storage = accountDocuments(documents("practice"), { owner, node: kind });
  // The newest change, and the text the store still holds if it fails.
  let latest: { text: string; kept: string; write: DocumentWrite } | undefined;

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
    const last = latest;
    const lost =
      last !== undefined &&
      last.text === previous &&
      last.kept === held &&
      last.write.failed();
    if (held !== previous && !lost) {
      return previous;
    }
    const write = storage.write("draft", text);
    if (write === undefined) {
      return previous;
    }
    const kept = last === undefined || last.write.done() ? held : last.kept;
    latest = { text, kept, write };
    return text;
  }

  return { text: stored, change };
}
