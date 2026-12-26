// Run with ziran/tools/private-app. No account, network or real Dew is used.
import { print } from "ziran";
import type { UnlockOutcome } from "waozi/grants/node";
import { createPracticeClient } from "./installed";
import { createPracticeService, type PracticeProvider } from "./host-service";
import { connectPracticeHost } from "./state";
import { unlockFrame, taiChiOwned } from "./unlocks";
import {
  buyEmber,
  buyStars,
  buyStarSkin,
  emberOwned,
  purchasedStars,
  refreshSkinDew,
  skinDewBusy,
  skinDewNotice,
  skinDewReady,
  starSkinOwned,
  starSkinPaid
} from "./skin-dew";
import { skinPurchase } from "./skin-products";

function check(condition: boolean, name: string): void {
  if (!condition) throw name;
}

function quote(product: string, priceUnits: number) {
  return { product, priceUnits, regularPriceUnits: priceUnits, trialUntil: 0 };
}

export function main(): void {
  const alice = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const bob = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const node = "http://127.0.0.1:18080";
  let selection = { owner: alice, node, current: () => true };
  let total = 0,
    tidal = 0,
    charges = 0,
    reads = 0;
  let ember = false,
    offline = false,
    price = 40000000;
  let outcome: UnlockOutcome = { state: "unlocked" };
  let last = "";
  let lastBuy = "";
  const provider: PracticeProvider = {
    scope: selection,
    current: () => true,
    read: () => ({ status: "unavailable" }),
    achievements: () => ({ status: "unavailable" }),
    alertPreference: () => undefined,
    setAlertPreference: () => ({ status: "unavailable", revision: "" }),
    edit: () => ({ status: "unavailable", revision: "" }),
    create: () => ({ status: "unavailable", revision: "" }),
    mood: () => ({ status: "unavailable", revision: "" }),
    discard: () => ({ status: "unavailable", revision: "" }),
    unlock: (action, purchase) => {
      let reply: UnlockOutcome;
      if (action === "read") {
        reads++;
        reply = offline
          ? { state: "offline" }
          : {
              state: "owned",
              owned: false,
              practice: { ember, purchasedStars: total, tidal, orbit: 0, bloom: 0 },
              prices: [
                quote("practice.ember", price),
                quote("practice.stars.40", 20000000),
                quote("practice.stars.110", 50000000),
                quote("practice.stars.240", 100000000)
              ]
            };
      } else {
        check(action === "buy" && purchase !== undefined, "never send a Tai Chi buy");
        last = JSON.stringify(purchase);
        charges++;
        reply = outcome;
      }
      return { poll: () => reply, cancel: () => ({ state: "cancelled" }) };
    }
  };
  const serve = createPracticeService(() => provider);
  const client = createPracticeClient(
    () => selection,
    (_contract, _version, request) => {
      if (request.includes("skin-buy")) lastBuy = request;
      const reply = serve(request);
      return { poll: () => ({ state: "done", reply }) };
    }
  );
  connectPracticeHost(client);
  unlockFrame();
  check(skinDewReady.value && !emberOwned.value && reads === 1, "shared ownership and quote read");
  buyEmber();
  buyEmber();
  buyStars(40);
  check(
    charges === 1 && skinDewBusy.value && !emberOwned.value && last.includes("40000000"),
    "guard duplicate taps"
  );
  serve(lastBuy);
  check(
    serve(lastBuy.replace("practice.ember", "practice.stars.40")) === '{"status":"invalid"}' &&
      charges === 1,
    "bind host receipt to exact request"
  );
  ember = true;
  unlockFrame();
  buyEmber();
  check(
    charges === 1 && emberOwned.value && !taiChiOwned.value && !skinDewBusy.value,
    "permanent Ember reconciled separately"
  );
  buyStars(41);
  buyStars(40);
  check(
    charges === 2 && last.includes("practice.stars.40") && last.includes('"expectedStars":0'),
    "first pack"
  );
  total = 40;
  unlockFrame();
  refreshSkinDew();
  unlockFrame();
  check(purchasedStars.value === 40, "duplicate reads replace rather than increment");
  buyStarSkin(2, 1);
  buyStarSkin(1, 41);
  buyStarSkin(1, 35);
  check(charges === 3 && last.includes('"spendStars":35'), "only the purchased share");
  tidal = 35;
  unlockFrame();
  buyStarSkin(1, 1);
  check(
    purchasedStars.value === 5 && starSkinOwned(1) && starSkinPaid(1) === 35 && charges === 3,
    "reconcile mixed spend once"
  );
  outcome = { state: "offline" };
  buyStars(40);
  check(
    charges === 4 && last.includes('"expectedStars":40'),
    "repeat uses lifetime total, never net"
  );
  total = 80;
  unlockFrame();
  check(
    purchasedStars.value === 45 && charges === 4 && skinDewNotice.value === "",
    "lost POST reply recovered by read only"
  );
  outcome = { state: "insufficient" };
  buyStars(240);
  unlockFrame();
  check(
    charges === 5 && purchasedStars.value === 45 && skinDewNotice.value === "practice_unlock_funds",
    "insufficient Dew"
  );
  price = 4000000;
  refreshSkinDew();
  unlockFrame();
  buyStars(110);
  check(charges === 5 && !skinDewReady.value, "unconfirmed prices block purchases");
  price = 40000000;
  refreshSkinDew();
  unlockFrame();
  buyStars(110);
  offline = true;
  selection = { owner: bob, node, current: () => true };
  provider.scope = selection;
  unlockFrame();
  check(
    !skinDewBusy.value && !emberOwned.value && purchasedStars.value === 0 && !starSkinOwned(1),
    "switch drops pending account"
  );
  selection = { owner: alice, node: "http://127.0.0.1:18081", current: () => true };
  provider.scope = selection;
  unlockFrame();
  check(!emberOwned.value, "different node has no cache");
  selection = { owner: alice, node, current: () => true };
  provider.scope = selection;
  unlockFrame();
  buyStars(40);
  check(
    charges === 6 &&
      !skinDewReady.value &&
      emberOwned.value &&
      purchasedStars.value === 45 &&
      starSkinOwned(1),
    "offline ownership without authority to buy"
  );
  check(
    skinPurchase({ product: "inbe.practice.taichi", confirmation: { expectedUnits: 1 } }) ===
      undefined,
    "reject unrelated product"
  );
  check(
    skinPurchase({ product: "practice.ember", confirmation: { expectedUnits: 4000000 } }) === undefined &&
      skinPurchase({ product: "practice.stars.40", confirmation: { expectedUnits: 2000000, expectedStars: 0 } }) === undefined,
    "reject previous Dew prices"
  );
  print("PASS Practice skin purchases and account reconciliation");
}
