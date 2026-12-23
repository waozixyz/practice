import { trim } from "ziran/text/ascii";
import { practiceSettingsScope, setTextSetting, textSetting } from "../settings";
import {
  customTimeline,
  decodePlan,
  encodePlan,
  nodeLimit,
  planSlots,
  subtreeEnd,
  wellFormed,
  type WorkoutNode,
  type WorkoutPlan
} from "./workout_rules";

export interface SavedWorkout {
  slot: number;
  plan: WorkoutPlan | undefined;
}

export interface WorkoutDraft {
  scope: string;
  slot: number;
  original: string;
  plan: WorkoutPlan;
}

export function workoutKey(slot: number): string {
  return "workout_custom_v1_" + String(slot);
}

export function savedWorkouts(): SavedWorkout[] {
  const saved: SavedWorkout[] = [];
  if (practiceSettingsScope() === undefined) {
    return saved;
  }
  for (let slot = 0; slot < planSlots; slot++) {
    const text = textSetting(workoutKey(slot), "");
    if (text !== "") {
      saved.push({ slot, plan: decodePlan(text) });
    }
  }
  return saved;
}

export function editWorkout(slot: number): WorkoutDraft | undefined {
  const scope = practiceSettingsScope();
  if (
    scope === undefined ||
    slot < -1 ||
    slot >= planSlots ||
    Math.floor(slot) !== slot
  ) {
    return undefined;
  }
  if (slot === -1) {
    return { scope, slot, original: "", plan: { name: "", nodes: [] } };
  }
  const original = textSetting(workoutKey(slot), "");
  const plan = decodePlan(original);
  return plan === undefined ? undefined : { scope, slot, original, plan };
}

export function copyWorkout(value: WorkoutDraft): WorkoutDraft {
  return { scope: value.scope, slot: -1, original: "", plan: value.plan };
}

export function workoutDraftChanged(value: WorkoutDraft): boolean {
  if (value.slot === -1) {
    return value.plan.name !== "" || value.plan.nodes.length !== 0;
  }
  const original = decodePlan(value.original);
  return (
    original === undefined || JSON.stringify(value.plan) !== JSON.stringify(original)
  );
}

function freeSlot(): number {
  for (let slot = 0; slot < planSlots; slot++) {
    if (textSetting(workoutKey(slot), "") === "") {
      return slot;
    }
  }
  return -1;
}

export function saveWorkout(
  value: WorkoutDraft
): "saved" | "invalid" | "stale" | "full" {
  const plan = { name: trim(value.plan.name), nodes: value.plan.nodes };
  const encoded = encodePlan(plan);
  if (encoded === "" || customTimeline(plan.nodes) === undefined) {
    return "invalid";
  }
  if (value.scope !== practiceSettingsScope()) {
    return "stale";
  }
  const slot = value.slot === -1 ? freeSlot() : value.slot;
  if (slot < 0) {
    return "full";
  }
  const key = workoutKey(slot);
  if (textSetting(key, "") !== value.original) {
    return "stale";
  }
  setTextSetting(key, encoded);
  return textSetting(key, "") === encoded ? "saved" : "stale";
}

export function deleteWorkout(value: WorkoutDraft): boolean {
  if (value.slot < 0 || value.scope !== practiceSettingsScope()) {
    return false;
  }
  const key = workoutKey(value.slot);
  if (textSetting(key, "") !== value.original) {
    return false;
  }
  setTextSetting(key, "");
  return textSetting(key, "") === "";
}

export function workoutNodeAtDepth(node: WorkoutNode, depth: number): WorkoutNode {
  if (node.kind === "group") {
    return {
      kind: "group",
      depth,
      repeats: node.repeats,
      rest: node.rest,
      title: node.title
    };
  }
  return {
    kind: "exercise",
    depth,
    exercise: node.exercise,
    seconds: node.seconds,
    variant: node.variant,
    rest: node.rest
  };
}

function appendNodes(
  next: WorkoutNode[],
  nodes: WorkoutNode[],
  first: number,
  end: number
): void {
  for (let index = first; index < end; index++) {
    next.push(nodes[index]);
  }
}

export function insertWorkoutNode(
  nodes: WorkoutNode[],
  index: number,
  node: WorkoutNode
): WorkoutNode[] {
  if (nodes.length >= nodeLimit) {
    return nodes;
  }
  const next: WorkoutNode[] = [];
  appendNodes(next, nodes, 0, index);
  next.push(node);
  appendNodes(next, nodes, index, nodes.length);
  return wellFormed(next) ? next : nodes;
}

export function removeWorkoutNode(
  nodes: WorkoutNode[],
  index: number,
  removeChildren: boolean
): WorkoutNode[] {
  const next: WorkoutNode[] = [];
  appendNodes(next, nodes, 0, index);
  const end = subtreeEnd(nodes, index);
  if (!removeChildren) {
    for (let child = index + 1; child < end; child++) {
      const node = nodes[child];
      next.push(workoutNodeAtDepth(node, node.depth - 1));
    }
  }
  appendNodes(next, nodes, end, nodes.length);
  return next;
}

export function moveWorkoutNode(
  nodes: WorkoutNode[],
  index: number,
  down: boolean
): WorkoutNode[] {
  const node = nodes[index];
  const end = subtreeEnd(nodes, index);
  const next: WorkoutNode[] = [];
  if (down) {
    if (end === nodes.length || nodes[end].depth !== node.depth) {
      return nodes;
    }
    const after = subtreeEnd(nodes, end);
    appendNodes(next, nodes, 0, index);
    appendNodes(next, nodes, end, after);
    appendNodes(next, nodes, index, end);
    appendNodes(next, nodes, after, nodes.length);
    return next;
  }
  let preceding = index - 1;
  while (preceding >= 0 && nodes[preceding].depth > node.depth) {
    preceding--;
  }
  if (preceding < 0 || nodes[preceding].depth !== node.depth) {
    return nodes;
  }
  appendNodes(next, nodes, 0, preceding);
  appendNodes(next, nodes, index, end);
  appendNodes(next, nodes, preceding, index);
  appendNodes(next, nodes, end, nodes.length);
  return next;
}

// The destination is a gap in the original list. A repeat group travels
// with its entire subtree, including nested repeats and individual rests.
export function dropWorkoutNode(
  nodes: WorkoutNode[],
  source: number,
  gap: number,
  depth: number
): WorkoutNode[] {
  if (source < 0 || source >= nodes.length || gap < 0 || gap > nodes.length) {
    return nodes;
  }
  const end = subtreeEnd(nodes, source);
  if (gap > source && gap < end) {
    return nodes;
  }
  const remaining = removeWorkoutNode(nodes, source, true);
  const destination = gap >= end ? gap - (end - source) : gap;
  const next: WorkoutNode[] = [];
  appendNodes(next, remaining, 0, destination);
  for (let i = source; i < end; i++) {
    next.push(
      workoutNodeAtDepth(nodes[i], depth + nodes[i].depth - nodes[source].depth)
    );
  }
  appendNodes(next, remaining, destination, remaining.length);
  return wellFormed(next) ? next : nodes;
}
