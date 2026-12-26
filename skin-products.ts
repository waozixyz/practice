import { isObject } from "ziran/json/json";
import type { PracticeEntitlements } from "waozi/grants/grants";
import type { PurchaseConfirmation } from "waozi/grants/node";

export interface SkinPurchase {
  product: string;
  confirmation: PurchaseConfirmation;
}

export const emberProduct = "practice.ember";
export const starPacks = ["practice.stars.40", "practice.stars.110", "practice.stars.240"];

export function dewUnits(product: string): number {
  if (product === emberProduct) return 4000000;
  if (product === starPacks[0]) return 2000000;
  if (product === starPacks[1]) return 5000000;
  if (product === starPacks[2]) return 10000000;
  return 0;
}

function whole(value: unknown, maximum: number): value is number {
  return typeof value === "number" && value >= 0 && value <= maximum && Math.floor(value) === value;
}

/** Validate installed-provider replies and the account's offline display cache. */
export function skinEntitlements(value: unknown): PracticeEntitlements | undefined {
  if (
    !isObject(value) ||
    typeof value.ember !== "boolean" ||
    !whole(value.purchasedStars, 1e15) ||
    !whole(value.tidal, 60) ||
    !whole(value.orbit, 100) ||
    !whole(value.bloom, 120) ||
    value.tidal + value.orbit + value.bloom > value.purchasedStars
  ) {
    return undefined;
  }
  return {
    ember: value.ember,
    purchasedStars: value.purchasedStars,
    tidal: value.tidal,
    orbit: value.orbit,
    bloom: value.bloom
  };
}

/** Restrict the service to these products and exact quotes. Never route a
    malformed skin request through the historical buy action for Tai Chi. */
export function skinPurchase(value: unknown): SkinPurchase | undefined {
  if (!isObject(value) || typeof value.product !== "string" || !isObject(value.confirmation)) {
    return undefined;
  }
  const product = value.product;
  const quote = value.confirmation;
  const expectedUnits = dewUnits(product);
  if (expectedUnits > 0) {
    if (quote.expectedUnits !== expectedUnits || quote.spendStars !== undefined) return undefined;
    if (product === emberProduct) {
      return quote.expectedStars === undefined
        ? { product, confirmation: { expectedUnits } }
        : undefined;
    }
    return whole(quote.expectedStars, 1e15)
      ? { product, confirmation: { expectedUnits, expectedStars: quote.expectedStars } }
      : undefined;
  }
  const limit =
    product === "practice.tidal"
      ? 60
      : product === "practice.orbit"
        ? 100
        : product === "practice.bloom"
          ? 120
          : 0;
  return whole(quote.spendStars, limit) &&
    quote.spendStars > 0 &&
    quote.expectedStars === undefined &&
    quote.expectedUnits === undefined
    ? { product, confirmation: { spendStars: quote.spendStars } }
    : undefined;
}
