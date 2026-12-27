import { CharacterCards } from "./character-cards";
import { native, randomId, signal, viewport } from "ziran";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { LinearProgress } from "ziran/mui/linear-progress";
import { FigureScene, type FigureBox } from "./scene";
import { viewFrame, type NativeViewFrame } from "./framing";
import { durationText } from "ziran/time/duration";
import { now } from "ziran/time/time";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { sessionMusic } from "../music";
import { pauseNarration, resumeNarration, say, stopNarration } from "../narration";
import { numberSetting, practiceSettingsScope, setNumberSetting } from "../settings";
import { activeAccount, finishSession, goHome, saveSession } from "../state";
import { playBell } from "./cues";
import { PlaybackControls, bindingFrames } from "./controls";
import { LessonTile, Segments } from "./lessons";
import { workoutExerciseArt } from "../content/lessons";
import { figureModel, type FigureFrame } from "./figure";
import {
  backFromWorkoutDraft,
  openWorkoutLibrary,
  resetWorkoutEditor,
  WorkoutEditor
} from "./workout_editor";
import { workoutFormat, workoutText as w } from "./workout_locale";
import {
  changeWorkoutCheckpoint,
  readWorkoutCheckpoint,
  shortDefinition,
  workoutCheckpointText,
  type WorkoutCheckpoint
} from "./workout_recovery";
import {
  credit,
  encodePlan,
  exerciseNames,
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
  boxes: FigureBox[];
  boxOpacity: number;
}

const figureAt = native("practice.workoutFrame") as (
  moment: FigureMoment,
  player: unknown,
  clock: number,
  paused: boolean
) => NativeViewFrame & { boxes: FigureBox[]; boxOpacity: number };

const createFigurePlayer = native("practice.workoutPlayer") as () => unknown;
const figurePlayerFinished = native("practice.workoutPlayerFinished") as (
  player: unknown
) => boolean;
const figurePlayerTransitioning = native("practice.workoutPlayerTransitioning") as (
  player: unknown
) => boolean;
const figureFinishDuration = native("practice.workoutFinishDuration") as (
  exercise: number
) => number;

// The frame the figure model follows; the latest the runner computed.
let shown: WorkoutFrame | undefined;
let shownRun: Run | undefined;
let shownPaint = -1;
let shownWidth = 0;
let shownHeight = 0;
let shownDark = false;

interface Run extends WorkoutCheckpoint {
  figurePlayer: unknown;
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
const repaint = signal(0);
const library = signal(false);
const homeRoutine = signal(0);
const model = signal(0);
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

export function workoutStart(routine: number = 0): void {
  if (run !== undefined) {
    sessionMusic("workout", false, false);
  }
  run = undefined;
  homeRoutine.value = routine;
  library.value =
    routine === 2 &&
    readWorkoutCheckpoint(workoutCheckpointText(identity())) === undefined;
  model.value = numberSetting("workout_character", 0, 0, 1);
  exit.value = false;
  paused.value = false;
  if (library.value) {
    openWorkoutLibrary();
  } else {
    resetWorkoutEditor();
  }
}

function sayPosition(value: Run, position: WorkoutPosition): void {
  const step = value.timeline.steps[position.index];
  if (step === undefined) {
    return;
  }
  const remaining = Math.ceil((position.duration - position.elapsed) / 1000);
  let key = "";
  if (position.phase === "work") {
    key =
      value.mode === 2 && step.exercise === 0
        ? "workout_say_jumping_jacks"
        : "workout_say_go";
    if (value.mode === 0 && step.exercise === 11 && position.elapsed >= 15000) {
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

function clearCheckpoint(current: Run): void {
  if (current.identity === identity() && practiceSettingsScope() !== undefined) {
    changeWorkoutCheckpoint(current.identity, current.checkpointText, undefined);
  }
}

function startRun(
  timeline: WorkoutTimeline,
  data: WorkoutCheckpoint,
  scope: string,
  text: string
): void {
  const current: Run = {
    figurePlayer: createFigurePlayer(),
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
  checkpoint(current, true);
  repaint.value++;
}

// The interrupted workout whose question was closed without an answer. It is
// asked again when the app is opened again, or when Start is pressed.
let closedQuestion = "";

function begin(
  timeline: WorkoutTimeline,
  mode: number,
  title: string,
  definition = ""
): void {
  const scope = identity();
  const text =
    practiceSettingsScope() === undefined ? "" : workoutCheckpointText(scope);
  if (readWorkoutCheckpoint(text) !== undefined) {
    closedQuestion = "";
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
      character: model.value,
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

function resumeWorkout(scope: string, text: string, locale: number): void {
  if (scope !== identity() || workoutCheckpointText(scope) !== text) {
    return;
  }
  const recovery = readWorkoutCheckpoint(text);
  if (recovery !== undefined) {
    if (recovery.data.mode === 0) recovery.data.title = t(locale, "exercise_workout");
    startRun(recovery.timeline, recovery.data, scope, text);
  }
}

function summary(value: Run) {
  const seconds = Math.floor(value.coverage.played / 1000);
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
  current.finishing = savable;
  checkpoint(current, true);
  run = undefined;
  const written = finishSession(
    6,
    current.openedAt,
    [details.duration_seconds],
    details,
    savable,
    current.id
  );
  if (written !== "" || !savable) {
    clearCheckpoint(current);
  }
}

export function workoutCanPicture(allowPaused = false): boolean {
  const current = run;
  return (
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

export function workoutFrame(time: number): boolean {
  const current = run;
  if (current === undefined) {
    return false;
  }
  if (current.identity !== identity()) {
    sessionMusic("workout", false, false);
    run = undefined;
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
    const beforeSecond = Math.ceil(
      (current.departureDuration - current.departureMs) / 1000
    );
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
    return (
      Math.ceil((current.departureDuration - current.departureMs) / 1000) !==
      beforeSecond
    );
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
  const couldSave = current.coverage.played >= 60000;
  const beforeInstruction = workoutInstruction(current, before);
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
    current.departureMs = 0;
    current.departureDuration = figureFinishDuration(
      current.timeline.steps[position.index - 1].exercise
    );
  } else {
    if (!current.figureSeekPending || position.phase !== "work") {
      sayPosition(current, position);
    }
    checkpoint(
      current,
      position.phase !== before.phase || position.index !== before.index
    );
  }
  repaint.value++;
  // The progress region and figure keep their exact values between UI changes.
  return (
    position.phase === "done" ||
    (!inPicture.value &&
      (position.phase !== before.phase ||
        position.index !== before.index ||
        workoutInstruction(current, position) !== beforeInstruction ||
        current.coverage.played >= 60000 !== couldSave)) ||
    Math.ceil((position.duration - position.elapsed) / 1000) !==
      Math.ceil((before.duration - before.elapsed) / 1000)
  );
}

function seek(current: Run, position: WorkoutPosition, move: number): void {
  const index = position.index + move;
  if (
    run !== current ||
    current.identity !== identity() ||
    position.phase === "prepare" ||
    index < 0 ||
    index >= current.timeline.steps.length
  ) {
    return;
  }
  const step = current.timeline.steps[index];
  current.figureSeekPending = true;
  current.departureMs = undefined;
  current.elapsed = step.start;
  previousTime = -1;
  spoken = "";
  stopNarration();
  checkpoint(current, true);
  repaint.value++;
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
    current.finishing = keep && details.duration_seconds >= 60;
    if (current.finishing) {
      checkpoint(current, true);
    }
    if (
      !keep ||
      details.duration_seconds < 60 ||
      saveSession(
        6,
        current.openedAt,
        [details.duration_seconds],
        details,
        current.id
      ) !== ""
    ) {
      clearCheckpoint(current);
    }
  }
  workoutStart();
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
  return library.value ? w(locale, "workout_custom_entry") : routineTitle(locale);
}

function Setup(props: { locale: number }) {
  const locale = props.locale;
  const scope = identity();
  const text =
    practiceSettingsScope() === undefined ? "" : workoutCheckpointText(scope);
  const recovery = readWorkoutCheckpoint(text);
  const short = homeRoutine.value === 1;
  const timeline = presetTimeline(short);
  return (
    <section className="practice-runner practice-setup">
      <div className="lesson-list">
        <Segments
          id="workout-routine"
          label={t(locale, "practice_home_title_workout")}
          options={[
            t(locale, "exercise_workout"),
            w(locale, "exercise_workout_short")
          ]}
          selected={short ? 1 : 0}
          onSelect={(index) => {
            homeRoutine.value = index;
          }}
        />
        <p className="practice-muted practice-setup-summary">
          {t(
            locale,
            short
              ? "practice_home_subtitle_workout_short"
              : "practice_home_subtitle_workout"
          )}
        </p>
        <div className="lesson-strip" id="workout-exercises">
          {timeline.steps.map((step) => (
            <LessonTile
              art={workoutExerciseArt(step.exercise)}
              title={w(locale, "workout_name_" + exerciseNames[step.exercise])}
              detail={durationText(Math.floor(step.work / 1000))}
            />
          ))}
        </div>
        <h3 className="lesson-section-title">
          {t(locale, "tai_chi_character_label")}
        </h3>
        <CharacterCards
          wardrobe="workout"
          id="workout-character"
          label={t(locale, "tai_chi_character_label")}
          options={[
            w(locale, "workout_character_woman"),
            w(locale, "workout_character_man")
          ]}
          selected={model.value}
          onSelect={(index) => {
            model.value = index;
            setNumberSetting("workout_character", index, 0, 1);
          }}
        />
        <button
          id="workout-begin"
          className="mui-filled practice-setup-start"
          onClick={() =>
            begin(timeline, short ? 1 : 0, routineTitle(locale), short ? shortDefinition : "")
          }
        >
          {t(locale, "practice_start_button")}
        </button>
        <button
          id="workout-resume-offer"
          className="mui-tonal practice-setup-start"
          when={recovery !== undefined}
          onClick={() => resumeWorkout(scope, text, locale)}
        >
          {t(
            locale,
            recovery?.data.finishing ? "save_button" : "patterns_resume_button"
          )}
        </button>
        <button
          id="workout-library"
          className="mui-text"
          onClick={() => {
            openWorkoutLibrary();
            library.value = true;
          }}
        >
          {w(locale, "workout_custom_manage")}
        </button>
      </div>
      {recovery !== undefined && recovery.data.id !== closedQuestion ? (
        <Dialog
          id="workout-recovery"
          open={() => true}
          onCancel={() => {
            closedQuestion = recovery.data.id;
            repaint.value++;
          }}
          label={() => recoveryQuestion(locale, recovery.data.finishing)}
          width={() => Math.min(360, viewport().width - 32)}
        >
          <DialogBody>
            <h2>{recoveryQuestion(locale, recovery.data.finishing)}</h2>
            <p>
              {(recovery.data.mode === 0 ? t(locale, "exercise_workout") : recovery.data.title) +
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
                if (scope === identity()) {
                  changeWorkoutCheckpoint(scope, text, undefined);
                  repaint.value++;
                }
              }}
            >
              {t(locale, "discard_button")}
            </button>
            <button
              id="workout-resume"
              className="mui-filled"
              onClick={() => resumeWorkout(scope, text, locale)}
            >
              {t(
                locale,
                recovery.data.finishing ? "save_button" : "patterns_resume_button"
              )}
            </button>
          </DialogActions>
        </Dialog>
      ) : undefined}
    </section>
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
  if (
    shown !== undefined &&
    shownRun === current &&
    shownPaint === repaint.value &&
    shownWidth === width &&
    shownHeight === height &&
    shownDark === dark
  ) {
    return shown;
  }
  shownRun = current;
  shownPaint = repaint.value;
  shownWidth = width;
  shownHeight = height;
  shownDark = dark;
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  const previous =
    position.index > 0 ? current.timeline.steps[position.index - 1] : undefined;
  const departing = current.departureMs !== undefined;
  const support = departing ? step : previous;
  const record = figureAt(
    {
      exercise: step.exercise,
      variant: step.variant,
      seconds: step.work / 1000,
      previous: support === undefined ? -1 : support.exercise,
      previousVariant: support === undefined ? 0 : support.variant,
      phase: departing
        ? 3
        : position.phase === "work"
          ? 1
          : position.phase === "rest" ? 2 : 0,
      elapsed: Math.floor(current.departureMs ?? position.elapsed),
      length: departing ? current.departureDuration : position.duration,
      total: Math.floor(current.elapsed),
      width,
      height,
      custom: current.mode === 2 ? 1 : 0,
      man: current.character,
      dark: dark ? 1 : 0
    },
    current.figurePlayer,
    figureClock,
    paused.value || exit.value
  );
  shown = {
    ...viewFrame(record, height),
    boxes: record.boxes,
    boxOpacity: record.boxOpacity
  };
  return shown;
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
      width={width}
      height={height}
      frame={frame}
      model={figureModel(current.character, "workout", frame)}
      boxes={() => frame().boxes}
      boxOpacity={() => frame().boxOpacity}
    />
  );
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
    if (homeRoutine.value === 2) {
      goHome();
    }
  } else {
    goHome();
  }
}

function workoutInstruction(current: Run, position: WorkoutPosition): string {
  const step = current.timeline.steps[position.index];
  const exercise = exerciseNames[step.exercise];
  let instruction = "workout_name_" + exercise;
  if (position.phase === "work") {
    instruction = "workout_tip_" + exercise;
    if (
      current.mode === 0 &&
      step.exercise === 11 &&
      position.elapsed >= 15000 &&
      position.elapsed < 18000
    ) {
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

export function WorkoutRunner(props: { locale: () => number; dark: () => boolean }) {
  repaint.value;
  const current = run;
  const locale = props.locale();
  if (current === undefined) {
    if (library.value) {
      return <WorkoutEditor locale={props.locale} onPlay={playCustom} />;
    }
    return <Setup locale={locale} />;
  }
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  if (step === undefined) {
    return null;
  }
  const exercise = exerciseNames[step.exercise];
  const left =
    current.departureMs !== undefined
      ? Math.ceil((current.departureDuration - current.departureMs) / 1000)
      : Math.ceil((position.duration - position.elapsed) / 1000);
  if (inPicture.value) {
    return (
      <PicturePractice
        title={current.title}
        status={durationText(left)}
        picture={<Figure run={current} dark={props.dark()} />}
      />
    );
  }
  const heading =
    position.phase === "prepare"
      ? "workout_starting_in"
      : position.phase === "rest"
        ? "workout_rest_before_next"
        : "workout_name_" + exercise;
  const instruction = workoutInstruction(current, position);
  const canSave = current.coverage.played >= 60000;
  return (
    <section className="practice-runner">
      <p className="practice-round-label">
        {workoutFormat(locale, "workout_exercise_number", [
          String(position.index + 1),
          String(current.timeline.steps.length)
        ])}
      </p>
      <h2 className="practice-pose">
        {current.departureMs !== undefined
          ? t(locale, "session_window_finished")
          : w(locale, heading)}
      </h2>
      <Figure run={current} dark={props.dark()} />
      <p className="practice-hint">
        {current.departureMs !== undefined ? "" : w(locale, instruction)}
      </p>
      <p id="workout-time" className="practice-time">
        {durationText(left)}
      </p>
      <LinearProgress
        id="workout-progress"
        label={() => current.title}
        value={() => current.elapsed / current.timeline.duration}
        onFrame={bindingFrames(() => repaint.value)}
      />
      <PlaybackControls
        locale={locale}
        previousId="workout-previous"
        pauseId="workout-pause"
        nextId="workout-skip"
        paused={paused.value}
        previous={() => seek(current, position, -1)}
        toggle={() => setPause(!paused.value)}
        next={() => seek(current, position, 1)}
        disablePrevious={position.phase === "prepare" || position.index === 0}
        disableNext={
          position.phase === "prepare" ||
          position.index + 1 === current.timeline.steps.length
        }
      />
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
