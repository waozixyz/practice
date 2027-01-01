import { print } from "ziran";
import { checkedSessionDetails, createSessionDocument, emptyDetails, readSession, replaceMood, replaceRounds, sessionCollection } from "./sessions";
import { mergeSession, observed } from "./session-merge";

export function main() {
  const id = "synthetic", time = 1700000000;
  const document = createSessionDocument({ id, activity: 0, local_date: 20231114,
    started_at: time, mood: 1, rounds: [10], details: emptyDetails() });
  const draft = { id, activity: 6, started_at: time, local_date: 20231114,
    rounds: [180], details: emptyDetails(), mood: 0 };
  const workout = readSession(id, createSessionDocument(draft));
  if (workout?.started_at !== time || workout.updated_at !== time ||
      workout.rounds.length !== 1 || workout.rounds[0] !== 180 || workout.details.version !== 1)
    throw new Error("single workout round");
  for (const invalid of [
    { ...draft, local_date: 20230229 }, { ...draft, rounds: [0] },
    { ...draft, mood: 6 }, { ...draft, started_at: -1 },
    { ...draft, details: { ...draft.details, duration_seconds: -1 } }
  ]) {
    if (checkedSessionDetails(invalid) !== undefined || createSessionDocument(invalid) !== "")
      throw new Error("invalid session accepted");
  }
  const base = { collection: sessionCollection, id, document, updated_at: time * 1000, deleted_at: 0 };
  const mood = { ...base, document: replaceMood(id, document, 4, time + 1) ?? "", updated_at: base.updated_at + 1000 };
  const rounds = { ...base, document: replaceRounds(id, document, [30], time + 2) ?? "", updated_at: base.updated_at + 2000 };
  const deleted = { ...base, document: "", deleted_at: time + 5, updated_at: base.updated_at + 5000 };
  const merged = mergeSession(mood, rounds, false, undefined);
  const data = readSession(id, merged.document);
  if (data?.mood !== 4 || data.rounds[0] !== 30 ||
      merged.document !== mergeSession(rounds, mood, true, undefined).document ||
      mergeSession(merged, mood, false, undefined).document !== merged.document ||
      mergeSession(mood, deleted, true, undefined).deleted_at ||
      mergeSession(deleted, mood, false, observed(base)).deleted_at ||
      !mergeSession(deleted, mood, false, observed(mood)).deleted_at ||
      !mergeSession(base, deleted, false, undefined).deleted_at) throw new Error("merge");
  // Two phones edit mood in the same second. A third edits only rounds.
  // Folding that third row in first must not change which mood survives.
  const other = { ...mood, document: replaceMood(id, document, 2, time + 1) ?? "" };
  const first = mergeSession(mergeSession(other, rounds, false, undefined), mood, false, undefined);
  const last = mergeSession(mergeSession(mood, other, false, undefined), rounds, false, undefined);
  if (first.document !== last.document || readSession(id, first.document)?.mood !== 4)
    throw new Error("mood tie changed with delivery order");
  const shorter = { ...rounds, document: replaceRounds(id, document, [20], time + 2) ?? "" };
  const later = { ...base, document: replaceMood(id, document, 3, time + 3) ?? "", updated_at: base.updated_at + 3000 };
  const early = mergeSession(mergeSession(shorter, later, false, undefined), rounds, true, undefined);
  const late = mergeSession(mergeSession(rounds, shorter, true, undefined), later, false, undefined);
  if (early.document !== late.document || readSession(id, early.document)?.rounds[0] !== 30)
    throw new Error("rounds tie changed with delivery order");
  print("session conflicts passed");
}
