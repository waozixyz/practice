import { parseJson, readData } from "ziran";
import { isObject } from "ziran/json/json";
import { accountDocuments } from "ziran/storage/accounts";
import { documents } from "ziran/storage/documents";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import {
  customTimeline,
  decodePlan,
  presetTimeline,
  startCoverage,
  type WorkoutCoverage,
  type WorkoutTimeline
} from "./workout_rules";

// Empty preset definitions identify the original 8- and 4-minute timelines.
export const longDefinition = "long-420";
export const shortDefinition = "short-180";

export interface WorkoutCheckpoint {
  id: string;
  mode: number;
  definition: string;
  title: string;
  character: number;
  openedAt: number;
  elapsed: number;
  spoken: string;
  coverage: WorkoutCoverage;
  finishing: boolean;
}

const draft = "draft";
let opened: { identity: string; storage: DocumentStorage } | undefined;
// The newest change, and the text the store still holds if it fails.
let latest:
  | { identity: string; text: string; kept: string; write: DocumentWrite }
  | undefined;

function storageFor(identity: string): DocumentStorage {
  if (opened === undefined || opened.identity !== identity) {
    opened = {
      identity,
      storage: accountDocuments(documents("practice"), {
        owner: identity,
        node: "workout"
      })
    };
  }
  return opened.storage;
}

// Undefined means that the store cannot answer yet. A document, even an empty
// one, replaces the draft that earlier versions kept in the app data.
function storedText(identity: string): string | undefined {
  const saved = storageFor(identity).read(draft);
  if (!saved.ok) {
    return undefined;
  }
  return saved.missing
    ? readData("practice", "workout_draft_v1:" + identity, "")
    : saved.text;
}

function integer(value: unknown, high: number): value is number {
  return (
    typeof value === "number" &&
    value >= 0 &&
    value <= high &&
    Math.floor(value) === value
  );
}

export function workoutCheckpointText(identity: string): string {
  return storedText(identity) ?? "";
}

// The storage worker syncs the draft to disk, so saving never holds a frame.
// Reads see an accepted change at once. Closing or pausing the app waits for it.
export function changeWorkoutCheckpoint(
  identity: string,
  previous: string,
  value: WorkoutCheckpoint | undefined
): string {
  const stored = storedText(identity);
  if (stored === undefined) {
    return previous;
  }
  const last = latest !== undefined && latest.identity === identity ? latest : undefined;
  const lost =
    last !== undefined &&
    last.text === previous &&
    last.kept === stored &&
    last.write.failed();
  if (stored !== previous && !lost) {
    return previous;
  }
  const text = value === undefined ? "" : JSON.stringify({ version: 1, value });
  const write = storageFor(identity).write(draft, text);
  if (write === undefined) {
    return previous;
  }
  const kept = last === undefined || last.write.done() ? stored : last.kept;
  latest = { identity, text, kept, write };
  return text;
}

export function readWorkoutCheckpoint(
  text: string
): { data: WorkoutCheckpoint; timeline: WorkoutTimeline } | undefined {
  if (text === "" || text.length > 4096) {
    return undefined;
  }
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value) || parsed.value.version !== 1) {
    return undefined;
  }
  const data = parsed.value.value;
  if (
    !isObject(data) ||
    typeof data.id !== "string" ||
    !data.id.startsWith("practice-") ||
    data.id.length <= 9 ||
    data.id.length > 80 ||
    !integer(data.mode, 2) ||
    !integer(data.character, 1) ||
    !integer(data.openedAt, 9007199254740991) ||
    typeof data.definition !== "string" ||
    typeof data.title !== "string" ||
    data.title.length > 160 ||
    typeof data.finishing !== "boolean" ||
    typeof data.spoken !== "string" ||
    data.spoken.length > 160 ||
    !isObject(data.coverage)
  ) {
    return undefined;
  }
  const plan = data.mode === 2 ? decodePlan(data.definition) : undefined;
  const timeline =
    data.mode === 2
      ? plan === undefined
        ? undefined
        : customTimeline(plan.nodes)
      : data.definition === (data.mode === 1 ? shortDefinition : longDefinition)
        ? presetTimeline(data.mode === 1)
        : data.definition === ""
          ? presetTimeline(data.mode === 1, true)
          : undefined;
  if (timeline === undefined || !integer(data.elapsed, timeline.duration)) {
    return undefined;
  }
  const source = data.coverage;
  if (
    !Array.isArray(source.ready) ||
    !Array.isArray(source.work) ||
    source.ready.length !== timeline.steps.length ||
    source.work.length !== timeline.steps.length
  ) {
    return undefined;
  }
  const coverage = startCoverage(timeline);
  for (let index = 0; index < timeline.steps.length; index++) {
    const step = timeline.steps[index];
    const ready = source.ready[index];
    const work = source.work[index];
    if (!integer(ready, step.ready) || !integer(work, step.work)) {
      return undefined;
    }
    coverage.ready[index] = ready;
    coverage.work[index] = work;
    coverage.played += ready + work;
  }
  if (source.played !== coverage.played) {
    return undefined;
  }
  if (data.finishing && coverage.played < 60000) {
    return undefined;
  }
  return {
    data: {
      id: data.id,
      mode: data.mode,
      definition: data.definition,
      title: data.title,
      character: data.character,
      openedAt: data.openedAt,
      elapsed: data.elapsed,
      spoken: data.spoken,
      coverage,
      finishing: data.finishing
    },
    timeline
  };
}
