import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import { calendarDate, dayOrdinal } from "ziran/time/calendar";
import { parseRfc3339 } from "ziran/time/rfc3339";
import { formatUtc } from "ziran/time/utc";
import type { RemoteWrite } from "ziran/sync/inbox";
import { practiceAwardId } from "./achievements";

export const practiceAwardsCollection = "private.inbe.v1.achievements";
export const awardPrefix = "cell.achievement.award.";
const stampMaximum = 253402300799;

interface Award {
  earned: number;
  day: number;
}

export function isPracticeAwardKey(key: string): boolean {
  return key.startsWith(awardPrefix) && practiceAwardId(key.slice(awardPrefix.length));
}

function awardValue(text: string): Award | undefined {
  if (text.length > 2048) {
    return undefined;
  }
  const parsed = parseJson(text);
  const value = parsed.ok ? parsed.value : undefined;
  return isObject(value) &&
    value.version === 1 &&
    value.rule === 1 &&
    typeof value.earned === "number" &&
    value.earned >= 0 &&
    value.earned <= stampMaximum &&
    Math.floor(value.earned) === value.earned &&
    typeof value.day === "number" &&
    (value.day === 0 ||
      (value.day >= 10101 &&
        value.day <= 99991231 &&
        Math.floor(value.day) === value.day &&
        calendarDate(dayOrdinal(value.day)) === value.day))
    ? { earned: value.earned, day: value.day }
    : undefined;
}

export function readPracticeAward(key: string, text: string): Award | undefined {
  if (text.length > 8192 || !isPracticeAwardKey(key)) {
    return undefined;
  }
  const parsed = parseJson(text);
  const cell = parsed.ok ? parsed.value : undefined;
  return isObject(cell) &&
    cell.key === key &&
    typeof cell.value === "string" &&
    typeof cell.updated_at === "string" &&
    parseRfc3339(cell.updated_at) > 0
    ? awardValue(cell.value)
    : undefined;
}

/** Released encrypted cell envelope. Retain the original settings value bytes. */
function legacyPracticeAward(
  key: string,
  value: string,
  stamp: number
): RemoteWrite | undefined {
  if (
    !isPracticeAwardKey(key) ||
    awardValue(value) === undefined ||
    stamp <= 0 ||
    stamp > stampMaximum ||
    Math.floor(stamp) !== stamp
  ) {
    return undefined;
  }
  return {
    collection: practiceAwardsCollection,
    id: key,
    updated_at: stamp * 1000,
    deleted_at: 0,
    document: JSON.stringify({ key, value, updated_at: formatUtc(stamp * 1000) })
  };
}

export function newPracticeAward(
  id: string,
  earned: number,
  day: number,
  stamp: number
): RemoteWrite | undefined {
  return legacyPracticeAward(
    awardPrefix + id,
    JSON.stringify({ version: 1, earned, day, rule: 1 }),
    stamp
  );
}

/** Earliest known date wins. An undated award never displaces a dated award. */
export function earlierPracticeAward(incoming: Award, saved: Award): boolean {
  if (incoming.earned !== saved.earned) {
    return (
      incoming.earned > 0 && (saved.earned === 0 || incoming.earned < saved.earned)
    );
  }
  return incoming.day > 0 && (saved.day === 0 || incoming.day < saved.day);
}

export function restampPracticeAward(
  row: RemoteWrite,
  stamp: number
): RemoteWrite | undefined {
  const parsed = parseJson(row.document);
  const cell = parsed.ok ? parsed.value : undefined;
  return isObject(cell) && typeof cell.value === "string"
    ? legacyPracticeAward(row.id, cell.value, stamp)
    : undefined;
}
