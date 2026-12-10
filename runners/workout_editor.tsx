import { signal, viewport } from "ziran";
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

interface Editor {
  locale: () => number;
  onBack: () => void;
  onPlay: (plan: WorkoutPlan, timeline: WorkoutTimeline) => void;
}

export function resetWorkoutEditor(): void {
  draft.value = undefined;
  notice.value = "";
  confirmation.value = "";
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
  replaceDraft(value, value.plan.name, nodes);
}

function replaceNode(value: WorkoutDraft, index: number, node: WorkoutNode): void {
  const nodes: WorkoutNode[] = [];
  for (let item = 0; item < value.plan.nodes.length; item++) {
    nodes.push(item === index ? node : value.plan.nodes[item]);
  }
  nodesChanged(value, nodes);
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
  return (
    <section
      className="practice-group"
      style={"margin-left:" + String(node.depth * 12) + "px"}
    >
      <div className="practice-heading">
        <h2>
          {node.kind === "group"
            ? w(locale, "workout_custom_group")
            : w(locale, "workout_name_" + exerciseNames[node.exercise])}
        </h2>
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
          onClick={() => nodesChanged(props.value, moveWorkoutNode(nodes, index, true))}
        >
          {w(locale, "workout_custom_down")}
        </button>
        <button
          id={id + "-remove"}
          className="mui-text"
          onClick={() =>
            nodesChanged(props.value, removeWorkoutNode(nodes, index, true))
          }
        >
          {w(locale, "workout_custom_remove_block")}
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
              if (variant !== undefined && supportsVariant(node.exercise, variant)) {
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
          <button id="workout-library-back" className="mui-text" onClick={props.onBack}>
            {t(locale, "back_button")}
          </button>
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
        <p className="practice-muted" role="status" when={notice.value !== ""}>
          {w(locale, notice.value)}
        </p>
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
    <section className="practice-runner">
      <div className="practice-heading">
        <button
          id="workout-draft-back"
          className="mui-text"
          onClick={() => {
            if (workoutDraftChanged(current)) {
              confirmation.value = "discard";
            } else {
              closeDraft();
            }
          }}
        >
          {t(locale, "back_button")}
        </button>
        <h1>{w(locale, "workout_custom_entry")}</h1>
      </div>
      <input
        id="workout-routine-name"
        aria-label={w(locale, "workout_custom_name")}
        placeholder={w(locale, "workout_custom_name")}
        maxlength={120}
        value={current.plan.name}
        onInput={(name) => replaceDraft(current, name, current.plan.nodes)}
      />
      {current.plan.nodes.map((node, index) => (
        <Block node={node} index={index} value={current} locale={locale} />
      ))}
      <AddBlock
        id="workout-add"
        value={current}
        index={current.plan.nodes.length}
        depth={0}
        locale={locale}
      />
      <p className="practice-muted" role="status">
        {timeline === undefined
          ? w(
              locale,
              current.plan.nodes.length === 0
                ? "workout_custom_empty"
                : "workout_custom_too_long"
            )
          : description(locale, timeline)}
      </p>
      <p className="practice-alert" role="alert" when={notice.value !== ""}>
        {w(locale, notice.value)}
      </p>
      <div className="practice-actions">
        <button
          id="workout-save"
          className="mui-filled"
          onClick={() => store(current)}
          disabled={timeline === undefined}
        >
          {t(locale, "save_button")}
        </button>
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
