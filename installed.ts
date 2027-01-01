import { skinEntitlements, type SkinPurchase } from "./skin-products";
import { parseJson, randomId } from "ziran";
import { invokeInstalledContract, listInstalledApps } from "ziran/app/installed";
import type { InstalledInvocation } from "ziran/app/installed";
import { isObject } from "ziran/json/json";
import type { Status } from "ziran/rpc/reply";
import { decodeLinkRead } from "ziran/app/links";
import type { LinkRead } from "ziran/app/links";
import { parsePrices } from "waozi/grants/grants";
import type { UnlockAction, UnlockOperation, UnlockOutcome } from "waozi/grants/node";
import { practiceContract, practiceEndpoints } from "./host";
import type { PracticeDataScope } from "./host";
import type { AchievementRead, AchievementProgress } from "./achievements";
import { practiceAwardId } from "./achievements";
import type { PracticeHost } from "./host";

export interface PracticeScope extends PracticeDataScope {
  /** Pauses transport only. Edits remain in this account’s local outbox. */
  syncPaused?: boolean;
  /** Entity's exact account generation, invalidated even after selecting it again. */
  current: () => boolean;
}

interface Write {
  id: string;
  request: string;
  invocation: InstalledInvocation | undefined;
  accepted: boolean;
  createsSession: boolean;
}

function status(value: unknown): Status {
  if (value === "ok") {
    return "ok";
  }
  if (value === "invalid") {
    return "invalid";
  }
  if (value === "conflict") {
    return "conflict";
  }
  if (value === "missing") {
    return "missing";
  }
  if (value === "unavailable") {
    return "unavailable";
  }
  return "failed";
}

function decodeAchievements(text: string | undefined): AchievementRead {
  const parsed = text === undefined ? undefined : parseJson(text);
  const wire = parsed !== undefined && parsed.ok ? parsed.value : undefined;
  if (!isObject(wire)) {
    return { status: "unavailable" };
  }
  if (wire.status !== "ok") {
    const failure: AchievementRead = { status: status(wire.status) };
    return failure;
  }
  const data = wire.data;
  if (
    !isObject(data) ||
    typeof data.revision !== "string" ||
    !Array.isArray(data.achievements) ||
    data.achievements.length > 60
  ) {
    return { status: "failed" };
  }
  const achievements: AchievementProgress[] = [];
  for (let i = 0; i < data.achievements.length; i++) {
    const entry = data.achievements[i];
    if (
      !isObject(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.group !== "string" ||
      typeof entry.pack !== "string" ||
      typeof entry.icon_source !== "string" ||
      typeof entry.title !== "string" ||
      typeof entry.description !== "string" ||
      typeof entry.progress !== "number" ||
      typeof entry.target !== "number" ||
      typeof entry.awarded !== "boolean" ||
      typeof entry.earned_at !== "number" ||
      typeof entry.earned_day !== "number"
    ) {
      return { status: "failed" };
    }
    achievements.push({
      id: entry.id,
      group: entry.group,
      pack: entry.pack,
      icon_source: entry.icon_source,
      title: entry.title,
      description: entry.description,
      progress: entry.progress,
      target: entry.target,
      awarded: entry.awarded,
      earned_at: entry.earned_at,
      earned_day: entry.earned_day
    });
  }
  return { status: "ok", data: { revision: data.revision, achievements } };
}

function unlockOutcome(text: string | undefined): UnlockOutcome {
  const parsed = text === undefined ? undefined : parseJson(text);
  const value = parsed !== undefined && parsed.ok ? parsed.value : undefined;
  if (!isObject(value)) {
    return { state: "failed" };
  }
  if (value.state === "balance" && typeof value.units === "number" &&
      value.units >= 0 && value.units <= 1e15 && Math.floor(value.units) === value.units) {
    return { state: "balance", units: value.units };
  }
  if (
    value.state === "owned" &&
    typeof value.owned === "boolean" &&
    Array.isArray(value.prices)
  ) {
    // Reuse the Grants wire validator for price bounds and product identities.
    const prices = parsePrices(
      JSON.stringify({
        products: value.prices.map((price) => {
          if (!isObject(price)) {
            return price;
          }
          return {
            product: price.product,
            price_units: price.priceUnits,
            regular_price_units: price.regularPriceUnits,
            trial_until: price.trialUntil
          };
        })
      })
    );
    return prices === undefined
      ? { state: "failed" }
      : { state: "owned", owned: value.owned, prices, practice: skinEntitlements(value.practice),
          emberOwned: value.emberOwned === true };
  }
  if (
    value.state === "granted" &&
    typeof value.grant === "string" &&
    typeof value.expiresAt === "number" &&
    typeof value.origin === "string"
  ) {
    // The grant opens packs only on the node that issued it.
    return {
      state: "granted",
      grant: value.grant,
      expiresAt: value.expiresAt,
      origin: value.origin
    };
  }
  if (value.state === "pending") {
    return { state: "pending" };
  }
  if (value.state === "cancelled") {
    return { state: "cancelled" };
  }
  if (value.state === "signin") {
    return { state: "signin" };
  }
  if (value.state === "offline") {
    return { state: "offline" };
  }
  if (value.state === "insufficient") {
    return { state: "insufficient" };
  }
  if (value.state === "refused") {
    return { state: "refused" };
  }
  if (value.state === "unlocked") {
    return { state: "unlocked" };
  }
  return { state: "failed" };
}

/** The full Practice UI uses this provider without creating a replica in its host. */
export function createInstalledPractice(
  selected: () => PracticeScope | undefined
): PracticeHost {
  return createPracticeClient(selected, (contract, version, request) => {
    const apps = listInstalledApps(contract, version);
    if (apps !== undefined) {
      for (let i = 0; i < apps.length; i++) {
        if (apps[i].id === "practice") {
          return invokeInstalledContract(apps[i], contract, version, request, false);
        }
      }
    }
    return undefined;
  });
}

let sessionRunning = false;

/**
 * A running session shows none of the stored history, so the periodic reads
 * that refresh it wait until the session screen is left.
 */
export function setSessionRunning(running: boolean): void {
  sessionRunning = running;
}

export function isSessionRunning(): boolean {
  return sessionRunning;
}

interface EmbeddedPractice {
  ready: () => boolean;
  read: () => { history: LinkRead; preference: boolean | undefined };
}

/** One client state machine for an explicitly chosen Practice transport. */
export function createPracticeClient(
  selected: () => PracticeScope | undefined,
  transport: (
    contract: string,
    version: number,
    request: string
  ) => InstalledInvocation | undefined,
  documentChanges?: () => number | undefined,
  guestPays: () => boolean = () => false,
  embedded?: EmbeddedPractice
): PracticeHost {
  let scope: PracticeScope | undefined;
  let generation = 0;
  let data: LinkRead = { status: "unavailable" };
  let writing: Status = "ok";
  let syncing: Status = "unavailable";
  let reading: InstalledInvocation | undefined;
  let nextRead = 0;
  let readChanges: number | undefined;
  let awardLocale = -1;
  let awardReading: InstalledInvocation | undefined;
  let awardData: AchievementRead = { status: "unavailable" };
  let nextAwardRead = 0;
  let queue: Write[] = [];
  let alertPreference: boolean | undefined;
  let awardAlerts: string[][] = [];

  function matches(): boolean {
    const value = selected();
    return (
      scope !== undefined &&
      scope.current() &&
      value !== undefined &&
      value.current() &&
      value.owner === scope.owner &&
      value.node === scope.node &&
      value.localUser === scope.localUser
    );
  }

  function select(): boolean {
    if (matches()) {
      return false;
    }
    const value = selected();
    if (scope === undefined && value === undefined) {
      return false;
    }
    generation++;
    scope = value !== undefined && value.current() ? value : undefined;
    data = { status: "unavailable" };
    writing = "ok";
    syncing = "unavailable";
    reading = undefined;
    queue = [];
    nextRead = 0;
    awardLocale = -1;
    awardReading = undefined;
    awardData = { status: "unavailable" };
    nextAwardRead = 0;
    alertPreference = undefined;
    awardAlerts = [];
    return true;
  }

  function invoke(
    contract: string,
    version: number,
    endpoint: string,
    request: string
  ): InstalledInvocation | undefined {
    return scope === undefined
      ? undefined
      : transport(
          contract,
          version,
          JSON.stringify({
            endpoint,
            request,
            scope: { owner: scope.owner, node: scope.node, localUser: scope.localUser }
          })
        );
  }

  function call(endpoint: string, request: string): InstalledInvocation | undefined {
    return invoke(practiceContract.name, practiceContract.version, endpoint, request);
  }

  function enqueue(value: Record<string, unknown>): Status {
    select();
    if (scope === undefined || queue.length >= 32) {
      return "failed";
    }
    const id = "practice-write-" + randomId();
    value.id = id;
    queue.push({
      id,
      request: JSON.stringify(value),
      invocation: undefined,
      accepted: false,
      createsSession: value.kind === "create"
    });
    writing = "unavailable";
    // Consume the local service's initial pending reply now. The first frame
    // after storage settles can then read the receipt and refresh history.
    if (queue.length === 1 && queue[0].createsSession && embedded?.ready()) {
      writeFrame(true);
    }
    return writing;
  }

  // A failed write invalidates its dependent edits, but the next exercise
  // still owns an independent completion and must receive its own receipt.
  function advanceQueue(): void {
    queue.shift();
    if (writing !== "ok") {
      while (queue.length && !queue[0].createsSession) queue.shift();
    }
    if (queue.length) writing = "unavailable";
    nextRead = 0;
  }

  function dispatch(write: Write): boolean {
    write.invocation = call(
      write.accepted ? practiceEndpoints.result : practiceEndpoints.write,
      write.accepted ? JSON.stringify({ id: write.id }) : write.request
    );
    if (write.invocation === undefined) {
      writing = "failed";
      advanceQueue();
      return false;
    }
    // A write is sent once. A missing receipt is never a reason to resubmit.
    write.accepted = true;
    return true;
  }

  function writeFrame(starting = false): boolean {
    if (queue.length === 0) {
      return false;
    }
    const write = queue[0];
    if (write.invocation === undefined && !dispatch(write)) return true;
    const invocation = write.invocation;
    if (invocation === undefined) {
      return false;
    }
    const result = invocation.poll();
    if (result.state === "pending") {
      return false;
    }
    write.invocation = undefined;
    const parsed = result.reply === undefined ? undefined : parseJson(result.reply);
    const value = parsed !== undefined && parsed.ok ? parsed.value : undefined;
    if (isObject(value) && value.status === "pending") {
      return false;
    }
    if (starting) {
      // An immediate final reply belongs to the next frame too. Keep it
      // intact so even a failure or missing reply cannot cause a second send.
      write.invocation = { poll: () => result };
      return false;
    }
    // Only a live invocation or a pending receipt can still settle.
    const final = isObject(value) ? status(value.status) : "failed";
    writing = final === "unavailable" ? "failed" : final;
    if (
      writing === "ok" &&
      write.createsSession &&
      isObject(value) &&
      isObject(value.data)
    ) {
      const rawIds = value.data.awards;
      if (Array.isArray(rawIds) && rawIds.length > 0 && rawIds.length <= 60) {
        const ids: string[] = [];
        for (let i = 0; i < rawIds.length; i++) {
          const id: unknown = rawIds[i];
          if (typeof id === "string" && practiceAwardId(id)) {
            ids.push(id);
          }
        }
        if (ids.length === rawIds.length) {
          awardAlerts.push(ids);
        }
      }
    }
    advanceQueue();
    return true;
  }

  function unlock(action: UnlockAction, purchase?: SkinPurchase): UnlockOperation | undefined {
    select();
    if (scope === undefined || (scope.localUser !== undefined && !guestPays())) {
      return undefined;
    }
    const at = generation;
    const id = "practice-unlock-" + randomId();
    const request = purchase === undefined ? { id, action } : { id, action: "skin-buy", purchase };
    let invocation = call(practiceEndpoints.unlock, JSON.stringify(request));
    let final: UnlockOutcome | undefined;
    if (invocation === undefined) {
      return undefined;
    }
    return {
      poll: () => {
        if (at !== generation || !matches()) {
          final = { state: "cancelled" };
        }
        if (final !== undefined) {
          return final;
        }
        if (invocation === undefined) {
          invocation = call(practiceEndpoints.unlockResult, JSON.stringify({ id }));
        }
        if (invocation === undefined) {
          final = { state: "offline" };
          return final;
        }
        const result = invocation.poll();
        if (result.state === "pending") {
          return { state: "pending" };
        }
        invocation = undefined;
        // Until the host's account has signed in, it never sent this read.
        const outcome: UnlockOutcome =
          action === "read" && result.reply === '{"status":"unavailable"}'
            ? { state: "cancelled" }
            : unlockOutcome(result.reply);
        if (outcome.state !== "pending") {
          final = outcome;
        }
        return outcome;
      },
      cancel: () => {
        if (final === undefined && at === generation && matches()) {
          call(practiceEndpoints.cancelUnlock, JSON.stringify({ id }));
        }
        final = { state: "cancelled" };
        return final;
      }
    };
  }

  function updateHistory(
    next: LinkRead, preference: boolean | undefined, changed: boolean, linksOnly: boolean
  ): boolean {
    // An unchanged poll must not invalidate the entire host screen.
    // A preference can change independently of the session revision.
    if (
      next.status !== syncing ||
      next.data?.revision !== data.data?.revision ||
      preference !== alertPreference
    ) {
      // Awards share the document with sessions. Keep the revision for
      // achievement reads, but an empty history has no linked edits
      // whose base needs refreshing. Never hide a write or scope change.
      const unchangedLinks =
        linksOnly && !changed && syncing === "ok" && next.status === "ok" &&
        preference === alertPreference && data.data?.days.length === 0 &&
        next.data?.days.length === 0 &&
        JSON.stringify(data.data?.targets) === JSON.stringify(next.data?.targets);
      data = next;
      syncing = next.status;
      alertPreference = preference;
      changed = !unchangedLinks;
    }
    if (alertPreference === false) {
      awardAlerts = [];
    }
    return changed;
  }

  return {
    frame: (time, linksOnly = false) => {
      let changed = select();
      if (scope === undefined) {
        return changed;
      }
      changed = writeFrame() || changed;
      // A pending write will invalidate history when its receipt arrives.
      if (queue.length > 0 && reading === undefined) return changed;
      // nextRead is zero after a write or a new selection, which still reads.
      const waiting = sessionRunning && nextRead !== 0 && data.data !== undefined;
      if (reading === undefined && time >= nextRead && !waiting) {
        // Embedded hosts watch this account's documents. Sample before the
        // read so a write racing its reply always triggers the next poll.
        // A selection or write resets nextRead and must bypass this cache.
        const changes = documentChanges?.();
        const reuse = nextRead !== 0 && changes !== undefined && changes === readChanges &&
          syncing === "ok" && data.data !== undefined && alertPreference !== undefined;
        nextRead = time + 2000;
        if (reuse) return changed;
        readChanges = changes;
        if (embedded !== undefined) {
          const snapshot = embedded.read();
          return updateHistory(snapshot.history, snapshot.preference, changed, linksOnly);
        }
        reading = call(practiceEndpoints.read, "{}");
        if (reading === undefined) {
          changed = syncing !== "unavailable" || changed;
          data = { status: "unavailable" };
          syncing = "unavailable";
        }
      }
      if (reading !== undefined) {
        const result = reading.poll();
        if (result.state !== "pending") {
          reading = undefined;
          const next = decodeLinkRead(result.reply);
          // The service writes this value last, so the history before it is
          // decoded only once.
          const preference = result.reply?.endsWith('"achievementAlerts":true}')
            ? true
            : result.reply?.endsWith('"achievementAlerts":false}')
              ? false
              : undefined;
          changed = updateHistory(next, preference, changed, linksOnly);
        }
      }
      return changed;
    },
    scope: () => (matches() ? scope : undefined),
    read: () => (matches() ? data : { status: "unavailable" }),
    alertPreference: () => (matches() ? alertPreference : undefined),
    setAlertPreference: (enabled) => enqueue({ kind: "achievement-alerts", enabled }),
    takeAwardAlert: () => {
      if (!matches() || alertPreference !== true || awardAlerts.length === 0) {
        return undefined;
      }
      const first = awardAlerts[0];
      const rest: string[][] = [];
      for (let i = 1; i < awardAlerts.length; i++) {
        rest.push(awardAlerts[i]);
      }
      awardAlerts = rest;
      return first;
    },
    achievements: (locale, time) => {
      if (!matches()) {
        return { status: "unavailable" };
      }
      if (awardLocale !== locale) {
        awardLocale = locale;
        awardReading = undefined;
        awardData = { status: "unavailable" };
        nextAwardRead = 0;
      }
      if (
        awardReading === undefined &&
        time >= nextAwardRead &&
        (awardData.data === undefined ||
          awardData.data.revision !== data.data?.revision)
      ) {
        nextAwardRead = time + 2000;
        awardReading = call(practiceEndpoints.achievements, JSON.stringify({ locale }));
        if (awardReading === undefined) {
          awardData = { status: "unavailable" };
        }
      }
      if (awardReading !== undefined) {
        const result = awardReading.poll();
        if (result.state !== "pending") {
          awardReading = undefined;
          awardData = decodeAchievements(result.reply);
        }
      }
      return awardData;
    },
    writeStatus: () => writing,
    syncStatus: () => syncing,
    edit: (change) =>
      enqueue({
        kind: "edit",
        session: change.session_id,
        target: change.id,
        base: change.base,
        deleted: change.deleted,
        rounds: change.rounds
      }),
    create: (id, activity, startedAt, rounds, details) =>
      enqueue({ kind: "create", session: id, activity, startedAt, rounds, details }),
    mood: (id, mood) => enqueue({ kind: "mood", session: id, mood }),
    discard: (id) => enqueue({ kind: "discard", session: id }),
    unlockContext: () => {
      select();
      if (scope === undefined) {
        return undefined;
      }
      const at = generation;
      return { key: String(at), current: () => at === generation && matches() };
    },
    unlock,
    purchaseSkin: (purchase) => unlock("buy", purchase)
  };
}
