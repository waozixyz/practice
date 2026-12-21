// Tai Chi unlocks and narration downloads end to end against a private Mesh
// node. Run only through tests/taichi-unlock.py, which starts the node with
// waozi/grants' tests/private_node.py in its own network namespace, so only
// loopback exists; the account is new and its Dew is the throwaway node's
// dummy credit. The real Practice view, unlock, pack and narration modules
// run; the host stands in for Entity with an account signed in on that node.
import { print, readData } from "ziran";
import { documents } from "ziran/storage/documents";
import { accountSigner, createKeys } from "ziran/mesh/keys";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { cancel, poll, start } from "ziran/http/text";
import { now } from "ziran/time/time";
import { parseOwnership, practiceGrants } from "waozi/grants/grants";
import { startUnlock } from "waozi/grants/node";
import type { UnlockAction } from "waozi/grants/node";
import { App } from "./embedded";
import type { PracticeTabSession } from "./embedded";
import { catalog, downloadPack, packBusy, packStatus } from "./packs";
import { readCachedPack } from "./pack-cache";
import {
  buyTaiChi,
  taiChiOwned,
  taiChiPrice,
  taiChiShownOwned,
  taiChiShownPrice,
  unlockBusy,
  unlockNotice
} from "./unlocks";
import { readTaiChiCourse } from "./runners/taichi_course";

if (documents("practice").read("isolated-taichi-unlock").text !== "1") {
  throw "Run tests/taichi-unlock.py";
}

const origin = "http://127.0.0.1:18080";
const admin = "grants-private-node-admin";
const provider = { generate, publicKey, sign, verify };
const created = createKeys(provider);
if (!created.ok) {
  throw "cannot create the dummy account";
}
const keys = created.keys;
const session = {
  origin,
  accountId: keys.accountId,
  clientId: "practice-taichi-unlock",
  value: {
    token: "",
    alias: "",
    aliasKnown: false,
    picture: 0,
    pictureKnown: false,
    expiresIn: 0,
    serverTime: 0,
    loginTime: 0,
    expiresAt: 0
  }
};
const scope = { owner: keys.accountId, node: origin };
const context = { key: keys.accountId + "\n" + origin, current: () => true };
let grants = 0;

const host: PracticeTabSession = {
  frame: () => false,
  scope: () => scope,
  read: () => ({ status: "unavailable" }),
  achievements: () => ({ status: "unavailable" }),
  alertPreference: () => undefined,
  setAlertPreference: () => "unavailable",
  takeAwardAlert: () => undefined,
  writeStatus: () => "unavailable",
  syncStatus: () => "unavailable",
  edit: () => "unavailable",
  create: () => "unavailable",
  mood: () => "unavailable",
  discard: () => "unavailable",
  unlockContext: () => context,
  unlock: (action: UnlockAction) => {
    if (action === "grant") {
      grants++;
    }
    return startUnlock(
      {
        origin,
        identity: { accountId: keys.accountId, publicKey: keys.publicKey, clientId: session.clientId, restore: false },
        session,
        sign: accountSigner(keys, provider),
        now
      },
      action,
      "inbe.practice.taichi",
      practiceGrants,
      { start, poll, cancel }
    );
  }
};

// The throwaway node's admin credit: dummy Dew for the new account.
let credit: number | undefined;
function creditDew(): boolean {
  if (credit === undefined) {
    const started = start({
      method: "POST",
      url: origin + "/api/v1/admin/tokens/manual-credit",
      headers: [
        { name: "X-Mesh-Admin", value: admin },
        { name: "Content-Type", value: "application/json" }
      ],
      body: JSON.stringify({ account_id: keys.accountId, app_id: "inbe", amount: 200000000, source_ref: "practice-taichi-unlock" }),
      timeout: 15000,
      maxBytes: 4096
    });
    if (started.state !== "started") {
      throw "credit request did not start";
    }
    credit = started.id;
  }
  const result = poll(credit);
  if (result.state === "pending") {
    return false;
  }
  if (result.state !== "done" || result.status !== 200) {
    throw "dummy credit failed: " + JSON.stringify(result);
  }
  return true;
}

const taichiPacks = catalog.filter((pack) => pack.practice === "taichi");
const course = taichiPacks.filter((pack) => pack.language === "")[0];
const narration = taichiPacks.filter((pack) => pack.language === "en" && pack.voice === "")[0];
const male = taichiPacks.filter((pack) => pack.language === "en" && pack.voice === "male")[0];
if (course === undefined || narration === undefined || male === undefined || course.size !== 43819) {
  throw "the catalog lacks the Tai Chi course and English narration";
}

function pass(text: string): void {
  print("PASS " + text);
}

let step = "price";
let deadline = now() + 60;
let opening: ReturnType<typeof readTaiChiCourse>;
let voice: ReturnType<typeof readCachedPack> | undefined;

function next(name: string): void {
  step = name;
  deadline = now() + 120;
}

function drive(): boolean {
  if (now() > deadline) {
    throw "timed out at " + step + " (notice " + unlockNotice.value + ")";
  }
  if (step === "price") {
    const shown = taiChiShownPrice();
    if (taiChiPrice.value === undefined) {
      if (shown.units !== 100000000) {
        throw "the price before the node answers must be 100 Dew";
      }
      return false;
    }
    if (taiChiOwned.value || taiChiShownOwned.value) {
      throw "a new account owns Tai Chi";
    }
    pass("the node's Tai Chi price " + taiChiPrice.value.priceUnits + " for a new account that owns nothing");
    buyTaiChi();
    next("insufficient");
  } else if (step === "insufficient") {
    if (unlockBusy.value || unlockNotice.value === "") {
      return false;
    }
    if (unlockNotice.value !== "practice_unlock_funds" || taiChiOwned.value) {
      throw "expected insufficient Dew, got " + unlockNotice.value;
    }
    pass("buying without Dew reports insufficient Dew (402)");
    next("credit");
  } else if (step === "credit") {
    if (!creditDew()) {
      return false;
    }
    buyTaiChi();
    next("buy");
  } else if (step === "buy") {
    if (!taiChiOwned.value) {
      if (unlockNotice.value !== "" && !unlockBusy.value) {
        throw "purchase failed: " + unlockNotice.value;
      }
      return false;
    }
    const cached = parseOwnership(readData("practice", "unlocks.taichi", ""), keys.accountId);
    if (cached !== true || !taiChiShownOwned.value) {
      throw "the ownership cache was not written";
    }
    pass("buying with 200 dummy Dew unlocks Tai Chi and caches ownership for this account");
    downloadPack(course);
    next("course");
  } else if (step === "course" || step === "narration" || step === "male") {
    const pack = step === "course" ? course : step === "narration" ? narration : male;
    const status = packStatus(pack);
    if (status === "failed") {
      throw step + " pack failed";
    }
    if (status !== "installed") {
      // One transfer at a time: ask again whenever the pack manager is idle.
      if (status !== "downloading" && !packBusy.value) {
        downloadPack(pack);
      }
      return false;
    }
    pass("the " + step + " pack (" + pack.size + " bytes) downloads, matches its SHA-256 and is installed");
    if (step === "course") {
      downloadPack(narration);
      next("narration");
    } else if (step === "narration") {
      downloadPack(male);
      next("male");
    } else {
      if (grants !== 1) {
        throw "expected one grant for three packs, asked " + grants;
      }
      pass("one grant is reused for all three paid packs");
      opening = readTaiChiCourse();
      next("open");
    }
  } else if (step === "open") {
    const result = opening?.poll();
    if (result === undefined) {
      throw "the installed course cannot be read";
    }
    if (result.state === "pending") {
      return false;
    }
    if (result.state !== "ready") {
      throw "the installed course does not open: " + JSON.stringify(result);
    }
    result.archive.close();
    pass("the installed course opens for playback");
    voice = readCachedPack(narration);
    next("voice");
  } else if (step === "voice") {
    const result = voice?.poll();
    if (result === undefined || result.state === "pending") {
      return false;
    }
    if (result.state !== "ready" || result.archive.part(0, 16) === undefined) {
      throw "the installed narration does not open: " + JSON.stringify(result);
    }
    result.archive.close();
    pass("the installed English narration opens for playback");
    step = "done";
    print("PASS Tai Chi unlock and narration delivery against the private node");
  }
  return false;
}

export default (
  <window title="Practice Tai Chi unlock" w={420} h={800}>
    <main onFrame={drive}>
      <App session={host} locale={() => 0} />
    </main>
  </window>
);
