import { signal } from "ziran";
import { now } from "ziran/time/time";
import type { ProductPrice } from "waozi/grants/grants";
import type { UnlockAction, UnlockOperation } from "waozi/grants/node";
import { practiceUnlockContext, startPracticeUnlock } from "./state";

export const taiChiProduct = "inbe.practice.taichi";
export const taiChiOwned = signal(false);
export const taiChiPrice = signal<ProductPrice | undefined>(undefined);
export const unlockBusy = signal(false);
export const unlockNotice = signal("");

let context: { key: string; current: () => boolean } | undefined;
let operation: UnlockOperation | undefined;
let action: UnlockAction = "read";
let nextRead = 0;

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
  taiChiOwned.value = false;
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
  if (!begin("buy")) {
    unlockNotice.value = "practice_unlock_account";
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
        operation?.cancel();
        operation = undefined;
        taiChiOwned.value = false;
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
  if (operation === undefined && now() >= nextRead) {
    nextRead = now() + 1;
    if (begin("read")) {
      changed = true;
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
  nextRead = now() + 60;
  if (result.state === "owned") {
    taiChiOwned.value = result.owned;
    taiChiPrice.value = undefined;
    for (let i = 0; i < result.prices.length; i++) {
      if (result.prices[i].product === taiChiProduct) {
        taiChiPrice.value = result.prices[i];
      }
    }
  } else if (result.state === "unlocked" && action === "buy") {
    taiChiOwned.value = true;
    nextRead = 0;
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
