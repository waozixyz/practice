import { toast } from "../toast";
import { bounds, signal, viewport, type PointerEvent, type ClickEvent } from "ziran";
import { dragGesture, type DragPoint } from "ziran/ui/drag";
import { scrollBy } from "ziran/scroll/index";
import { workoutExerciseArt } from "../content/lessons";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { durationText } from "ziran/time/duration";
import { t } from "../locale";
import { practiceSettingsScope } from "../settings";
import { workoutFormat, workoutText as w } from "./workout_locale";
import {
  customTimeline,
  defaultBlock,
  exerciseNames,
  nodeLimit,
  subtreeEnd,
  supportsVariant,
  type WorkoutNode,
  type WorkoutPlan,
  type WorkoutTimeline
} from "./workout_rules";
import {
  copyWorkout,
  deleteWorkout,
  editWorkout,
  dropWorkoutNode,
  insertWorkoutNode,
  moveWorkoutNode,
  removeWorkoutNode,
  saveWorkout,
  savedWorkouts,
  workoutDraftChanged,
  workoutNodeAtDepth,
  type WorkoutDraft
} from "./workout_plans";

const draft = signal<WorkoutDraft | undefined>(undefined);
const revision = signal(0);
const notice = signal("");
const confirmation = signal("");

const expanded = signal(-1);
const firstTile = signal(0);
const insertion = signal(-1);
let revealLast = false;
let dragDraft: WorkoutDraft | undefined;

function destination(value: WorkoutDraft, point: DragPoint) {
  const list = bounds("workout-sequence");
  if (
    !list ||
    point.x < list.x ||
    point.x > list.x + list.width ||
    point.y < list.y ||
    point.y > list.y + list.height
  ) {
    return undefined;
  }
  const nodes = value.plan.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const row = bounds("workout-block-" + i);
    if (!row) {
      continue;
    }
    if (point.y < row.y + row.height / 2) {
      return { gap: i, depth: nodes[i].depth };
    }
    if (point.y <= row.y + row.height) {
      return {
        gap: i + 1,
        depth: nodes[i].depth + (nodes[i].kind === "group" ? 1 : 0)
      };
    }
  }
  return { gap: nodes.length, depth: 0 };
}

function addExercise(
  value: WorkoutDraft,
  exercise: number,
  gap: number,
  depth: number
) {
  const nodes = value.plan.nodes;
  const next = insertWorkoutNode(
    nodes,
    gap,
    workoutNodeAtDepth(defaultBlock(exercise), depth)
  );
  if (next !== nodes) {
    nodesChanged(value, next);
    revealLast = gap === nodes.length;
  }
}

function toggleRow(index: number) {
  expanded.value = expanded.value === index ? -1 : index;
}

const gesture = dragGesture({
  handle: true,
  tap: (id) => {
    const value = draft.value;
    if (!value || value.scope !== practiceSettingsScope()) {
      return;
    }
    const index = Number(id.slice(1));
    if (id.startsWith("+")) {
      const nodes = value.plan.nodes;
      const selected = nodes[expanded.value];
      if (selected?.kind === "group") {
        const group = expanded.value;
        addExercise(value, index, subtreeEnd(nodes, group), selected.depth + 1);
        expanded.value = group;
      } else {
        addExercise(value, index, nodes.length, 0);
      }
    } else {
      toggleRow(index);
    }
  },
  move: (_, point) => {
    insertion.value = dragDraft ? (destination(dragDraft, point)?.gap ?? -1) : -1;
  },
  drop: (id, point) => {
    const value = dragDraft;
    dragDraft = undefined;
    insertion.value = -1;
    if (!value || value !== draft.value || value.scope !== practiceSettingsScope()) {
      return;
    }
    const target = destination(value, point);
    if (!target) {
      return;
    }
    const index = Number(id.slice(1));
    if (id.startsWith("+")) {
      addExercise(value, index, target.gap, target.depth);
    } else {
      nodesChanged(
        value,
        dropWorkoutNode(value.plan.nodes, index, target.gap, target.depth)
      );
    }
  },
  edge: () => {
    const list = bounds("workout-sequence");
    const height = viewport().height;
    return {
      top: Math.max(0, list?.y ?? 0),
      bottom: list ? Math.min(height, list.y + list.height) : height
    };
  },
  scrollBy: (pixels) => scrollBy(pixels, "workout-sequence")
});

function editorFrame(time: number): boolean {
  if (revealLast) {
    revealLast = false;
    return scrollBy(100000, "workout-sequence");
  }
  return gesture.frame(time);
}

function dragPreview(value: WorkoutDraft, locale: number) {
  if (!gesture.moving.value) {
    return undefined;
  }
  const id = gesture.active.value;
  const index = Number(id.slice(1));
  const node = id.startsWith("+") ? defaultBlock(index) : value.plan.nodes[index];
  const box = bounds("workout-builder");
  if (!node || !box) {
    return undefined;
  }
  const point = gesture.point.value;
  const x = Math.max(0, Math.min(box.width - 184, point.x - box.x - 92));
  const y = point.y - box.y - 64;
  return (
    <div
      aria-hidden={true}
      className="workout-preview"
      style={"left:" + x + "px;top:" + y + "px"}
    >
      {node.kind === "exercise" ? (
        <img alt="" src={workoutExerciseArt(node.exercise)} />
      ) : undefined}
      <strong>
        {node.kind === "group"
          ? node.title || w(locale, "workout_custom_group")
          : w(locale, "workout_name_" + exerciseNames[node.exercise])}
      </strong>
    </div>
  );
}

function cancelDrag() {
  gesture.cancel();
  insertion.value = -1;
  dragDraft = undefined;
}

function dragEvents(value: WorkoutDraft, id: string) {
  return {
    onPointerDown: (event: PointerEvent) => {
      dragDraft = value;
      gesture.start(id, event);
    },
    onPointerMove: gesture.move,
    onPointerUp: gesture.release,
    onPointerCancel: cancelDrag,
    onClick: (event: ClickEvent) => gesture.click(id, event)
  };
}

function exercisePicker(value: WorkoutDraft, locale: number) {
  const count = viewport().width >= 760 ? 6 : 3;
  const start = Math.floor(firstTile.value / count) * count;
  const full = value.plan.nodes.length >= nodeLimit;
  return (
    <div className="workout-picker">
      <div className="workout-picker-heading">
        <h2>{w(locale, "workout_custom_exercises")}</h2>
        <button
          className="mui-text"
          aria-label={t(locale, "practice_home_previous")}
          onClick={() => {
            firstTile.value =
              (start + exerciseNames.length - count) % exerciseNames.length;
          }}
        >
          ‹
        </button>
        <span>
          {String(start / count + 1) + " / " + String(exerciseNames.length / count)}
        </span>
        <button
          className="mui-text"
          id="workout-picker-next"
          aria-label={t(locale, "practice_home_next")}
          onClick={() => {
            firstTile.value = (start + count) % exerciseNames.length;
          }}
        >
          ›
        </button>
      </div>
      <div className="workout-tiles">
        {exerciseNames.slice(start, start + count).map((name, i) => {
          const exercise = start + i;
          const id = "+" + exercise;
          return (
            <button
              key={name}
              id={"workout-tile-" + exercise}
              className="mui-text workout-tile"
              disabled={full}
              {...dragEvents(value, id)}
            >
              <img draggable="false" src={workoutExerciseArt(exercise)} alt="" />
              <span>{w(locale, "workout_name_" + name)}</span>
              <strong aria-hidden={true}>+</strong>
            </button>
          );
        })}
      </div>
      <p className="practice-muted">{w(locale, "workout_custom_drag")}</p>
    </div>
  );
}

interface Editor {
  locale: () => number;
  onPlay: (plan: WorkoutPlan, timeline: WorkoutTimeline) => void;
}

export function resetWorkoutEditor(): void {
  cancelDrag();
  revealLast = false;
  expanded.value = -1;
  firstTile.value = 0;
  draft.value = undefined;
  notice.value = "";
  confirmation.value = "";
}

export function openWorkoutLibrary() {
  resetWorkoutEditor();
  if (practiceSettingsScope() !== undefined && savedWorkouts().length === 0) {
    choose(-1);
  }
}

function choose(slot: number): void {
  draft.value = editWorkout(slot);
  notice.value = draft.value === undefined ? "workout_custom_unavailable" : "";
}

function replaceDraft(value: WorkoutDraft, name: string, nodes: WorkoutNode[]): void {
  draft.value = {
    scope: value.scope,
    slot: value.slot,
    original: value.original,
    plan: { name, nodes }
  };
  notice.value = "";
}

function nodesChanged(value: WorkoutDraft, nodes: WorkoutNode[]): void {
  expanded.value = -1;
  replaceDraft(value, value.plan.name, nodes);
}

function replaceNode(value: WorkoutDraft, index: number, node: WorkoutNode): void {
  const nodes: WorkoutNode[] = [];
  for (let item = 0; item < value.plan.nodes.length; item++) {
    nodes.push(item === index ? node : value.plan.nodes[item]);
  }
  replaceDraft(value, value.plan.name, nodes);
}

function store(value: WorkoutDraft): void {
  const result = saveWorkout(value);
  if (result === "saved") {
    closeDraft();
    notice.value = "workout_custom_saved";
  } else {
    notice.value =
      result === "invalid"
        ? "workout_custom_invalid"
        : result === "full"
          ? "workout_custom_full"
          : "workout_custom_save_failed";
  }
}

export function backFromWorkoutDraft(): boolean {
  if (confirmation.value !== "") {
    confirmation.value = "";
    return true;
  }
  const value = draft.value;
  if (!value || value.scope !== practiceSettingsScope()) {
    return false;
  }
  if (workoutDraftChanged(value)) {
    confirmation.value = "discard";
  } else {
    closeDraft();
    return savedWorkouts().length > 0;
  }
  return true;
}

function closeDraft(): void {
  resetWorkoutEditor();
  revision.value++;
}

function numberValue(text: string, min: number, max: number): number | undefined {
  const value = Number(text);
  return text !== "" && Math.floor(value) === value && value >= min && value <= max
    ? value
    : undefined;
}

function NumberField(props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  change: (value: number) => void;
}) {
  return (
    <label>
      {props.label}
      <input
        id={props.id}
        type="number"
        value={props.value}
        min={props.min}
        max={props.max}
        onInput={(text) => {
          const value = numberValue(text, props.min, props.max);
          if (value !== undefined) {
            props.change(value);
          }
        }}
      />
    </label>
  );
}

function AddBlock(props: {
  value: WorkoutDraft;
  index: number;
  depth: number;
  locale: number;
  id: string;
}) {
  const nodes = props.value.plan.nodes;
  const label = w(props.locale, "workout_custom_add_block");
  return (
    <select
      id={props.id}
      aria-label={label}
      value=""
      disabled={nodes.length >= nodeLimit}
      onChange={(text) => {
        const exercise = numberValue(text, 0, exerciseNames.length - 1);
        if (exercise !== undefined) {
          nodesChanged(
            props.value,
            insertWorkoutNode(
              nodes,
              props.index,
              workoutNodeAtDepth(defaultBlock(exercise), props.depth)
            )
          );
        } else if (text === "group" && props.depth <= 2) {
          nodesChanged(
            props.value,
            insertWorkoutNode(nodes, props.index, {
              kind: "group",
              depth: props.depth,
              repeats: 2,
              rest: 0,
              title: ""
            })
          );
        }
      }}
    >
      <option value="">{label}</option>
      <option value="group" when={props.depth <= 2}>
        {w(props.locale, "workout_custom_group")}
      </option>
      {exerciseNames.map((name, index) => (
        <option value={String(index)}>{w(props.locale, "workout_name_" + name)}</option>
      ))}
    </select>
  );
}

const variants = [
  "workout_custom_standard",
  "workout_custom_left",
  "workout_custom_right",
  "workout_custom_shallow"
];

function Block(props: {
  node: WorkoutNode;
  index: number;
  value: WorkoutDraft;
  locale: number;
}) {
  const node = props.node;
  const index = props.index;
  const locale = props.locale;
  const id = "workout-block-" + String(index);
  const nodes = props.value.plan.nodes;
  const title =
    node.kind === "group"
      ? node.title || w(locale, "workout_custom_group")
      : w(locale, "workout_name_" + exerciseNames[node.exercise]);
  const summary =
    node.kind === "group"
      ? workoutFormat(locale, "workout_custom_group_end", [
          String(node.repeats),
          String(node.rest)
        ])
      : workoutFormat(locale, "workout_custom_block_rest", [
          workoutFormat(locale, "workout_custom_seconds_value", [String(node.seconds)]),
          String(node.rest)
        ]);
  const open = expanded.value === index;
  const source = "#" + index;
  const moving = gesture.moving.value && gesture.active.value === source;
  return (
    <section
      id={id}
      className={
        "workout-row" +
        (node.kind === "group" ? " workout-repeat" : "") +
        (moving ? " workout-moving" : "") +
        (insertion.value === index ? " workout-insert" : "")
      }
      style={"margin-left:" + String(node.depth * 14) + "px"}
    >
      <div className="workout-row-heading">
        <button
          className="mui-text workout-grip"
          id={id + "-drag"}
          aria-label={title}
          aria-expanded={open}
          {...dragEvents(props.value, source)}
        >
          <svg width={20} height={24} viewBox="0 0 20 24" aria-hidden={true}>
            <path
              d="M7 6h0.2M13 6h0.2M7 12h0.2M13 12h0.2M7 18h0.2M13 18h0.2"
              stroke="currentColor"
              stroke-width={3.4}
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          className="mui-text workout-row-body"
          id={id + "-edit"}
          aria-expanded={open}
          onClick={() => toggleRow(index)}
        >
          {node.kind === "exercise" ? (
            <img draggable="false" src={workoutExerciseArt(node.exercise)} alt="" />
          ) : (
            <strong>↻</strong>
          )}
          <span className="workout-row-text">
            <strong>{title}</strong>
            <span>{summary}</span>
          </span>
          <span>{open ? "−" : "+"}</span>
        </button>
        <button
          className="mui-text workout-remove"
          id={id + "-remove"}
          aria-label={w(locale, "workout_custom_remove_block") + " " + title}
          onClick={() =>
            nodesChanged(props.value, removeWorkoutNode(nodes, index, true))
          }
        >
          ×
        </button>
      </div>
      {open ? (
        <div className="workout-row-settings">
          <div className="practice-heading">
            <button
              id={id + "-up"}
              className="mui-text"
              onClick={() =>
                nodesChanged(props.value, moveWorkoutNode(nodes, index, false))
              }
            >
              {w(locale, "workout_custom_up")}
            </button>
            <button
              id={id + "-down"}
              className="mui-text"
              onClick={() =>
                nodesChanged(props.value, moveWorkoutNode(nodes, index, true))
              }
            >
              {w(locale, "workout_custom_down")}
            </button>
            <button
              id={id + "-ungroup"}
              className="mui-text"
              when={node.kind === "group"}
              onClick={() =>
                nodesChanged(props.value, removeWorkoutNode(nodes, index, false))
              }
            >
              {w(locale, "workout_custom_ungroup")}
            </button>
          </div>
          {node.kind === "group" ? (
            <div className="practice-actions">
              <input
                id={id + "-title"}
                value={node.title}
                maxlength={40}
                aria-label={w(locale, "workout_custom_group_name")}
                onInput={(title) =>
                  replaceNode(props.value, index, {
                    kind: "group",
                    depth: node.depth,
                    title,
                    repeats: node.repeats,
                    rest: node.rest
                  })
                }
              />
              <NumberField
                id={id + "-rounds"}
                label={w(locale, "workout_custom_rounds")}
                value={node.repeats}
                min={1}
                max={10}
                change={(repeats) =>
                  replaceNode(props.value, index, {
                    kind: "group",
                    depth: node.depth,
                    title: node.title,
                    repeats,
                    rest: node.rest
                  })
                }
              />
              <NumberField
                id={id + "-rest"}
                label={w(locale, "workout_custom_round_rest")}
                value={node.rest}
                min={0}
                max={120}
                change={(rest) =>
                  replaceNode(props.value, index, {
                    kind: "group",
                    depth: node.depth,
                    title: node.title,
                    repeats: node.repeats,
                    rest
                  })
                }
              />
              <AddBlock
                id={id + "-add"}
                value={props.value}
                index={subtreeEnd(nodes, index)}
                depth={node.depth + 1}
                locale={locale}
              />
            </div>
          ) : (
            <div className="practice-actions">
              <NumberField
                id={id + "-seconds"}
                label={w(locale, "workout_custom_length")}
                value={node.seconds}
                min={5}
                max={300}
                change={(seconds) =>
                  replaceNode(props.value, index, {
                    kind: "exercise",
                    depth: node.depth,
                    exercise: node.exercise,
                    seconds,
                    variant: node.variant,
                    rest: node.rest
                  })
                }
              />
              <NumberField
                id={id + "-rest"}
                label={w(locale, "workout_custom_rest")}
                value={node.rest}
                min={0}
                max={120}
                change={(rest) =>
                  replaceNode(props.value, index, {
                    kind: "exercise",
                    depth: node.depth,
                    exercise: node.exercise,
                    seconds: node.seconds,
                    variant: node.variant,
                    rest
                  })
                }
              />
              <select
                id={id + "-variant"}
                aria-label={w(locale, "workout_custom_standard")}
                value={String(node.variant)}
                onChange={(text) => {
                  const variant = numberValue(text, 0, variants.length - 1);
                  if (
                    variant !== undefined &&
                    supportsVariant(node.exercise, variant)
                  ) {
                    replaceNode(props.value, index, {
                      kind: "exercise",
                      depth: node.depth,
                      exercise: node.exercise,
                      seconds: node.seconds,
                      variant,
                      rest: node.rest
                    });
                  }
                }}
              >
                {variants.map((key, variant) => (
                  <option
                    value={String(variant)}
                    when={supportsVariant(node.exercise, variant)}
                  >
                    {w(locale, key)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ) : undefined}
    </section>
  );
}

function description(locale: number, timeline: WorkoutTimeline): string {
  return workoutFormat(locale, "workout_custom_summary", [
    durationText(timeline.duration / 1000),
    durationText(timeline.active / 1000),
    String(timeline.steps.length)
  ]);
}

export function WorkoutEditor(props: Editor) {
  revision.value;
  const locale = props.locale();
  const selected = draft.value;
  const current =
    selected !== undefined && selected.scope === practiceSettingsScope()
      ? selected
      : undefined;
  if (current === undefined) {
    return (
      <section className="practice-runner">
        <div className="practice-heading">
          <h1>{w(locale, "workout_custom_library")}</h1>
          <button
            id="workout-new"
            className="mui-filled"
            onClick={() => choose(-1)}
            disabled={practiceSettingsScope() === undefined}
          >
            {w(locale, "workout_custom_new")}
          </button>
        </div>
        {toast("workout-notice", () =>
          notice.value === "" ? "" : w(locale, notice.value)
        )}
        {savedWorkouts().map((item) => {
          const plan = item.plan;
          const timeline = plan === undefined ? undefined : customTimeline(plan.nodes);
          return (
            <div className="practice-group">
              <h2>
                {plan === undefined
                  ? w(locale, "workout_custom_unavailable")
                  : plan.name}
              </h2>
              <p className="practice-muted" when={timeline !== undefined}>
                {timeline === undefined ? "" : description(locale, timeline)}
              </p>
              <div className="practice-actions" when={plan !== undefined}>
                <button
                  id={"workout-edit-" + String(item.slot)}
                  className="mui-text"
                  onClick={() => choose(item.slot)}
                >
                  {t(locale, "practice_configure_button")}
                </button>
                <button
                  id={"workout-play-" + String(item.slot)}
                  className="mui-tonal"
                  disabled={timeline === undefined}
                  onClick={() => {
                    const selected = editWorkout(item.slot);
                    if (selected !== undefined) {
                      const ready = customTimeline(selected.plan.nodes);
                      if (ready !== undefined) {
                        props.onPlay(selected.plan, ready);
                      }
                    }
                  }}
                >
                  {w(locale, "workout_custom_play")}
                </button>
              </div>
            </div>
          );
        })}
      </section>
    );
  }
  const timeline = customTimeline(current.plan.nodes);
  return (
    <section id="workout-builder" className="workout-builder" onFrame={editorFrame}>
      <div className="workout-name-row">
        <input
          id="workout-routine-name"
          aria-label={w(locale, "workout_custom_name")}
          placeholder={w(locale, "workout_custom_name")}
          maxlength={120}
          value={current.plan.name}
          onInput={(name) => replaceDraft(current, name, current.plan.nodes)}
        />
        <button
          id="workout-save"
          className="mui-filled"
          onClick={() => store(current)}
          disabled={timeline === undefined}
        >
          {t(locale, "save_button")}
        </button>
      </div>
      {exercisePicker(current, locale)}
      <div className="workout-picker-heading">
        <h2>{w(locale, "workout_custom_entry")}</h2>
        <button
          className="mui-tonal"
          id="workout-add-group"
          disabled={current.plan.nodes.length >= nodeLimit}
          onClick={() => {
            const index = current.plan.nodes.length;
            nodesChanged(
              current,
              insertWorkoutNode(current.plan.nodes, index, {
                kind: "group",
                depth: 0,
                repeats: 2,
                rest: 0,
                title: ""
              })
            );
            expanded.value = index;
            revealLast = true;
          }}
        >
          {"+ " + w(locale, "workout_custom_group")}
        </button>
      </div>
      <div
        id="workout-sequence"
        className="workout-sequence"
        style={"height:" + Math.max(175, viewport().height - 470) + "px;"}
      >
        {current.plan.nodes.map((node, index) => (
          <Block node={node} index={index} value={current} locale={locale} />
        ))}
        <div
          className={
            insertion.value === current.plan.nodes.length
              ? "workout-end workout-insert"
              : "workout-end"
          }
        >
          {current.plan.nodes.length === 0 ? (
            <span>{w(locale, "workout_custom_empty")}</span>
          ) : (
            <AddBlock
              value={current}
              locale={locale}
              id="workout-append"
              index={current.plan.nodes.length}
              depth={0}
            />
          )}
        </div>
      </div>
      <p className="practice-muted" when={current.plan.nodes.length > 0}>
        {timeline === undefined
          ? w(
              locale,
              current.plan.nodes.some((node) => node.kind === "exercise")
                ? "workout_custom_too_long"
                : "workout_custom_empty"
            )
          : description(locale, timeline)}
      </p>
      {toast("workout-notice", () =>
        notice.value === "" ? "" : w(locale, notice.value)
      )}
      <div className="practice-actions">
        <button
          id="workout-copy"
          className="mui-text"
          when={current.slot >= 0}
          onClick={() => {
            draft.value = copyWorkout(current);
          }}
        >
          {w(locale, "workout_custom_duplicate")}
        </button>
        <button
          id="workout-delete"
          className="mui-text"
          when={current.slot >= 0}
          onClick={() => {
            confirmation.value = "delete";
          }}
        >
          {t(locale, "delete_button")}
        </button>
      </div>
      {dragPreview(current, locale)}
      <Dialog
        id="workout-edit-confirm"
        open={() => confirmation.value !== ""}
        onCancel={() => {
          confirmation.value = "";
        }}
        width={() => Math.min(440, viewport().width - 32)}
        label={() =>
          confirmation.value === "delete"
            ? t(locale, "delete_button")
            : w(locale, "workout_custom_discard")
        }
      >
        <DialogBody>
          <p>
            {confirmation.value === "delete"
              ? current.plan.name
              : w(locale, "workout_custom_discard")}
          </p>
        </DialogBody>
        <DialogActions>
          <button
            className="mui-text"
            onClick={() => {
              confirmation.value = "";
            }}
          >
            {t(locale, "cancel_button")}
          </button>
          <button
            id="workout-edit-accept"
            className="mui-tonal"
            onClick={() => {
              if (confirmation.value !== "delete" || deleteWorkout(current)) {
                closeDraft();
              } else {
                confirmation.value = "";
                notice.value = "workout_custom_save_failed";
              }
            }}
          >
            {confirmation.value === "delete"
              ? t(locale, "delete_button")
              : t(locale, "discard_button")}
          </button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
