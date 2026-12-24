import { print } from "ziran";
import { createSessionDocument, emptyDetails, readSession, replaceMood, replaceRounds, sessionCollection } from "./sessions";
import { mergeSession, observed } from "./session-merge";

export function main() {
  const id = "synthetic", time = 1700000000;
  const document = createSessionDocument({ id, activity: 0, local_date: 20231114,
    started_at: time, mood: 1, rounds: [10], details: emptyDetails() });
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
  print("session conflicts passed");
}
