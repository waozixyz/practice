import { native, randomId, signal, viewport, type Element } from "ziran";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { LinearProgress } from "ziran/mui/linear-progress";
import { Canvas, type Vector3 } from "ziran/three/fiber";
import { durationText } from "ziran/time/duration";
import { now } from "ziran/time/time";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { sessionMusic } from "../music";
import { pauseNarration, resumeNarration, say, stopNarration } from "../narration";
import { numberSetting, practiceSettingsScope, setNumberSetting } from "../settings";
import { activeAccount, finishSession, goHome, saveSession } from "../state";
import { playBell } from "./cues";
import { PlaybackIcon, StepIcon } from "./controls";
import { LessonTile, Segments } from "./lessons";
import { workoutExerciseArt } from "../content/lessons";
import { figureCamera, figureModel, type FigureFrame } from "./figure";
import { resetWorkoutEditor, WorkoutEditor } from "./workout_editor";
import { workoutFormat, workoutText as w } from "./workout_locale";
import {
  changeWorkoutCheckpoint,
  readWorkoutCheckpoint,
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

// A box of the wall or bench: corners in metres and a CSS colour.
interface FigureBox {
  low: Vector3;
  high: Vector3;
  color: string;
}

interface WorkoutFrame extends FigureFrame {
  boxes: FigureBox[];
  boxOpacity: number;
}

const figureAt = native("practice.workoutFrame") as (
  moment: FigureMoment
) => WorkoutFrame;

// The frame the figure model follows; the latest the runner computed.
let shown: WorkoutFrame | undefined;

interface Run extends WorkoutCheckpoint {
  timeline: WorkoutTimeline;
  identity: string;
  checkpointText: string;
  savedAt: number;
}

let run: Run | undefined;
let previousTime = -1;
let spoken = "";
const repaint = signal(0);
const library = signal(false);
const homeRoutine = signal(0);
const model = signal(0);
const paused = signal(false);
const exit = signal(false);

function identity(): string {
  const account = activeAccount.value;
  return JSON.stringify([
    practiceSettingsScope() ?? "",
    account?.owner ?? "",
    account?.node ?? ""
  ]);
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
  resetWorkoutEditor();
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
  if (current.identity !== identity() || practiceSettingsScope() === undefined) {
    return;
  }
  const time = Math.floor(now());
  if (!force && current.savedAt === time) {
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
  spoken = data.spoken;
  paused.value = false;
  exit.value = false;
  library.value = false;
  resetWorkoutEditor();
  checkpoint(current, true);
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
  if (readWorkoutCheckpoint(text) !== undefined) {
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

function resumeWorkout(scope: string, text: string): void {
  if (scope !== identity() || workoutCheckpointText(scope) !== text) {
    return;
  }
  const recovery = readWorkoutCheckpoint(text);
  if (recovery !== undefined) {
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

export function workoutCanPicture(): boolean {
  const current = run;
  return (
    current !== undefined &&
    current.identity === identity() &&
    !current.finishing &&
    !paused.value &&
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
  if (delta < 0 || delta > 1000) {
    return false;
  }
  const before = positionAt(current.timeline, current.elapsed);
  const next = Math.min(current.timeline.duration, current.elapsed + delta);
  credit(current.timeline, current.coverage, current.elapsed, next);
  current.elapsed = next;
  const position = positionAt(current.timeline, next);
  if (
    position.phase !== before.phase &&
    (position.phase === "work" || before.phase === "work")
  ) {
    playBell();
  }
  if (position.phase === "done") {
    finishWorkout(current);
  } else {
    sayPosition(current, position);
    checkpoint(
      current,
      position.phase !== before.phase || position.index !== before.index
    );
  }
  repaint.value++;
  return true;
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
      {recovery === undefined ? (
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
          <Segments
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
            onClick={() => begin(timeline, short ? 1 : 0, routineTitle(locale))}
          >
            {t(locale, "practice_start_button")}
          </button>
          <button
            id="workout-library"
            className="mui-text"
            onClick={() => {
              library.value = true;
            }}
          >
            {w(locale, "workout_custom_manage")}
          </button>
        </div>
      ) : (
        <div className="lesson-list">
          <h2 className="practice-pose">{recovery.data.title}</h2>
          <button
            id="workout-resume"
            className="mui-filled practice-setup-start"
            onClick={() => resumeWorkout(scope, text)}
          >
            {t(
              locale,
              recovery.data.finishing ? "save_button" : "patterns_resume_button"
            )}
          </button>
          <button
            id="workout-discard"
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
        </div>
      )}
    </section>
  );
}

function Figure(props: { run: Run; position: WorkoutPosition; dark: boolean }) {
  const current = props.run;
  const position = props.position;
  const step = current.timeline.steps[position.index];
  const previous =
    position.index > 0 ? current.timeline.steps[position.index - 1] : undefined;
  const width = inPicture.value
    ? pictureSize()
    : Math.max(1, Math.min(440, viewport().width - 32));
  const height = Math.max(1, Math.min(308, Math.floor(width * 0.72)));
  const frame = figureAt({
    exercise: step.exercise,
    variant: step.variant,
    seconds: step.work / 1000,
    previous: previous === undefined ? -1 : previous.exercise,
    previousVariant: previous === undefined ? 0 : previous.variant,
    phase: position.phase === "work" ? 1 : position.phase === "rest" ? 2 : 0,
    elapsed: Math.floor(position.elapsed),
    length: position.duration,
    total: Math.floor(current.elapsed),
    width,
    height,
    custom: current.mode === 2 ? 1 : 0,
    man: current.character,
    dark: props.dark ? 1 : 0
  });
  shown = frame;
  return (
    <Canvas
      id="workout-figure"
      orthographic={true}
      flat={true}
      camera={() => figureCamera(frame)}
      style={() => "width: " + width + "px; height: " + height + "px"}
    >
      <ambientLight intensity={1.4} />
      <directionalLight position={[2, 4, 6]} intensity={1.2} />
      {equipment(frame)}
      {figureModel(current.character, "workout", () => shown)}
    </Canvas>
  );
}

// The wall or bench of the exercise, fading in or out with its opacity.
function equipment(frame: WorkoutFrame): Element[] {
  const meshes: Element[] = [];
  for (let index = 0; index < frame.boxes.length; index++) {
    const box = frame.boxes[index];
    meshes.push(
      <mesh
        position={[
          (box.low[0] + box.high[0]) / 2,
          (box.low[1] + box.high[1]) / 2,
          (box.low[2] + box.high[2]) / 2
        ]}
      >
        <boxGeometry
          args={[
            box.high[0] - box.low[0],
            box.high[1] - box.low[1],
            box.high[2] - box.low[2]
          ]}
        />
        <meshLambertMaterial
          color={box.color}
          transparent={frame.boxOpacity < 1}
          opacity={frame.boxOpacity}
        />
      </mesh>
    );
  }
  return meshes;
}

export function workoutBack(): void {
  if (run !== undefined) {
    requestExit();
  } else if (library.value) {
    resetWorkoutEditor();
    library.value = false;
  } else {
    goHome();
  }
}

export function WorkoutRunner(props: { locale: () => number; dark: () => boolean }) {
  repaint.value;
  const current = run;
  const locale = props.locale();
  if (current === undefined) {
    if (library.value) {
      return (
        <WorkoutEditor locale={props.locale} onPlay={playCustom} onBack={workoutBack} />
      );
    }
    return <Setup locale={locale} />;
  }
  const position = positionAt(current.timeline, current.elapsed);
  const step = current.timeline.steps[position.index];
  if (step === undefined) {
    return null;
  }
  const exercise = exerciseNames[step.exercise];
  const left = Math.ceil((position.duration - position.elapsed) / 1000);
  if (inPicture.value) {
    return (
      <PicturePractice
        title={current.title}
        status={durationText(left)}
        picture={<Figure run={current} position={position} dark={props.dark()} />}
      />
    );
  }
  const heading =
    position.phase === "prepare"
      ? "workout_starting_in"
      : position.phase === "rest"
        ? "workout_rest_before_next"
        : "workout_name_" + exercise;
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
  const canSave = current.coverage.played >= 60000;
  return (
    <section className="practice-runner">
      <p className="practice-round-label">
        {workoutFormat(locale, "workout_exercise_number", [
          String(position.index + 1),
          String(current.timeline.steps.length)
        ])}
      </p>
      <h2 className="practice-pose">{w(locale, heading)}</h2>
      <Figure run={current} position={position} dark={props.dark()} />
      <p className="practice-hint">{w(locale, instruction)}</p>
      <p id="workout-time" className="practice-time">
        {durationText(left)}
      </p>
      <LinearProgress
        id="workout-progress"
        label={() => current.title}
        value={() => current.elapsed / current.timeline.duration}
      />
      <div className="practice-actions practice-transport">
        <button
          id="workout-previous"
          className="mui-text"
          aria-label={t(locale, "back_button")}
          disabled={position.phase === "prepare" || position.index === 0}
          onClick={() => seek(current, position, -1)}
        >
          <StepIcon forward={false} />
        </button>
        <button
          id="workout-pause"
          className="practice-playback"
          aria-label={t(
            locale,
            paused.value ? "patterns_resume_button" : "pause_button"
          )}
          onClick={() => setPause(!paused.value)}
        >
          <PlaybackIcon paused={paused.value} />
        </button>
        <button
          id="workout-skip"
          className="mui-text"
          aria-label={t(locale, "skip_button")}
          disabled={
            position.phase === "prepare" ||
            position.index + 1 === current.timeline.steps.length
          }
          onClick={() => seek(current, position, 1)}
        >
          <StepIcon forward={true} />
        </button>
      </div>
      {exit.value ? (
        <Dialog
          id="workout-exit-confirm"
          open={() => exit.value}
          onCancel={continueRun}
          label={() => t(locale, "exit_session_title")}
          width={() => Math.min(440, viewport().width - 32)}
        >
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
