import { parseJson, readData, writeData } from "ziran";
import { isObject } from "ziran/json/json";
import { practiceSettingsScope } from "./settings";

// Only plain runner values are saved. Audio, native guides and frame timestamps
// must be created again by the runner before it can resume.
let key = "";
let previous = "";
let last = -1;
let tracking = false;

export function beginProgress(runner: string, account?: { owner: string; node: string }) {
  const scope = practiceSettingsScope();
  key = scope === undefined || runner === "workout" ? "" :
    JSON.stringify(["picture-v1", scope, account?.owner, account?.node, runner]);
  previous = key ? readData("practice", key, "") : "";
  tracking = !!previous;
  last = -1;
  return previous && previous.length <= 16384 ? parseJson(previous).value : undefined;
}

export function trackProgress(time: number, compact: boolean, snapshot: () => unknown, force = false) {
  if (!key) return;
  const entering = compact && !tracking;
  if (compact) tracking = true;
  if (!tracking || (!force && !entering && time >= last && time - last < 1000)) return;
  last = time;
  const data = snapshot();
  if (!data) return;
  const text = JSON.stringify(data);
  if (text !== previous && readData("practice", key, "") === previous) {
    writeData("practice", key, text);
    if (readData("practice", key, "") === text) previous = text;
  }
}

export function endProgress(keep = false) {
  if (!keep && key && previous && readData("practice", key, "") === previous) {
    writeData("practice", key, "");
  }
  key = "";
  previous = "";
  tracking = false;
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
