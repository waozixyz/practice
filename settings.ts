import { readData, writeData } from "ziran";
import type { PracticeHost } from "./host";

// Standalone settings retain their installation namespace. Embedded settings
// belong to the selected account or existing device-local Breeze user.
let host: PracticeHost | undefined;

export function connectPracticeSettings(value: PracticeHost): void {
  host = value;
  runnerSettings = undefined;
}

// A carousel reads its scope for several bindings in one frame. Compare
// the current identity each time and serialize only when it changes.
let lastScope:
  { owner: string; node: string; localUser: string; key: string } | undefined;

export function practiceSettingsScope(): string | undefined {
  if (host === undefined) {
    return "practice";
  }
  const scope = host.scope();
  if (scope === undefined) {
    lastScope = undefined;
    runnerSettings = undefined;
    return undefined;
  }
  const localUser = scope.localUser ?? "";
  const saved = lastScope;
  if (
    saved !== undefined &&
    saved.owner === scope.owner &&
    saved.node === scope.node &&
    saved.localUser === localUser
  ) {
    return saved.key;
  }
  const key = "practice.scope:" + JSON.stringify([scope.owner, scope.node, localUser]);
  runnerSettings = undefined;
  lastScope = { owner: scope.owner, node: scope.node, localUser, key };
  return key;
}

// Music, narration, picture-in-picture and background playback all consult
// preferences on every runner tick. Keep raw SQLite reads for one data poll.
// Resolve legacy preferences live so a completed import is visible immediately.
let runnerSettings: { scope: string; values: Record<string, string> } | undefined;

export function refreshRunnerSettings(running: boolean): void {
  const scope = running && host !== undefined ? practiceSettingsScope() : undefined;
  runnerSettings = scope === undefined ? undefined : { scope, values: {} };
}

function scopedValue(key: string, legacy = true): string | undefined {
  const scope = practiceSettingsScope();
  if (scope === undefined) {
    return undefined;
  }
  const cache = runnerSettings?.scope === scope ? runnerSettings.values : undefined;
  const name = "$" + key;
  let saved = cache?.[name];
  if (saved === undefined) {
    saved = readData("practice", JSON.stringify([scope, key]), "");
    if (cache !== undefined) {
      cache[name] = saved;
    }
  }
  if (saved.startsWith("v:")) {
    return saved.slice(2);
  }
  return legacy ? host?.preferences?.legacySetting(key) : undefined;
}

// A legacy track falls through to its old slot until the host finishes importing
// the library. A newer explicit choice, including “off”, always wins.
export function restoreMusicSlot(key: string, slot: number): void {
  if (host && scopedValue(key, false) === undefined) {
    setNumberSetting(key, slot, -1, 18);
  }
}

function write(key: string, value: number | string): void {
  const scope = practiceSettingsScope();
  if (scope !== undefined) {
    if (host === undefined) {
      writeData("practice", key, value);
    } else {
      const saved = "v:" + String(value);
      writeData("practice", JSON.stringify([scope, key]), saved);
      if (runnerSettings?.scope === scope) {
        runnerSettings.values["$" + key] = saved;
      }
    }
  }
}

function number(key: string, fallback: number, min: number, max: number): number {
  const saved = host === undefined ? undefined : scopedValue(key);
  const value =
    host === undefined
      ? readData("practice", key, fallback)
      : saved === undefined || saved === ""
        ? fallback
        : Number(saved);
  return value >= min && value <= max ? value : fallback;
}

export function numberSetting(
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  return Math.floor(number(key, fallback, min, max));
}

export function setNumberSetting(
  key: string,
  value: number,
  min: number,
  max: number
): void {
  if (value >= min && value <= max) {
    write(key, Math.floor(value));
  }
}

export function flagSetting(key: string, fallback: boolean): boolean {
  const saved = host === undefined ? undefined : scopedValue(key);
  const value =
    host === undefined
      ? readData("practice", key, fallback ? 1 : 0)
      : saved === undefined || saved === ""
        ? fallback
          ? 1
          : 0
        : Number(saved);
  return value === 1 || value === 0 ? value === 1 : fallback;
}

export function setFlagSetting(key: string, value: boolean): void {
  write(key, value ? 1 : 0);
}

export function textSetting(key: string, fallback: string): string {
  return host === undefined
    ? readData("practice", key, fallback)
    : (scopedValue(key) ?? fallback);
}

export function setTextSetting(key: string, value: string): void {
  write(key, value);
}
