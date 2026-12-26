import { parseJson, readData, signal, writeData } from "ziran";
import { ownerValid, type PracticeEntitlements, type ProductPrice } from "waozi/grants/grants";
import type { UnlockOperation, UnlockOutcome } from "waozi/grants/node";
import { practiceUnlockScope, startPracticeUnlock } from "./state";
import {
  dewUnits,
  emberProduct,
  skinEntitlements,
  skinPurchase,
  starPacks,
  type SkinPurchase
} from "./skin-products";

export const emberOwned = signal(false);
/** Net purchased balance. The node keeps the lifetime total as the pack retry key. */
export const purchasedStars = signal(0);
export const skinDewReady = signal(false);
export const skinDewBusy = signal(false);
export const skinDewNotice = signal("");
const account = signal<PracticeEntitlements | undefined>(undefined);
let context: { key: string; current: () => boolean } | undefined;
let cacheKey = "";
let purchase: UnlockOperation | undefined;
let refresh = false;
let pending: SkinPurchase | undefined;

export function starSkinPaid(skin: number): number {
  const owned = account.value;
  if (owned === undefined) return 0;
  if (skin === 1) return owned.tidal;
  if (skin === 3) return owned.orbit;
  if (skin === 4) return owned.bloom;
  return 0;
}

export function starSkinOwned(skin: number): boolean {
  return starSkinPaid(skin) > 0;
}

function show(value: PracticeEntitlements | undefined): void {
  account.value = value;
  emberOwned.value = value?.ember === true;
  purchasedStars.value =
    value === undefined ? 0 : value.purchasedStars - value.tidal - value.orbit - value.bloom;
}

function scopeKey(): string {
  const scope = practiceUnlockScope();
  return scope === undefined || !ownerValid(scope.owner) || scope.node === ""
    ? ""
    : JSON.stringify(["unlocks.skins", scope.owner, scope.node]);
}

/** Called on every account, session or node change. Cached ownership lets
    the account keep its look offline but cannot authorize another payment. */
export function selectSkinDew(selected: { key: string; current: () => boolean } | undefined): void {
  purchase?.cancel();
  purchase = undefined;
  context = selected;
  pending = undefined;
  refresh = false;
  skinDewReady.value = false;
  skinDewBusy.value = false;
  skinDewNotice.value = "";
  cacheKey = selected === undefined ? "" : scopeKey();
  const saved = cacheKey === "" ? undefined : parseJson(readData("practice", cacheKey, ""));
  show(saved?.ok ? skinEntitlements(saved.value) : undefined);
}

function quoted(prices: ProductPrice[], product: string): boolean {
  let found = false;
  for (const price of prices) {
    if (price.product !== product) continue;
    if (found || price.priceUnits !== dewUnits(product)) return false;
    found = true;
  }
  return found;
}

function reconciled(request: SkinPurchase, value: PracticeEntitlements): boolean {
  const product = request.product;
  if (product === emberProduct) return value.ember;
  if (product === "practice.tidal") return value.tidal > 0;
  if (product === "practice.orbit") return value.orbit > 0;
  if (product === "practice.bloom") return value.bloom > 0;
  const before = account.value?.purchasedStars;
  const count = product === starPacks[0] ? 40 : product === starPacks[1] ? 110 : 240;
  return before !== undefined && value.purchasedStars >= before + count;
}

/** Share the regular authenticated ownership read with Tai Chi. Replacing
    the whole snapshot makes duplicate replies and uncertain POSTs safe. */
export function readSkinDew(result: UnlockOutcome): void {
  if (purchase !== undefined || !context?.current() || cacheKey === "" || cacheKey !== scopeKey())
    return;
  const request = pending;
  pending = undefined;
  skinDewBusy.value = false;
  skinDewReady.value = false;
  if (result.state === "owned" && result.practice !== undefined) {
    const value = skinEntitlements(result.practice);
    if (value !== undefined) {
      if (request !== undefined) {
        if (reconciled(request, value)) skinDewNotice.value = "";
        else if (skinDewNotice.value === "") skinDewNotice.value = "practice_unlock_error";
      }
      show(value);
      const text = JSON.stringify(value);
      if (readData("practice", cacheKey, "") !== text) writeData("practice", cacheKey, text);
      skinDewReady.value =
        quoted(result.prices, emberProduct) &&
        quoted(result.prices, starPacks[0]) &&
        quoted(result.prices, starPacks[1]) &&
        quoted(result.prices, starPacks[2]);
    }
  }
  if (!skinDewReady.value && request !== undefined && skinDewNotice.value === "") {
    skinDewNotice.value = "practice_unlock_error";
  }
}

function begin(request: SkinPurchase): void {
  if (skinDewBusy.value) return;
  if (!context?.current() || cacheKey === "" || cacheKey !== scopeKey()) {
    skinDewNotice.value = "practice_unlock_account";
    return;
  }
  const valid = skinPurchase(request);
  if (!skinDewReady.value || valid === undefined) {
    skinDewNotice.value = "practice_unlock_error";
    return;
  }
  purchase = startPracticeUnlock("buy", valid);
  skinDewReady.value = false;
  pending = purchase === undefined ? undefined : valid;
  skinDewBusy.value = purchase !== undefined;
  skinDewNotice.value = purchase === undefined ? "practice_unlock_account" : "";
  refresh = purchase === undefined;
}

export function buyEmber(): void {
  if (!emberOwned.value)
    begin({ product: emberProduct, confirmation: { expectedUnits: dewUnits(emberProduct) } });
}

export function buyStars(count: number): void {
  const product =
    count === 40 ? starPacks[0] : count === 110 ? starPacks[1] : count === 240 ? starPacks[2] : "";
  if (product === "") return;
  begin({
    product,
    confirmation: { expectedUnits: dewUnits(product), expectedStars: account.value?.purchasedStars }
  });
}

export function buyStarSkin(skin: number, amount: number): void {
  const product =
    skin === 1
      ? "practice.tidal"
      : skin === 3
        ? "practice.orbit"
        : skin === 4
          ? "practice.bloom"
          : "";
  if (product === "" || starSkinOwned(skin) || amount > purchasedStars.value) return;
  begin({ product, confirmation: { spendStars: amount } });
}

export function refreshSkinDew(): void {
  if (skinDewBusy.value) return;
  skinDewNotice.value = "";
  refresh = true;
}

/** True requests a fresh GET, never a replay of a buy. */
export function skinDewFrame(): boolean {
  if (purchase !== undefined) {
    const result = purchase.poll();
    if (result.state === "pending") return false;
    purchase = undefined;
    if (result.state !== "unlocked") {
      skinDewNotice.value =
        result.state === "insufficient"
          ? "practice_unlock_funds"
          : result.state === "signin"
            ? "practice_unlock_account"
            : "practice_unlock_error";
    }
    refresh = true;
  }
  const requested = refresh;
  refresh = false;
  return requested;
}
