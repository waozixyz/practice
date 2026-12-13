import { RunnerBar, PlaybackIcon } from "./controls";
import { signal } from "ziran";
import { viewport } from "ziran";
import { PracticeRing } from "./controls";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import type { Element } from "ziran";
import { now } from "ziran/time/time";
import { filled } from "ziran/text/format";
import { numberSetting, setNumberSetting } from "../settings";
import { finishSession, goHome } from "../state";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import { say, pauseNarration, resumeNarration } from "../narration";
import { sessionMusic } from "../music";
import { stepper } from "./controls";
import { practiceImages } from "../images";
import { PackSettings } from "../downloads";
import { salutationPicture } from "./salutation_assets";
import {
  stageWidth,
  stageHeight,
  stepX,
  stepY,
  stepW,
  stepH
} from "../content/salutation-data";
import {
  breathIn,
  breathOut,
  defaultEndSeconds,
  defaultRepetitions,
  defaultStartSeconds,
  phaseClosing,
  phaseIntro,
  phaseRounds,
  salutationAdvance,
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
  salutationStepBreaths,
  salutationStepKey,
  salutationStepSeconds,
  secondsMax,
  secondsMin,
  sideNone,
  stepCount,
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
const pictures = practiceImages("sunsalutation");

function pictureStyle(pose: number, width: number): string {
  const scale = width / stageWidth;
  return (
    "position:absolute;left:" +
    String(stepX[pose] * scale) +
    "px;top:" +
    String(stepY[pose] * scale) +
    "px;width:" +
    String(stepW[pose] * scale) +
    "px;height:" +
    String(stepH[pose] * scale) +
    "px;"
  );
}

let state: SalutationState;
let guide: SalutationGuide;
let startedAt = 0;
let lastTime = 0;
let paused = false;
let finished = false;
let spoken = "";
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
  let key = "sun_salutation_voice_closing";
  let position = String(guide.phase);
  if (guide.phase === phaseIntro) {
    const breath = salutationGuideBreathIndex(guide, state);
    key = "sun_salutation_voice_intro_" + String(breath + 1);
    position += ":" + String(breath);
  } else if (guide.phase === phaseRounds) {
    const breath = salutationBreathAt(state);
    let suffix = voiceKeys[state.step];
    if (state.step === 4 && breath.direction === breathIn) {
      suffix = "plank_hold";
    } else if (salutationOtherSide(state) && state.step === 3) {
      suffix = "lunge_left";
    } else if (salutationOtherSide(state) && state.step === 8) {
      suffix = "step_forward_left";
    }
    key = "sun_salutation_voice_" + suffix;
    position +=
      ":" +
      String(state.repetition) +
      ":" +
      String(state.step) +
      ":" +
      String(breath.direction);
  }
  if (position !== spoken) {
    spoken = position;
    if (guide.phase === phaseRounds && state.repetition > 0) {
      say(
        "sunsalutation",
        key,
        salutationBreathSeconds(state),
        currentBreath().direction === breathIn
          ? "sun_salutation_voice_breathe_in"
          : "sun_salutation_voice_breathe_out"
      );
    } else {
      say("sunsalutation", key);
    }
  }
}

const paint = signal(0);
const exitOpen = signal(false);
const configOpen = signal(false);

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
  guide = { phase: phaseIntro, ticks: 0, tickFraction: 0 };
  startedAt = now();
  lastTime = 0;
  paused = false;
  finished = false;
  exitOpen.value = false;
  configOpen.value = false;
  spoken = "";
  narrate();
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

function salutationFinish(): void {
  finished = true;
  const repetitions = state.repetitions < 1 ? 1 : state.repetitions;
  const details = {
    version: 1,
    duration_seconds: salutationDurationSeconds(state),
    repetitions,
    start_seconds: state.startSeconds,
    end_seconds: state.endSeconds,
    cycles: 0,
    item: "",
    title: ""
  };
  finishSession(activity, startedAt, [repetitions], details, true);
}

// Move the intro, the rounds or the rest on by `seconds`; the intro hands
// its overflow to the first round and the rest ends at the results.
function advanceSeconds(seconds: number): boolean {
  guide = salutationGuideFor(guide, state);
  if (guide.phase !== phaseRounds) {
    const guided = salutationGuideAdvance(guide, state, seconds);
    guide = guided.guide;
    if (guide.phase === phaseClosing || guide.phase === phaseIntro) {
      return true;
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
  const next = salutationAdvance(state, seconds);
  state = next.state;
  if (next.completed !== 0) {
    beginClosing();
  }
  return true;
}

export function salutationCanPicture(): boolean {
  return !finished && !paused && !exitOpen.value && !configOpen.value;
}

export function salutationFrame(time: number): boolean {
  const held = paused || exitOpen.value || configOpen.value;
  sessionMusic("sunsalutation", !finished, held);
  if (!finished) {
    const picture = salutationPicture(state, guide);
    pictures.request(picture.path, picture.pose);
  }
  const imageChanged = pictures.frame();
  if (held) {
    pauseNarration();
  } else {
    resumeNarration();
  }
  if (finished || held) {
    lastTime = 0;
    return imageChanged;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const seconds = Math.min(300, (time - lastTime) / 1000);
  lastTime = time;
  if (seconds <= 0) {
    return imageChanged;
  }
  if (advanceSeconds(seconds)) {
    if (!finished) {
      narrate();
    }
    paint.value = paint.value + 1;
    return true;
  }
  return imageChanged;
}

// The breath being taken now: the rounds breathe through the steps and
// the intro and the rest breathe on their own.
function currentBreath() {
  if (guide.phase === phaseRounds) {
    return salutationBreathAt(state);
  }
  return salutationGuideBreathAt(guide, state);
}

// The ring fills on an inhale and empties on an exhale, like the
// original breath cue.
function ringValue(): number {
  const breath = currentBreath();
  const progress =
    breath.direction === breathOut ? 1000 - breath.progress : breath.progress;
  return progress / 10;
}

function breathText(locale: () => number): string {
  return currentBreath().direction === breathIn
    ? t(locale(), "sun_salutation_breathe_in")
    : t(locale(), "sun_salutation_breathe_out");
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

// "Step 1" and so on, like the original title bar; the practice's name
// while settling in and resting.
function stepText(locale: () => number): string {
  if (guide.phase === phaseRounds) {
    return filled(t(locale(), "sun_salutation_step_number"), state.step + 1);
  }
  return t(locale(), "exercise_sun_salutation");
}

function canBack(): boolean {
  return (
    guide.phase === phaseClosing ||
    (guide.phase === phaseRounds && (state.step > 0 || state.repetition > 0))
  );
}

function stepBack(): void {
  if (guide.phase === phaseClosing) {
    guide = { phase: phaseRounds, ticks: 0, tickFraction: 0 };
    state.stepTicks = 0;
  } else {
    state = salutationBack(state);
  }
  paint.value = paint.value + 1;
}

function stepForward(): void {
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
  paint.value = paint.value + 1;
}

function pauseToggle(): void {
  paused = !paused;
  if (paused) {
    pauseNarration();
  } else {
    resumeNarration();
  }
  lastTime = 0;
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
  state.character = value;
  setNumberSetting("sun_character", value, 0, 1);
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

function characterName(locale: () => number): string {
  return state.character === 1
    ? t(locale(), "sun_salutation_character_short_hair_man")
    : t(locale(), "sun_salutation_character_bun_woman");
}

export function salutationRunnerBack(): void {
  exitOpen.value = true;
}

export function SalutationRunner(props: {
  minimize?: () => void;
  sound: () => Element;
  closeSound: () => void;
  locale: () => number;
}) {
  const locale = props.locale;
  paint.value; // The runner repaints when the machine advances.
  if (inPicture.value) {
    const width = pictureSize();
    const incoming = pictures.incoming();
    const picture = incoming ?? pictures.source();
    const tag = incoming === undefined ? pictures.tag() : pictures.incomingTag();
    const height = (width * stageHeight) / stageWidth;
    return (
      <PicturePractice
        title={t(locale(), "exercise_sun_salutation")}
        status={headingText(locale)}
        picture={
          <div
            style={"position:relative;width:" + width + "px;height:" + height + "px"}
          >
            <img
              when={picture !== undefined}
              src={picture}
              alt={headingText(locale)}
              style={pictureStyle(tag, width)}
            />
          </div>
        }
      />
    );
  }
  const rounds = state.repetitions;
  const start = state.startSeconds;
  const end = state.endSeconds;
  const character = state.character;
  const backEnabled = canBack();
  const artWidth = Math.max(80, Math.min(560, viewport().width - 64));
  return (
    <div className="practice-runner">
      <RunnerBar
        id="practice-salutation"
        title={t(locale(), "practice_home_title_sun_salutation")}
        locale={locale}
        back={salutationRunnerBack}
        minimize={props.minimize}
        settings={() => {
          configOpen.value = true;
        }}
      />
      <p className="practice-round-label">{stepText(locale)}</p>
      <h2 className="practice-pose">{headingText(locale)}</h2>
      <div
        id="practice-salutation-stage"
        className="practice-salutation-stage"
        style={
          "position:relative;align-self:center;width:" +
          String(artWidth) +
          "px;height:" +
          String((artWidth * stageHeight) / stageWidth) +
          "px;"
        }
      >
        <img
          id="practice-salutation-art"
          when={pictures.source() !== undefined}
          src={pictures.source()}
          alt={headingText(locale)}
          style={pictureStyle(pictures.tag(), artWidth)}
        />
        <img
          id="practice-salutation-art-incoming"
          when={pictures.incoming() !== undefined}
          src={pictures.incoming()}
          alt={headingText(locale)}
          style={pictureStyle(pictures.incomingTag(), artWidth)}
        />
      </div>
      <p
        role="status"
        when={pictures.source() === undefined && pictures.incoming() === undefined}
      >
        {t(
          locale(),
          pictures.status() === "failed"
            ? "practice_pack_failed"
            : pictures.status() === "missing"
              ? "practice_pack_missing"
              : "practice_pack_pending"
        )}
      </p>
      <div className="practice-circle">
        <PracticeRing
          id="practice-salutation-circle"
          label={() => t(locale(), "exercise_sun_salutation")}
          value={ringValue}
          valueText={() => breathText(locale)}
          cue
        />
      </div>
      <p className="practice-hint">{cueText(locale)}</p>
      <div className="practice-actions">
        <button
          id="practice-salutation-back"
          className="mui-tonal"
          disabled={!backEnabled}
          onClick={stepBack}
        >
          {t(locale(), "back_button")}
        </button>
        <button
          aria-label={t(
            locale(),
            paused ? "patterns_resume_button" : "patterns_pause_button"
          )}
          id="practice-salutation-pause"
          className="mui-tonal practice-playback"
          onClick={pauseToggle}
        >
          <PlaybackIcon paused={paused} />
        </button>
        <button
          id="practice-salutation-skip"
          className="mui-tonal"
          onClick={stepForward}
        >
          {t(locale(), "skip_button")}
        </button>
      </div>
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
          <p>{t(locale(), "all_progress_lost_message")}</p>
          <div className="practice-dialog-actions">
            <button
              id="practice-salutation-exit-exit"
              className="mui-filled mui-error"
              onClick={() => {
                exitOpen.value = false;
                goHome();
              }}
            >
              {t(locale(), "exit_button")}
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
          </div>
        </Dialog>
      ) : undefined}
      {configOpen.value ? (
        <Dialog
          id="practice-salutation-config-dialog"
          scrollable={true}
          open={() => configOpen.value}
          label={() => t(locale(), "practice_configure_button")}
          width={() => Math.min(420, viewport().width - 32)}
          onCancel={() => {
            props.closeSound();
            configOpen.value = false;
          }}
        >
          <h2>{t(locale(), "practice_configure_button")}</h2>
          <DialogBody>
            <div className="practice-customize">
              {props.sound()}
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
                  {t(locale(), "sun_salutation_character_label")}
                </p>
                <button
                  id="practice-salutation-character"
                  className="mui-tonal"
                  onClick={() => {
                    setCharacter(character === 1 ? 0 : 1);
                  }}
                >
                  {characterName(locale)}
                </button>
              </div>
              <div className="practice-setting">
                <p className="practice-setting-label">
                  {t(locale(), "sun_salutation_duration_label")}
                </p>
                <p className="practice-setting-value">{estimatedDuration(locale)}</p>
              </div>
              <PackSettings practice="sunsalutation" locale={locale} />
            </div>
          </DialogBody>
          <div className="practice-dialog-actions">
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
          </div>
        </Dialog>
      ) : undefined}
    </div>
  );
}
