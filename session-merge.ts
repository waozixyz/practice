import { parseJson } from "ziran";
import { isObject, copyObject } from "ziran/json/json";
import type { RemoteWrite } from "ziran/sync/inbox";
import { formatUtc } from "ziran/time/utc";
import { readSession } from "./sessions";

// Freeze the untouched field at the pre-edit revision, including for legacy rows.
export function fieldClock(value: unknown, fallback: number): number {
  return typeof value === "number" && value > 0 && value <= fallback &&
    Math.floor(value) === value ? value : fallback;
}

function fields(row: RemoteWrite) {
  const session = readSession(row.id, row.document);
  const data = parseJson(row.document).value;
  if (!session || !isObject(data)) return undefined;
  return {
    data,
    moodValue: session.mood,
    mood: fieldClock(data.mood_updated, session.updated_at),
    rounds: fieldClock(data.rounds_updated, session.updated_at)
  };
}

// A deletion has no payload on the wire. Keep just the observed clocks locally
// so a delayed edit can be distinguished from a replay of the deleted row.
export function observed(row: RemoteWrite): number[] {
  const value = fields(row);
  return value ? [value.mood, value.rounds] : [];
}

export function mergeSession(local: RemoteWrite, remote: RemoteWrite,
  pending: boolean, deletedBase: number[] | undefined): RemoteWrite {
  const newer = local.updated_at > remote.updated_at ||
    (local.updated_at === remote.updated_at && local.document > remote.document)
    ? local : remote;
  if (local.deleted_at && remote.deleted_at) return newer;
  if (remote.deleted_at) return pending ? local : newer;
  if (local.deleted_at) {
    const incoming = observed(remote);
    return deletedBase && (incoming[0] > deletedBase[0] || incoming[1] > deletedBase[1])
      ? remote : newer;
  }
  if (local.document === remote.document) return newer;
  const a = fields(local), b = fields(remote);
  if (!a || !b) return newer;
  // A later edit to the other field must not decide a same-second tie.
  // Compare only the competing values, keeping each rounds list and hash paired.
  const mood = a.mood !== b.mood ? (a.mood > b.mood ? a : b) :
    a.moodValue > b.moodValue ? a : b.moodValue > a.moodValue ? b : undefined;
  let rounds = a.rounds > b.rounds ? a : b.rounds > a.rounds ? b : undefined;
  if (!rounds) {
    const left = JSON.stringify(a.data.rounds), right = JSON.stringify(b.data.rounds);
    rounds = left > right ? a : right > left ? b : undefined;
  }
  const base = newer === local ? a : b;
  if ((!mood || mood === base) && (!rounds || rounds === base)) return newer;
  const data = copyObject(base.data);
  if (mood) data.mood_after = mood.data.mood_after;
  if (rounds) {
    data.rounds = rounds.data.rounds;
    data.rounds_hash = rounds.data.rounds_hash;
  }
  data.rounds_updated = Math.max(a.rounds, b.rounds);
  data.mood_updated = Math.max(a.mood, b.mood);
  data.updated_at = formatUtc(Math.max(a.rounds, b.rounds, a.mood, b.mood) * 1000);
  return { ...newer, document: JSON.stringify(data) };
}
