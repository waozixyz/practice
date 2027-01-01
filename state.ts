import { detachProgress, endProgress, settleProgress } from "./picture-progress";
import type { SkinPurchase } from "./skin-products";
import { randomId, signal } from "ziran";
import type { AccountScope } from "ziran/storage/accounts";
import { documents } from "ziran/storage/documents";
import type { DocumentStorage } from "ziran/storage/documents";
import { isObject } from "ziran/json/json";
import { now } from "ziran/time/time";
import {
  accountOwner,
  accountSession,
  accountStatus,
  refreshAccount,
  startStandaloneAccounts
} from "waozi/entity/profile";
import { accountSync } from "waozi/entity/inbe-sync";
import { nodeOrigin } from "ziran/mesh/origin";
import type { AccountSync } from "waozi/entity/inbe-sync";
import type { AccountSyncStore } from "waozi/entity/inbe-sync";
import type { Status } from "ziran/rpc/reply";
import { createLinkService } from "ziran/app/links";
import type {
  LinkEdit,
  LinkRead,
  LinkOpen,
  LinkReceipt,
  LinkServiceSession
} from "ziran/app/links";
import { acceptsPractice, practiceAccount } from "./account";
import type { Details } from "./sessions";
import { openLinkedPractice, practiceLinkProvider } from "./links";
import { accountSigner } from "ziran/mesh/keys";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { start, poll, cancel } from "ziran/http/text";
import { startUnlock } from "waozi/grants/node";
import type { UnlockAction, UnlockOperation } from "waozi/grants/node";
import { practiceGrants } from "waozi/grants/grants";
import { stopSessionSounds } from "./runners/cues";
import type { AchievementRead } from "./achievements";
import type { HabitReceipt, PracticeHost } from "./host";
import { createPracticeService } from "./host-service";
import type { PracticeProvider } from "./host-service";
import { createLegacyService, localPracticeScope } from "./legacy-service";
import { connectPracticeSettings } from "./settings";

interface Replica {
  achievements: (locale: number) => AchievementRead;
  reconcileAwards: () => LinkReceipt | undefined;
  read: () => LinkRead;
  alertsEnabled: () => boolean | undefined;
  setAlerts: (enabled: boolean) => LinkReceipt;
  edit: (change: LinkEdit) => LinkReceipt;
  create: (
    id: string,
    activity: number,
    startedAt: number,
    rounds: number[],
    details: Details,
    mood: number,
    onAwards?: (ids: string[]) => void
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

// Practice owns the exercise screens. Linked history belongs to Habits.
export type Screen = "home" | "customize" | "profile" | "runner" | "results";

export const screen = signal<Screen>("home");
export const configured = signal<string>("");

export interface ResultSummary {
  activity: number;
  title: string;
  item: string;
  rounds: number[];
  details: Details;
  // Eligibility, acceptance and durability are separate states.
  savable: boolean;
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
    savable: summary.savable,
    sessionId: summary.sessionId,
    mood
  };
}

let storage: DocumentStorage | undefined;
let host: PracticeHost | undefined;
let hostedProvider: PracticeProvider | undefined;
let deviceProvider: PracticeProvider | undefined;
let deviceReplica: Replica | undefined;

function localStorage(): DocumentStorage {
  const current = storage;
  if (current !== undefined) {
    return current;
  }
  const opened = documents("practice");
  storage = opened;
  return opened;
}

/** Connect the installed provider before starting a hosted view. */
export function connectPracticeHost(value: PracticeHost): void {
  if (host !== value) {
    stop();
    host = value;
    connectPracticeSettings(value);
  }
}

export function practiceIsHosted(): boolean {
  return host !== undefined;
}

const unavailableSnapshot: LinkRead = { status: "unavailable" };
export const snapshot = signal<LinkRead>(unavailableSnapshot);
export const writeStatus = signal<Status>("ok");
export const syncStatus = signal<Status>("unavailable");
const localAlertPreference = signal<boolean | undefined>(undefined);
let localAwardAlerts: string[][] = [];
export const activeAccount = signal<ActiveAccount | undefined>(undefined);

// The view registers the exact runner routing for linked exercises; the
// installed link service OPEN handler uses it after the account checks.
let linkedRoute: ((id: string) => boolean) | undefined;

export function connectPracticeLinks(route: (id: string) => boolean): void {
  linkedRoute = route;
}

export function routeLinked(id: string): boolean {
  return linkedRoute !== undefined ? linkedRoute(id) : false;
}

/** Only the selected, still-current owner/node account answers OPEN. */
function accountReady(): boolean {
  if (host !== undefined) {
    return host.scope() !== undefined;
  }
  if (session === undefined || current === undefined || !current()) {
    return false;
  }
  const scope = activeAccount.value;
  return (
    scope !== undefined &&
    scope.owner !== "" &&
    scope.node !== "" &&
    accountStatus.value === "ok"
  );
}

function openLinked(link: LinkOpen): Status {
  return openLinkedPractice(link, accountReady, routeLinked);
}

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
  const enabled = replica?.alertsEnabled();
  if (localAlertPreference.value !== enabled) {
    localAlertPreference.value = enabled;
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
  localAwardAlerts = [];
  localAlertPreference.value = undefined;
  // A running session belongs to the account that started it. Never let a
  // completion or results action write into a newly selected account.
  discarding = false;
  deleting = false;
  waitingSaves = [];
  recovering = [];
  endProgress(true);
  stopSessionSounds();
  goHome();
  if (active !== undefined) {
    active.stop();
  }
  active = undefined;
  replica = undefined;
  hostedProvider = undefined;
  session = undefined;
  readReplica = undefined;
  deferred = undefined;
  pendingPoll = undefined;
  pendingChange = undefined;
  storing = undefined;
  readPending = false;
  initialSync = true;
  uploadPending = false;
  current = undefined;
  activeAccount.value = undefined;
  setSnapshot({ status: "unavailable" });
  writeStatus.value = "ok";
  syncStatus.value = "unavailable";
}

/** A transient ownership context. It expires even when the same account is
    selected again after a sign-out or a preferred-node change. */
export function practiceUnlockContext():
  { key: string; current: () => boolean } | undefined {
  if (host !== undefined) {
    return host.unlockContext();
  }
  const account = accountSession();
  const scope = activeAccount.value;
  if (account === undefined || scope === undefined || account.owner !== scope.owner) {
    return undefined;
  }
  const key = selected;
  return { key, current: () => selected === key && account.current() };
}

/** The account whose ownership the unlock context reads, while there is one. */
export function practiceUnlockOwner(): string | undefined {
  if (practiceUnlockContext() === undefined) {
    return undefined;
  }
  return host !== undefined
    ? (practiceUnlockScope() ?? host.scope())?.owner
    : activeAccount.value?.owner;
}

/** Takes the person to the page that sells Dew. False when the host has none. */
export function openDewPage(): boolean {
  const open = host?.preferences?.openDew;
  if (open === undefined) {
    return false;
  }
  open();
  return true;
}

export function dewPageOffered(): boolean {
  return host?.preferences?.openDew !== undefined;
}

export function practiceUnlockScope(): ActiveAccount | undefined {
  if (host === undefined) return activeAccount.value;
  const scope = host.scope();
  return scope?.localUser === undefined ? scope : host.unlockScope?.();
}

/** Use the same bound Mesh session and identity as Practice's signed sync. */
export function startPracticeUnlock(action: UnlockAction, purchase?: SkinPurchase): UnlockOperation | undefined {
  if (host !== undefined) {
    return purchase === undefined ? host.unlock(action) : host.purchaseSkin?.(purchase);
  }
  const account = accountSession();
  const scope = activeAccount.value;
  const bound = active === undefined ? undefined : active.session();
  if (account === undefined || scope === undefined || bound === undefined) {
    return undefined;
  }
  const saved = account.store.read();
  if (
    !saved.ok ||
    saved.keys === undefined ||
    saved.keys.accountId !== scope.owner ||
    bound.accountId !== scope.owner ||
    bound.origin !== nodeOrigin(scope.node)
  ) {
    return undefined;
  }
  const key = selected;
  const operation = startUnlock(
    {
      origin: bound.origin,
      identity: {
        accountId: scope.owner,
        publicKey: saved.keys.publicKey,
        clientId: bound.clientId,
        restore: false
      },
      session: bound,
      sign: accountSigner(saved.keys, { generate, publicKey, sign, verify }),
      now
    },
    action,
    purchase?.product ?? "inbe.practice.taichi",
    practiceGrants,
    { start, poll, cancel },
    purchase?.confirmation
  );
  if (operation === undefined) {
    return undefined;
  }
  return {
    poll: () =>
      selected === key && account.current() ? operation.poll() : operation.cancel(),
    cancel: operation.cancel
  };
}

function failSelection(): boolean {
  if (selected === "invalid") {
    return false;
  }
  if (activeAccount.value !== undefined || selected === "guest") {
    stop();
  }
  selected = "invalid";
  setSnapshot({ status: "failed" });
  return true;
}

function select(): boolean {
  const storage = localStorage();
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
    if (activeAccount.value !== undefined) {
      stop();
    }
    // Standalone guest history stays in this installation. It is never the
    // signed link service or a host's caller-specified local user.
    const local = practiceAccount(
      storage,
      { owner: "practice-device:standalone", node: "local:practice" },
      true
    );
    selected = "guest";
    replica = local;
    readReplica = local.read;
    current = () =>
      selected === "guest" && accountOwner.value === "" && accountStatus.value === "ok";
    refresh();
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
    },
    openLinked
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
  function requestRead(status: Status): void {
    if (!readPending && (initialSync || status === "unavailable")) {
      readPending = true;
      sync.request();
    }
  }
  session = {
    scope,
    provider: {
      id: provider.id,
      source: provider.source,
      edit: provider.edit,
      open: openLinked,
      read: () => {
        const result = provider.read();
        requestRead(result.status);
        return result;
      }
    }
  };
  current = account.current;
  hostedProvider = {
    scope,
    current: account.current,
    read: () =>
      session === undefined ? { status: "unavailable" } : session.provider.read(),
    achievements: (locale) => {
      reconcileAwards(practice);
      const result = practice.achievements(locale);
      requestRead(result.status);
      return result;
    },
    alertPreference: practice.alertsEnabled,
    setAlertPreference: (enabled) => {
      const receipt = practice.setAlerts(enabled);
      applyReceipt(receipt);
      return receipt;
    },
    edit: (change) => {
      const receipt = practice.edit(change);
      applyReceipt(receipt);
      return receipt;
    },
    create: (id, activity, startedAt, rounds, details, onAwards) => {
      const receipt = practice.create(
        id,
        activity,
        startedAt,
        rounds,
        details,
        0,
        onAwards
      );
      applyReceipt(receipt);
      return receipt;
    },
    mood: (id, value) => {
      const receipt = practice.mood(id, value);
      applyReceipt(receipt);
      return receipt;
    },
    discard: (id) => {
      const receipt = practice.discard(id);
      applyReceipt(receipt);
      return receipt;
    },
    unlock: startPracticeUnlock
  };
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
  return legacyService(request) ?? hostedService(request) ?? service(request);
}

const legacyService = createLegacyService(localStorage, (scope) => {
  const selectedScope = activeAccount.value;
  if (
    selectedScope !== undefined &&
    selectedScope.owner === scope.owner &&
    selectedScope.node === scope.node &&
    current !== undefined &&
    current()
  ) {
    refresh();
    requestSync();
  }
});

const hostedService = createPracticeService((requested: unknown) => {
  startPracticeAccounts();
  refreshAccount();
  select();
  if (
    accountOwner.value === "" &&
    accountStatus.value === "ok" &&
    isObject(requested) &&
    requested.owner === "" &&
    requested.node === "" &&
    typeof requested.localUser === "string" &&
    requested.localUser.length > 0 &&
    requested.localUser.length <= 128
  ) {
    const user = requested.localUser;
    if (deviceProvider === undefined || deviceProvider.scope.localUser !== user) {
      const local = practiceAccount(localStorage(), localPracticeScope(user), true);
      deviceReplica = local;
      deviceProvider = {
        scope: { owner: "", node: "", localUser: user },
        current: () => accountOwner.value === "" && accountStatus.value === "ok",
        read: () => practiceLinkProvider(local.read, local.edit, openLinked).read(),
        achievements: (locale) => {
          local.settle();
          local.reconcileAwards();
          return local.achievements(locale);
        },
        alertPreference: local.alertsEnabled,
        setAlertPreference: (enabled) => {
          const receipt = local.setAlerts(enabled);
          applyReceipt(receipt);
          return receipt;
        },
        edit: (change) => {
          const receipt = local.edit(change);
          applyReceipt(receipt);
          return receipt;
        },
        create: (id, activity, startedAt, rounds, details, onAwards) => {
          const receipt = local.create(
            id,
            activity,
            startedAt,
            rounds,
            details,
            0,
            onAwards
          );
          applyReceipt(receipt);
          return receipt;
        },
        mood: (id, value) => {
          const receipt = local.mood(id, value);
          applyReceipt(receipt);
          return receipt;
        },
        discard: (id) => {
          const receipt = local.discard(id);
          applyReceipt(receipt);
          return receipt;
        },
        unlock: () => undefined
      };
    }
    return deviceProvider;
  }
  return hostedProvider;
});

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
  if (!pendingPoll && waitingSaves.length && current?.()) {
    const next = waitingSaves.shift();
    next?.();
  }
  if (deviceProvider?.current() === true) {
    deviceReplica?.settle();
  }
  if (active !== undefined) {
    active.frame();
  }
}

function startPracticeAccounts(): () => boolean {
  const running = accountFrame;
  if (running !== undefined) {
    return running;
  }
  const frame = startStandaloneAccounts(documents("entity"), "practice");
  accountFrame = frame;
  return frame;
}

/** Apply one link edit through the active account's provider. */
export function editSession(change: LinkEdit): Status {
  if (host !== undefined) {
    writeStatus.value = host.edit(change);
    return writeStatus.value;
  }
  if (replica === undefined || current === undefined || !current()) {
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
  if (host !== undefined) {
    const connected = host;
    return () => {
      const changed = connected.frame(now() * 1000);
      const scope = connected.scope();
      const context = connected.unlockContext();
      const key =
        scope === undefined || context === undefined
          ? ""
          : scope.owner +
            "\n" +
            scope.node +
            "\n" +
            (scope.localUser ?? "") +
            "\n" +
            context.key;
      const selectionChanged = key !== selected;
      if (selectionChanged) {
        stop();
        selected = key;
        activeAccount.value = scope;
      }
      const updated = setSnapshot(connected.read());
      const beforeWrite = writeStatus.value,
        beforeSync = syncStatus.value;
      writeStatus.value = connected.writeStatus();
      syncStatus.value = connected.syncStatus();
      finishDiscard();
      finishStoring();
      return (
        selectionChanged ||
        changed ||
        updated ||
        beforeWrite !== writeStatus.value ||
        beforeSync !== syncStatus.value
      );
    };
  }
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
      nextRefresh = at + (localStorage().ready() ? 5 : 1);
      refreshAccount();
      changed = select();
      if (replica !== undefined) {
        reconcileAwards(replica);
      }
      refresh();
    }
    syncFrame();
    finishDiscard();
    finishStoring();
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

export function achievementAlertPreference(): boolean | undefined {
  if (host !== undefined) {
    return host.alertPreference();
  }
  return accountReady() ? localAlertPreference.value : undefined;
}

export function setAchievementAlertPreference(enabled: boolean): void {
  if (host !== undefined) {
    writeStatus.value = host.setAlertPreference(enabled);
  } else if (replica !== undefined && accountReady()) {
    applyReceipt(replica.setAlerts(enabled));
  }
}

export function practiceAwardsIdle(): boolean {
  return screen.value !== "runner";
}

export function takePracticeAwardAlert(): string[] | undefined {
  const enabled = achievementAlertPreference();
  if (enabled !== true) {
    localAwardAlerts = [];
    return undefined;
  }
  if (!practiceAwardsIdle()) {
    return undefined;
  }
  if (host !== undefined) {
    return host.takeAwardAlert();
  }
  if (localAwardAlerts.length === 0) {
    return undefined;
  }
  const group = localAwardAlerts[0];
  const rest: string[][] = [];
  for (let i = 1; i < localAwardAlerts.length; i++) {
    rest.push(localAwardAlerts[i]);
  }
  localAwardAlerts = rest;
  return group;
}

export function openPractice(key: string): void {
  configured.value = key;
  screen.value = "runner";
}

function reconcileAwards(practice: Replica): void {
  const result = practice.reconcileAwards();
  if (result !== undefined) {
    applyReceipt(result);
  }
}

export function readAchievements(locale: number): AchievementRead {
  if (host !== undefined) {
    return host.achievements(locale, now() * 1000);
  }
  if (
    selected === "guest" &&
    current !== undefined &&
    current() &&
    replica !== undefined
  ) {
    return replica.achievements(locale);
  }
  return hostedProvider?.achievements(locale) ?? { status: "unavailable" };
}

let discarding = false;
let deleting = false;
let discardRecovery: (() => void) | undefined;
let waitingSaves: (() => void)[] = [];
let recovering: { id: string; clear: () => void }[] = [];

export function goHome(): void {
  // Done or Back must not cancel a discard waiting for its create receipt.
  if (discarding) return;
  endProgress();
  discardRecovery = undefined;
  stopSessionSounds();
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
  savable: boolean,
  id?: string,
  clearCheckpoint?: () => void
): string {
  discardRecovery = clearCheckpoint;
  stopSessionSounds();
  const summary: ResultSummary = {
    activity,
    title: details.title,
    item: details.item,
    rounds,
    details,
    savable,
    sessionId: "",
    mood: 0
  };
  if (savable) {
    summary.sessionId = saveSession(activity, startedAt, rounds, details, id);
  } else {
    endProgress();
  }
  result.value = summary;
  screen.value = "results";
  return summary.sessionId;
}

// Saving takes a tenth of a second. Only one that takes longer is worth a message:
// a shorter one would flash.
export const savingSlowly = signal(false);
let savingSince: number | undefined;

export function savingFrame(time: number): boolean {
  savingSince =
    writeStatus.value === "unavailable" ? (savingSince ?? time) : undefined;
  const slow = savingSince !== undefined && time - savingSince >= 1000;
  const changed = slow !== savingSlowly.value;
  if (changed) {
    savingSlowly.value = slow;
  }
  return changed;
}

// A quick restart after Save and Exit can precede the durable receipt and
// history refresh. Do not offer that run for recovery while either is pending.
let storing: string | undefined;

export function storingSession(id: string): boolean {
  return storing === id;
}

function accepted(status: Status, id: string, recoverable: boolean): string {
  if (status !== "ok" && status !== "unavailable") return "";
  if (recoverable) storing = id;
  return id;
}

function finishStoring(): void {
  if (storing === undefined || writeStatus.value === "unavailable") return;
  const data = snapshot.value.data;
  if (writeStatus.value !== "ok" || data?.completedWorkout === storing ||
      data?.days.some(day => day.id === storing)) {
    storing = undefined;
  }
}

// Store a run for the selected account without opening the results, as an
// exit that keeps the session does; its id, or "" when nothing was kept.
export function saveSession(
  activity: number,
  startedAt: number,
  rounds: number[],
  details: Details,
  sessionId?: string
): string {
  const id = sessionId ?? "practice-" + randomId();
  const clear = detachProgress();
  if (clear) discardRecovery = clear;
  function remember(status: Status): string {
    if (clear && status === "ok") clear();
    if (clear && status === "unavailable") recovering.push({ id, clear });
    return accepted(status, id, sessionId !== undefined);
  }
  if (host !== undefined) {
    if (host.scope() === undefined) return "";
    writeStatus.value = host.create(id, activity, startedAt, rounds, details);
    return remember(writeStatus.value);
  }
  const local = replica;
  if (local === undefined || !current?.()) return "";
  const create = (): Status => {
    const receipt = local.create(id, activity, startedAt, rounds, details, 0, (ids) => {
      localAwardAlerts.push(ids);
    });
    if (receipt.status === "unavailable" && !receipt.poll) {
      writeStatus.value = "failed";
      return "failed";
    }
    return applyReceipt(receipt);
  };
  // The replica accepts one conditional write at a time. An award or an
  // earlier session must finish before this run can obtain its own receipt.
  if (pendingPoll || waitingSaves.length) {
    waitingSaves.push(create);
    writeStatus.value = "unavailable";
    return remember("unavailable");
  }
  return remember(create());
}

// Only the first saved session for this activity can offer a linked habit.
// A pending write or an old account snapshot cannot qualify a new result.
export function resultHabit(
  summary: ResultSummary,
  name: string
): (() => HabitReceipt) | undefined {
  const offer = host?.preferences?.offerHabit;
  const data = snapshot.value.data;
  if (!offer || !data || snapshot.value.status !== "ok" || summary.sessionId === "") {
    return undefined;
  }
  let found = false;
  for (const day of data.days) {
    if (day.activity !== summary.activity) {
      continue;
    }
    if (day.id !== summary.sessionId) {
      return undefined;
    }
    found = true;
  }
  if (!found) {
    return undefined;
  }
  const target = data.targets.find((item) => item.activity === summary.activity);
  return target === undefined ? undefined : offer(target, name);
}

export function saveMood(id: string, mood: number): void {
  if (host !== undefined) {
    writeStatus.value = host.mood(id, mood);
    const summary = result.value;
    if (
      (writeStatus.value === "ok" || writeStatus.value === "unavailable") &&
      summary !== undefined &&
      summary.sessionId === id
    ) {
      result.value = summaryWithMood(summary, mood);
    }
    return;
  }
  if (replica === undefined || current === undefined || !current() || id === "") {
    return;
  }
  const status = applyReceipt(replica.mood(id, mood));
  const summary = result.value;
  if (
    (status === "ok" || (status === "unavailable" && pendingPoll !== undefined)) &&
    summary !== undefined &&
    summary.sessionId === id
  ) {
    result.value = summaryWithMood(summary, mood);
  }
}

// History is the durable acknowledgement for this exact run. A successful
// preference, mood or different session write cannot retire its checkpoint.
function finishDiscard(): void {
  settleProgress();
  const data = snapshot.value.data;
  if (recovering.length) {
    recovering = recovering.filter(item => {
      if (data?.days.some(day => day.id === item.id)) {
        item.clear();
        return false;
      }
      return writeStatus.value === "unavailable" || waitingSaves.length > 0 ||
        writeStatus.value === "ok";
    });
  }
  if (!discarding || writeStatus.value === "unavailable" || waitingSaves.length) return;
  const id = result.value?.sessionId;
  if (!id) return;
  if (!deleting) {
    deleting = true;
    if (host !== undefined) {
      writeStatus.value = host.scope() === undefined ? "failed" : host.discard(id);
    } else if (replica && current?.()) {
      const receipt = replica.discard(id);
      if (receipt.status === "unavailable" && !receipt.poll) writeStatus.value = "failed";
      else applyReceipt(receipt);
    } else {
      writeStatus.value = "failed";
    }
    if (writeStatus.value === "unavailable") return;
  }
  deleting = false;
  discarding = false;
  // A failed create may never have made a row. Missing is then the desired
  // outcome. A rejected deletion of an existing row stays visible for retry.
  if (writeStatus.value === "ok" || writeStatus.value === "missing") {
    writeStatus.value = "ok";
    recovering = recovering.filter(item => item.id !== id);
    discardRecovery?.();
    goHome();
  }
}

export function discardSession(id: string): void {
  if (result.value?.sessionId !== id || discarding) return;
  if (!id) {
    discardRecovery?.();
    goHome();
    return;
  }
  discarding = true;
  finishDiscard();
}
