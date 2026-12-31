import { readData, signal, writeData } from "ziran";
import { now } from "ziran/time/time";
import {
  ownedRefreshSeconds,
  ownershipRecord,
  parseOwnership,
  shownPrice
} from "waozi/grants/grants";
import type { ProductPrice, ShownPrice } from "waozi/grants/grants";
import type { UnlockAction, UnlockOperation } from "waozi/grants/node";
import {
  askForDew,
  lacksDew,
  pollSkinBalance,
  readSkinDew,
  selectSkinDew,
  skinDewFrame,
  skinDewWaiting
} from "./skin-dew";
import { openGuestDew } from "waozi/entity/profile";
import {
  practiceUnlockContext,
  practiceUnlockOwner,
  startPracticeUnlock
} from "./state";

export const taiChiProduct = "inbe.practice.taichi";
/** The node's answer for the connected account; it alone authorizes downloads. */
export const taiChiOwned = signal(false);
/** What to show: the node's answer, or the cached one until the node answers. */
export const taiChiShownOwned = signal(false);
export const taiChiPrice = signal<ProductPrice | undefined>(undefined);
export const unlockBusy = signal(false);
export const unlockNotice = signal("");

let context: { key: string; current: () => boolean } | undefined;
let operation: UnlockOperation | undefined;
let action: UnlockAction = "read";
let nextRead = 0;
let settledAt = 0;
/** How soon an open shop asks again after a read that got no answer. */
const retrySeconds = 5;

const cacheKey = "unlocks.taichi";

/** The device-local ownership cache, {"account_id","taichi"}. It only shows
    state while the node has not answered and never authorizes a download. */
function cached(): boolean {
  const owner = practiceUnlockOwner();
  if (owner === undefined) {
    return false;
  }
  return parseOwnership(readData("practice", cacheKey, ""), owner) === true;
}

function remember(owned: boolean): void {
  const owner = practiceUnlockOwner();
  const record = owner === undefined ? undefined : ownershipRecord(owner, owned);
  if (record !== undefined) {
    writeData("practice", cacheKey, record);
  }
}

function settleOwned(owned: boolean): void {
  taiChiOwned.value = owned;
  taiChiShownOwned.value = owned;
  remember(owned);
}

/** The price to show: 100 Dew until the node answers, and the regular price
    beside an offer while it runs. */
export function taiChiShownPrice(): ShownPrice {
  return shownPrice(taiChiPrice.value, now());
}

function select(): boolean {
  const selected = practiceUnlockContext();
  if (context === undefined && selected === undefined) {
    return false;
  }
  if (
    context !== undefined &&
    context.current() &&
    selected !== undefined &&
    context.key === selected.key
  ) {
    return false;
  }
  if (operation !== undefined) {
    operation.cancel();
  }
  operation = undefined;
  context = selected;
  selectSkinDew(selected);
  taiChiOwned.value = false;
  taiChiShownOwned.value = cached();
  taiChiPrice.value = undefined;
  unlockBusy.value = false;
  unlockNotice.value = "";
  nextRead = 0;
  return true;
}

function begin(request: UnlockAction): boolean {
  operation = startPracticeUnlock(request);
  if (operation === undefined) {
    return false;
  }
  action = request;
  unlockBusy.value = true;
  unlockNotice.value = "";
  return true;
}

/** The offer needs its price, which a guest can only read once connected. */
export function showTaiChiOffer(): void {
  openGuestDew();
  refreshUnlocks();
}

/** Only an explicit purchase action sends a buy. Reads are safe to refresh. */
export function buyTaiChi(): void {
  select();
  if (
    context === undefined ||
    operation !== undefined ||
    taiChiOwned.value ||
    taiChiPrice.value === undefined
  ) {
    return;
  }
  if (lacksDew(taiChiPrice.value.priceUnits)) {
    return;
  }
  if (!begin("buy")) {
    unlockNotice.value = askForDew("practice_unlock_account");
  }
}

export function refreshUnlocks(): void {
  nextRead = 0;
}

export function startTaiChiGrant(): UnlockOperation | undefined {
  const grant = startPracticeUnlock("grant");
  if (grant === undefined) {
    return undefined;
  }
  return {
    poll: () => {
      const result = grant.poll();
      if (result.state === "refused") {
        // The node no longer grants it: forget the cached ownership too.
        operation?.cancel();
        operation = undefined;
        settleOwned(false);
        taiChiPrice.value = undefined;
        unlockBusy.value = false;
        refreshUnlocks();
      }
      return result;
    },
    cancel: grant.cancel
  };
}

/** Ephemeral ownership is cleared on every account/node/session change. */
export function unlockFrame(): boolean {
  let changed = select();
  if (context === undefined) {
    return changed;
  }
  if (skinDewFrame()) {
    // An older read could predate the charge. Never cancel another purchase.
    if (operation !== undefined && action === "read") {
      operation.cancel();
      operation = undefined;
      unlockBusy.value = false;
    }
    nextRead = 0;
    changed = true;
  }
  if (pollSkinBalance()) changed = true;
  if (operation === undefined && skinDewWaiting() && now() >= settledAt + retrySeconds) {
    nextRead = 0;
  }
  if (operation === undefined && now() >= nextRead) {
    nextRead = now() + 1;
    if (begin("read")) {
      changed = true;
    } else {
      settledAt = now();
      readSkinDew({ state: "offline" });
    }
  }
  if (operation === undefined) {
    return changed;
  }
  const result = operation.poll();
  if (result.state === "pending") {
    return changed;
  }
  operation = undefined;
  unlockBusy.value = false;
  settledAt = now();
  if (action === "read" && result.state === "cancelled") {
    // Nothing was asked yet, as when no account session could start a read.
    nextRead = now() + 1;
    readSkinDew({ state: "offline" });
    return true;
  }
  nextRead = action === "buy" ? 0 : now() + ownedRefreshSeconds;
  if (action === "read") readSkinDew(result);
  if (result.state === "owned") {
    settleOwned(result.owned);
    taiChiPrice.value = undefined;
    for (let i = 0; i < result.prices.length; i++) {
      if (result.prices[i].product === taiChiProduct) {
        taiChiPrice.value = result.prices[i];
      }
    }
  } else if (result.state === "unlocked" && action === "buy") {
    settleOwned(true);
    nextRead = 0;
  } else if (result.state === "insufficient" && action === "buy") {
    unlockNotice.value = askForDew("practice_unlock_funds");
  } else if (result.state === "signin" && action === "buy") {
    unlockNotice.value = askForDew("practice_unlock_account");
  } else {
    unlockNotice.value =
      result.state === "insufficient"
        ? "practice_unlock_funds"
        : result.state === "signin"
          ? "practice_unlock_account"
          : "practice_unlock_error";
  }
  return true;
}
