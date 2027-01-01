import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import { openDraft, type Draft } from "./drafts";
import { practiceSettingsScope } from "./settings";

// Only plain runner values are saved. Audio, native guides and frame timestamps
// must be created again by the runner before it can resume.
let draft: Draft | undefined;
let draftKey = "";
let previous = "";
let last = -1;
let wasCompact = false;

export function beginProgress(runner: string, account?: { owner: string; node: string }) {
  const scope = practiceSettingsScope();
  const key = JSON.stringify(["picture-v1", scope, account?.owner, account?.node, runner]);
  draftKey = key;
  // Reopening transfers ownership even if the next snapshot is identical.
  settleProgress();
  clearing = clearing.filter(job => job.key !== key);
  draft = scope === undefined || runner === "workout" ? undefined : openDraft(key, "picture", key);
  previous = draft?.text() ?? "";
  wasCompact = false;
  last = -1;
  return previous && previous.length <= 16384 ? parseJson(previous).value : undefined;
}

export function trackProgress(time: number, compact: boolean, snapshot: () => unknown, force = false) {
  if (!draft) return;
  const entering = compact && !wasCompact;
  wasCompact = compact;
  if (!force && !entering && last >= 0 && time >= last && time - last < 1000) return;
  last = time;
  const data = snapshot();
  if (!data) return;
  const text = JSON.stringify(data);
  if (text !== previous || draft.text() !== text) previous = draft.change(previous, text);
}

// An accepted empty draft can itself fail on disk. Recheck its receipt
// before forgetting it. Never erase a replacement written by a newer run.
let clearing: { key: string; saved: Draft; text: string; retry: number }[] = [];

export function settleProgress(): void {
  if (!clearing.length) return;
  const time = Date.now();
  clearing = clearing.filter(job => {
    if (time < job.retry || !job.saved.settled()) return true;
    const held = job.saved.text();
    if (held !== undefined && held !== job.text) return false;
    if (held !== undefined) job.saved.change(job.text, "");
    job.retry = time + 1000;
    return true;
  });
}

// A result can outlive its screen. Retain only the exact account document
// and version that this run may clear after its history write settles.
export function detachProgress(): (() => void) | undefined {
  const key = draftKey;
  const saved = draft;
  const text = previous;
  draft = undefined;
  previous = "";
  if (!saved || !text) return undefined;
  let requested = false;
  return () => {
    if (requested) return;
    requested = true;
    saved.change(text, "");
    clearing.push({ key, saved, text, retry: 0 });
  };
}

export function endProgress(keep = false) {
  const clear = detachProgress();
  if (!keep) clear?.();
}

// Validate every required scalar and fixed-size array against a fresh runner.
export function matches<T>(value: unknown, sample: T): value is T {
  if (Array.isArray(sample)) {
    return Array.isArray(value) && value.length === sample.length &&
      sample.every((item, i) => matches(value[i], item));
  }
  if (isObject(sample)) {
    return isObject(value) && Object.keys(sample).every((field) => matches(value[field], sample[field]));
  }
  return typeof value === typeof sample && (typeof value !== "number" || Number.isFinite(value));
}
