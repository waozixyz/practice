import type { Details } from "../sessions";
import { prepareWorkoutResults } from "../results";
import { figureCharacter } from "../appearance";
import { native, randomId, signal, viewport } from "ziran";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { LinearProgress } from "ziran/mui/linear-progress";
import { FigureScene, type FigureBox } from "./scene";
import { frameCamera, type NativeViewFrame } from "./framing";
import { durationText } from "ziran/time/duration";
import { now } from "ziran/time/time";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { sessionMusic } from "../music";
import { pauseNarration, resumeNarration, say, stopNarration } from "../narration";
import { practiceSettingsScope } from "../settings";
import { activeAccount, finishSession, goHome, saveSession, snapshot, storingSession } from "../state";
import { playBell } from "./cues";
import { bindingFrames, PlaybackControls } from "./controls";
import { figureModel, releaseFigureFrame, type FigureFrame } from "./figure";
import {
  backFromWorkoutDraft,
  openWorkoutLibrary,
  resetWorkoutEditor,
  WorkoutEditor
} from "./workout_editor";
import { workoutFormat, workoutText as w } from "./workout_locale";
import {
  changeWorkoutCheckpoint,
  longDefinition,
  readWorkoutCheckpoint,
  shortDefinition,
  workoutCheckpointText,
  workoutCommitted,
  type WorkoutCheckpoint
} from "./workout_recovery";
import {
  credit,
  encodePlan,
  exerciseNames,
  forgetPosition,
  positionAt,
  presetTimeline,
  startCoverage,
  type WorkoutPlan,
  type WorkoutPosition,
  type WorkoutTimeline
} from "./workout_rules";

interface FigureMoment {
  exercise: number;
  variant: number;
  seconds: number;
  previous: number;
  previousVariant: number;
  phase: number;
  elapsed: number;
  length: number;
  total: number;
  width: number;
  height: number;
  custom: number;
  man: number;
  dark: number;
}

interface WorkoutFrame extends FigureFrame {
  revision: number;
  paint: number;
  width: number;
  height: number;
  dark: boolean;
  boxes: FigureBox[];
  boxOpacity: number;
}

type FigureReader = (
  moment: FigureMoment,
  player: unknown,
  clock: number,
  paused: boolean
) => NativeViewFrame & { boxes: FigureBox[]; boxOpacity: number };

const createFigureStream = native("practice.workoutStream") as () => FigureReader;
const createFigurePlayer = native("practice.workoutPlayer") as () => unknown;
const releaseFigurePlayer = native("practice.releaseWorkoutPlayer") as (player: unknown) => void;
const figurePlayerFinished = native("practice.workoutPlayerFinished") as (
  player: unknown
) => boolean;
const figurePlayerTransitioning = native("practice.workoutPlayerTransitioning") as (
  player: unknown
) => boolean;
const figureFinishDuration = native("practice.workoutFinishDuration") as (
  exercise: number
) => number;

// The native reader copies these during each call, so one record serves all.
const moment: FigureMoment = {
  exercise: 0,
  variant: 0,
  seconds: 0,
  previous: -1,
  previousVariant: 0,
  phase: 0,
  elapsed: 0,
  length: 0,
  total: 0,
  width: 0,
  height: 0,
  custom: 0,
  man: 0,
  dark: 0
};

interface Run extends WorkoutCheckpoint {
  frame?: WorkoutFrame;
  figurePlayer: unknown;
  figureAt?: FigureReader;
  prepared?: Details;
  figureSeekPending: boolean;
  departureMs?: number;
  departureDuration: number;
  timeline: WorkoutTimeline;
  identity: string;
  checkpointText: string;
  savedAt: number;
}

let run: Run | undefined;
let previousTime = -1;
let figureClock = 0;
let spoken = "";
// The moment that the spoken line was last worked out for.
let spokenRun: Run | undefined;
let spokenIndex = -1;
let spokenPhase = "";
let spokenRemaining = -1;
let spokenHalf = false;
const repaint = signal(0);
const library = signal(false);
const homeRoutine = signal(0);
let preparing = false;
let waitingForHistory = "";
const paused = signal(false);
const exit = signal(false);
let identityScope: string | undefined;
let identityOwner = "";
let identityNode = "";
let identityText = "";

function identity(): string {
  const account = activeAccount.value;
  const scope = practiceSettingsScope() ?? "";
  const owner = account?.owner ?? "";
  const node = account?.node ?? "";
  if (scope !== identityScope || owner !== identityOwner || node !== identityNode) {
    identityScope = scope;
    identityOwner = owner;
    identityNode = node;
    identityText = JSON.stringify([scope, owner, node]);
  }
  return identityText;
}

function releaseWorkout(): void {
  releaseFigureFrame("workout");
  if (run !== undefined) {
    // A retiring canvas can hold its last pose. Drop the native reader and
    // its equipment cache immediately, even while the canvas is retiring.
    run.figureAt = undefined;
    forgetPosition(run.timeline);
    releaseFigurePlayer(run.figurePlayer);
  }
  run = undefined;
  spokenRun = undefined;
}

// An offscreen preparation never goes through Finish or Discard.
export function endWorkoutPreview(): void {
  if (preparing) {
    releaseWorkout();
    preparing = false;
  }
}

function resetWorkout(): void {
  if (run !== undefined && !preparing) {
    sessionMusic("workout", false, false);
  }
  releaseWorkout();
  preparing = false;
  library.value = false;
  exit.value = false;
  paused.value = false;
  resetWorkoutEditor();
}

export function workoutStart(routine = 0, locale = 0, ahead = false): void {
  resetWorkout();
  preparing = ahead;
  waitingForHistory = "";
  homeRoutine.value = routine;
  if (routine === 2) {
    if (practiceSettingsScope() === undefined ||
        !offerRecovery(workoutCheckpointText(identity()))) {
      openWorkoutLibrary();
      library.value = true;
    }
    return;
  }
  const short = routine === 1;
  begin(presetTimeline(short), routine, routineTitle(locale), short ? shortDefinition : longDefinition);
}

function sayPosition(value: Run, position: WorkoutPosition): void {
  const step = value.timeline.steps[position.index];
  if (step === undefined) {
    return;
  }
  const remaining = Math.ceil((position.duration - position.elapsed) / 1000);
  // A line can only change with the phase, the second or the half of the work.
  const half = position.elapsed >= step.work / 2;
  if (
    spokenRun === value &&
    spokenIndex === position.index &&
    spokenPhase === position.phase &&
    spokenRemaining === remaining &&
    spokenHalf === half &&
    spoken !== ""
  ) {
    return;
  }
  spokenRun = value;
  spokenIndex = position.index;
  spokenPhase = position.phase;
  spokenRemaining = remaining;
  spokenHalf = half;
  let key = "";
  if (position.phase === "work") {
    key =
      value.mode === 2 && step.exercise === 0
        ? "workout_say_jumping_jacks"
        : "workout_say_go";
    if (value.mode === 0 && step.exercise === 11 && half) {
      key = "workout_say_switch";
    }
  } else if (remaining <= 3) {
    key = "workout_say_count_" + String(remaining);
  } else if (value.mode === 0 && position.phase === "prepare") {
    key = "workout_say_start";
  } else if (step.exercise !== 0) {
    key = "workout_say_next_" + exerciseNames[step.exercise];
  }
  const line = String(position.index) + ":" + position.phase + ":" + key;
  if (line === spoken) {
    return;
  }
  spoken = line;
  if (key !== "") {
    say("workout", key);
  }
}

function checkpoint(current: Run, force: boolean): void {
  const time = Math.floor(now());
  if (!force && current.savedAt === time) {
    return;
  }
  if (current.identity !== identity() || practiceSettingsScope() === undefined) {
    return;
  }
  current.savedAt = time;
  current.checkpointText = changeWorkoutCheckpoint(
    current.identity,
    current.checkpointText,
    {
      id: current.id,
      mode: current.mode,
      definition: current.definition,
      title: current.title,
      character: current.character,
      openedAt: current.openedAt,
      elapsed: Math.floor(current.elapsed),
      spoken,
      coverage: current.coverage,
      finishing: current.finishing
    }
  );
}

function clearCheckpoint(scope: string, text: string): void {
  if (scope === identity() && practiceSettingsScope() !== undefined) {
    changeWorkoutCheckpoint(scope, text, undefined);
  }
}

function recoverable(text: string) {
  const saved = readWorkoutCheckpoint(text);
  return saved !== undefined && !workoutCommitted(snapshot.value, saved.data.id)
    ? saved : undefined;
}

// A launch can race the first history read or a previous Save and Exit.
// Recheck the actual draft once both its receipt and history are available.
function offerRecovery(text: string): boolean {
  const saved = recoverable(text);
  if (saved === undefined) return false;
  if (snapshot.value.status !== "ok" || storingSession(saved.data.id)) {
    waitingForHistory = saved.data.id;
  }
  return true;
}

function startRun(
  timeline: WorkoutTimeline,
  data: WorkoutCheckpoint,
  scope: string,
  text: string
): void {
  if (run !== undefined) releaseWorkout();
  const current: Run = {
    figurePlayer: createFigurePlayer(),
    figureAt: createFigureStream(),
    figureSeekPending: false,
    departureDuration: 0,
    timeline,
    coverage: data.coverage,
    mode: data.mode,
    title: data.title,
    identity: scope,
    id: data.id,
    definition: data.definition,
    character: data.character,
    openedAt: data.openedAt,
    elapsed: data.elapsed,
    spoken: data.spoken,
    finishing: data.finishing,
    checkpointText: text,
    savedAt: -1
  };
  run = current;
  previousTime = -1;
  figureClock = 0;
  spoken = data.spoken;
  paused.value = false;
  exit.value = false;
  library.value = false;
  resetWorkoutEditor();
  // A host can render a card ahead of Start without creating a draft.
  if (!preparing && !current.finishing) {
    checkpoint(current, true);
  }
  repaint.value++;
}

function begin(
  timeline: WorkoutTimeline,
  mode: number,
  title: string,
  definition = ""
): void {
  const scope = identity();
  const text =
    practiceSettingsScope() === undefined ? "" : workoutCheckpointText(scope);
  if (offerRecovery(text)) {
    library.value = false;
    repaint.value++;
    return;
  }
  startRun(
    timeline,
    {
      id: "practice-" + randomId(),
      definition,
      title,
      character: figureCharacter("workout"),
      mode,
      coverage: startCoverage(timeline),
      openedAt: Math.floor(now()),
      elapsed: 0,
      spoken: "",
      finishing: false
    },
    scope,
    text
  );
}

function resumeWorkout(scope: string, text: string): void {
  if (scope !== identity() || workoutCheckpointText(scope) !== text) {
    return;
  }
  const recovery = recoverable(text);
  if (recovery !== undefined && !storingSession(recovery.data.id) && snapshot.value.status === "ok") {
    // A guide picked on the home card supersedes an interrupted run.
    recovery.data.character = figureCharacter("workout");
    startRun(recovery.timeline, recovery.data, scope, text);
  }
}

function summary(value: Run): Details {
  const seconds = Math.floor(value.coverage.played / 1000);
  if (value.prepared !== undefined) {
    value.prepared.duration_seconds = seconds;
    return value.prepared;
  }
  return {
    version: 1,
    duration_seconds: seconds,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: 0,
    item:
      value.mode === 2
        ? "workout_custom"
        : value.mode === 1
          ? "workout_short"
          : "workout_full",
    title: value.title
  };
}

function finishWorkout(current: Run): void {
  sessionMusic("workout", false, false);
  const details = summary(current);
  const savable = details.duration_seconds >= 60;
  // The last playback checkpoint remains recoverable until history commits.
  const { identity: scope, checkpointText } = current;
  releaseWorkout();
  finishSession(
    6,
    current.openedAt,
    [details.duration_seconds],
    details,
    savable,
    current.id,
    savable ? () => clearCheckpoint(scope, checkpointText) : undefined
  );
  if (!savable) {
    clearCheckpoint(current.identity, current.checkpointText);
  }
}

export function workoutCanPicture(allowPaused = false): boolean {
  const current = run;
  return (
    !preparing &&
    current !== undefined &&
    current.identity === identity() &&
    !current.finishing &&
    (allowPaused || !paused.value) &&
    !exit.value
  );
}

export function workoutDismissPicture(): void {
  const current = run;
  if (current !== undefined) {
    leave(current, true);
  }
}

export function workoutFrame(time: number, locale: () => number): boolean {
  const current = run;
  if (!preparing && current === undefined && waitingForHistory) {
    if (snapshot.value.status === "failed") {
      waitingForHistory = "";
      goHome();
      return true;
    }
    if (snapshot.value.status === "ok" && !storingSession(waitingForHistory)) {
      workoutStart(homeRoutine.value, locale());
      repaint.value++;
      return true;
    }
  }
  if (preparing || current === undefined) {
    return false;
  }
  if (current.identity !== identity()) {
    sessionMusic("workout", false, false);
    releaseWorkout();
    goHome();
    return true;
  }
  if (current.finishing) {
    finishWorkout(current);
    return true;
  }
  const held = paused.value || exit.value;
  sessionMusic("workout", true, held);
  if (held) {
    previousTime = -1;
    return false;
  }
  const frameTime = Math.floor(time);
  const delta = previousTime < 0 ? 0 : frameTime - previousTime;
  previousTime = frameTime;
  // Background tabs may deliver ticks more than a second apart. Credit the
  // full elapsed interval across steps, just as the visible clock does.
  if (delta < 0) {
    return false;
  }
  // Paused frames may reuse the cached picture without calling native code.
  // Accumulate only active UI time so resuming cannot replay that clock gap.
  figureClock += delta;
  if (current.departureMs !== undefined) {
    current.departureMs = Math.min(
      current.departureDuration,
      current.departureMs + delta
    );
    if (
      current.departureMs >= current.departureDuration &&
      figurePlayerFinished(current.figurePlayer)
    ) {
      finishWorkout(current);
      return true;
    }
    repaint.value++;
    return countDown(current.departureDuration - current.departureMs);
  }
  const before = positionAt(current.timeline, current.elapsed);
  if (current.figureSeekPending && before.phase === "work" && delta > 0) {
    if (figurePlayerTransitioning(current.figurePlayer)) {
      // A short exercise still gets its full work interval after a seek.
      // The figure's independent clock keeps moving into its entry pose.
      repaint.value++;
      return false;
    }
    current.figureSeekPending = false;
    playBell();
    sayPosition(current, before);
  }
  let next = Math.min(current.timeline.duration, current.elapsed + delta);
  if (current.figureSeekPending && before.phase !== "work") {
    const step = current.timeline.steps[before.index];
    next = Math.min(next, step.start + step.ready);
  }
  credit(current.timeline, current.coverage, current.elapsed, next);
  current.elapsed = next;
  const position = positionAt(current.timeline, next);
  if (
    !current.figureSeekPending &&
    position.phase !== before.phase &&
    (position.phase === "work" || before.phase === "work")
  ) {
    playBell();
  }
  if (position.phase === "done") {
    // Keep the figure on screen while it leaves its final support surface.
    // This visual departure does not add exercise or coverage time.
    current.elapsed = current.timeline.duration - 1;
    // Coverage is final for this departure. A seek can still resume play,
    // so finishWorkout always rechecks the credited duration before saving.
    current.prepared = summary(current);
    prepareWorkoutResults(locale, current.title, current.prepared.duration_seconds);
    current.departureMs = 0;
    current.departureDuration = figureFinishDuration(
      current.timeline.steps[position.index - 1].exercise
    );
  } else {
    if (current.prepared === undefined && position.phase === "work" &&
        position.index + 1 === current.timeline.steps.length) {
      current.prepared = summary(current);
      prepareWorkoutResults(locale, current.title, undefined);
    }
    if (!current.figureSeekPending || position.phase !== "work") {
      sayPosition(current, position);
    }
    checkpoint(
      current,
      position.phase !== before.phase || position.index !== before.index
    );
  }
  repaint.value++;
  const counted = countDown(position.duration - position.elapsed);
  if (
    position.phase !== before.phase ||
    position.index !== before.index ||
    switchSides(current, position) !== switchSides(current, before)
  ) {
    words++;
  }
  // The words, countdown, progress, buttons and figure update in place.
  return counted || (position.phase === "done" && inPicture.value);
}

function seek(current: Run, move: number): void {
  const position = positionAt(current.timeline, current.elapsed);
  const skipIntro = position.phase === "prepare" && move > 0;
  const index = skipIntro ? position.index : position.index + move;
  if (
    run !== current ||
    current.identity !== identity() ||
    index < 0 ||
    index >= current.timeline.steps.length
  ) {
    return;
  }
  const step = current.timeline.steps[index];
  current.figureSeekPending = true;
  current.departureMs = undefined;
  current.elapsed = step.start + (skipIntro ? step.ready : 0);
  previousTime = -1;
  spoken = "";
  stopNarration();
  checkpoint(current, true);
  repaint.value++;
}

// Which of the buttons for the previous and the next exercise work.
function seekable(current: Run): number {
  const position = positionAt(current.timeline, current.elapsed);
  const last = position.index + 1 === current.timeline.steps.length;
  return (
    (position.index > 0 ? 1 : 0) + (position.phase === "prepare" || !last ? 2 : 0)
  );
}

function setPause(next: boolean): void {
  paused.value = next;
  previousTime = -1;
  if (next) {
    pauseNarration();
    const current = run;
    if (current !== undefined) {
      checkpoint(current, true);
    }
  } else {
    resumeNarration();
  }
}

function requestExit(): void {
  exit.value = true;
  previousTime = -1;
  pauseNarration();
  const current = run;
  if (current !== undefined) {
    checkpoint(current, true);
  }
}

function continueRun(): void {
  exit.value = false;
  previousTime = -1;
  if (!paused.value) {
    resumeNarration();
  }
}

function leave(current: Run, keep: boolean): void {
  if (run === current && current.identity === identity()) {
    const details = summary(current);
    if (keep && details.duration_seconds >= 60) {
      saveSession(
        6,
        current.openedAt,
        [details.duration_seconds],
        details,
        current.id
      );
    } else {
      clearCheckpoint(current.identity, current.checkpointText);
    }
  }
  resetWorkout();
  goHome();
}

function playCustom(plan: WorkoutPlan, timeline: WorkoutTimeline): void {
  begin(timeline, 2, plan.name, encodePlan(plan));
}

// The routine named by the home card, shown before a run starts.
function routineTitle(locale: number): string {
  return homeRoutine.value === 1
    ? w(locale, "exercise_workout_short")
    : t(locale, "exercise_workout");
}

export function workoutTitle(locale: number): string {
  if (run !== undefined) {
    return run.title;
  }
  return homeRoutine.value === 2 ? w(locale, "workout_custom_entry") : routineTitle(locale);
}

function Recovery(props: { locale: number }) {
  const locale = props.locale;
  const scope = identity();
  const text =
    practiceSettingsScope() === undefined ? "" : workoutCheckpointText(scope);
  const recovery = recoverable(text);
  if (recovery === undefined) {
    return null;
  }
  if (snapshot.value.status !== "ok" || storingSession(recovery.data.id)) {
    return null;
  }
  return (
    <Dialog
      id="workout-recovery"
      open={() => true}
      onCancel={goHome}
      label={() => recoveryQuestion(locale, recovery.data.finishing)}
      width={() => Math.min(360, viewport().width - 32)}
    >
      <DialogBody>
        <h2>{recoveryQuestion(locale, recovery.data.finishing)}</h2>
        <p>
          {recovery.data.title +
            " \u00b7 " +
            workoutFormat(locale, "workout_exercise_number", [
              String(
                positionAt(recovery.timeline, recovery.data.elapsed).index + 1
              ),
              String(recovery.timeline.steps.length)
            ])}
        </p>
      </DialogBody>
      <DialogActions>
        <button
          id="workout-recovery-discard"
          className="mui-text"
          onClick={() => {
            if (scope === identity() && changeWorkoutCheckpoint(scope, text, undefined) === "") {
              workoutStart(homeRoutine.value, locale);
              repaint.value++;
            }
          }}
        >
          {t(locale, "discard_button")}
        </button>
        <button
          id="workout-resume"
          className="mui-filled"
          onClick={() => resumeWorkout(scope, text)}
        >
          {t(
            locale,
            recovery.data.finishing ? "save_button" : "patterns_resume_button"
          )}
        </button>
      </DialogActions>
    </Dialog>
  );
}

function recoveryQuestion(locale: number, finishing: boolean): string {
  return w(
    locale,
    finishing ? "workout_save_question" : "workout_resume_question"
  );
}

function figureFrame(
  current: Run,
  width: number,
  height: number,
  dark: boolean
): WorkoutFrame {
  const shown = current.frame;
  const paint = repaint.value;
  // A retiring canvas may still read its last pose during a screen switch.
  // It must never sample the released player or a new session's stream.
  if (
    shown !== undefined &&
    (run !== current ||
      (shown.paint === paint && shown.width === width &&
        shown.height === height && shown.dark === dark))
  ) {
    return shown;
  }
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  const previous =
    position.index > 0 ? current.timeline.steps[position.index - 1] : undefined;
  const departing = current.departureMs !== undefined;
  const support = departing ? step : previous;
  moment.exercise = step.exercise;
  moment.variant = step.variant;
  moment.seconds = step.work / 1000;
  moment.previous = support === undefined ? -1 : support.exercise;
  moment.previousVariant = support === undefined ? 0 : support.variant;
  moment.phase = departing
    ? 3
    : position.phase === "work"
      ? 1
      : position.phase === "rest" ? 2 : 0;
  moment.elapsed = Math.floor(current.departureMs ?? position.elapsed);
  moment.length = departing ? current.departureDuration : position.duration;
  moment.total = Math.floor(current.elapsed);
  moment.width = width;
  moment.height = height;
  moment.custom = current.mode === 2 ? 1 : 0;
  moment.man = current.character;
  moment.dark = dark ? 1 : 0;
  if (current.figureAt === undefined) throw new Error("Workout stream already released");
  const record = current.figureAt(
    moment,
    current.figurePlayer,
    figureClock,
    paused.value || exit.value
  );
  const camera = frameCamera(record.view, height);
  // The stream mutates the pose and transform arrays in place. Lend one
  // frame to the scene and advance its revision only on an actual sample.
  if (shown !== undefined) {
    shown.revision++;
    shown.paint = paint;
    shown.width = width;
    shown.height = height;
    shown.dark = dark;
    shown.camera = camera;
    shown.boxes = record.boxes;
    shown.boxOpacity = record.boxOpacity;
    return shown;
  }
  current.frame = {
    revision: 1, paint, width, height, dark,
    pose: record.pose,
    position: record.position,
    rotation: record.rotation,
    scale: record.scale,
    camera,
    boxes: record.boxes,
    boxOpacity: record.boxOpacity
  };
  return current.frame;
}

function Figure(props: { run: Run; dark: boolean }) {
  const current = props.run;
  const view = viewport();
  // Leave room for the toolbar, cue, countdown and playback controls.
  const height = inPicture.value
    ? Math.max(1, Math.floor(pictureSize() * 0.72))
    : Math.min(4096, Math.max(150, view.height - (view.width < 520 ? 388 : 344)));
  const width = inPicture.value
    ? pictureSize()
    : Math.max(1, Math.min(4096, view.width - 32, Math.ceil(height * 1.43)));
  const frame = () => figureFrame(current, width, height, props.dark);
  return (
    <FigureScene
      id="workout-figure"
      active={() => run === current}
      width={width}
      height={height}
      frame={frame}
      model={figureModel(current.character, "workout", frame)}
      boxes={() => frame().boxes}
      boxOpacity={() => frame().boxOpacity}
    />
  );
}

export function workoutPlaying(): boolean {
  return run !== undefined;
}

export function changeWorkoutGuide(index: number): void {
  if (run !== undefined && run.character !== index) {
    run.character = index;
    repaint.value++;
  }
}

export function workoutBack(): void {
  if (exit.value) {
    continueRun();
  } else if (run !== undefined) {
    requestExit();
  } else if (library.value) {
    if (backFromWorkoutDraft()) {
      return;
    }
    resetWorkoutEditor();
    library.value = false;
    goHome();
  } else {
    goHome();
  }
}

// Only the side plank changes its hint within a single exercise phase.
function switchSides(current: Run, position: WorkoutPosition): boolean {
  if (current.mode !== 0 || position.phase !== "work") return false;
  const step = current.timeline.steps[position.index];
  return step.exercise === 11 && position.elapsed >= step.work / 2 &&
    position.elapsed < step.work * 0.6;
}

function workoutInstruction(current: Run, position: WorkoutPosition): string {
  const step = current.timeline.steps[position.index];
  const exercise = exerciseNames[step.exercise];
  let instruction = "workout_name_" + exercise;
  if (position.phase === "work") {
    instruction = "workout_tip_" + exercise;
    if (switchSides(current, position)) {
      instruction = "workout_switch_sides";
    } else if (current.mode === 2 && step.variant > 0) {
      instruction = [
        "workout_custom_standard",
        "workout_custom_left",
        "workout_custom_right",
        "workout_custom_shallow"
      ][step.variant];
    }
  } else if (current.mode === 2 && position.phase === "rest") {
    instruction = "workout_custom_transition";
  }
  return instruction;
}

// The whole seconds left, shown by the mounted countdown.
let countdown = 0;

// Picture mode renders its own status and still needs a fresh tree.
function countDown(remaining: number): boolean {
  const before = countdown;
  countdown = Math.ceil(remaining / 1000);
  return inPicture.value && countdown !== before;
}

// Counts the changes of the words below, which the mounted page shows.
let words = 0;

function workoutWords(current: Run, locale: number) {
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  const departing = current.departureMs !== undefined;
  const heading =
    position.phase === "prepare"
      ? "workout_starting_in"
      : position.phase === "rest"
        ? "workout_rest_before_next"
        : "workout_name_" + exerciseNames[step.exercise];
  return {
    round: workoutFormat(locale, "workout_exercise_number", [
      String(position.index + 1),
      String(current.timeline.steps.length)
    ]),
    heading: departing ? t(locale, "session_window_finished") : w(locale, heading),
    hint: departing ? "" : w(locale, workoutInstruction(current, position))
  };
}

function workoutProgress(current: Run) {
  const id = "workout-progress";
  const update = { bindings: true as const };
  let edge = -1;
  // The figure holds its final pose at duration - 1 during departure.
  function value() {
    return current.departureMs === undefined
      ? 100 * current.elapsed / current.timeline.duration
      : 100;
  }
  function frame() {
    // Only a changed pixel needs another layout. The window is a little wider
    // than the bar, and asking for its place would lay out the page again.
    const next = Math.round(viewport().width * value() / 100);
    if (next === edge) return false;
    edge = next;
    return update;
  }
  return { id, value, frame };
}

export function WorkoutRunner(props: { locale: () => number; dark: () => boolean }) {
  repaint.value;
  const current = run;
  const locale = props.locale();
  if (current === undefined) {
    if (library.value) {
      return <WorkoutEditor locale={props.locale} onPlay={playCustom} />;
    }
    return <Recovery locale={locale} />;
  }
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  if (step === undefined) {
    return null;
  }
  countDown(
    current.departureMs !== undefined
      ? current.departureDuration - current.departureMs
      : position.duration - position.elapsed
  );
  if (inPicture.value) {
    return (
      <PicturePractice
        title={current.title}
        status={durationText(countdown)}
        picture={<Figure run={current} dark={props.dark()} />}
      />
    );
  }
  const shownWords = () => workoutWords(current, locale);
  const canSave = current.coverage.played >= 60000;
  const progress = workoutProgress(current);
  return (
    <section className="practice-runner">
      <p className="practice-round-label" onFrame={bindingFrames(() => words)}>
        {() => shownWords().round}
      </p>
      <h2 className="practice-pose" onFrame={bindingFrames(() => words)}>
        {() => shownWords().heading}
      </h2>
      <Figure run={current} dark={props.dark()} />
      <p className="practice-hint" onFrame={bindingFrames(() => words)}>
        {() => shownWords().hint}
      </p>
      <p
        id="workout-time"
        className="practice-time"
        onFrame={bindingFrames(() => countdown)}
      >
        {() => durationText(countdown)}
      </p>
      <LinearProgress
        id={progress.id}
        label={() => current.title}
        value={progress.value}
        onFrame={progress.frame}
      />
      <div className="workout-controls" onFrame={bindingFrames(() => seekable(current))}>
        {() => (
          <PlaybackControls
            locale={locale}
            previousId="workout-previous"
            pauseId="workout-pause"
            nextId="workout-skip"
            paused={paused.value}
            previous={() => seek(current, -1)}
            toggle={() => setPause(!paused.value)}
            next={() => seek(current, 1)}
            disablePrevious={(seekable(current) & 1) === 0}
            disableNext={(seekable(current) & 2) === 0}
          />
        )}
      </div>
      {exit.value ? (
        <Dialog
          id="workout-exit-confirm"
          open={() => exit.value}
          onCancel={continueRun}
          label={() => t(locale, "exit_session_title")}
          width={() => Math.min(440, viewport().width - 32)}
        >
          <h2>{t(locale, "exit_session_title")}</h2>
          <DialogBody>
            <p>
              {t(
                locale,
                canSave
                  ? "patterns_save_elapsed_message"
                  : "patterns_under_minute_exit_message"
              )}
            </p>
          </DialogBody>
          <DialogActions>
            <button className="mui-text" onClick={continueRun}>
              {t(locale, "cancel_button")}
            </button>
            <button
              id="workout-discard"
              className="mui-text"
              onClick={() => leave(current, false)}
            >
              {t(locale, "discard_button")}
            </button>
            <button
              id="workout-keep"
              className="mui-tonal"
              when={canSave}
              onClick={() => leave(current, true)}
            >
              {t(locale, "save_button")}
            </button>
          </DialogActions>
        </Dialog>
      ) : undefined}
    </section>
  );
}

export function workoutPause() {
  if (workoutCanPicture()) setPause(true);
}

/** Keep the run as it is now. A newer build continues it with workoutTakeOver. */
export function workoutHandOver(): boolean {
  if (run === undefined) return false;
  checkpoint(run, true);
  return true;
}

/** Continue the kept run without asking, paused. */
export function workoutTakeOver(): boolean {
  resetWorkout();
  const scope = identity();
  if (practiceSettingsScope() === undefined) return false;
  resumeWorkout(scope, workoutCheckpointText(scope));
  if (run === undefined) return false;
  setPause(true);
  return true;
}

export function workoutResume() {
  if (run !== undefined && paused.value) setPause(false);
}
