import { parseJson, readData, signal, writeData } from "ziran";
import { now } from "ziran/time/time";
import { ownerValid, type PracticeEntitlements, type ProductPrice } from "waozi/grants/grants";
import type { UnlockOperation, UnlockOutcome } from "waozi/grants/node";
import { openGuestDew } from "waozi/entity/profile";
import { openDewPage, practiceUnlockScope, startPracticeUnlock } from "./state";
import {
  confirmedPurchase,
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
/** Account balance in millionths of Dew. Unknown until this account's GET succeeds. */
export const skinDewBalance = signal<number | undefined>(undefined);
export const skinDewReady = signal(false);
export const skinDewBusy = signal(false);
export const skinDewNotice = signal("");
const account = signal<PracticeEntitlements | undefined>(undefined);
let context: { key: string; current: () => boolean } | undefined;
let cacheKey = "";
let purchase: UnlockOperation | undefined;
let balanceRead: UnlockOperation | undefined;
let prices: ProductPrice[] | undefined;
let refresh = false;
/** The shop is open, and the node has not answered the last reads. */
let shown = false;
let unanswered = false;
/** When the person went to the page that sells Dew. */
let left: number | undefined;
let pending: SkinPurchase | undefined;
// A confirmed purchase that needs a fresh account read before it can be paid.
let waiting: SkinPurchase | undefined;
let waitingUntil = 0;
/** How long a confirmed purchase may wait before the shop says it failed. */
const purchaseWaitSeconds = 15;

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
  balanceRead?.cancel();
  balanceRead = undefined;
  skinDewBalance.value = undefined;
  prices = undefined;
  context = selected;
  pending = undefined;
  waiting = undefined;
  refresh = false;
  unanswered = false;
  skinDewReady.value = false;
  skinDewBusy.value = false;
  skinDewNotice.value = "";
  cacheKey = selected === undefined ? "" : scopeKey();
  const saved = cacheKey === "" ? undefined : parseJson(readData("practice", cacheKey, ""));
  show(saved?.ok ? skinEntitlements(saved.value) : undefined);
  if (saved?.ok && saved.value === emberProduct) emberOwned.value = true;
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

function remember(value: PracticeEntitlements | undefined): void {
  // An older node can report an Ember unlock without a star ledger.
  if (value === undefined) emberOwned.value = true;
  else show(value);
  const text = JSON.stringify(value ?? emberProduct);
  if (readData("practice", cacheKey, "") !== text) writeData("practice", cacheKey, text);
}

function reconciled(request: SkinPurchase, value: PracticeEntitlements): boolean {
  if (request.product === emberProduct) return value.ember;
  if (request.product === "practice.tidal") return value.tidal > 0;
  if (request.product === "practice.orbit") return value.orbit > 0;
  if (request.product === "practice.bloom") return value.bloom > 0;
  const before = account.value;
  return before !== undefined && value.purchasedStars >= confirmedPurchase(before, request).purchasedStars;
}

/** A snapshot can lag a settled receipt. The lifetime total only increases,
    and the purchased portion of a permanent skin is recorded exactly once. */
function reconcile(value: PracticeEntitlements): void {
  const before = account.value;
  const merged = {
    ember: emberOwned.value || value.ember,
    purchasedStars: Math.max(before?.purchasedStars ?? 0, value.purchasedStars),
    tidal: before?.tidal || value.tidal,
    orbit: before?.orbit || value.orbit,
    bloom: before?.bloom || value.bloom
  };
  if (skinEntitlements(merged) === undefined) return;
  remember(merged);
  // A stale ledger can display ownership but cannot authorize another spend.
  skinDewReady.value = merged.purchasedStars === value.purchasedStars &&
    merged.tidal === value.tidal && merged.orbit === value.orbit && merged.bloom === value.bloom;
}

function unreached(result: UnlockOutcome): boolean {
  return result.state === "offline" || result.state === "failed";
}

export function showSkinDew(open: boolean): void {
  shown = open;
  if (open) openGuestDew();
}

/** Opens the page that sells Dew, if the host has one. */
export function visitDewPage(): boolean {
  if (!openDewPage()) return false;
  left = now();
  return true;
}

/** Frames stop while another page shows, so a later one means the person is
    back. Whatever they bought meanwhile counts now. */
function backFromDewPage(): void {
  if (left === undefined || now() <= left + 1) return;
  left = undefined;
  balanceRead?.cancel();
  balanceRead = undefined;
  skinDewBalance.value = undefined;
  refresh = true;
}

/** Someone who wants to pay goes to the page that sells Dew, where it can. */
export function lacksDew(units: number): boolean {
  const balance = skinDewBalance.value;
  return balance !== undefined && balance < units && visitDewPage();
}

export function askForDew(reason: string): string {
  return visitDewPage() ? "" : reason;
}

/** An open shop waits for the node, for example after the device was offline. */
export function skinDewWaiting(): boolean {
  return (waiting !== undefined || (shown && unanswered)) &&
    purchase === undefined && balanceRead === undefined;
}

export function pollSkinBalance(): boolean {
  if (balanceRead === undefined) return false;
  const result = balanceRead.poll();
  if (result.state === "pending") return false;
  balanceRead = undefined;
  if (context?.current() && cacheKey === scopeKey()) {
    skinDewBalance.value = result.state === "balance" ? result.units : undefined;
    if (unreached(result)) unanswered = true;
  }
  return true;
}

/** Share Tai Chi's ownership GET. The balance has its own authenticated path
    and never delays the shop's ownership or purchase completion. */
export function readSkinDew(result: UnlockOutcome): void {
  if (purchase !== undefined || !context?.current() || cacheKey === "" || cacheKey !== scopeKey())
    return;
  const request = pending;
  pending = undefined;
  skinDewBusy.value = false;
  skinDewReady.value = false;
  prices = undefined;
  unanswered = unreached(result);
  balanceRead?.cancel();
  balanceRead = startPracticeUnlock("balance");
  if (balanceRead === undefined) skinDewBalance.value = undefined;
  if (result.state === "owned") {
    prices = result.prices;
    const value = skinEntitlements(result.practice);
    if (value !== undefined) {
      if (request !== undefined && reconciled(request, value)) skinDewNotice.value = "";
      reconcile(value);
    } else if (result.emberOwned === true) {
      const before = account.value;
      remember(before === undefined ? undefined : { ...before, ember: true });
      if (request?.product === emberProduct) skinDewNotice.value = "";
    }
  }
  payWaiting();
}

/** Pay a confirmed purchase once this read allows it. The product may turn out
    to be owned already, or the balance may have moved since it was confirmed. */
function payWaiting(): void {
  const request = waiting;
  if (request === undefined) return;
  waiting = undefined;
  const value = account.value;
  const single = !starPacks.includes(request.product);
  if (single && (request.product === emberProduct
      ? emberOwned.value : value !== undefined && reconciled(request, value))) return;
  const offered = prices !== undefined &&
    (dewUnits(request.product) === 0 || quoted(prices, request.product));
  if (now() >= waitingUntil) {
    skinDewNotice.value = "practice_unlock_error";
    return;
  }
  if (!skinDewReady.value && (prices === undefined || offered)) {
    waiting = request;
    skinDewBusy.value = true;
    return;
  }
  const confirmation = request.confirmation;
  if (!single && value !== undefined && "expectedStars" in confirmation &&
      confirmation.expectedStars !== value.purchasedStars) {
    if (confirmation.expectedStars !== undefined) {
      skinDewNotice.value = "practice_unlock_error";
      return;
    }
    confirmation.expectedStars = value.purchasedStars;
  }
  pay(request);
}

/** Without a fresh read, keep the confirmed purchase and ask for one now. */
function begin(request: SkinPurchase): void {
  if (skinDewBusy.value) return;
  if (!skinDewReady.value && context?.current() && cacheKey !== "" && cacheKey === scopeKey() &&
      (prices === undefined || dewUnits(request.product) === 0 || quoted(prices, request.product))) {
    waiting = request;
    waitingUntil = now() + purchaseWaitSeconds;
    skinDewBusy.value = true;
    skinDewNotice.value = "";
    refresh = true;
    return;
  }
  pay(request);
}

function pay(request: SkinPurchase): void {
  if (!context?.current() || cacheKey === "" || cacheKey !== scopeKey()) {
    skinDewNotice.value = askForDew("practice_unlock_account");
    return;
  }
  const valid = skinPurchase(request);
  if (valid !== undefined && dewUnits(valid.product) > 0 && prices !== undefined &&
      !quoted(prices, valid.product)) {
    skinDewNotice.value = "skin_unavailable";
    return;
  }
  if (!skinDewReady.value || valid === undefined || prices === undefined) {
    skinDewNotice.value = "practice_unlock_error";
    return;
  }
  balanceRead?.cancel();
  balanceRead = undefined;
  purchase = startPracticeUnlock("buy", valid);
  skinDewReady.value = false;
  pending = purchase === undefined ? undefined : valid;
  skinDewBusy.value = purchase !== undefined;
  if (purchase === undefined) skinDewNotice.value = askForDew("practice_unlock_account");
  else skinDewNotice.value = "";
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
  backFromDewPage();
  if (purchase !== undefined) {
    const result = purchase.poll();
    if (result.state === "pending") return false;
    purchase = undefined;
    const before = account.value;
    const request = pending;
    if (!context?.current() || cacheKey === "" || cacheKey !== scopeKey()) return false;
    if (request !== undefined && dewUnits(request.product) > 0) skinDewBalance.value = undefined;
    if (result.state === "unlocked" && request !== undefined && before !== undefined) {
      remember(confirmedPurchase(before, request));
      pending = undefined;
      skinDewBusy.value = false;
      skinDewNotice.value = "";
    } else if (result.state === "insufficient") {
      skinDewNotice.value = askForDew("practice_unlock_funds");
    } else if (result.state === "signin") {
      skinDewNotice.value = askForDew("practice_unlock_account");
    } else {
      skinDewNotice.value = "practice_unlock_error";
    }
    refresh = true;
  }
  const requested = refresh;
  refresh = false;
  return requested;
}
