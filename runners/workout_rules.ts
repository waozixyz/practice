import { integer, trim } from "ziran/text/ascii";
import { byteLength } from "ziran/text/utf8";

export const exerciseNames = [
  "jumping_jacks",
  "wall_sit",
  "push_ups",
  "crunches",
  "step_ups",
  "squats",
  "triceps_dips",
  "plank",
  "high_knees",
  "lunges",
  "push_up_rotation",
  "side_plank",
  "step_jacks",
  "mini_squats",
  "heel_raises",
  "easy_march",
  "side_reaches",
  "back_taps"
];

export const planSlots = 16;
export const nodeLimit = 24;
export const stepLimit = 30;

export interface ExerciseBlock {
  kind: "exercise";
  depth: number;
  exercise: number;
  seconds: number;
  variant: number;
  rest: number;
}

export interface RepeatGroup {
  kind: "group";
  depth: number;
  repeats: number;
  rest: number;
  title: string;
}

export type WorkoutNode = ExerciseBlock | RepeatGroup;

export interface WorkoutPlan {
  name: string;
  nodes: WorkoutNode[];
}

export interface WorkoutStep {
  exercise: number;
  variant: number;
  start: number;
  ready: number;
  work: number;
}

export interface WorkoutTimeline {
  steps: WorkoutStep[];
  duration: number;
  active: number;
}

export interface WorkoutPosition {
  phase: "prepare" | "work" | "rest" | "done";
  index: number;
  elapsed: number;
  duration: number;
}

export function supportsVariant(exercise: number, variant: number): boolean {
  if (!bounded(exercise, 0, exerciseNames.length - 1)) {
    return false;
  }
  if (variant === 0) {
    return exercise !== 11;
  }
  if (variant === 3) {
    return exercise === 5;
  }
  return (
    (variant === 1 || variant === 2) &&
    (exercise === 4 ||
      exercise === 8 ||
      exercise === 9 ||
      exercise === 10 ||
      exercise === 11 ||
      exercise === 12 ||
      exercise >= 15)
  );
}

export function defaultBlock(exercise: number): ExerciseBlock {
  return {
    kind: "exercise",
    depth: 0,
    exercise,
    seconds: 30,
    variant: exercise === 11 ? 2 : 0,
    rest: 0
  };
}

function bounded(value: number, low: number, high: number): boolean {
  return value >= low && value <= high && Math.floor(value) === value;
}

function validName(value: string, maximum: number): boolean {
  if (trim(value) === "" || byteLength(value) > maximum) {
    return false;
  }
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) {
      return false;
    }
  }
  return true;
}

export function wellFormed(nodes: WorkoutNode[]): boolean {
  if (nodes.length > nodeLimit) {
    return false;
  }
  let openDepth = 0;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (!bounded(node.depth, 0, openDepth) || !bounded(node.rest, 0, 120)) {
      return false;
    }
    if (node.kind === "group") {
      const title = node.title;
      if (
        node.depth > 2 ||
        !bounded(node.repeats, 1, 10) ||
        (title !== "" && (trim(title) !== title || !validName(title, 40)))
      ) {
        return false;
      }
      openDepth = node.depth + 1;
    } else {
      if (
        !supportsVariant(node.exercise, node.variant) ||
        !bounded(node.seconds, 5, 300)
      ) {
        return false;
      }
      openDepth = node.depth;
    }
  }
  return true;
}

export function subtreeEnd(nodes: WorkoutNode[], index: number): number {
  const depth = nodes[index].depth;
  let end = index + 1;
  while (end < nodes.length && nodes[end].depth > depth) {
    end++;
  }
  return end;
}

export function encodePlan(plan: WorkoutPlan): string {
  if (
    !validName(plan.name, 120) ||
    plan.nodes.length === 0 ||
    !wellFormed(plan.nodes)
  ) {
    return "";
  }
  let text = "workout/2\n" + plan.name + "\n";
  for (let index = 0; index < plan.nodes.length; index++) {
    const node = plan.nodes[index];
    if (node.kind === "exercise") {
      text +=
        "e " +
        String(node.depth) +
        " " +
        exerciseNames[node.exercise] +
        " " +
        String(node.seconds) +
        " " +
        String(node.variant) +
        " " +
        String(node.rest) +
        "\n";
    } else {
      text +=
        "g " +
        String(node.depth) +
        " " +
        String(node.repeats) +
        " " +
        String(node.rest) +
        (node.title === "" ? "" : " " + node.title) +
        "\n";
    }
  }
  return byteLength(text) <= 1024 ? text : "";
}

function exerciseIndex(name: string): number {
  for (let index = 0; index < exerciseNames.length; index++) {
    if (exerciseNames[index] === name) {
      return index;
    }
  }
  return -1;
}

function readNode(line: string, old: boolean): WorkoutNode | undefined {
  const words = line.split(" ");
  if (old && words.length === 3 && words[1].length <= 3 && words[2].length === 1) {
    return {
      kind: "exercise",
      depth: 0,
      exercise: exerciseIndex(words[0]),
      seconds: integer(words[1]),
      variant: integer(words[2]),
      rest: 0
    };
  }
  if (!old && words[0] === "e" && words.length === 6) {
    return {
      kind: "exercise",
      depth: integer(words[1]),
      exercise: exerciseIndex(words[2]),
      seconds: integer(words[3]),
      variant: integer(words[4]),
      rest: integer(words[5])
    };
  }
  if (!old && words[0] === "g" && words.length >= 4) {
    const titleStart = words[1].length + words[2].length + words[3].length + 5;
    return {
      kind: "group",
      depth: integer(words[1]),
      repeats: integer(words[2]),
      rest: integer(words[3]),
      title: line.slice(titleStart)
    };
  }
  return undefined;
}

export function decodePlan(text: string): WorkoutPlan | undefined {
  if (byteLength(text) > 1024 || !text.endsWith("\n")) {
    return undefined;
  }
  const lines = text.split("\n");
  const old = lines[0] === "workout/1";
  if (
    (!old && lines[0] !== "workout/2") ||
    lines.length < 4 ||
    !validName(lines[1], 120)
  ) {
    return undefined;
  }
  const nodes: WorkoutNode[] = [];
  let oldEncoding = "workout/1\n" + lines[1] + "\n";
  for (let index = 2; index < lines.length - 1; index++) {
    const node = readNode(lines[index], old);
    if (node === undefined || nodes.length >= (old ? 12 : nodeLimit)) {
      return undefined;
    }
    nodes.push(node);
    if (old && node.kind === "exercise") {
      oldEncoding +=
        exerciseNames[node.exercise] +
        " " +
        String(node.seconds) +
        " " +
        String(node.variant) +
        "\n";
    }
  }
  const plan = { name: lines[1], nodes: nodes };
  const encoded = encodePlan(plan);
  return encoded !== "" && (old ? oldEncoding : encoded) === text ? plan : undefined;
}

// Seconds needed for the original standing, wall, hands, back, bench and
// side support transitions, indexed by the saved movement ID.
const access = [2, 8, 7, 8, 2, 2, 6, 7, 2, 2, 7, 10, 2, 2, 2, 2, 2, 2];

function appendStep(
  timeline: WorkoutTimeline,
  exercise: number,
  variant: number,
  ready: number,
  seconds: number
): void {
  const work = seconds * 1000;
  timeline.steps.push({ exercise, variant, start: timeline.duration, ready, work });
  timeline.duration += ready + work;
  timeline.active += work;
}

export function presetTimeline(short: boolean, legacy = false): WorkoutTimeline {
  const timeline: WorkoutTimeline = { steps: [], duration: 0, active: 0 };
  const count = short ? 6 : 12;
  for (let index = 0; index < count; index++) {
    appendStep(
      timeline,
      short ? 12 + index : index,
      0,
      short ? (legacy ? 15000 : 5000) : 10000,
      legacy && !short ? 30 : 25
    );
  }
  return timeline;
}

interface Expansion {
  timeline: WorkoutTimeline;
  rest: number;
}

function expand(
  nodes: WorkoutNode[],
  first: number,
  end: number,
  state: Expansion
): boolean {
  let index = first;
  while (index < end) {
    const node = nodes[index];
    if (node.kind === "group") {
      const after = subtreeEnd(nodes, index);
      for (let round = 0; round < node.repeats; round++) {
        if (!expand(nodes, index + 1, after, state)) {
          return false;
        }
        state.rest = Math.max(state.rest, node.rest);
      }
      index = after;
    } else {
      const timeline = state.timeline;
      const count = timeline.steps.length;
      if (count >= stepLimit) {
        return false;
      }
      let ready = (3 + access[node.exercise]) * 1000;
      if (count > 0) {
        const previous = timeline.steps[count - 1];
        ready =
          previous.exercise === node.exercise &&
          previous.variant === node.variant &&
          state.rest === 0
            ? 0
            : (access[previous.exercise] + 1 + state.rest + access[node.exercise]) *
              1000;
      }
      appendStep(timeline, node.exercise, node.variant, ready, node.seconds);
      state.rest = node.rest;
      index++;
    }
  }
  return true;
}

export function customTimeline(nodes: WorkoutNode[]): WorkoutTimeline | undefined {
  const timeline: WorkoutTimeline = { steps: [], duration: 0, active: 0 };
  const state: Expansion = { timeline, rest: 0 };
  return wellFormed(nodes) &&
    expand(nodes, 0, nodes.length, state) &&
    timeline.steps.length > 0
    ? timeline
    : undefined;
}

// Each frame asks for the same moment several times.
let latestTimeline: WorkoutTimeline | undefined;
let latestElapsed = -1;
let latestPosition: WorkoutPosition | undefined;

export function forgetPosition(timeline: WorkoutTimeline): void {
  if (timeline === latestTimeline) {
    latestTimeline = undefined;
    latestPosition = undefined;
  }
}

/** The position is shared between calls, so callers only read it. */
export function positionAt(
  timeline: WorkoutTimeline,
  elapsed: number
): WorkoutPosition {
  if (
    latestPosition === undefined ||
    latestTimeline !== timeline ||
    latestElapsed !== elapsed
  ) {
    // Playback advances through adjacent steps. A seek backwards or a new
    // timeline must start from the beginning, including during recovery.
    const from = latestTimeline === timeline && latestPosition !== undefined &&
      elapsed >= latestElapsed ? latestPosition.index : 0;
    latestPosition = findPosition(timeline, elapsed, from);
    latestTimeline = timeline;
    latestElapsed = elapsed;
  }
  return latestPosition;
}

function findPosition(
  timeline: WorkoutTimeline,
  elapsed: number,
  from: number
): WorkoutPosition {
  for (let index = from; index < timeline.steps.length; index++) {
    const step = timeline.steps[index];
    const within = Math.max(0, elapsed - step.start);
    if (within < step.ready) {
      if (index === 0) {
        return { phase: "prepare", index, elapsed: within, duration: step.ready };
      }
      return { phase: "rest", index, elapsed: within, duration: step.ready };
    }
    if (within < step.ready + step.work) {
      return {
        phase: "work",
        index,
        elapsed: within - step.ready,
        duration: step.work
      };
    }
  }
  return { phase: "done", index: timeline.steps.length, elapsed: 0, duration: 0 };
}

export interface WorkoutCoverage {
  ready: number[];
  work: number[];
  played: number;
}

export function startCoverage(timeline: WorkoutTimeline): WorkoutCoverage {
  const ready: number[] = [];
  const work: number[] = [];
  for (let index = 0; index < timeline.steps.length; index++) {
    ready.push(0);
    work.push(0);
  }
  return { ready, work, played: 0 };
}

// Seeking grants no time. Playback only credits time past what was already
// played in the same interval, including after a seek backward.
export function credit(
  timeline: WorkoutTimeline,
  coverage: WorkoutCoverage,
  before: number,
  after: number
): void {
  let elapsed = before;
  while (elapsed < after) {
    const position = positionAt(timeline, elapsed);
    if (position.phase === "done") {
      return;
    }
    const span = Math.min(after - elapsed, position.duration - position.elapsed);
    const times = position.phase === "work" ? coverage.work : coverage.ready;
    const played = position.elapsed + span;
    if (played > times[position.index]) {
      coverage.played += played - times[position.index];
      times[position.index] = played;
    }
    elapsed += span;
  }
}
