// Run with tests/skin-dew.sh in an isolated profile without network access.
import { print, readData, writeData } from "ziran";
import { now } from "ziran/time/time";
import type { UnlockOutcome } from "waozi/grants/node";
import { createPracticeClient } from "./installed";
import type { PracticeScope } from "./installed";
import { createPracticeService, type PracticeProvider } from "./host-service";
import { connectPracticeHost } from "./state";
import { unlockFrame, taiChiOwned } from "./unlocks";
import {
  buyEmber,
  buyStars,
  buyStarSkin,
  emberOwned,
  lacksDew,
  purchasedStars,
  refreshSkinDew,
  selectSkinDew,
  showSkinDew,
  skinDewBalance,
  skinDewBusy,
  skinDewNotice,
  skinDewReady,
  starSkinOwned,
  starSkinPaid
} from "./skin-dew";
import { defaultLook, equip, equippedLook, owns, remainingEarned, wallet } from "./skins";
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
  let selection: PracticeScope = { owner: alice, node, current: () => true };
  const restart = readData("practice", "test.skin.restart", "") !== "";
  let dew = 45123456;
  let packPrice = 50000000;
  let partial = false;
  let noProducts = false;
  let total = 0,
    tidal = 0,
    charges = 0,
    reads = 0;
  let ember = false,
    offline = restart,
    price = 40000000;
  let outcome: UnlockOutcome = { state: "unlocked" };
  let signedIn = restart;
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
      if (!signedIn) return undefined;
      let reply: UnlockOutcome;
      if (action === "balance") {
        reply = offline ? { state: "offline" } : { state: "balance", units: dew };
      } else if (action === "read") {
        reads++;
        reply = offline
          ? { state: "offline" }
          : noProducts ? { state: "owned", owned: false, prices: [] }
          : partial ? { state: "owned", owned: false, prices: [], emberOwned: true }
          : {
              state: "owned",
              owned: false,
              practice: { ember, purchasedStars: total, tidal, orbit: 0, bloom: 0 },
              prices: [
                quote("practice.ember", price),
                quote("practice.stars.40", 20000000),
                quote("practice.stars.110", packPrice),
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
  let guest: { owner: string; node: string } | undefined;
  const client = createPracticeClient(
    () => selection,
    (_contract, _version, request) => {
      if (request.includes("skin-buy")) lastBuy = request;
      const reply = serve(request);
      return { poll: () => ({ state: "done", reply }) };
    },
    undefined,
    () => guest !== undefined
  );
  client.unlockScope = () => guest;
  connectPracticeHost(client);
  unlockFrame();
  if (restart) {
    check(!skinDewReady.value && skinDewBalance.value === undefined && owns(2, wallet()) &&
      owns(1, wallet()) && equippedLook().skin === 1 && purchasedStars.value === 85,
      "restart offline restores owned and equipped skin");
    // Back online: a closed shop waits its minute, an open one asks again by itself.
    offline = false;
    const from = now();
    unlockFrame();
    check(reads === 1, "a closed shop does not hurry");
    showSkinDew(true);
    while (reads === 1 && now() < from + 8) unlockFrame();
    unlockFrame();
    check(reads === 2 && skinDewBalance.value === 45123456, "an open shop finds the node again within seconds");
    const answered = now();
    while (now() < answered + 1) unlockFrame();
    check(reads === 2, "an answered shop stops asking");
    showSkinDew(false);
    refreshSkinDew();
    unlockFrame();
    buyEmber();
    buyStars(40);
    check(charges === 0 && !skinDewReady.value && equippedLook().skin === 1 && emberOwned.value,
      "stale read after restart cannot erase ownership or authorize spending");
    print("PASS offline process restart and stale account read");
    return;
  }
  check(skinDewBalance.value === undefined, "balance starts unknown");
  // Practice opens before the account has signed in, and must not wait a minute.
  const opened = now();
  while (now() < opened + 2) unlockFrame();
  check(reads === 0 && !skinDewReady.value, "no read before sign-in");
  signedIn = true;
  const ready = now();
  while (reads === 0 && now() < ready + 3) unlockFrame();
  unlockFrame();
  check(skinDewBalance.value === 45123456, "real account millionths across provider");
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
  // The purchase settles before the node's GET reflects it. Its price also changes.
  dew = 5123456;
  price = 4000000;
  unlockFrame();
  check(owns(2, wallet()) && equip(defaultLook(2)) && equippedLook().skin === 2 &&
    skinDewNotice.value === "" && skinDewBalance.value === undefined, "confirmed Ember is usable immediately");
  unlockFrame();
  check(skinDewBalance.value === dew, "balance refresh after Dew purchase");
  offline = true;
  refreshSkinDew();
  unlockFrame();
  check(owns(2, wallet()) && !skinDewReady.value, "failed read preserves purchase");
  offline = false;
  ember = true;
  refreshSkinDew();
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
  unlockFrame();
  check(purchasedStars.value === 40 && !skinDewReady.value && charges === 2,
    "stale pack total cannot offer another payment");
  total = 40;
  refreshSkinDew();
  unlockFrame();
  check(purchasedStars.value === 40, "duplicate reads replace rather than increment");
  buyStarSkin(2, 1);
  buyStarSkin(1, 41);
  buyStarSkin(1, 35);
  check(charges === 3 && last.includes('"spendStars":35'), "only the purchased share");
  offline = true;
  unlockFrame();
  check(owns(1, wallet()) && equip(defaultLook(1)) && !skinDewBusy.value && skinDewNotice.value === "",
    "confirmed star skin usable when follow-up read fails");
  offline = false;
  refreshSkinDew();
  unlockFrame();
  check(!skinDewReady.value && starSkinPaid(1) === 35 && purchasedStars.value === 5 &&
    remainingEarned({ claims: 3, lastDay: 20261226, unlocked: [], activity: [] }) === 10,
    "stale spend cannot refund purchased or earned portion");
  tidal = 35;
  refreshSkinDew();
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
  packPrice = 5000000;
  dew = 0;
  refreshSkinDew();
  unlockFrame();
  buyStars(110);
  unlockFrame();
  check(charges === 5 && skinDewBalance.value === 0 && emberOwned.value && starSkinOwned(1),
    "old prices block a new charge and preserve previous receipts and zero Dew");
  packPrice = 50000000;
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
  check(skinDewBalance.value === undefined, "balance cleared on switch");
  offline = false;
  noProducts = true;
  refreshSkinDew();
  unlockFrame();
  buyEmber();
  check(charges === 6 && !skinDewBusy.value && skinDewNotice.value === "skin_unavailable",
    "a node without skin products cannot charge for Ember");
  noProducts = false;
  partial = true;
  refreshSkinDew();
  unlockFrame();
  check(emberOwned.value && !skinDewReady.value && !starSkinOwned(1), "standalone Ember despite missing star ledger");
  partial = false;
  offline = true;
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
  // A purchase confirmed while offline is paid once, as soon as the node answers.
  check(skinDewBusy.value && skinDewNotice.value === "", "a confirmed purchase waits for the node");
  buyStars(240);
  offline = false;
  outcome = { state: "unlocked" };
  while (charges === 6 && skinDewBusy.value) unlockFrame();
  check(charges === 7 && last.includes("practice.stars.40") && last.includes('"expectedStars":80'),
    "the confirmed purchase goes through when the node answers");
  total = 120;
  while (skinDewBusy.value) unlockFrame();
  unlockFrame();
  check(charges === 7 && purchasedStars.value === 85 && skinDewNotice.value === "", "paid once");
  // Without an answer the shop says so and never charges later.
  offline = true;
  refreshSkinDew();
  unlockFrame();
  buyStars(40);
  while (skinDewBusy.value) unlockFrame();
  check(charges === 7 && skinDewNotice.value === "practice_unlock_error", "an unanswered purchase ends visibly");
  offline = false;
  refreshSkinDew();
  unlockFrame();
  unlockFrame();
  check(charges === 7 && skinDewReady.value && purchasedStars.value === 85, "a given-up purchase is not paid later");
  offline = true;
  refreshSkinDew();
  unlockFrame();
  buyStars(40);
  check(skinDewBusy.value, "waiting again");
  offline = false;
  selection = { owner: bob, node, current: () => true };
  provider.scope = selection;
  unlockFrame();
  unlockFrame();
  check(charges === 7 && !skinDewBusy.value, "switching accounts drops a waiting purchase");
  selection = { owner: alice, node, current: () => true };
  provider.scope = selection;
  unlockFrame();
  unlockFrame();
  check(charges === 7 && purchasedStars.value === 85, "and it stays dropped");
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
  // Without an account a purchase leads to the host's page that sells Dew.
  let visits = 0;
  client.preferences = { legacySetting: () => undefined, openDew: () => { visits++; } };
  selection = { owner: "", node: "", localUser: "device", current: () => true };
  provider.scope = selection;
  unlockFrame();
  buyEmber();
  check(visits === 1 && charges === 7 && skinDewNotice.value === "", "no account opens the Dew page");
  // The host's guest pays while the records stay with the local user.
  guest = { owner: "c".repeat(64), node };
  selection = { owner: "", node: "", localUser: "device", current: () => true };
  provider.scope = selection;
  ember = false;
  price = 40000000;
  dew = 5000000;
  outcome = { state: "insufficient" };
  client.frame(0);
  selectSkinDew({ key: "guest", current: () => true });
  refreshSkinDew();
  unlockFrame();
  unlockFrame();
  unlockFrame();
  check(skinDewBalance.value === 5000000, "a guest sees its Dew");
  check(lacksDew(40000000) && visits === 2 && !lacksDew(5000000), "a short balance opens the Dew page");
  // The Dew bought there counts as soon as the person is back.
  dew = 50000000;
  const left = now();
  while (now() <= left + 1);
  unlockFrame();
  check(!lacksDew(40000000), "an old balance sends nobody back to the Dew page");
  unlockFrame();
  unlockFrame();
  check(skinDewBalance.value === 50000000 && visits === 2, "the bought Dew shows after the Dew page");
  outcome = { state: "unlocked" };
  check(!emberOwned.value, "the guest owns nothing yet");
  buyEmber();
  unlockFrame();
  unlockFrame();
  check(charges === 8 && emberOwned.value, "a guest's Dew unlocks a skin");
  writeData("practice", "test.skin.restart", "yes");
  print("PASS Practice skin purchases and account reconciliation");
}
