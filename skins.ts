import { parseJson, signal } from "ziran";
import { isObject } from "ziran/json/json";
import { today } from "ziran/time/time";
import { activeAccount } from "./state";
import { practiceSettingsScope, setTextSetting, textSetting } from "./settings";
import { emberOwned, purchasedStars, starSkinOwned, starSkinPaid } from "./skin-dew";
import {
  classic,
  ember,
  packStars,
  rewards,
  starCost,
  claim,
  unlock,
  localBalance,
  newWallet,
  mergeWallet,
  type Wallet
} from "./skin-wallet";

export interface SkinLook {
  skin: number;
  background: number;
  color: number;
  accent: number;
  placement: number;
  style: number;
  ringColor: number;
  curve: number;
  width: number;
  size: number;
}

export const palettes = [
  [0x58efdb, 0x477de1],
  [0x63cfff, 0x6759ed],
  [0xffb451, 0xff476c],
  [0xc584ff, 0x5baaff],
  [0xff81b4, 0xff8a57],
  [0x74e9a3, 0x53c6cb],
  [0xffde62, 0xf28338],
  [-1, -1]
];
export const appearanceKey = "breathing_skins_v1";
export const walletKey = "breathing_stars_v1";
export const skinRevision = signal(0);
export function defaultLook(id: number): SkinLook {
  const pair = palettes[id === classic ? 7 : id];
  return {
    skin: id,
    background: 0,
    color: pair[0],
    accent: pair[1],
    placement: 0,
    style: 0,
    ringColor: -1,
    curve: 0,
    width: 5,
    size: 100
  };
}
export function skinScope(): string | undefined {
  const scope = practiceSettingsScope();
  if (scope !== "practice") return scope;
  const account = activeAccount.value;
  return account === undefined ? scope : JSON.stringify([account.owner, account.node]);
}
function settingKey(key: string): string {
  const scope = skinScope();
  return practiceSettingsScope() === "practice" && scope !== "practice"
    ? key + ":" + scope
    : key;
}
export function readSkinSetting(key: string): string {
  return textSetting(settingKey(key), "");
}
export function saveSkinSetting(key: string, value: string): boolean {
  if (skinScope() === undefined) return false;
  const name = settingKey(key);
  setTextSetting(name, value);
  skinRevision.value++;
  return textSetting(name, "") === value;
}
function number(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" &&
    value >= min &&
    value <= max &&
    Math.floor(value) === value
    ? value
    : fallback;
}
export function decodeWallet(raw: string): Wallet {
  const wallet = newWallet();
  if (raw === "") return wallet;
  const record = parseJson(raw).value;
  if (!isObject(record)) return wallet;
  wallet.claims = number(record.claims, 0, 100000, 0);
  wallet.lastDay = number(record.lastDay, 0, 99991231, 0);
  if (wallet.lastDay === 0) wallet.claims = 0;
  if (Array.isArray(record.unlocked)) {
    for (const id of record.unlocked) {
      if (typeof id === "number" && starCost[id] > 0 && !wallet.unlocked.includes(id))
        wallet.unlocked.push(id);
    }
  }
  if (Array.isArray(record.activity)) {
    for (const item of record.activity.slice(0, 5)) {
      if (
        typeof item === "number" &&
        (item === -ember ||
          starCost[-item] > 0 ||
          rewards.includes(item) ||
          packStars.includes(item))
      )
        wallet.activity.push(item);
    }
  }
  return wallet;
}
export function wallet(): Wallet {
  return decodeWallet(readSkinSetting(walletKey));
}
// Activity is display-only. Dew and purchased star balances come from Grants.
export function recordPurchase(item: number): void {
  const w = wallet();
  w.activity = [item, ...w.activity.slice(0, 4)];
  saveSkinSetting(walletKey, JSON.stringify(w));
}
export function importWallet(raw: string): void {
  saveSkinSetting(walletKey, JSON.stringify(mergeWallet(wallet(), decodeWallet(raw))));
}
export function owns(id: number, w: Wallet): boolean {
  if (id === ember) return emberOwned.value;
  return id === 0 || id === classic || w.unlocked.includes(id) || starSkinOwned(id);
}
export function remainingEarned(w: Wallet): number {
  let remaining = localBalance(w);
  for (const id of [1, 3, 4]) {
    if (starSkinOwned(id) && !w.unlocked.includes(id))
      remaining -= starCost[id] - starSkinPaid(id);
  }
  return Math.max(0, remaining);
}
export function balance(w: Wallet): number {
  return remainingEarned(w) + purchasedStars.value;
}
export function collectStars(): boolean {
  const w = wallet();
  const updated = claim(w, today());
  return updated !== w && saveSkinSetting(walletKey, JSON.stringify(updated));
}
export function spendEarned(id: number): boolean {
  const w = wallet();
  if (owns(id, w)) return false;
  const updated = unlock(w, id, remainingEarned(w));
  return updated !== w && saveSkinSetting(walletKey, JSON.stringify(updated));
}

interface Appearance {
  active: number;
  looks: SkinLook[];
}
function readAppearance(): Appearance {
  const result: Appearance = { active: classic, looks: [] };
  const raw = readSkinSetting(appearanceKey);
  const record = raw === "" ? undefined : parseJson(raw).value;
  if (isObject(record)) result.active = number(record.active, 0, 5, classic);
  for (let i = 0; i < 6; i++) {
    const look = defaultLook(i);
    const saved = isObject(record) && Array.isArray(record.looks) ? record.looks[i] : undefined;
    if (isObject(saved)) {
      look.background = number(saved.background, 0, 3, 0);
      look.color = number(saved.color, -1, 0xffffff, look.color);
      look.accent = number(saved.accent, -1, 0xffffff, look.accent);
      look.placement = number(saved.placement, 0, 2, 0);
      look.style = number(saved.style, 0, 3, 0);
      look.ringColor = number(saved.ringColor, -1, 0xffffff, -1);
      look.curve = number(saved.curve, 0, 2, 0);
      look.width = number(saved.width, 1, 9, 5);
      look.size = number(saved.size, 60, 100, 100);
    }
    result.looks.push(look);
  }
  // Older profiles stored a sky for every skin. Keep the one currently on screen.
  const background = result.looks[result.active].background;
  for (const look of result.looks) look.background = background;
  return result;
}
export function savedLooks(): SkinLook[] {
  return readAppearance().looks;
}
export function savedLook(id: number): SkinLook {
  return readAppearance().looks[id];
}
export function equippedLook(): SkinLook {
  const appearance = readAppearance();
  const id = appearance.active;
  return appearance.looks[id === classic || owns(id, wallet()) ? id : classic];
}
// Palette is a shared preference. Keep each skin's independent timing settings
// and the active skin even when a locked design is being previewed.
export function savePalette(color: number, accent: number): boolean {
  const appearance = readAppearance();
  for (const look of appearance.looks) {
    look.color = color;
    look.accent = accent;
  }
  return saveSkinSetting(appearanceKey, JSON.stringify(appearance));
}
export function equip(look: SkinLook): boolean {
  if (!owns(look.skin, wallet())) return false;
  const appearance = readAppearance();
  appearance.active = look.skin;
  appearance.looks[look.skin] = look;
  return saveSkinSetting(appearanceKey, JSON.stringify(appearance));
}
