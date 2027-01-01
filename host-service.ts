import { skinPurchase, type SkinPurchase } from "./skin-products";
import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import { validId } from "waozi/entity/inbe-cursor";
import { localDate } from "ziran/time/time";
import { languageCodes } from "ziran/i18n/languages";
import type { LinkEdit, LinkRead, LinkReceipt } from "ziran/app/links";
import type { UnlockAction, UnlockOperation } from "waozi/grants/node";
import { createSessionDocument } from "./sessions";
import type { Details } from "./sessions";
import type { AchievementRead } from "./achievements";
import { practiceEndpoints } from "./host";
import type { PracticeDataScope } from "./host";

export interface PracticeProvider {
  scope: PracticeDataScope;
  current: () => boolean;
  read: () => LinkRead;
  achievements: (locale: number) => AchievementRead;
  alertPreference: () => boolean | undefined;
  setAlertPreference: (enabled: boolean) => LinkReceipt;
  edit: (change: LinkEdit) => LinkReceipt;
  create: (
    id: string,
    activity: number,
    startedAt: number,
    rounds: number[],
    details: Details,
    onAwards: (ids: string[]) => void
  ) => LinkReceipt;
  mood: (id: string, value: number) => LinkReceipt;
  discard: (id: string) => LinkReceipt;
  unlock: (action: UnlockAction, purchase?: SkinPurchase) => UnlockOperation | undefined;
}

interface Write {
  id: string;
  request: string;
  receipt: LinkReceipt;
  awards: () => string[] | undefined;
}

interface Unlock {
  id: string;
  request: string;
  operation: UnlockOperation;
}

const unavailable = '{"status":"unavailable"}';
const invalid = '{"status":"invalid"}';
const pending = '{"status":"pending"}';

function receipt(write: Write): string {
  if (write.receipt.poll !== undefined) {
    const settled = write.receipt.poll();
    if (settled === undefined) {
      return pending;
    }
    write.receipt = { status: settled.status, revision: settled.revision };
  }
  return JSON.stringify({
    status: write.receipt.status,
    data: { revision: write.receipt.revision, awards: write.awards() }
  });
}

function writeRequest(
  provider: PracticeProvider,
  value: unknown,
  onAwards: (ids: string[]) => void
): LinkReceipt | undefined {
  if (isObject(value) && value.kind === "achievement-alerts") {
    return typeof value.enabled === "boolean"
      ? provider.setAlertPreference(value.enabled)
      : undefined;
  }
  if (
    !isObject(value) ||
    typeof value.session !== "string" ||
    !validId(value.session)
  ) {
    return undefined;
  }
  if (value.kind === "discard") {
    return provider.discard(value.session);
  }
  if (value.kind === "edit") {
    if (
      typeof value.base !== "string" ||
      typeof value.target !== "string" ||
      typeof value.deleted !== "boolean" ||
      !Array.isArray(value.rounds) ||
      value.rounds.length > 12
    ) {
      return undefined;
    }
    const rounds: number[] = [];
    for (let i = 0; i < value.rounds.length; i++) {
      const seconds = value.rounds[i];
      if (
        typeof seconds !== "number" ||
        Math.floor(seconds) !== seconds ||
        seconds < 1 ||
        seconds > 999
      ) {
        return undefined;
      }
      rounds.push(seconds);
    }
    return provider.edit({
      base: value.base,
      id: value.target,
      session_id: value.session,
      deleted: value.deleted,
      rounds
    });
  }
  if (value.kind === "mood") {
    return typeof value.mood === "number" &&
      Math.floor(value.mood) === value.mood &&
      value.mood >= 1 &&
      value.mood <= 5
      ? provider.mood(value.session, value.mood)
      : undefined;
  }
  if (
    value.kind !== "create" ||
    typeof value.activity !== "number" ||
    typeof value.startedAt !== "number" ||
    !Array.isArray(value.rounds) ||
    value.rounds.length > 12 ||
    !isObject(value.details)
  ) {
    return undefined;
  }
  const details = value.details;
  if (
    typeof details.duration_seconds !== "number" ||
    typeof details.repetitions !== "number" ||
    typeof details.start_seconds !== "number" ||
    typeof details.end_seconds !== "number" ||
    typeof details.cycles !== "number" ||
    typeof details.item !== "string" ||
    typeof details.title !== "string"
  ) {
    return undefined;
  }
  const checked: Details = {
    version: 1,
    duration_seconds: details.duration_seconds,
    repetitions: details.repetitions,
    start_seconds: details.start_seconds,
    end_seconds: details.end_seconds,
    cycles: details.cycles,
    item: details.item,
    title: details.title
  };
  const rounds: number[] = [];
  for (let i = 0; i < value.rounds.length; i++) {
    if (typeof value.rounds[i] !== "number") {
      return undefined;
    }
    rounds.push(value.rounds[i]);
  }
  if (
    createSessionDocument({
      id: value.session,
      activity: value.activity,
      started_at: value.startedAt,
      local_date: localDate(value.startedAt),
      rounds,
      details: checked,
      mood: 0
    }) === ""
  ) {
    return undefined;
  }
  return provider.create(
    value.session,
    value.activity,
    value.startedAt,
    rounds,
    checked,
    onAwards
  );
}

/** Receipts are scoped to the exact account generation. A duplicate request
    shares its original receipt; polling never repeats a purchase or write. */
export function createPracticeService(
  current: (scope: unknown) => PracticeProvider | undefined
) {
  let selected: PracticeProvider | undefined;
  let writes: Write[] = [];
  let unlocks: Unlock[] = [];
  return (request: string): string | undefined => {
    const parsed = parseJson(request);
    const envelope = parsed.ok ? parsed.value : undefined;
    if (
      !isObject(envelope) ||
      typeof envelope.endpoint !== "string" ||
      !envelope.endpoint.startsWith("practice.v1.")
    ) {
      return undefined;
    }
    const provider = current(envelope.scope);
    if (selected !== provider || (selected !== undefined && !selected.current())) {
      for (let i = 0; i < unlocks.length; i++) {
        unlocks[i].operation.cancel();
      }
      selected = provider;
      writes = [];
      unlocks = [];
    }
    if (
      provider === undefined ||
      !provider.current() ||
      !isObject(envelope.scope) ||
      envelope.scope.owner !== provider.scope.owner ||
      envelope.scope.node !== provider.scope.node ||
      envelope.scope.localUser !== provider.scope.localUser
    ) {
      return unavailable;
    }
    if (envelope.endpoint === practiceEndpoints.read) {
      const read = provider.read();
      return JSON.stringify({
        status: read.status,
        data: read.data,
        achievementAlerts: provider.alertPreference()
      });
    }
    if (envelope.endpoint === practiceEndpoints.alertPreference) {
      const enabled = provider.alertPreference();
      return enabled === undefined
        ? unavailable
        : JSON.stringify({ status: "ok", data: { enabled } });
    }
    if (typeof envelope.request !== "string" || envelope.request.length > 8192) {
      return invalid;
    }
    const decoded = parseJson(envelope.request);
    const value = decoded.ok ? decoded.value : undefined;
    if (envelope.endpoint === practiceEndpoints.achievements) {
      return isObject(value) &&
        typeof value.locale === "number" &&
        Math.floor(value.locale) === value.locale &&
        value.locale >= 0 &&
        value.locale < languageCodes.length
        ? JSON.stringify(provider.achievements(value.locale))
        : invalid;
    }
    if (!isObject(value) || typeof value.id !== "string" || !validId(value.id)) {
      return invalid;
    }
    if (
      envelope.endpoint === practiceEndpoints.write ||
      envelope.endpoint === practiceEndpoints.result
    ) {
      for (let i = 0; i < writes.length; i++) {
        if (writes[i].id === value.id) {
          if (
            envelope.endpoint === practiceEndpoints.write &&
            writes[i].request !== envelope.request
          ) {
            return invalid;
          }
          return receipt(writes[i]);
        }
      }
      if (envelope.endpoint === practiceEndpoints.result) {
        return unavailable;
      }
      // A new write is accepted only once its predecessor settles. Older
      // entries are final and need no polling or reply serialization here.
      const last = writes[writes.length - 1];
      if (last !== undefined && last.receipt.poll !== undefined && receipt(last) === pending) {
        return unavailable;
      }
      let awards: string[] | undefined;
      const result = writeRequest(provider, value, (ids) => {
        awards = ids;
      });
      if (result === undefined) {
        return invalid;
      }
      const entry = {
        id: value.id,
        request: envelope.request,
        receipt: result,
        awards: () => awards
      };
      if (writes.length >= 32) {
        const retained: Write[] = [];
        for (let i = 1; i < writes.length; i++) {
          retained.push(writes[i]);
        }
        writes = retained;
      }
      writes.push(entry);
      return receipt(entry);
    }
    for (let i = 0; i < unlocks.length; i++) {
      const entry = unlocks[i];
      if (entry.id === value.id) {
        if (
          envelope.endpoint === practiceEndpoints.unlock &&
          entry.request !== envelope.request
        ) {
          return invalid;
        }
        if (envelope.endpoint === practiceEndpoints.cancelUnlock) {
          return JSON.stringify(entry.operation.cancel());
        }
        if (
          envelope.endpoint === practiceEndpoints.unlock ||
          envelope.endpoint === practiceEndpoints.unlockResult
        ) {
          return JSON.stringify(entry.operation.poll());
        }
        return invalid;
      }
    }
    const purchase = value.action === "skin-buy" ? skinPurchase(value.purchase) : undefined;
    if ((value.action === "skin-buy" && purchase === undefined) ||
        (value.action !== "skin-buy" && value.purchase !== undefined)) {
      return invalid;
    }
    if (
      envelope.endpoint !== practiceEndpoints.unlock ||
      (purchase === undefined && value.action !== "read" && value.action !== "balance" &&
        value.action !== "buy" && value.action !== "grant")
    ) {
      return unavailable;
    }
    // Do not discard an active purchase receipt to make room for another call.
    if (unlocks.length >= 32) {
      if (unlocks[0].operation.poll().state === "pending") {
        return unavailable;
      }
      const retained: Unlock[] = [];
      for (let i = 1; i < unlocks.length; i++) {
        retained.push(unlocks[i]);
      }
      unlocks = retained;
    }
    const action: UnlockAction =
      purchase !== undefined || value.action === "buy" ? "buy" :
      value.action === "grant" ? "grant" : value.action === "balance" ? "balance" : "read";
    const operation = provider.unlock(action, purchase);
    if (operation === undefined) {
      return unavailable;
    }
    unlocks.push({ id: value.id, request: envelope.request, operation });
    return JSON.stringify(operation.poll());
  };
}
