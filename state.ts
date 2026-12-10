import { randomId, signal } from "ziran";
import type { AccountScope } from "ziran/storage/accounts";
import { documents } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import {
  accountOwner,
  accountSession,
  accountStatus,
  refreshAccount,
  startStandaloneAccounts
} from "waozi/entity/profile";
import { accountSync } from "ziran/mesh-module/inbe-sync";
import type { AccountSync } from "ziran/mesh-module/inbe-sync";
import type { AccountSyncStore } from "ziran/mesh-module/inbe-sync";
import type { Status } from "ziran/rpc/reply";
import { createLinkService } from "waozi/habits/links";
import type {
  LinkEdit,
  LinkRead,
  LinkReceipt,
  LinkServiceSession
} from "waozi/habits/links";
import { acceptsPractice, practiceAccount } from "./account";
import type { Details } from "./sessions";
import { practiceLinkProvider } from "./habits";

interface Replica {
  read: () => LinkRead;
  edit: (change: LinkEdit) => LinkReceipt;
  create: (
    id: string,
    activity: number,
    startedAt: number,
    rounds: number[],
    details: Details,
    mood: number
  ) => LinkReceipt;
  mood: (id: string, value: number) => LinkReceipt;
  discard: (id: string) => LinkReceipt;
  settle: () => LinkReceipt | "held" | undefined;
  store: AccountSyncStore;
}

export interface ActiveAccount {
  owner: string;
  node: string;
}

// The home, the history, a running session and the results screen.
export type Screen = "home" | "history" | "runner" | "results";

export const screen = signal<Screen>("home");
export const configured = signal<string>("");

export interface ResultSummary {
  activity: number;
  title: string;
  item: string;
  rounds: number[];
  details: Details;
  // The stored session id, "" when the run stayed below its save rule.
  sessionId: string;
  // The mood chosen on the results screen, 0 before one is picked.
  mood: number;
}

export const result = signal<ResultSummary | undefined>(undefined);

// A copy of the summary with one mood; the ziran compiler has no object
// spreads, so the summary rebuilds field by field.
export function summaryWithMood(summary: ResultSummary, mood: number): ResultSummary {
  return {
    activity: summary.activity,
    title: summary.title,
    item: summary.item,
    rounds: summary.rounds,
    details: summary.details,
    sessionId: summary.sessionId,
    mood
  };
}

const storage = documents("practice");

const unavailableSnapshot: LinkRead = { status: "unavailable" };
export const snapshot = signal<LinkRead>(unavailableSnapshot);
export const writeStatus = signal<Status>("ok");
export const syncStatus = signal<Status>("unavailable");
export const activeAccount = signal<ActiveAccount | undefined>(undefined);

let selected = "",
  active: AccountSync | undefined,
  replica: Replica | undefined,
  session: LinkServiceSession | undefined,
  readReplica: (() => LinkRead) | undefined,
  accountFrame: (() => boolean) | undefined,
  deferred: LinkEdit | undefined,
  pendingPoll: (() => LinkReceipt | undefined) | undefined,
  pendingChange: LinkEdit | undefined,
  readPending = false,
  initialSync = true,
  uploadPending = false,
  current: (() => boolean) | undefined,
  nextRefresh = 0;

function setSnapshot(value: LinkRead): boolean {
  const before = snapshot.value;
  if (before.status === value.status) {
    if (value.data === undefined) {
      return false;
    }
    if (before.data !== undefined && before.data.revision === value.data.revision) {
      return false;
    }
  }
  snapshot.value = value;
  return true;
}

function refresh(): boolean {
  if (readReplica === undefined) {
    return false;
  }
  return setSnapshot(readReplica());
}

function requestSync(): void {
  if (active !== undefined) {
    uploadPending = true;
    active.request();
  }
}

function sameChange(a: LinkEdit, b: LinkEdit): boolean {
  if (
    a.base !== b.base ||
    a.id !== b.id ||
    a.session_id !== b.session_id ||
    a.deleted !== b.deleted ||
    a.rounds.length !== b.rounds.length
  ) {
    return false;
  }
  for (let i = 0; i < a.rounds.length; i++) {
    if (a.rounds[i] !== b.rounds[i]) {
      return false;
    }
  }
  return true;
}

// Apply the deferred link edit once any held write settles. A receipt from
// the held write is surfaced first; a deferred change then runs against the
// fresh snapshot, so a lost race returns conflict instead of overwriting.
function pumpEdit(): void {
  const change = deferred;
  if (change === undefined || replica === undefined) {
    return;
  }
  const settled = replica.settle();
  if (settled !== undefined) {
    if (settled === "held") {
      writeStatus.value = "unavailable";
      return;
    }
    deferred = undefined;
    writeStatus.value = settled.status;
    refresh();
    if (settled.status !== "ok") {
      // The held write lost its race or failed: the caller rereads and
      // redoes, so the deferred change is dropped.
      return;
    }
    if (pendingChange !== undefined && sameChange(change, pendingChange)) {
      // The identical change just became durable; a pump continuation
      // must not re-apply it.
      pendingChange = undefined;
      return;
    }
    pendingChange = undefined;
  }
  const receipt = replica.edit(change);
  if (receipt.status === "unavailable") {
    // The write was accepted and waits for durability; its poll reports
    // this exact write and the next pump settles the handle.
    deferred = change;
    if (receipt.poll !== undefined) {
      pendingPoll = receipt.poll;
      pendingChange = change;
    }
    writeStatus.value = "unavailable";
    return;
  }
  deferred = undefined;
  pendingChange = undefined;
  writeStatus.value = receipt.status;
  refresh();
  if (receipt.status === "ok") {
    requestSync();
  }
}

// Report the polled pending write as soon as its durable row settles.
function pumpPoll(): boolean {
  if (pendingPoll === undefined) {
    return false;
  }
  const polled = pendingPoll();
  if (polled === undefined) {
    return false;
  }
  pendingPoll = undefined;
  writeStatus.value = polled.status;
  refresh();
  if (polled.status === "ok") {
    requestSync();
  }
  return true;
}

function pumpSettled(): void {
  if (replica === undefined) {
    return;
  }
  const receipt = replica.settle();
  if (receipt === undefined || receipt === "held") {
    return;
  }
  writeStatus.value = receipt.status;
  refresh();
  const change = deferred;
  if (receipt.status === "ok" && change !== undefined) {
    if (pendingChange !== undefined && sameChange(change, pendingChange)) {
      // The polled write completed; do not re-apply the same change.
      pendingChange = undefined;
      deferred = undefined;
      return;
    }
    pendingChange = undefined;
    pumpEdit();
  }
}

function stop(): void {
  if (active !== undefined) {
    active.stop();
  }
  active = undefined;
  replica = undefined;
  session = undefined;
  readReplica = undefined;
  deferred = undefined;
  pendingPoll = undefined;
  pendingChange = undefined;
  readPending = false;
  initialSync = true;
  uploadPending = false;
  current = undefined;
  activeAccount.value = undefined;
  setSnapshot({ status: "unavailable" });
  writeStatus.value = "ok";
  syncStatus.value = "unavailable";
}

function failSelection(): boolean {
  if (selected === "invalid") {
    return false;
  }
  stop();
  selected = "invalid";
  setSnapshot({ status: "failed" });
  return true;
}

function select(): boolean {
  if (storage.failed()) {
    return failSelection();
  }
  if (!storage.ready() || accountStatus.value === "pending") {
    return false;
  }
  if (accountStatus.value !== "ok") {
    return failSelection();
  }
  const owner = accountOwner.value;
  if (owner === "") {
    if (selected === "guest") {
      return false;
    }
    stop();
    selected = "guest";
    return true;
  }
  const account = accountSession();
  const saved = account === undefined ? undefined : account.store.read();
  if (
    account === undefined ||
    saved === undefined ||
    !saved.ok ||
    saved.keys === undefined ||
    saved.keys.accountId !== owner
  ) {
    return failSelection();
  }
  const profile = account.store.profile(owner).read();
  const node = profile.ok ? profile.value.nodes[profile.value.preferred] : "";
  if (node === undefined || node === "") {
    return failSelection();
  }
  const key = owner + "\n" + node;
  if (key === selected && current !== undefined && current()) {
    return false;
  }
  stop();
  selected = key;
  const scope: AccountScope = { owner, node };
  const practice = practiceAccount(storage, scope);
  // Service-path edits share the local pump: an immediate success refreshes
  // the window and schedules the signed outbox, and an accepted pending
  // write reports its polled completion on the next frames.
  const provider = practiceLinkProvider(
    practice.read,
    (change: LinkEdit): LinkReceipt => {
      const receipt = practice.edit(change);
      if (receipt.status === "unavailable" && receipt.poll !== undefined) {
        pendingPoll = receipt.poll;
        pendingChange = change;
      } else if (receipt.status === "ok") {
        refresh();
        requestSync();
      }
      return receipt;
    }
  );
  const sync = accountSync(
    node,
    saved.keys,
    documents("entity"),
    practice.store,
    account.current,
    (failed) => {
      readPending = false;
      syncStatus.value = failed ? "failed" : "ok";
      const outbox = practice.store.uploads(1);
      if (outbox.status === "ok") {
        uploadPending = outbox.writes.length > 0;
      }
      if (!failed) {
        initialSync = false;
        refresh();
      }
    },
    { accepts: acceptsPractice }
  );
  active = sync;
  replica = practice;
  readReplica = provider.read;
  session = {
    scope,
    provider: {
      id: provider.id,
      source: provider.source,
      edit: provider.edit,
      read: () => {
        const result = provider.read();
        if (!readPending && (initialSync || result.status === "unavailable")) {
          readPending = true;
          sync.request();
        }
        return result;
      }
    }
  };
  current = account.current;
  activeAccount.value = { owner, node };
  nextRefresh = now() + 5;
  refresh();
  return true;
}

// The installed link service: the identity probe plus the
// xyz.waozi.habits.links version 1 operations of the active account.
// Guests and scope mismatches stay unavailable.
const service = createLinkService("practice", () => {
  startPracticeAccounts();
  refreshAccount();
  select();
  return session;
});

export function practiceService(request: string): string {
  return service(request);
}

export function practiceServiceFrame(): boolean {
  if (servicePending()) {
    refreshAccount();
    select();
    syncFrame();
  }
  return servicePending();
}

function servicePending(): boolean {
  return (
    readPending || pendingPoll !== undefined || deferred !== undefined || uploadPending
  );
}

function syncFrame(): void {
  pumpPoll();
  pumpSettled();
  if (active !== undefined) {
    active.frame();
  }
}

function startPracticeAccounts(): () => boolean {
  const running = accountFrame;
  if (running !== undefined) {
    return running;
  }
  const frame = startStandaloneAccounts();
  accountFrame = frame;
  return frame;
}

/** Apply one link edit through the active account's provider. */
export function editSession(change: LinkEdit): Status {
  if (session === undefined || replica === undefined) {
    return "unavailable";
  }
  deferred = change;
  pumpEdit();
  return writeStatus.value;
}

/** Connect the Entity active account, the account-scoped replica and the
    signed sync, and return the frame driver shared by the view and the
    installed service transport. */
export function startPractice(): () => boolean {
  // The returned account poll drives Entity reads and profile polling on
  // every frame, including while storage is still opening.
  const frameAccounts = startPracticeAccounts();
  return () => {
    const before = snapshot.value,
      beforeWrite = writeStatus.value,
      beforeSync = syncStatus.value;
    const accountsChanged = frameAccounts();
    const at = now();
    let changed = false;
    if (at >= nextRefresh || accountsChanged) {
      nextRefresh = at + (storage.ready() ? 5 : 1);
      refreshAccount();
      changed = select();
      refresh();
    }
    syncFrame();
    return (
      accountsChanged ||
      changed ||
      before !== snapshot.value ||
      beforeWrite !== writeStatus.value ||
      beforeSync !== syncStatus.value
    );
  };
}

// Apply one accepted replica write from the runners, reporting its polled
// completion through the shared pump like the link edits do.
function applyReceipt(receipt: LinkReceipt): Status {
  if (receipt.status === "unavailable" && receipt.poll !== undefined) {
    pendingPoll = receipt.poll;
    writeStatus.value = "unavailable";
  } else {
    writeStatus.value = receipt.status;
    if (receipt.status === "ok") {
      refresh();
      requestSync();
    }
  }
  return receipt.status;
}

export function openPractice(key: string): void {
  configured.value = key;
  screen.value = "runner";
}

export function openHistory(): void {
  screen.value = "history";
}

export function goHome(): void {
  configured.value = "";
  result.value = undefined;
  screen.value = "home";
}

// Store a finished run and open the results screen. The save rules are the
// runner's: WHM keeps completed rounds, timed sessions keep a full minute.
export function finishSession(
  activity: number,
  startedAt: number,
  rounds: number[],
  details: Details,
  savable: boolean
): void {
  const summary: ResultSummary = {
    activity,
    title: details.title,
    item: details.item,
    rounds,
    details,
    sessionId: "",
    mood: 0
  };
  if (savable) {
    summary.sessionId = saveSession(activity, startedAt, rounds, details);
  }
  result.value = summary;
  screen.value = "results";
}

// Store a run for the selected account without opening the results, as an
// exit that keeps the session does; its id, or "" when nothing was kept.
export function saveSession(
  activity: number,
  startedAt: number,
  rounds: number[],
  details: Details
): string {
  if (replica === undefined || accountOwner.value === "") {
    return "";
  }
  const id = "practice-" + randomId();
  const status = applyReceipt(
    replica.create(id, activity, startedAt, rounds, details, 0)
  );
  return status === "ok" || status === "unavailable" ? id : "";
}

export function saveMood(id: string, mood: number): void {
  if (replica === undefined || id === "") {
    return;
  }
  const status = applyReceipt(replica.mood(id, mood));
  const summary = result.value;
  if (status === "ok" && summary !== undefined && summary.sessionId === id) {
    result.value = summaryWithMood(summary, mood);
  }
}

export function discardSession(id: string): void {
  if (replica === undefined || id === "") {
    return;
  }
  applyReceipt(replica.discard(id));
}
