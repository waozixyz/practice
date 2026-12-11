import { parseJson } from "ziran";
import { copyObject, isObject } from "ziran/json/json";
import { orderedIndices } from "ziran/records/order";
import { accountDocuments } from "ziran/storage/accounts";
import type { AccountScope } from "ziran/storage/accounts";
import type { DocumentStorage } from "ziran/storage/documents";
import type { DocumentWrite, DocumentVersion } from "ziran/storage/documents";
import { createInbox } from "ziran/sync/inbox";
import type { Page, RemoteWrite } from "ziran/sync/inbox";
import { acknowledge, emptyOutbox, enqueue, validOutbox } from "ziran/sync/outbox";
import type { Outbox } from "ziran/sync/outbox";
import { localDate, now } from "ziran/time/time";
import {
  activities,
  createSessionDocument,
  readSession,
  replaceMood,
  replaceRounds,
  sessionCollection,
  validRounds
} from "./sessions";
import type { Details, Session } from "./sessions";
import { practiceAchievementProgress } from "./achievements";
import type { AchievementRead } from "./achievements";
import { validCursor, validId } from "ziran/mesh/inbe-cursor";
import type { AccountSyncStore, Exchange, Request, Upload } from "ziran/mesh/inbe-sync";
import type { Status } from "ziran/rpc/reply";
import type {
  LinkDay,
  LinkEdit,
  LinkRead,
  LinkReceipt,
  LinkTarget
} from "waozi/habits/links";

export const practiceSource = 1;
const document = "practice-sessions-v1.json";

export interface ImportReceipt extends LinkReceipt {
  /** A durable compare-and-write lost; the importer may reread and retry. */
  retryable?: boolean;
}

interface Snapshot {
  [field: string]: unknown;
  server: number;
  revision: number;
  rows: Record<string, RemoteWrite>;
  outbox: Outbox;
}

export function acceptsPractice(collection: string): boolean {
  return collection === sessionCollection;
}

function integer(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= 0 &&
    value <= 9007199254740991
  );
}

function validRow(value: unknown): value is RemoteWrite {
  return (
    isObject(value) &&
    value.collection === sessionCollection &&
    typeof value.id === "string" &&
    validId(value.id) &&
    integer(value.updated_at) &&
    value.updated_at > 0 &&
    value.updated_at <= 253402300799999 &&
    integer(value.deleted_at) &&
    typeof value.document === "string" &&
    (value.deleted_at === 0 ? value.document !== "" : value.document === "")
  );
}

function validSnapshot(value: unknown): value is Snapshot {
  if (
    !isObject(value) ||
    !integer(value.server) ||
    !integer(value.revision) ||
    !isObject(value.rows) ||
    !validOutbox(value.outbox)
  ) {
    return false;
  }
  const keys = Object.keys(value.rows);
  for (let i = 0; i < keys.length; i++) {
    const row = value.rows[keys[i]];
    if (!validRow(row) || keys[i] !== "$" + row.id) {
      return false;
    }
  }
  return true;
}

function targets(): LinkTarget[] {
  const result: LinkTarget[] = [];
  for (let i = 0; i < activities.length; i++) {
    const activity = activities[i],
      mask = 1 << activity.activity;
    result.push({
      source: practiceSource,
      id: activity.key,
      activity: activity.activity,
      mask,
      name: "",
      name_key: activity.key,
      icon: activity.icon
    });
  }
  return result;
}

function liveSessions(rows: Record<string, RemoteWrite>): Session[] | undefined {
  const keys = Object.keys(rows);
  const result: Session[] = [];
  for (let i = 0; i < keys.length; i++) {
    const row = rows[keys[i]];
    if (row.deleted_at !== 0) {
      continue;
    }
    const session = readSession(row.id, row.document);
    if (session === undefined) {
      return undefined;
    }
    result.push(session);
  }
  return result;
}

function days(rows: Record<string, RemoteWrite>): LinkDay[] | undefined {
  const sessions = liveSessions(rows);
  if (sessions === undefined) {
    return undefined;
  }
  const dates: string[] = [],
    result: LinkDay[] = [];
  for (let i = 0; i < sessions.length; i++) {
    const session = sessions[i];
    dates.push(String(1000000000000 - session.started_at) + "\0" + session.id);
    result.push({
      source: practiceSource,
      id: session.id,
      activity: session.activity,
      local_date: session.local_date,
      started_at: session.started_at,
      updated_at: session.updated_at,
      mood: session.mood,
      rounds: session.rounds,
      details: session.details
    });
  }
  const order = orderedIndices(dates),
    sorted: LinkDay[] = [];
  for (let i = 0; i < order.length; i++) {
    sorted.push(result[order[i]]);
  }
  return sorted;
}

function revision(snapshot: Snapshot): string {
  return "practice-" + snapshot.revision;
}

function sameImportedValue(a: unknown, b: unknown, depth: number): boolean {
  if (a === b) {
    return true;
  }
  if (depth >= 64) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!sameImportedValue(a[i], b[i], depth + 1)) {
        return false;
      }
    }
    return true;
  }
  if (!isObject(a) || !isObject(b)) {
    return false;
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
  }
  for (let i = 0; i < keys.length; i++) {
    if (!sameImportedValue(a[keys[i]], b[keys[i]], depth + 1)) {
      return false;
    }
  }
  return true;
}

function sameImportedDocument(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const first = parseJson(a),
    second = parseJson(b);
  return first.ok && second.ok && sameImportedValue(first.value, second.value, 0);
}

// Linked sessions keep their own replica and outbox. The Habits document and
// its cursor can advance independently, including on an upgraded installation.
export function practiceAccount(
  storage: DocumentStorage,
  scope: AccountScope,
  local = false
) {
  const scoped = accountDocuments(storage, scope);
  let expected: DocumentVersion | undefined;
  function load(): Snapshot | undefined {
    const saved = scoped.read(document);
    expected = undefined;
    if (!saved.ok) {
      return undefined;
    }
    expected = saved.missing ? { missing: true } : { text: saved.text };
    if (saved.missing) {
      return { server: 0, revision: local ? 1 : 0, rows: {}, outbox: emptyOutbox() };
    }
    const parsed = parseJson(saved.text);
    return parsed.ok && validSnapshot(parsed.value) ? parsed.value : undefined;
  }

  function save(snapshot: Snapshot): DocumentWrite | undefined {
    if (!integer(snapshot.revision) || expected === undefined) {
      return undefined;
    }
    return scoped.writeIf(document, JSON.stringify(snapshot), expected);
  }

  function read(): LinkRead {
    const before = load();
    if (before === undefined) {
      return { status: "failed" };
    }
    if (before.revision === 0) {
      return { status: "unavailable" };
    }
    const sessions = days(before.rows);
    return sessions === undefined
      ? { status: "failed" }
      : {
          status: "ok",
          data: { revision: revision(before), targets: targets(), days: sessions }
        };
  }

  function achievements(locale: number): AchievementRead {
    const before = load();
    if (before === undefined) {
      return { status: "failed" };
    }
    if (before.revision === 0) {
      return { status: "unavailable" };
    }
    const sessions = liveSessions(before.rows);
    const progress =
      sessions === undefined
        ? undefined
        : practiceAchievementProgress(sessions, locale);
    return progress === undefined
      ? { status: "failed" }
      : { status: "ok", data: { revision: revision(before), achievements: progress } };
  }

  // The accepted replica write. The receipt stays unavailable until the
  // snapshot is durable; settle() resolves the held handle and its poll
  // reports that exact write without touching the replica again.
  interface PendingEdit {
    write: DocumentWrite;
    revision: string;
    // Identifies the one logical write whose outcome is pending; an
    // identical retry shares the held handle.
    token: string;
  }

  let pendingEdit: PendingEdit | undefined;

  function heldReceipt(write: DocumentWrite, rev: string): LinkReceipt {
    const poll = (): LinkReceipt | undefined => {
      if (write.done()) {
        return { status: "ok", revision: rev };
      }
      if (write.failed()) {
        return { status: "failed", revision: "" };
      }
      if (write.conflict()) {
        return { status: "conflict", revision: "" };
      }
      return undefined;
    };
    return { status: "unavailable", revision: "", poll };
  }

  // Settle a held durable write. A receipt reports the finished write,
  // "held" reports a handle that is still pending, and undefined reports
  // that no write was held.
  function settle(): LinkReceipt | "held" | undefined {
    const held = pendingEdit;
    if (held === undefined) {
      return undefined;
    }
    if (held.write.done()) {
      pendingEdit = undefined;
      return { status: "ok", revision: held.revision };
    }
    if (held.write.failed()) {
      pendingEdit = undefined;
      return { status: "failed", revision: "" };
    }
    if (held.write.conflict()) {
      // Another writer's durable row won: this edit never happened. The
      // durable snapshot is preserved; the caller rereads and redoes.
      pendingEdit = undefined;
      return { status: "conflict", revision: "" };
    }
    return "held";
  }

  function edit(change: LinkEdit): LinkReceipt {
    let token = change.session_id + ":" + String(change.deleted);
    for (let i = 0; i < change.rounds.length; i++) {
      token += ":" + String(change.rounds[i]);
    }
    if (pendingEdit !== undefined) {
      // One accepted write at a time. Only an identical retry shares the
      // held handle; any other edit waits without a receipt so it can
      // never be credited with this write's outcome.
      if (pendingEdit.token === token) {
        return heldReceipt(pendingEdit.write, pendingEdit.revision);
      }
      return { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined) {
      return { status: "failed", revision: "" };
    }
    const base = revision(before);
    if (before.revision === 0) {
      return { status: "unavailable", revision: "" };
    }
    if (change.base !== base) {
      return { status: "conflict", revision: base };
    }
    if (
      !validId(change.session_id) ||
      (!change.deleted && !validRounds(change.rounds))
    ) {
      return { status: "invalid", revision: base };
    }
    const key = "$" + change.session_id,
      row = before.rows[key];
    if (row === undefined || row.deleted_at !== 0) {
      return { status: "missing", revision: base };
    }
    const session = readSession(row.id, row.document);
    if (session === undefined || session.rounds.length === 0) {
      return { status: "missing", revision: base };
    }
    const stamp = Math.max(
      now(),
      Math.floor(row.updated_at / 1000) + 1,
      session.updated_at + 1
    );
    const text = change.deleted
      ? ""
      : replaceRounds(row.id, row.document, change.rounds, stamp);
    if (text === undefined || stamp > 253402300799) {
      return { status: "failed", revision: base };
    }
    const updated = {
      collection: row.collection,
      id: row.id,
      document: text,
      updated_at: stamp * 1000,
      deleted_at: change.deleted ? stamp : 0
    };
    const pending = local
      ? before.outbox
      : enqueue(before.outbox, [
          {
            collection: row.collection,
            id: row.id,
            document: JSON.stringify(updated)
          }
        ]);
    if (pending === undefined) {
      return { status: "failed", revision: base };
    }
    before.rows[key] = updated;
    before.outbox = pending;
    before.revision++;
    const write = save(before);
    if (write === undefined) {
      return { status: "failed", revision: base };
    }
    if (write.done()) {
      return { status: "ok", revision: revision(before) };
    }
    if (write.failed()) {
      return { status: "failed", revision: base };
    }
    if (write.conflict()) {
      return { status: "conflict", revision: base };
    }
    pendingEdit = { write, revision: revision(before), token };
    return heldReceipt(write, revision(before));
  }

  // A new session in the original Breeze Practice data format. The
  // document keeps the legacy field names so older installations read it.
  function create(
    id: string,
    activity: number,
    startedAt: number,
    rounds: number[],
    details: Details,
    mood: number
  ): LinkReceipt {
    const base =
      "create:" + JSON.stringify({ id, activity, startedAt, rounds, details, mood });
    if (pendingEdit !== undefined) {
      if (pendingEdit.token === base) {
        return heldReceipt(pendingEdit.write, pendingEdit.revision);
      }
      return { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined) {
      return { status: "failed", revision: "" };
    }
    if (before.revision === 0) {
      return { status: "unavailable", revision: "" };
    }
    if (!validId(id)) {
      return { status: "invalid", revision: revision(before) };
    }
    const stamp = Math.max(now(), startedAt);
    if (stamp > 253402300799) {
      return { status: "invalid", revision: revision(before) };
    }
    const document = createSessionDocument({
      id,
      activity,
      started_at: startedAt,
      local_date: localDate(startedAt),
      rounds,
      details,
      mood
    });
    if (document === "") {
      return { status: "invalid", revision: revision(before) };
    }
    const previous = before.rows["$" + id];
    if (previous !== undefined) {
      const same =
        previous.deleted_at === 0 && sameImportedDocument(previous.document, document);
      return { status: same ? "ok" : "conflict", revision: revision(before) };
    }
    return writeRow(before, id, document, stamp, 0, base);
  }

  function mood(id: string, value: number): LinkReceipt {
    const token = "mood:" + id + ":" + String(value);
    if (pendingEdit !== undefined) {
      if (pendingEdit.token === token) {
        return heldReceipt(pendingEdit.write, pendingEdit.revision);
      }
      return { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined) {
      return { status: "failed", revision: "" };
    }
    if (before.revision === 0) {
      return { status: "unavailable", revision: "" };
    }
    if (!validId(id) || value < 1 || value > 5) {
      return { status: "invalid", revision: revision(before) };
    }
    const key = "$" + id,
      row = before.rows[key];
    if (row === undefined || row.deleted_at !== 0) {
      return { status: "missing", revision: revision(before) };
    }
    const session = readSession(row.id, row.document);
    if (session === undefined) {
      return { status: "missing", revision: revision(before) };
    }
    const stamp = Math.max(
      now(),
      Math.floor(row.updated_at / 1000) + 1,
      session.updated_at + 1
    );
    if (stamp > 253402300799) {
      return { status: "failed", revision: revision(before) };
    }
    const text = replaceMood(row.id, row.document, value, stamp);
    if (text === undefined) {
      return { status: "failed", revision: revision(before) };
    }
    return writeRow(before, id, text, stamp, 0, token);
  }

  function discard(id: string): LinkReceipt {
    const token = "discard:" + id;
    if (pendingEdit !== undefined) {
      if (pendingEdit.token === token) {
        return heldReceipt(pendingEdit.write, pendingEdit.revision);
      }
      return { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined) {
      return { status: "failed", revision: "" };
    }
    if (before.revision === 0) {
      return { status: "unavailable", revision: "" };
    }
    if (!validId(id)) {
      return { status: "invalid", revision: revision(before) };
    }
    const key = "$" + id,
      row = before.rows[key];
    if (row === undefined || row.deleted_at !== 0) {
      return { status: "missing", revision: revision(before) };
    }
    const session = readSession(row.id, row.document);
    const stamp = Math.max(
      now(),
      Math.floor(row.updated_at / 1000) + 1,
      session === undefined ? 0 : session.updated_at + 1
    );
    if (stamp > 253402300799) {
      return { status: "failed", revision: revision(before) };
    }
    return writeRow(before, id, "", stamp, stamp, token);
  }

  // Store one accepted replica row, enqueue its signed upload and return
  // the held-write receipt machinery result shared by every operation.
  function writeRow(
    before: Snapshot,
    id: string,
    document: string,
    stamp: number,
    deletedAt: number,
    token: string
  ): LinkReceipt {
    const key = "$" + id,
      row = {
        collection: sessionCollection,
        id,
        document,
        updated_at: stamp * 1000,
        deleted_at: deletedAt
      };
    const pending = local
      ? before.outbox
      : enqueue(before.outbox, [
          {
            collection: row.collection,
            id: row.id,
            document: JSON.stringify(row)
          }
        ]);
    if (pending === undefined) {
      return { status: "failed", revision: revision(before) };
    }
    before.rows[key] = row;
    before.outbox = pending;
    before.revision++;
    const write = save(before);
    if (write === undefined) {
      return { status: "failed", revision: revision(before) };
    }
    if (write.done()) {
      return { status: "ok", revision: revision(before) };
    }
    if (write.failed()) {
      return { status: "failed", revision: revision(before) };
    }
    if (write.conflict()) {
      return { status: "conflict", revision: revision(before) };
    }
    pendingEdit = { write, revision: revision(before), token };
    return heldReceipt(write, revision(before));
  }

  function select(snapshot: Snapshot, limit: number): Upload[] | undefined {
    const writes: Upload[] = [];
    for (let i = 0; i < snapshot.outbox.writes.length && i < limit; i++) {
      const pending = snapshot.outbox.writes[i],
        parsed = parseJson(pending.document);
      if (
        !parsed.ok ||
        !validRow(parsed.value) ||
        parsed.value.id !== pending.id ||
        pending.collection !== sessionCollection
      ) {
        return undefined;
      }
      const row = parsed.value;
      writes.push({
        sequence: pending.sequence,
        collection: row.collection,
        id: row.id,
        document: row.document,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        note_bytes: 0
      });
    }
    return writes;
  }

  function uploads(limit: number): { status: Status; writes: Upload[] } {
    const before = load(),
      pending = before === undefined ? undefined : select(before, limit);
    return pending === undefined
      ? { status: "failed", writes: [] }
      : { status: "ok", writes: pending };
  }

  function startSync(upload = true): {
    status: Status;
    exchange: Exchange | undefined;
  } {
    const before = load();
    if (before === undefined) {
      return { status: "failed", exchange: undefined };
    }
    const since = before.server,
      staging = createInbox(since);
    const selected = upload && before.revision !== 0 ? select(before, 3) : [];
    if (staging === undefined || selected === undefined) {
      return { status: "failed", exchange: undefined };
    }
    const inbox = staging,
      outgoing = selected;
    let first = true,
      finished = false;
    function request(): Request {
      const progress = inbox.progress();
      return {
        since,
        cursor: progress.cursor,
        complete: progress.complete,
        writes: first ? outgoing : []
      };
    }
    function stage(cursor: string, page: Page): Status {
      if (finished || !validCursor(page.cursor, since) || page.records.length > 16) {
        return "invalid";
      }
      for (let i = 0; i < page.records.length; i++) {
        const row = page.records[i];
        if (
          !validRow(row) ||
          (row.deleted_at === 0 && readSession(row.id, row.document) === undefined)
        ) {
          return "invalid";
        }
      }
      if (!inbox.stage(cursor, page)) {
        return "invalid";
      }
      first = false;
      return "ok";
    }
    let pendingWrite: DocumentWrite | undefined;

    function finish(): Status | "pending" {
      const progress = inbox.progress();
      if (finished) {
        return "ok";
      }
      if (pendingWrite !== undefined) {
        if (pendingWrite.done()) {
          pendingWrite = undefined;
          finished = true;
          return "ok";
        }
        if (pendingWrite.failed()) {
          pendingWrite = undefined;
          return "failed";
        }
        if (pendingWrite.conflict()) {
          pendingWrite = undefined;
          return "conflict";
        }
        return "pending";
      }
      if (!progress.complete) {
        return "invalid";
      }
      const current = load();
      if (current === undefined) {
        return "failed";
      }
      if (current.server !== since) {
        return "conflict";
      }
      const sent: number[] = [];
      for (let i = 0; i < outgoing.length; i++) {
        sent.push(outgoing[i].sequence);
      }
      const remaining = acknowledge(current.outbox, sent);
      if (remaining === undefined) {
        return "failed";
      }
      const queued: Record<string, number> = {};
      for (let i = 0; i < remaining.writes.length; i++) {
        const write = remaining.writes[i];
        queued["$" + write.id] = write.sequence;
      }
      const changes = inbox.records(),
        superseded: number[] = [];
      const rows = copyObject(current.rows) as Record<string, RemoteWrite>;
      let changed = current.revision === 0;
      for (let i = 0; i < changes.length; i++) {
        const row = changes[i],
          key = "$" + row.id,
          previous = rows[key];
        const sequence = queued[key];
        if (
          previous !== undefined &&
          (row.updated_at < previous.updated_at ||
            (row.updated_at === previous.updated_at && sequence !== undefined))
        ) {
          continue;
        }
        if (sequence !== undefined) {
          superseded.push(sequence);
        }
        if (
          previous === undefined ||
          JSON.stringify(previous) !== JSON.stringify(row)
        ) {
          rows[key] = row;
          changed = true;
        }
      }
      const pending = acknowledge(remaining, superseded);
      if (pending === undefined) {
        return "failed";
      }
      if (
        changed ||
        pending !== current.outbox ||
        current.server !== progress.version
      ) {
        const write = save({
          server: progress.version,
          revision: current.revision + (changed ? 1 : 0),
          rows,
          outbox: pending
        });
        if (write === undefined) {
          return "failed";
        }
        if (write.failed()) {
          return "failed";
        }
        if (write.conflict()) {
          return "conflict";
        }
        if (!write.done()) {
          pendingWrite = write;
          return "pending";
        }
      }
      finished = true;
      return "ok";
    }
    return { status: "ok", exchange: { request, stage, finish } };
  }
  const store: AccountSyncStore = { uploads, startSync };

  /** Import exact released rows without changing their IDs, timestamps or JSON.
      Newer local rows win; an equal-timestamp disagreement is surfaced. */
  function importRows(changes: RemoteWrite[]): ImportReceipt {
    const token = "import:" + JSON.stringify(changes);
    if (pendingEdit !== undefined) {
      if (pendingEdit.token === token) {
        const receipt = heldReceipt(pendingEdit.write, pendingEdit.revision);
        return {
          status: receipt.status,
          revision: receipt.revision,
          poll: receipt.poll,
          retryable: true
        };
      }
      return { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined) {
      return { status: "failed", revision: "" };
    }
    if (changes.length > 16) {
      return { status: "invalid", revision: revision(before) };
    }
    const rows = copyObject(before.rows) as Record<string, RemoteWrite>;
    const outgoing: { collection: string; id: string; document: string }[] = [];
    const seen: Record<string, boolean> = {};
    for (let i = 0; i < changes.length; i++) {
      const row = changes[i];
      if (
        !validRow(row) ||
        (row.deleted_at === 0 && readSession(row.id, row.document) === undefined) ||
        seen["$" + row.id]
      ) {
        return { status: "invalid", revision: revision(before) };
      }
      seen["$" + row.id] = true;
      const previous = rows["$" + row.id];
      if (previous !== undefined && previous.updated_at > row.updated_at) {
        continue;
      }
      if (previous !== undefined && previous.updated_at === row.updated_at) {
        if (
          !sameImportedDocument(previous.document, row.document) ||
          previous.deleted_at !== row.deleted_at
        ) {
          return { status: "conflict", revision: revision(before) };
        }
        continue;
      }
      rows["$" + row.id] = row;
      outgoing.push({
        collection: row.collection,
        id: row.id,
        document: JSON.stringify(row)
      });
    }
    if (outgoing.length === 0 && before.revision > 0) {
      return { status: "ok", revision: revision(before) };
    }
    const outbox = local ? before.outbox : enqueue(before.outbox, outgoing);
    if (outbox === undefined) {
      return { status: "failed", revision: revision(before) };
    }
    before.rows = rows;
    before.outbox = outbox;
    before.revision++;
    const write = save(before);
    const rev = revision(before);
    if (write === undefined || write.failed()) {
      return { status: "failed", revision: "" };
    }
    if (write.conflict()) {
      return { status: "conflict", revision: "", retryable: true };
    }
    if (write.done()) {
      return { status: "ok", revision: rev };
    }
    pendingEdit = { write, revision: rev, token };
    const receipt = heldReceipt(write, rev);
    return {
      status: receipt.status,
      revision: receipt.revision,
      poll: receipt.poll,
      retryable: true
    };
  }

  return { read, achievements, edit, create, mood, discard, settle, store, importRows };
}
