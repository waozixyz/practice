import type { LinkRead } from "ziran/app/links";
import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import { openDraft, type Draft } from "../drafts";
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

let opened: { identity: string; draft: Draft } | undefined;

function draftFor(identity: string): Draft {
  if (opened === undefined || opened.identity !== identity) {
    const draft = openDraft(identity, "workout", "workout_draft_v1:" + identity);
    opened = { identity, draft };
  }
  return opened.draft;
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
  return draftFor(identity).text() ?? "";
}

export function changeWorkoutCheckpoint(
  identity: string,
  previous: string,
  value: WorkoutCheckpoint | undefined
): string {
  const text = value === undefined ? "" : JSON.stringify({ version: 1, value });
  return draftFor(identity).change(previous, text);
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

// One draft slot per account. The next run replaces its actual bytes, so no
// cleanup write can race a newer draft. Older history has only the live row.
export function workoutCommitted(history: LinkRead, id: string): boolean {
  const data = history.data;
  return history.status === "ok" && data !== undefined &&
    (data.completedWorkout === id || data.days.some(day => day.activity === 6 && day.id === id));
}
