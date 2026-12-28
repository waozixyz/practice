// Run with tests/skin-shop.sh in a private profile.
import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App } from "./view";
import { startPractice } from "./state";
import { openSkins, usesBreathingCircle } from "./skin-shop";
import {
  claim,
  earned,
  ember,
  localBalance,
  mergeWallet,
  newWallet,
  unlock
} from "./skin-wallet";
import { defaultLook, savedLook, savePalette, equip, equippedLook, importWallet, spendEarned, wallet } from "./skins";
import { previewClock } from "./skin-preview";

if (documents("practice").read("isolated-test").text !== "1") throw "Private profile required";
const pump = startPractice();
let opened = false;
let ready = false;
function verify() {
  for (const key of ["whm", "patterns", "meditation"]) {
    if (!usesBreathingCircle(key)) throw "Missing palette";
  }
  for (const key of ["astral_projection", "sunsalutation", "taichi", "workout"]) {
    if (usesBreathingCircle(key)) throw "Unexpected palette";
  }
  let w = newWallet();
  for (let d = 1; d <= 7; d++) w = claim(w, 20261000 + d);
  if (earned(w) !== 120 || claim(w, w.lastDay) !== w || claim(w, w.lastDay - 1) !== w)
    throw "Daily rewards";
  if (unlock(w, ember, 120) !== w || unlock(w, 4, 119) !== w) throw "Price gate";
  importWallet(JSON.stringify(w));
  if (!spendEarned(1) || spendEarned(1) || spendEarned(3)) throw "Local spend";
  importWallet(JSON.stringify(w));
  if (localBalance(mergeWallet(wallet(), wallet())) !== 60) throw "Replay";
  if (equip(defaultLook(ember))) throw "Ember requires Dew";
  const look = defaultLook(1);
  look.style = 3;
  look.background = 1;
  if (
    !equip(look) ||
    equippedLook().style !== 3 ||
    equippedLook().background !== 1
  )
    throw "Save look";
  const flower = defaultLook(0);
  for (let sky = 0; sky < 4; sky++) {
    flower.background = sky;
    if (!equip(flower) || equippedLook().background !== sky) throw "Background setting";
  }
  flower.background = 1;
  if (!equip(flower)) throw "Preview Lotus at night";
  if (!equip(savedLook(5)) || equippedLook().background !== 1 || !equip(savedLook(0)))
    throw "Sky lost when changing skins";
  if (!savePalette(0x654321, 0x123456)) throw "Save palette";
  for (let i = 0; i < 6; i++) {
    const saved = savedLook(i);
    if (saved.color !== 0x654321 || saved.accent !== 0x123456 || saved.background !== 1)
      throw "Palette must reach every skin without changing the sky";
  }
  if (equippedLook().skin !== 0 || savedLook(1).style !== 3 || equip(savedLook(ember)))
    throw "Palette changed the active skin, timing or ownership";
  for (const pattern of [false, true]) {
    const clock = previewClock(pattern);
    for (let i = 0; i <= 1500; i++) {
      clock.step(i * 200, false);
      if (!(
        clock.value() >= (pattern ? 1 : 0) &&
        clock.progress() <= 1 &&
        clock.radius() >= 0 &&
        clock.radius() <= 1
      ))
        throw "Preview clock";
    }
    const before = clock.progress();
    clock.step(300250, true);
    if (clock.progress() !== before) throw "Paused preview";
  }
  print("PASS daily rewards, replay, ownership, save and both clocks");
}
function frame(): boolean {
  const changed = pump();
  if (!opened && bounds("practice-profile")) {
    verify();
    opened = true;
    openSkins("whm");
    return true;
  }
  if (
    !ready &&
    bounds("skin_background") &&
    bounds("skin-preview") &&
    bounds("skin-balance") &&
    !bounds("skin-apply") &&
    !bounds("skin-done") &&
    bounds("skin-tile-5")
  ) {
    ready = true;
    print("PASS shop layout");
  }
  return changed;
}
export default (
  <window title="Skin test" w={920} h={740}>
    <App frame={frame} locale={() => 0} />
  </window>
);
