import { matches } from "../picture-progress";
import { PaletteIcon, FigureAppearance, resetFigureAppearance, figureBackground } from "../appearance";
import { breathTheme } from "./breath-background";
import {
  bindingFrames,
  RunnerBar,
  PlaybackControls,
  PlaybackPreference,
  SettingsBack
} from "./controls";
import { native, signal, viewport } from "ziran";
import { LinearProgress } from "ziran/mui/linear-progress";
import { FigureScene, yogaMat } from "./scene";
import { viewFrame, type NativeViewFrame } from "./framing";
import { figureFileReady, figureModel, figureRead, type FigureFrame } from "./figure";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import type { Element } from "ziran";
import { now } from "ziran/time/time";
import { filled } from "ziran/text/format";
import { numberSetting, setNumberSetting } from "../settings";
import { finishSession, goHome } from "../state";
import { durationLine } from "../results";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { say, pauseNarration, resumeNarration, stopNarration } from "../narration";
import { sessionMusic } from "../music";
import { stepper } from "./controls";
import { PackSettings } from "../downloads";
import {
  breathIn,
  defaultEndSeconds,
  defaultRepetitions,
  defaultStartSeconds,
  phaseClosing,
  phaseDone,
  phaseIntro,
  phaseRounds,
  advanceLiveStep,
  salutationBack,
  salutationBackLeg,
  salutationBreathAt,
  salutationBreathSeconds,
  salutationCueKey,
  salutationDurationSeconds,
  salutationForward,
  salutationGuideAdvance,
  salutationGuideBreathAt,
  salutationGuideBreathIndex,
  salutationOtherSide,
  salutationGuideFor,
  salutationGuideNext,
  salutationInit,
  salutationSideKey,
  plankStep,
  salutationBreathDirection,
  salutationStepKey,
  salutationStepSeconds,
  secondsMax,
  secondsMin,
  stepCount,
  type SalutationBreath,
  type SalutationGuide,
  type SalutationState
} from "./salutation_rules";
import "../practice.css";

// The sun salutation runner: the original guided sequence with its
// settling-in intro, the rounds that ramp from the first tempo to the
// last, the rest after the final Mountain pose, and the Back, Pause and
// Skip controls of the original movement view. Exiting keeps nothing,
// like the original exit prompt.

const activity = 2;
type PoseReader = (
  phase: number,
  step: number,
  otherSide: number,
  ticks: number,
  breathTicks: number,
  stepTicks: number,
  character: number,
  width: number,
  height: number
) => NativeViewFrame;
const poseAt = native("practice.salutationFrame") as PoseReader;
const createPoseStream = native("practice.salutationStream") as () => PoseReader;
let movingPose: PoseReader | undefined;
let shown: FigureFrame | undefined;
let pendingCharacter = -1;
let shownPaint = -1;
let shownWidth = 0;
let shownHeight = 0;
// Mountain is independent of cadence and round count. Retain only the last
// opening frame, separate from `shown` so a restart still waits for mount.
let opening: { character: number; width: number; height: number; frame: FigureFrame } | undefined;

// Only an unmounted canvas can be handed to a new runner. The camera and
// model read the settled pose until the first full-size mount takes ownership.
const poseSlot = "practice-salutation-slot";
let preparedStage: { place: number; width: number; height: number; model: Element; scene: Element; mount: () => void } | undefined;

function stageSize() {
  const artWidth = Math.max(1, Math.min(620, viewport().width - 32));
  const artHeight = Math.max(
    130,
    Math.min(560, viewport().height - 362, artWidth * 1.45)
  );
  return { artWidth, artHeight };
}

// The settled card can prepare Mountain without touching the live guide,
// mount state or audio. The native intro ignores round and tempo settings.
export function prepareSalutationOpening(character: number, android = false): void {
  const { artWidth: width, artHeight: height } = stageSize();
  const place = android ? figureBackground("salutation") : 0;
  const canvasWidth = place ? viewport().width : width;
  const canvasHeight = place ? viewport().height : height;
  if (opening !== undefined && opening.character === character &&
      opening.width === width && opening.height === height && (!android ||
      (preparedStage?.place === place && preparedStage.width === canvasWidth && preparedStage.height === canvasHeight))) return;
  preparedStage = undefined;
  const ticks = defaultStartSeconds * 60;
  const record = poseAt(phaseIntro, 0, 0, 0, ticks, ticks, character, width, height);
  const frame = viewFrame(record, height);
  opening = { character, width, height, frame };
  // The selected file is ready. Build its model now, with an inert pose
  // reader until figure() binds it to the mounted runner's clock.
  const model = figureModel(character, "salutation", () => frame);
  yogaMat();
  if (android) {
    let mounted = false;
    const scene = FigureScene({
      id: "practice-salutation-stage", yoga: true, nativeResolution: true,
      width: canvasWidth, height: canvasHeight, place, poseSlot: place ? poseSlot : undefined,
      model, frame: () => mounted ? figureFrame(width, height) : frame
    });
    preparedStage = { place, width: canvasWidth, height: canvasHeight, model, scene, mount: () => { mounted = true; } };
  }
}

function figureFrame(width: number, height: number): FigureFrame {
  // The introduction holds Mountain while only the breath bar advances.
  // Changing character clears shown, and a resize still reframes the pose.
  // sequence() in figure/salutation.c finishes the prayer transition at
  // tick 96. Keep the final pose while the two closing breaths continue and
  // for the frame that ends the session, which has no pose of its own.
  const resting = guide.phase === phaseDone ||
    (guide.phase === phaseClosing && guide.ticks >= 96);
  const revision = guide.phase === phaseIntro ? -1 : resting ? -2 : paint.value;
  if (
    shown !== undefined &&
    shownPaint === revision &&
    shownWidth === width &&
    shownHeight === height
  ) {
    return shown;
  }
  shownPaint = revision;
  shownWidth = width;
  shownHeight = height;
  if (guide.phase === phaseIntro && opening !== undefined &&
      opening.character === state.character && opening.width === width && opening.height === height) {
    shown = opening.frame;
    return shown;
  }
  // Never overwrite the cached Mountain or a settings preview with live joints.
  let read = poseAt;
  if (guide.phase !== phaseIntro) {
    if (movingPose === undefined) movingPose = createPoseStream();
    read = movingPose;
  }
  const record = read(
    resting ? phaseClosing : guide.phase,
    state.step,
    salutationOtherSide(state) ? 1 : 0,
    guide.phase === phaseRounds ? state.stepTicks : resting ? 96 : guide.ticks,
    salutationBreathSeconds(state) * 60,
    salutationStepSeconds(state) * 60,
    state.character,
    width,
    height
  );
  shown = viewFrame(record, height);
  if (guide.phase === phaseIntro) {
    opening = { character: state.character, width, height, frame: shown };
  }
  return shown;
}

function figure(width: number, height: number, nativeResolution = false, place = 0, expanded = false): Element {
  const canvasWidth = expanded ? viewport().width : width;
  const canvasHeight = expanded ? viewport().height : height;
  // Start can beat the home card's prefetch. Keep the controls mounted while
  // the same worker finishes, without joining it from the scene constructor.
  if (!figureRead(state.character)) {
    return (
      <div
        id="practice-salutation-preparing"
        style={{ width: canvasWidth, height: canvasHeight }}
        onFrame={(time) =>
          figureRead(state.character) ? true : { nextFrame: time + 16 }
        }
      />
    );
  }
  const frame = () => figureFrame(width, height);
  const model = figureModel(state.character, "salutation", frame);
  const prepared = preparedStage;
  preparedStage = undefined;
  if (prepared !== undefined && prepared.place === place &&
      prepared.width === canvasWidth && prepared.height === canvasHeight && nativeResolution && guide.phase === phaseIntro &&
      prepared.model === model && opening !== undefined && opening.character === state.character &&
      opening.width === width && opening.height === height) {
    prepared.mount();
    frame();
    return prepared.scene;
  }
  return (
    <FigureScene
      id="practice-salutation-stage"
      yoga
      nativeResolution={nativeResolution}
      width={canvasWidth}
      height={canvasHeight}
      place={place}
      poseSlot={expanded ? poseSlot : undefined}
      frame={frame}
      model={model}
    />
  );
}

let state: SalutationState;
let guide: SalutationGuide;
let startedAt = 0;
let lastTime = -1;
let paused = false;
let finished = false;
let spokenPhase = -1;
let spokenRound = -1;
let spokenStep = -1;
let spokenBreath = -1;
const voiceKeys = [
  "mountain_start",
  "salute",
  "fold",
  "lunge_right",
  "plank",
  "knees_chest_chin",
  "cobra",
  "downward_dog",
  "step_forward_right",
  "fold",
  "rise",
  "mountain_end"
];

function narrate(): void {
  if (startedAt === 0) return;
  // Only the intro and plank have multiple voice cues within one pose.
  // Keep ordinary ticks free of string formatting and progress calculations.
  const rounds = guide.phase === phaseRounds;
  const breath = guide.phase === phaseIntro ? salutationGuideBreathIndex(guide, state)
    : rounds && state.step === plankStep && state.stepTicks >= salutationBreathSeconds(state) * 60 ? 1 : 0;
  if (spokenPhase === guide.phase && spokenBreath === breath &&
      (!rounds || (spokenStep === state.step && spokenRound === state.repetition))) return;
  spokenPhase = guide.phase;
  spokenBreath = breath;
  spokenStep = state.step;
  spokenRound = state.repetition;
  let key = "sun_salutation_voice_closing";
  if (guide.phase === phaseIntro) {
    key = "sun_salutation_voice_intro_" + String(breath + 1);
  } else if (rounds) {
    let suffix = voiceKeys[state.step];
    if (state.step === plankStep && breath === 1) {
      suffix = "plank_hold";
    } else if (salutationOtherSide(state) && state.step === 3) {
      suffix = "lunge_left";
    } else if (salutationOtherSide(state) && state.step === 8) {
      suffix = "step_forward_left";
    }
    key = "sun_salutation_voice_" + suffix;
  }
  if (rounds && state.repetition > 0) {
    say(
      "sunsalutation",
      key,
      salutationBreathSeconds(state),
      salutationBreathDirection(state.step, breath) === breathIn
        ? "sun_salutation_voice_breathe_in"
        : "sun_salutation_voice_breathe_out"
    );
  } else {
    say("sunsalutation", key);
  }
}

const paint = signal(0);
const exitOpen = signal(false);
const configOpen = signal(false);
const appearanceOpen = signal(false);

export function salutationPackControlsVisible(): boolean {
  return configOpen.value && !inPicture.value;
}

export function salutationSettings(): SalutationState {
  return salutationInit({
    character: numberSetting("sun_character", 0, 0, 1),
    step: 0,
    repetition: 0,
    repetitions: numberSetting("sun_rounds", defaultRepetitions, 2, 12),
    startSeconds: numberSetting(
      "sun_start",
      defaultStartSeconds,
      secondsMin,
      secondsMax
    ),
    endSeconds: numberSetting("sun_end", defaultEndSeconds, secondsMin, secondsMax),
    stepTicks: 0,
    tickFraction: 0
  });
}

export function salutationStart(): void {
  state = salutationSettings();
  movingPose = undefined;
  pendingCharacter = -1;
  // Shortcuts can bypass the home prefetch. Overlap file I/O with layout,
  // leaving model preparation to the stage, which also handles pending reads.
  figureFileReady(state.character);
  guide = { phase: phaseIntro, ticks: 0, tickFraction: 0 };
  shown = undefined;
  startedAt = 0;
  lastTime = -1;
  paused = false;
  finished = false;
  exitOpen.value = false;
  configOpen.value = false;
  appearanceOpen.value = false;
  spokenPhase = -1;
  paint.value = paint.value + 1;
}

// After the last round the session rests in Mountain pose before the
// results.
function beginClosing(): void {
  state.step = stepCount - 1;
  state.repetition = state.repetitions - 1;
  state.stepTicks = salutationStepSeconds(state) * 60;
  state.tickFraction = 0;
  guide = { phase: phaseClosing, ticks: 0, tickFraction: 0 };
}

// The rounds done so far: all up to the rest, and before it those that ended.
function completedRounds(): number {
  if (guide.phase === phaseIntro) {
    return 0;
  }
  return guide.phase === phaseRounds ? state.repetition : state.repetition + 1;
}

function salutationFinish(): void {
  if (finished) return;
  finished = true;
  const repetitions = completedRounds();
  const details = {
    version: 1,
    duration_seconds: salutationDurationSeconds(state, repetitions),
    repetitions,
    start_seconds: state.startSeconds,
    end_seconds: state.endSeconds,
    cycles: 0,
    item: "",
    title: ""
  };
  finishSession(activity, startedAt, [repetitions], details, repetitions >= 1);
}

// Move the intro, the rounds or the rest on by `seconds`; the intro hands
// its overflow to the first round and the rest ends at the results.
function advanceSeconds(seconds: number): boolean {
  const previousGuide = guide;
  const previousState = state;
  guide = salutationGuideFor(guide, state);
  if (guide.phase !== phaseRounds) {
    const guided = salutationGuideAdvance(guide, state, seconds);
    guide = guided.guide;
    if (guide.phase === phaseClosing || guide.phase === phaseIntro) {
      return guide.phase !== previousGuide.phase || guide.ticks !== previousGuide.ticks;
    }
    if (guide.phase !== phaseRounds) {
      salutationFinish();
      return true;
    }
    if (guided.remaining <= 0) {
      return true;
    }
    seconds = guided.remaining;
  }
  const ticks = state.stepTicks;
  const next = advanceLiveStep(state, seconds);
  if (next === undefined) return previousGuide.phase !== guide.phase || ticks !== state.stepTicks;
  state = next.state;
  if (next.completed !== 0) {
    beginClosing();
    // A delayed frame may include part or all of the closing rest.
    guide = salutationGuideAdvance(guide, state, next.remaining).guide;
    if (guide.phase !== phaseClosing) salutationFinish();
    return true;
  }
  // Keep fractional time without evaluating a duplicate pose on fast displays.
  return previousGuide.phase !== guide.phase || previousState.step !== state.step ||
    previousState.repetition !== state.repetition || previousState.stepTicks !== state.stepTicks;
}

// Saving and closing a minimized session both keep only finished rounds.
export function salutationLeave(): void {
  if (completedRounds() > 0) {
    salutationFinish();
  } else {
    goHome();
  }
}

export function salutationCanPicture(): boolean {
  return pendingCharacter < 0 && shown !== undefined && !finished && !paused && !exitOpen.value && !appearanceOpen.value;
}

export function salutationFrame(time: number): boolean {
  // Keep drawing the current rig until the selected one is ready to mount.
  if (pendingCharacter >= 0 && figureRead(pendingCharacter)) {
    state.character = pendingCharacter;
    pendingCharacter = -1;
    shown = undefined;
    repaint();
    return true;
  }
  // Pose evaluation is the first readiness signal available to the runner.
  if (startedAt === 0) {
    if (pendingCharacter >= 0 || shown === undefined || paused || exitOpen.value || appearanceOpen.value) {
      return false;
    }
    startedAt = now();
  }
  const held = pendingCharacter >= 0 || paused || exitOpen.value || appearanceOpen.value || shown === undefined;
  // A paused seek can resume before the replacement guide mounts.
  if (!held && !finished && spokenPhase < 0) narrate();
  sessionMusic("sunsalutation", !finished, held);
  if (held) {
    pauseNarration();
  } else {
    resumeNarration();
  }
  if (finished || held) {
    lastTime = -1;
    return false;
  }
  if (lastTime < 0) {
    // The pose is already mounted. Starting the clock changes no controls.
    lastTime = time;
    return false;
  }
  const seconds = Math.min(300, (time - lastTime) / 1000);
  if (seconds <= 0) {
    return false;
  }
  lastTime = time;
  const phase = guide.phase;
  const step = state.step;
  const repetition = state.repetition;
  if (advanceSeconds(seconds)) {
    if (!finished) {
      narrate();
    }
    paint.value = paint.value + 1;
    // During a round only the step labels, breath and figure change. The
    // first transition enables Back. A new round also changes the summary.
    // Picture mode renders its own status and still needs a fresh tree.
    return (
      finished ||
      guide.phase !== phase ||
      state.repetition !== repetition ||
      (state.step !== step && (inPicture.value || (step === 0 && repetition === 0)))
    );
  }
  return false;
}

// The breath being taken now: the rounds breathe through the steps and
// the intro and the rest breathe on their own.
function currentBreath(target?: SalutationBreath) {
  if (guide.phase === phaseRounds) {
    return salutationBreathAt(state, target);
  }
  return salutationGuideBreathAt(guide, state, target);
}

// The visible cue, accessibility label and progress segments all read
// the same breath. Sample once when this mounted region advances.
function breathBindings(locale: () => number) {
  const update = { bindings: true as const };
  let revision = paint.value;
  const breath = currentBreath();
  // The native flex row rounds the 180px track in practice.css to whole
  // logical pixels. Keep the exact sample for reads between visible steps.
  let edge = Math.round(breath.progress * 180 / 1000);
  return {
    frame: () => {
      const next = paint.value;
      if (next === revision) return false;
      revision = next;
      const direction = breath.direction;
      currentBreath(breath);
      const nextEdge = Math.round(breath.progress * 180 / 1000);
      if (edge === nextEdge && direction === breath.direction) return false;
      edge = nextEdge;
      return update;
    },
    label: () => breath.direction === breathIn
      ? t(locale(), "sun_salutation_breathe_in")
      : t(locale(), "sun_salutation_breathe_out"),
    value: () => breath.progress / 10
  };
}

function headingText(locale: () => number): string {
  if (guide.phase === phaseIntro) {
    return t(locale(), "sun_salutation_intro_title");
  }
  if (guide.phase === phaseClosing) {
    return t(locale(), "sun_salutation_closing_title");
  }
  return t(locale(), salutationStepKey(state.step));
}

// One short line on how to hold the body now, with the back leg while a
// lunge shows it.
function cueText(locale: () => number): string {
  let key = salutationCueKey(state.step);
  if (guide.phase === phaseIntro) {
    key = "sun_salutation_intro_cue";
  } else if (guide.phase === phaseClosing) {
    key = "sun_salutation_closing_cue";
  }
  const cue = t(locale(), key);
  if (guide.phase !== phaseRounds) {
    return cue;
  }
  const side = salutationSideKey(salutationBackLeg(state));
  return side === "" ? cue : t(locale(), side) + " · " + cue;
}

function canBack(): boolean {
  return (
    guide.phase === phaseClosing ||
    (guide.phase === phaseRounds && (state.step > 0 || state.repetition > 0))
  );
}

function afterSeek(): void {
  lastTime = -1;
  spokenPhase = -1;
  if (paused) {
    stopNarration();
  } else {
    narrate();
  }
  paint.value++;
}

function stepBack(): void {
  if (pendingCharacter >= 0 || shown === undefined) return;
  if (guide.phase === phaseClosing) {
    guide = { phase: phaseRounds, ticks: 0, tickFraction: 0 };
    state.stepTicks = 0;
  } else {
    state = salutationBack(state);
  }
  afterSeek();
}

function stepForward(): void {
  if (pendingCharacter >= 0 || shown === undefined) return;
  if (guide.phase === phaseIntro) {
    guide = salutationGuideNext(guide);
  } else if (guide.phase !== phaseRounds) {
    salutationFinish();
    return;
  } else {
    const next = salutationForward(state);
    state = next.state;
    if (next.completed !== 0) {
      beginClosing();
    }
  }
  afterSeek();
}

function pauseToggle(): void {
  paused = !paused;
  if (paused) {
    pauseNarration();
  } else if (pendingCharacter < 0 && shown !== undefined) {
    resumeNarration();
    narrate();
  }
  lastTime = -1;
  paint.value = paint.value + 1;
}

function setRounds(value: number): void {
  state.repetitions = value;
  setNumberSetting("sun_rounds", value, 2, 12);
}

function setStart(value: number): void {
  state.startSeconds = value;
  setNumberSetting("sun_start", value, secondsMin, secondsMax);
}

function setEnd(value: number): void {
  const high = state.startSeconds < secondsMin ? secondsMax : state.startSeconds;
  const clamped = value > high ? high : value;
  state.endSeconds = clamped;
  setNumberSetting("sun_end", clamped, secondsMin, secondsMax);
}

function setCharacter(value: number): void {
  if (pendingCharacter < 0 && state.character === value) return;
  pendingCharacter = -1;
  if (state.character !== value) {
    if (figureRead(value)) {
      state.character = value;
      shown = undefined;
    } else pendingCharacter = value;
  }
  lastTime = -1;
  repaint();
}

function repaint(): void {
  paint.value = paint.value + 1;
}

function estimatedDuration(locale: () => number): string {
  const total = salutationDurationSeconds(state);
  return filled(
    t(locale(), "sun_salutation_duration_value"),
    Math.floor(total / 60),
    total % 60
  );
}

export function salutationRunnerBack(): void {
  if (appearanceOpen.value) {
    appearanceOpen.value = false;
    return;
  }
  if (shown === undefined && startedAt === 0 && completedRounds() === 0) {
    goHome();
    return;
  }
  lastTime = -1;
  exitOpen.value = !exitOpen.value;
}

export function SalutationRunner(props: {
  android?: boolean;
  minimize?: () => void;
  sound: () => Element;
  closeSound: () => void;
  locale: () => number;
}) {
  const locale = props.locale;
  paint.value; // The runner repaints when the machine advances.
  const title = t(locale(), "practice_home_title_sun_salutation");
  const background = figureBackground("salutation");
  if (inPicture.value) {
    const width = pictureSize();
    return (
      <div className={breathTheme(background)} style="position:relative;">
        <PicturePractice title={title} status={headingText(locale)} picture={figure(width, width, false, background)} />
      </div>
    );
  }
  const completed = completedRounds();
  const rounds = state.repetitions;
  const start = state.startSeconds;
  const end = state.endSeconds;
  const backEnabled = canBack();
  const breath = breathBindings(locale);
  const { artWidth, artHeight } = stageSize();
  return (
    <div>
      {/* Scene colors belong to the stage. Dialogs inherit the app surface and ink. */}
      <div
        className={"practice-runner salutation-runner" + breathTheme(background)}
        onFrame={bindingFrames(() => state.step)}
      >
        {background ? (
          <div className="figure-place" id={"practice-place-" + background} aria-hidden={true}>
            {figure(artWidth, artHeight, props.android, background, true)}
            <div className="place-top" />
            <div className="place-bottom" />
          </div>
        ) : undefined}
        <RunnerBar
          id="practice-salutation"
          title={() =>
            guide.phase === phaseRounds
              ? filled(t(locale(), "sun_salutation_step_number"), state.step + 1)
              : title
          }
          locale={locale}
          back={salutationRunnerBack}
          minimize={props.minimize}
          appearance={
            <button id="practice-salutation-skins" className="mui-text"
              aria-label={t(locale(), "skin_looks")} title={t(locale(), "skin_looks")}
              onClick={() => { resetFigureAppearance(); appearanceOpen.value = true; }}>
              <PaletteIcon />
            </button>
          }
          settings={() => {
            configOpen.value = true;
          }}
        />
        <h2 className="practice-pose">{() => headingText(locale)}</h2>
        <div className="salutation-breath" onFrame={breath.frame}>
          <span>{breath.label}</span>
          <LinearProgress
            id="practice-salutation-breath"
            label={breath.label}
            value={breath.value}
          />
        </div>
        {background ? (
          <div id={poseSlot} style={{ width: artWidth, height: artHeight }} />
        ) : figure(artWidth, artHeight, props.android)}
        <p className="practice-hint">{() => cueText(locale)}</p>
        <PlaybackControls
          locale={locale()}
          previousId="practice-salutation-back"
          pauseId="practice-salutation-pause"
          nextId="practice-salutation-skip"
          paused={paused}
          previous={stepBack}
          toggle={pauseToggle}
          next={stepForward}
          disablePrevious={!backEnabled}
        />
      </div>
      {appearanceOpen.value ? (
        <FigureAppearance wardrobe="salutation" locale={locale} close={() => { appearanceOpen.value = false; }} changeGuide={setCharacter} />
      ) : undefined}
      {exitOpen.value ? (
        <Dialog
          id="practice-salutation-exit-dialog"
          open={() => exitOpen.value}
          label={() => t(locale(), "exit_session_title")}
          width={() => Math.min(360, viewport().width - 32)}
          onCancel={() => {
            exitOpen.value = false;
          }}
        >
          <h2>{t(locale(), "exit_session_title")}</h2>
          {completed > 0 ? (
            <div id="practice-salutation-exit-summary">
              <p>{filled(t(locale(), "salutation_completed_rounds"), completed, rounds)}</p>
              <p>{durationLine(locale, salutationDurationSeconds(state, completed))}</p>
              <p>{t(locale(), "save_completed_rounds_message")}</p>
            </div>
          ) : (
            <p>{t(locale(), "all_progress_lost_message")}</p>
          )}
          <DialogActions>
            <button
              id="practice-salutation-exit-save"
              className="mui-filled"
              when={completed > 0}
              onClick={() => {
                exitOpen.value = false;
                salutationLeave();
              }}
            >
              {t(locale(), "save_button")}
            </button>
            <button
              id="practice-salutation-exit-discard"
              className={completed > 0 ? "mui-tonal" : "mui-filled mui-error"}
              onClick={() => {
                exitOpen.value = false;
                finished = true;
                goHome();
              }}
            >
              {t(locale(), completed > 0 ? "discard_button" : "exit_button")}
            </button>
            <button
              id="practice-salutation-exit-cancel"
              className="mui-text"
              onClick={() => {
                exitOpen.value = false;
              }}
            >
              {t(locale(), "cancel_button")}
            </button>
          </DialogActions>
        </Dialog>
      ) : undefined}
      {configOpen.value ? (
        <Dialog
          id="practice-salutation-config-dialog"
          scrollable={true}
          open={() => configOpen.value}
          label={() => t(locale(), "practice_configure_button")}
          width={() => Math.min(580, viewport().width - 32)}
          onCancel={() => {
            props.closeSound();
            configOpen.value = false;
          }}
        >
          <h2>{t(locale(), "practice_configure_button")}</h2>
          <SettingsBack
            id="practice-salutation-config-back"
            locale={locale}
            onBack={() => {
              props.closeSound();
              configOpen.value = false;
            }}
          />
          <DialogBody>
            <div className="practice-customize">
              {props.sound()}
              <PlaybackPreference id="practice-salutation-controls" locale={locale} />
              {stepper(
                "practice-salutation-rounds",
                t(locale(), "sun_salutation_repetitions_label"),
                rounds,
                2,
                12,
                1,
                setRounds,
                repaint
              )}
              {stepper(
                "practice-salutation-start",
                t(locale(), "sun_salutation_start_speed_label"),
                start,
                secondsMin,
                secondsMax,
                1,
                setStart,
                repaint
              )}
              {stepper(
                "practice-salutation-end",
                t(locale(), "sun_salutation_end_speed_label"),
                end,
                secondsMin,
                secondsMax,
                1,
                setEnd,
                repaint
              )}
              <div className="practice-setting">
                <p className="practice-setting-label">
                  {t(locale(), "sun_salutation_duration_label")}
                </p>
                <p className="practice-setting-value">{estimatedDuration(locale)}</p>
              </div>
              <PackSettings practice="sunsalutation" locale={locale} />
            </div>
          </DialogBody>
          <DialogActions>
            <button
              id="practice-salutation-config-done"
              className="mui-filled"
              onClick={() => {
                props.closeSound();
                configOpen.value = false;
              }}
            >
              {t(locale(), "done_button")}
            </button>
          </DialogActions>
        </Dialog>
      ) : undefined}
    </div>
  );
}

export function salutationProgress() {
  return { state, guide, startedAt };
}

export function salutationPause() {
  if (!paused) pauseToggle();
  lastTime = -1;
}

/** Whether the session goes on by itself, also while the guide still loads. */
export function salutationGoesOn(): boolean {
  return !paused && !exitOpen.value;
}

export function salutationResume() {
  if (paused) pauseToggle();
}

export function salutationRestore(data: unknown) {
  if (!matches(data, salutationProgress()) || !(data.state.step >= 0 && data.state.step < 12 && data.state.repetitions > 0 && data.guide.phase >= 0 && data.guide.phase <= phaseClosing)) return false;
  state = data.state;
  guide = data.guide;
  figureFileReady(state.character);
  startedAt = data.startedAt;
  salutationPause();
  return true;
}
