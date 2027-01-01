import { mergeSession, observed } from "./session-merge";
import { downloadPageLimit } from "waozi/entity/inbe-wire";
import { registeredAward, type AwardLedger } from "waozi/entity/profile";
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
import { practiceAchievementProgress, qualifiedPracticeAwards } from "./achievements";
import type { AchievementRead } from "./achievements";
import {
  achievementAlertsKey,
  awardPrefix,
  earlierPracticeAward,
  isPracticeAwardKey,
  newAchievementAlerts,
  newPracticeAward,
  practiceAwardsCollection,
  readAchievementAlerts,
  readPracticeAward,
  restampPracticeAward
} from "./award-records";
import { validCursor, validId } from "waozi/entity/inbe-cursor";
import type {
  AccountSyncStore,
  Exchange,
  Request,
  Upload
} from "waozi/entity/inbe-sync";
import { mergeBackupRows, type RowPlan } from "./backup";
import type { Status } from "ziran/rpc/reply";
import type {
  LinkDay,
  LinkEdit,
  LinkRead,
  LinkReceipt,
  LinkTarget
} from "ziran/app/links";

export const practiceSource = 1;
const document = "practice-sessions-v1.json";

export interface ImportReceipt extends LinkReceipt {
  /** A durable compare-and-write lost; the importer may reread and retry. */
  retryable?: boolean;
}

export interface BackupReceipt {
  receipt: LinkReceipt;
  plan: RowPlan;
}

interface Snapshot {
  [field: string]: unknown;
  // Local recovery shares the history commit. Keep the ID even after discard.
  completedWorkout?: string;
  deletedBase?: Record<string, number[]>;
  server: number;
  revision: number;
  rows: Record<string, RemoteWrite>;
  outbox: Outbox;
  awards?: Record<string, RemoteWrite>;
  awardsInitialized?: true;
  awardsInCursor?: true;
  alertsInCursor?: true;
  awardCatalog?: string;
}

export function acceptsPractice(collection: string, id: unknown): boolean {
  return (
    collection === sessionCollection ||
    (collection === practiceAwardsCollection &&
      typeof id === "string" &&
      (id === achievementAlertsKey || isPracticeAwardKey(id)))
  );
}

function integer(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= 0 &&
    value <= 9007199254740991
  );
}

export function validRow(value: unknown): value is RemoteWrite {
  return (
    isObject(value) &&
    typeof value.collection === "string" &&
    typeof value.id === "string" &&
    acceptsPractice(value.collection, value.id) &&
    validId(value.id) &&
    integer(value.updated_at) &&
    value.updated_at > 0 &&
    value.updated_at <= 253402300799999 &&
    integer(value.deleted_at) &&
    typeof value.document === "string" &&
    (value.deleted_at === 0 ? value.document !== "" : value.document === "")
  );
}

function validLiveRow(row: RemoteWrite): boolean {
  if (row.id === achievementAlertsKey && row.collection === practiceAwardsCollection) {
    return row.deleted_at === 0 && readAchievementAlerts(row.document) !== undefined;
  }
  return (
    row.deleted_at !== 0 ||
    (row.collection === sessionCollection
      ? readSession(row.id, row.document) !== undefined
      : readPracticeAward(row.id, row.document) !== undefined)
  );
}

function validSnapshot(value: unknown): value is Snapshot {
  if (
    !isObject(value) ||
    (value.completedWorkout !== undefined &&
      (typeof value.completedWorkout !== "string" || !validId(value.completedWorkout))) ||
    !integer(value.server) ||
    !integer(value.revision) ||
    !isObject(value.rows) ||
    !validOutbox(value.outbox) ||
    (value.awardsInitialized !== undefined && value.awardsInitialized !== true) ||
    (value.awardsInCursor !== undefined && value.awardsInCursor !== true) ||
    (value.awardCatalog !== undefined && typeof value.awardCatalog !== "string") ||
    (value.alertsInCursor !== undefined && value.alertsInCursor !== true) ||
    (value.awards !== undefined && !isObject(value.awards))
  ) {
    return false;
  }
  const keys = Object.keys(value.rows);
  for (let i = 0; i < keys.length; i++) {
    const row = value.rows[keys[i]];
    if (
      !validRow(row) ||
      row.collection !== sessionCollection ||
      keys[i] !== "$" + row.id
    ) {
      return false;
    }
  }
  if (isObject(value.awards)) {
    const awards = Object.keys(value.awards);
    for (let i = 0; i < awards.length; i++) {
      const row = value.awards[awards[i]];
      if (
        !validRow(row) ||
        row.collection !== practiceAwardsCollection ||
        row.deleted_at !== 0 ||
        !validLiveRow(row) ||
        awards[i] !== "$" + row.id
      ) {
        return false;
      }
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
      icon: activity.icon,
      view:
        activity.activity === 0
          ? "rounds"
          : activity.activity === 2
            ? "repetitions"
            : "duration",
      editable: true
    });
  }
  return result;
}

function liveRows(rows: Record<string, RemoteWrite>): RemoteWrite[] {
  return Object.keys(rows)
    .map((key) => rows[key])
    .filter((row) => row.deleted_at === 0);
}

function days(sessions: Session[]): LinkDay[] {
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
  local = false,
  ledger?: AwardLedger
) {
  const scoped = accountDocuments(storage, scope);
  let expected: DocumentVersion | undefined;
  function load(saved = scoped.read(document)): Snapshot | undefined {
    expected = undefined;
    if (!saved.ok) {
      return undefined;
    }
    expected = saved.missing ? { missing: true } : { text: saved.text };
    if (saved.missing) {
      // A new account can read and save locally before its first download.
      // The server cursor stays at zero and signed writes still enter the outbox.
      return { server: 0, revision: 1, rows: {}, outbox: emptyOutbox() };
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

  // The sessions of the latest history, each with the exact text it was read from.
  // A new session decodes only its own text, not the years before it. Nobody
  // changes a session after it was read.
  let decoded = new Map<string, { document: string; session: Session }>();
  function liveSessions(rows: Record<string, RemoteWrite>): Session[] | undefined {
    const next = new Map<string, { document: string; session: Session }>();
    const result: Session[] = [];
    for (const key of Object.keys(rows)) {
      const row = rows[key];
      if (row.deleted_at !== 0) {
        continue;
      }
      let entry = decoded.get(key);
      if (entry === undefined || entry.document !== row.document) {
        const session = readSession(row.id, row.document);
        if (session === undefined) {
          return undefined;
        }
        entry = { document: row.document, session };
      }
      next.set(key, entry);
      result.push(entry.session);
    }
    decoded = next;
    return result;
  }

  // Polling comes from both Habits and Profile. Memoize the immutable view
  // results per account, keyed by the exact durable bytes. A write from any
  // client, a missing document, or a different locale invalidates its view.
  // Mutable snapshots and compare-and-write expectations are never reused.
  let projected: string | undefined;
  let linkView: LinkRead | undefined;
  let awardView: AchievementRead | undefined;
  let awardLocale = -1;
  let alertView: boolean | undefined;
  let lastSource: ReturnType<typeof scoped.read> | undefined;
  function projectionSource() {
    // A read of this document waits until its own write is on the disk, which
    // takes up to 75 ms on slow phones. Show the history from before the write
    // until settle() reports it.
    if (pendingEdit !== undefined && lastSource !== undefined) {
      const { write } = pendingEdit;
      if (!write.done() && !write.failed() && !write.conflict()) {
        return lastSource;
      }
    }
    const saved = scoped.read(document);
    lastSource = saved.ok ? saved : undefined;
    const text = saved.ok && !saved.missing ? saved.text : undefined;
    if (text === undefined || projected !== text) {
      projected = text;
      linkView = undefined;
      awardView = undefined;
      alertView = undefined;
    }
    return saved;
  }

  function read(): LinkRead {
    const saved = projectionSource();
    if (linkView !== undefined) {
      return linkView;
    }
    const before = load(saved);
    if (before === undefined) {
      return { status: "failed" };
    }
    if (before.revision === 0) {
      return { status: "unavailable" };
    }
    const sessions = liveSessions(before.rows);
    if (sessions === undefined) {
      return { status: "failed" };
    }
    alertView = alertsEnabledIn(before);
    linkView = {
      status: "ok",
      data: { revision: revision(before), targets: targets(), days: days(sessions),
        completedWorkout: before.completedWorkout }
    };
    return linkView;
  }

  function achievements(locale: number): AchievementRead {
    const saved = projectionSource();
    if (awardView !== undefined && awardLocale === locale) {
      return awardView;
    }
    const before = load(saved);
    if (before === undefined) {
      return { status: "failed" };
    }
    if (before.revision === 0) {
      return { status: "unavailable" };
    }
    const sessions = liveSessions(before.rows);
    const awards = before.awards;
    const progress =
      sessions === undefined
        ? undefined
        : practiceAchievementProgress(sessions, locale, (id) => {
            const key = awardPrefix + id;
            const row = awards === undefined ? undefined : awards["$" + key];
            return row === undefined ? undefined : readPracticeAward(key, row.document);
          });
    if (progress === undefined) {
      return { status: "failed" };
    }
    awardLocale = locale;
    awardView = {
      status: "ok",
      data: { revision: revision(before), achievements: progress }
    };
    return awardView;
  }

  function alertsEnabled(): boolean | undefined {
    const saved = projectionSource();
    if (alertView !== undefined) {
      return alertView;
    }
    const before = load(saved);
    if (before === undefined || before.revision === 0) {
      return undefined;
    }
    alertView = alertsEnabledIn(before);
    return alertView;
  }

  function alertsEnabledIn(snapshot: Snapshot): boolean {
    const awards = snapshot.awards;
    const row = awards === undefined ? undefined : awards["$" + achievementAlertsKey];
    return row === undefined || readAchievementAlerts(row.document) === true;
  }

  function setAlerts(enabled: boolean): LinkReceipt {
    const token = "alerts:" + String(enabled);
    if (pendingEdit !== undefined) {
      return pendingEdit.token === token
        ? heldReceipt(pendingEdit.write, pendingEdit.revision)
        : { status: "unavailable", revision: "" };
    }
    const before = load();
    if (before === undefined || before.revision === 0) {
      return { status: "unavailable", revision: "" };
    }
    if (alertsEnabledIn(before) === enabled) {
      return { status: "ok", revision: revision(before) };
    }
    const awards: Record<string, RemoteWrite> = before.awards ?? {};
    const key = "$" + achievementAlertsKey;
    const previous = awards[key];
    const stamp = Math.max(
      now(),
      previous === undefined ? 0 : Math.floor(previous.updated_at / 1000) + 1
    );
    if (stamp > 253402300799) {
      return { status: "failed", revision: revision(before) };
    }
    const row = newAchievementAlerts(enabled, stamp);
    awards[key] = row;
    before.awards = awards;
    return queue(before, [row])
      ? commit(before, token)
      : { status: "failed", revision: revision(before) };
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

  function heldReceipt(
    write: DocumentWrite,
    rev: string,
    onCommitted?: () => void
  ): LinkReceipt {
    let notified = false;
    const poll = (): LinkReceipt | undefined => {
      if (write.done()) {
        if (!notified && onCommitted !== undefined) {
          notified = true;
          onCommitted();
        }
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

  function queue(snapshot: Snapshot, rows: RemoteWrite[]): boolean {
    if (local || rows.length === 0) {
      return true;
    }
    const pending = enqueue(
      snapshot.outbox,
      rows.map((row) => ({
        collection: row.collection,
        id: row.id,
        document: JSON.stringify(row)
      }))
    );
    if (pending === undefined) {
      return false;
    }
    snapshot.outbox = pending;
    return true;
  }

  function earn(
    snapshot: Snapshot,
    stamp: number,
    earned = 0,
    live?: string[]
  ): boolean {
    const sessions = liveSessions(snapshot.rows);
    const ids = sessions === undefined ? undefined : qualifiedPracticeAwards(sessions);
    if (ids === undefined) {
      return false;
    }
    const awards: Record<string, RemoteWrite> = snapshot.awards ?? {};
    const added: RemoteWrite[] = [];
    const day = earned > 0 ? localDate(earned) : 0;
    for (let i = 0; i < ids.length; i++) {
      const id: string = ids[i];
      const key = "$" + awardPrefix + id;
      if (awards[key] === undefined) {
        const row = newPracticeAward(id, earned, day, stamp);
        if (row === undefined) {
          return false;
        }
        awards[key] = row;
        added.push(row);
        if (live !== undefined) {
          live.push(id);
        }
      }
    }
    snapshot.awards = awards;
    snapshot.awardsInitialized = true;
    return queue(snapshot, added);
  }

  let lastReconciled: string | undefined,
    lastQualified = "";
  // The same mailbox already carries the released cross-app award cells. Share
  // its durable compare-and-write and outbox with all registered applications.
  // Unchanged histories never need to be decoded again on the two-second tick.

  function reconcileAwards(): LinkReceipt | undefined {
    if (pendingEdit !== undefined) {
      return undefined;
    }
    const saved = scoped.read(document);
    if (!saved.ok) {
      return undefined;
    }
    const ids = ledger === undefined ? [] : ledger.qualified();
    const signature = JSON.stringify(ids);
    const raw = saved.missing ? "" : saved.text;
    if (lastReconciled === raw && lastQualified === signature) {
      return undefined;
    }
    const before = load(saved);
    if (before === undefined || before.revision === 0) {
      return undefined;
    }
    const stamp = now();
    let changed = !before.awardsInitialized;
    if (changed && !earn(before, stamp)) {
      return { status: "failed", revision: revision(before) };
    }
    if (ledger !== undefined) {
      const rows: Record<string, RemoteWrite> = before.awards ?? {};
      const days: Record<string, number> = {};
      for (const key of Object.keys(rows)) {
        const row = rows[key];
        const id = row.id.slice(awardPrefix.length);
        if (!registeredAward(id)) {
          continue;
        }
        const award = readPracticeAward(row.id, row.document);
        if (award !== undefined) {
          days["$" + id] = award.day;
        }
      }
      ledger.restore(days);
      const additions: RemoteWrite[] = [];
      for (const id of ids) {
        const key = "$" + awardPrefix + id;
        if (rows[key] !== undefined) {
          continue;
        }
        const row = newPracticeAward(id, 0, 0, stamp);
        if (row === undefined) {
          return { status: "failed", revision: revision(before) };
        }
        rows[key] = row;
        additions.push(row);
      }
      if (additions.length > 0) {
        if (!queue(before, additions)) {
          return { status: "failed", revision: revision(before) };
        }
        before.awards = rows;
        changed = true;
      }
    }
    if (changed) {
      return commit(before, "awards:initialize");
    }
    lastReconciled = raw;
    lastQualified = signature;
    return undefined;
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
    if (change.deleted) {
      before.deletedBase ??= {};
      before.deletedBase[key] = observed(row);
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
    mood: number,
    onAwards?: (ids: string[]) => void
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
    if (activity === 6) before.completedWorkout = id;
    return writeRow(before, id, document, stamp, 0, base, stamp, onAwards);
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
    before.deletedBase ??= {};
    before.deletedBase[key] = observed(row);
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
    token: string,
    earned = 0,
    onAwards?: (ids: string[]) => void
  ): LinkReceipt {
    const row = {
      collection: sessionCollection,
      id,
      document,
      updated_at: stamp * 1000,
      deleted_at: deletedAt
    };
    if (!before.awardsInitialized && !earn(before, stamp)) {
      return { status: "failed", revision: revision(before) };
    }
    before.rows["$" + id] = row;
    const live: string[] | undefined =
      earned > 0 && alertsEnabledIn(before) ? [] : undefined;
    if (
      !queue(before, [row]) ||
      (deletedAt === 0 && !earn(before, stamp, earned, live))
    ) {
      return { status: "failed", revision: revision(before) };
    }
    return commit(before, token, () => {
      if (onAwards !== undefined && live !== undefined && live.length > 0) {
        onAwards(live);
      }
    });
  }

  function commit(
    before: Snapshot,
    token: string,
    onCommitted?: () => void
  ): LinkReceipt {
    before.revision++;
    const write = save(before);
    if (write === undefined) {
      return { status: "failed", revision: revision(before) };
    }
    if (write.done()) {
      if (onCommitted !== undefined) {
        onCommitted();
      }
      return { status: "ok", revision: revision(before) };
    }
    if (write.failed()) {
      return { status: "failed", revision: revision(before) };
    }
    if (write.conflict()) {
      return { status: "conflict", revision: revision(before) };
    }
    pendingEdit = { write, revision: revision(before), token };
    return heldReceipt(write, revision(before), onCommitted);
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
        parsed.value.collection !== pending.collection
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
    const catalog = ledger?.catalog() ?? "";
    const cursor = (snapshot: Snapshot) =>
      snapshot.alertsInCursor && (snapshot.awardCatalog ?? "") === catalog
        ? snapshot.server
        : 0;
    const since = cursor(before),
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
      if (
        finished ||
        !validCursor(page.cursor, since) ||
        page.records.length > downloadPageLimit
      ) {
        return "invalid";
      }
      for (let i = 0; i < page.records.length; i++) {
        const row = page.records[i];
        if (!validRow(row) || !validLiveRow(row)) {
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
      if (cursor(current) !== since) {
        return "conflict";
      }
      const sent: number[] = [];
      for (let i = 0; i < outgoing.length; i++) {
        sent.push(outgoing[i].sequence);
      }
      const originalOutbox = current.outbox;
      const remaining = acknowledge(originalOutbox, sent);
      if (remaining === undefined) {
        return "failed";
      }
      const changes = inbox.records(),
        superseded: number[] = [];
      const rows = copyObject(current.rows) as Record<string, RemoteWrite>;
      const stamp = now();
      let changed = current.revision === 0 || !current.awardsInitialized;
      current.outbox = remaining;
      if (!current.awardsInitialized && !earn(current, stamp)) {
        return "failed";
      }
      const queued: Record<string, number> = {};
      for (let i = 0; i < current.outbox.writes.length; i++) {
        const write = current.outbox.writes[i];
        queued[write.collection + "\n" + write.id] = write.sequence;
      }
      const awards: Record<string, RemoteWrite> = current.awards ?? {};
      const repairs: RemoteWrite[] = [];
      for (let i = 0; i < changes.length; i++) {
        const row = changes[i],
          key = "$" + row.id,
          previous = rows[key];
        const sequence = queued[row.collection + "\n" + row.id];
        if (row.collection === practiceAwardsCollection) {
          const saved = awards[key];
          if (row.id === achievementAlertsKey) {
            if (saved === undefined || saved.updated_at <= row.updated_at) {
              if (
                saved === undefined ||
                saved.updated_at !== row.updated_at ||
                saved.document !== row.document
              ) {
                awards[key] = row;
                changed = true;
              }
              if (sequence !== undefined) {
                superseded.push(sequence);
              }
            }
            continue;
          }
          const incoming = readPracticeAward(row.id, row.document);
          const existing =
            saved === undefined ? undefined : readPracticeAward(row.id, saved.document);
          if (
            incoming !== undefined &&
            (existing === undefined || earlierPracticeAward(incoming, existing))
          ) {
            awards[key] = row;
            if (sequence !== undefined) {
              superseded.push(sequence);
            }
            changed = true;
          } else if (
            saved !== undefined &&
            existing !== undefined &&
            (incoming === undefined || earlierPracticeAward(existing, incoming)) &&
            row.updated_at >= saved.updated_at
          ) {
            const repair = restampPracticeAward(
              saved,
              Math.max(stamp, Math.floor(row.updated_at / 1000) + 1)
            );
            if (repair === undefined) {
              return "failed";
            }
            awards[key] = repair;
            repairs.push(repair);
            changed = true;
          }
          continue;
        }
        const inFlight = outgoing.some((write) =>
          write.collection === row.collection && write.id === row.id);
        let result = previous === undefined ? row : mergeSession(
          previous, row, sequence !== undefined || inFlight, current.deletedBase?.[key]);
        if (result !== row && result === previous && sequence !== undefined &&
            result.updated_at > row.updated_at) continue;
        if (sequence !== undefined) superseded.push(sequence);
        if (result !== row && (result.document !== row.document ||
            result.deleted_at !== row.deleted_at)) {
          const next = Math.max(result.updated_at, row.updated_at + 1);
          result = { ...result, updated_at: next };
          repairs.push(result);
        }
        if (result.deleted_at && previous && !previous.deleted_at) {
          current.deletedBase ??= {};
          current.deletedBase[key] = observed(previous);
        }
        if (previous === undefined || JSON.stringify(previous) !== JSON.stringify(result)) {
          rows[key] = result;
          changed = true;
        }
      }
      const pending = acknowledge(current.outbox, superseded);
      if (pending === undefined) {
        return "failed";
      }
      current.outbox = pending;
      current.rows = rows;
      current.awards = awards;
      if (!queue(current, repairs) || (changed && !earn(current, stamp))) {
        return "failed";
      }
      if (
        changed ||
        current.outbox !== originalOutbox ||
        current.server !== progress.version ||
        !current.alertsInCursor ||
        (current.awardCatalog ?? "") !== catalog
      ) {
        current.server = progress.version;
        current.awardsInCursor = true;
        current.alertsInCursor = true;
        current.awardCatalog = catalog;
        current.revision += changed ? 1 : 0;
        const write = save(current);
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
    const outgoing: RemoteWrite[] = [];
    const awards: Record<string, RemoteWrite> = before.awards ?? {};
    const seen: Record<string, boolean> = {};
    for (let i = 0; i < changes.length; i++) {
      const row = changes[i];
      if (
        !validRow(row) ||
        !validLiveRow(row) ||
        seen[row.collection + "\n" + row.id]
      ) {
        return { status: "invalid", revision: revision(before) };
      }
      seen[row.collection + "\n" + row.id] = true;
      if (row.collection === practiceAwardsCollection) {
        const key = "$" + row.id;
        const previous = awards[key];
        if (row.id === achievementAlertsKey) {
          if (previous === undefined || previous.updated_at < row.updated_at) {
            awards[key] = row;
            outgoing.push(row);
          } else if (
            previous.updated_at === row.updated_at &&
            !sameImportedDocument(previous.document, row.document)
          ) {
            return { status: "conflict", revision: revision(before) };
          }
          continue;
        }
        const incoming = readPracticeAward(row.id, row.document);
        if (incoming === undefined) {
          return { status: "invalid", revision: revision(before) };
        }
        const existing =
          previous === undefined
            ? undefined
            : readPracticeAward(row.id, previous.document);
        if (existing === undefined || earlierPracticeAward(incoming, existing)) {
          awards[key] = row;
          outgoing.push(row);
        }
        continue;
      }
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
      outgoing.push(row);
    }
    if (outgoing.length === 0 && before.revision > 0 && before.awardsInitialized) {
      return { status: "ok", revision: revision(before) };
    }
    before.awards = awards;
    const stamp = now();
    if (
      !queue(before, outgoing) ||
      (!before.awardsInitialized && !earn(before, stamp))
    ) {
      return { status: "failed", revision: revision(before) };
    }
    before.rows = rows;
    if (!earn(before, stamp)) {
      return { status: "failed", revision: revision(before) };
    }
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

  /** Everything that is kept here: sessions, awards and the notice choice. */
  function backupRows(): RemoteWrite[] | undefined {
    const before = load();
    if (before === undefined || before.revision === 0) {
      return undefined;
    }
    return [...liveRows(before.rows), ...liveRows(before.awards ?? {})];
  }

  function planBackup(rows: RemoteWrite[]): RowPlan | undefined {
    const before = load();
    return before === undefined || before.revision === 0
      ? undefined
      : mergeBackupRows(before.rows, before.awards ?? {}, rows, false, now());
  }

  /** Adds the checked rows of a backup in one write: all of them or none. */
  function addBackup(rows: RemoteWrite[], restore: boolean): BackupReceipt {
    const nothing = { added: 0, updated: 0, deleted: 0 };
    if (pendingEdit !== undefined) {
      return { receipt: { status: "unavailable", revision: "" }, plan: nothing };
    }
    const before = load();
    if (before === undefined || before.revision === 0) {
      return { receipt: { status: "failed", revision: "" }, plan: nothing };
    }
    const base = revision(before);
    const merged = rows.every((row) => validRow(row) && validLiveRow(row))
      ? mergeBackupRows(before.rows, before.awards ?? {}, rows, restore, now())
      : undefined;
    if (merged === undefined) {
      return { receipt: { status: "invalid", revision: base }, plan: nothing };
    }
    const plan = {
      added: merged.added,
      updated: merged.updated,
      deleted: merged.deleted
    };
    if (merged.outgoing.length === 0) {
      return { receipt: { status: "ok", revision: base }, plan };
    }
    before.rows = merged.rows;
    before.awards = merged.awards;
    if (!queue(before, merged.outgoing) || !earn(before, now())) {
      return { receipt: { status: "failed", revision: base }, plan: nothing };
    }
    return { receipt: commit(before, "backup"), plan };
  }

  return {
    backupRows,
    planBackup,
    addBackup,
    alertsEnabled,
    setAlerts,
    read,
    achievements,
    reconcileAwards,
    edit,
    create,
    mood,
    discard,
    settle,
    store,
    importRows
  };
}
