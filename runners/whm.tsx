import { matches } from "../picture-progress";
import {
  holdPointerStart,
  holdPointerMove,
  holdPointerEnd,
  resetHoldTaps
} from "./hold-taps";
import {
  RunnerBar,
  PlaybackControls,
  PlaybackPreference,
  SettingsBack
} from "./controls";
import { native, signal } from "ziran";
import { equippedLook } from "../skins";
import { BreathBackground, breathTheme } from "./breath-background";
import { BreathCircle } from "./breath-circle";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import type { Element } from "ziran";
import { viewport } from "ziran";
import { now } from "ziran/time/time";
import { filled } from "ziran/text/format";
import {
  flagSetting,
  numberSetting,
  setFlagSetting,
  setNumberSetting
} from "../settings";
import { finishSession, goHome, saveSession } from "../state";
import { syncSessionMusic } from "../music";
import { t } from "../locale";
import { inPicture, miniPlayer, miniSize, systemPicture } from "../picture-in-picture";
import { emptyDetails } from "../sessions";
import { stepper } from "./controls";
import {
  prepareBreathCues,
  playBell,
  playBreathIn,
  playBreathOut,
  stopCues,
  stopSessionSounds
} from "./cues";
import {
  animationInOut,
  animationLinear,
  breathEndHold,
  breathProgress,
  breathCounter,
  drawRadius,
  phaseBreathe,
  phaseStarting,
  phaseHold,
  phaseRecover,
  phaseNext,
  breathSessionInit,
  breathStep,
  emptyBreathCue,
  breathSeek,
  clockAdvance,
  pauseSecondsFor,
  type BreathSession
} from "./breath";
import "../practice.css";

// The Wim Hof runner: the original machine driven by the frame clock, the
// breathing circle with the live count, the Breath action during the hold
// and the exit dialog that keeps completed rounds.

const activity = 0;

let session: BreathSession = breathSessionInit();
let startedAt = 0;
let lastTime = 0;
// Reuse the clock and event outputs across frames, including catch-up ticks.
const clock = { ticks: 0, remainder: 0 };
const cue = emptyBreathCue(session);
let reminderInterval = 0;
let doubleTap = false;
const paused = signal(false);

const paint = signal(0);
const exitOpen = signal(false);
const configOpen = signal(false);
const detailsOpen = signal(false);
const soundOpen = signal(false);

function selectAnimation(inOut: boolean): void {
  setFlagSetting("whm_in_out", inOut);
  session.breathAnimation = inOut ? animationInOut : animationLinear;
  repaint();
}

function completedRounds(): number[] {
  const rounds: number[] = [];
  for (let i = 0; i < session.results.length; i++) {
    if (session.results[i] > 0) {
      rounds.push(session.results[i]);
    }
  }
  return rounds;
}

function configure(): void {
  const speed = numberSetting("whm_speed", 6, 1, 8);
  session.speedLevel = speed;
  session.maxBreaths = numberSetting("whm_breaths", 30, 1, 999);
  session.maxRounds = numberSetting("whm_rounds", 4, 1, 12);
  session.pauseSeconds = numberSetting("whm_pause", 2, 0, 60);
  session.progressiveSpeed = flagSetting("whm_progressive", true) ? 1 : 0;
  session.progressiveStartSpeed = Math.min(
    speed,
    numberSetting("whm_start_speed", 3, 1, 8)
  );
  session.breathAnimation = flagSetting("whm_in_out", false)
    ? animationInOut
    : animationLinear;
  reminderInterval = numberSetting("whm_reminder", 0, 0, 60);
  if (reminderInterval !== 30 && reminderInterval !== 60) {
    reminderInterval = 0;
  }
  doubleTap = flagSetting("whm_double_tap", false);
  paused.value = false;
}

export function whmStart(): void {
  resetHoldTaps();
  session = breathSessionInit();
  configure();
  prepareBreathCues();
  startedAt = now();
  lastTime = 0;
  clock.remainder = 0;
  exitOpen.value = false;
  configOpen.value = false;
  paint.value = paint.value + 1;
}

export function whmCanPicture(): boolean {
  return session.completed === 0 && !exitOpen.value && !paused.value;
}

export function whmDismissPicture(): void {
  const rounds = completedRounds();
  if (rounds.length > 0) {
    saveSession(activity, startedAt, rounds, emptyDetails());
  }
  goHome();
}

export function whmFrame(time: number, android: boolean): boolean {
  const held = exitOpen.value || paused.value;
  syncSessionMusic("whm", session.completed === 0, held, !held);
  if (session.completed !== 0 || held) {
    lastTime = 0;
    return false;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const seconds = (time - lastTime) / 1000;
  lastTime = time;
  clockAdvance(seconds, clock.remainder, clock);
  const previousValue = circleValue();
  const previousPhase = session.phase;
  const previousRound = session.round;
  const previousDirection = session.dir;
  const previousCount = session.count;
  let remind = false;
  for (let i = 0; i < clock.ticks; i++) {
    breathStep(session, reminderInterval, cue);
    remind = remind || cue.heldReminder;
    if (cue.completed) {
      whmFinish();
      playBell();
      return true;
    }
  }
  // A slow frame may span several ticks. Only sound the current transition.
  if (session.phase === phaseBreathe) {
    if (previousPhase !== phaseBreathe || previousDirection !== session.dir) {
      if (session.dir === 0) {
        playBreathIn();
      } else {
        playBreathOut();
      }
    }
    if (previousCount !== session.count && session.count === session.maxBreaths - 1) {
      playBell();
    }
  } else if (previousPhase === phaseRecover && session.phase === phaseNext) {
    playBreathOut();
  } else if (remind && session.phase === phaseHold) {
    playBell();
  }
  // Image-only frames update the moving band without laying out the runner.
  if (
    clock.ticks === 0 ||
    (previousPhase === session.phase &&
      previousRound === session.round &&
      previousDirection === session.dir &&
      previousValue === circleValue())
  ) {
    return false;
  }
  // The face refreshes its counter independently. Refresh the semantic tree for
  // assistive services, and always rebuild when controls or the round change.
  if (
    android &&
    previousPhase === session.phase &&
    previousRound === session.round &&
    !(native("window.accessibilityEnabled") as () => boolean)()
  ) {
    return false;
  }
  paint.value++;
  return true;
}

function whmFinish(): void {
  stopSessionSounds();
  finishSession(
    activity,
    startedAt,
    completedRounds(),
    emptyDetails(),
    completedRounds().length >= 1
  );
}

function seek(forward: boolean): void {
  resetHoldTaps();
  stopCues();
  clock.remainder = 0;
  lastTime = 0;
  breathSeek(session, forward);
  if (session.completed) {
    whmFinish();
  }
  paint.value++;
}

export function whmWaitingForBreath(): boolean {
  return session.phase === phaseHold && whmCanPicture();
}

export function endHold(): void {
  resetHoldTaps();
  if (whmWaitingForBreath()) {
    breathEndHold(session);
    playBreathIn();
    paint.value = paint.value + 1;
  }
}

function circleValue(): number {
  return breathCounter(session);
}

// Sample the remainder for display only. Session transitions, saved times and
// sound cues still use the original integer 60 Hz clock.
function ringValue(): number {
  if (session.phase === phaseBreathe) {
    return (
      (session.count * 100 + breathProgress(session, clock.remainder)) /
      session.maxBreaths
    );
  }
  if (session.phase === phaseHold) {
    return ((session.count * 60 + session.sectick + clock.remainder) % 3600) / 36;
  }
  if (session.phase === phaseRecover) {
    return session.r < session.rmax
      ? 100
      : Math.max(0, 100 - (session.count * 60 + session.sectick + clock.remainder) / 9);
  }
  if (session.phase === phaseStarting) {
    return Math.max(
      0,
      100 -
        ((session.sectick + clock.remainder) * 100) /
          Math.max(1, pauseSecondsFor(session) * 60)
    );
  }
  return 0;
}

function breathSize(linear: boolean): number {
  return (
    (drawRadius(session, clock.remainder, linear) - session.rmin) /
    (session.rmax - session.rmin)
  );
}

function cueText(locale: number): string {
  if (paused.value) {
    return t(locale, "pause_button");
  }
  if (session.phase === phaseStarting) {
    return t(locale, "patterns_ready_label");
  }
  if (session.phase === phaseHold) {
    return t(locale, "patterns_phase_hold_out");
  }
  if (session.phase === phaseRecover) {
    return t(
      locale,
      session.r < session.rmax ? "patterns_phase_inhale" : "patterns_phase_hold_in"
    );
  }
  return t(
    locale,
    session.phase === phaseNext || session.dir !== 0
      ? "patterns_phase_exhale"
      : "patterns_phase_inhale"
  );
}

const repaint = (): void => {
  paint.value = paint.value + 1;
};

function toggle(
  locale: number,
  id: string,
  label: string,
  value: boolean,
  apply: (value: boolean) => void
) {
  return (
    <div className="practice-setting" key={id}>
      <p className="practice-setting-label">{label}</p>
      <button
        id={id + "-toggle"}
        className="mui-tonal"
        onClick={() => {
          apply(!value);
          paint.value = paint.value + 1;
        }}
      >
        {t(locale, value ? "practice_voice_on" : "practice_voice_off")}
      </button>
    </div>
  );
}

export function whmBack(): void {
  resetHoldTaps();
  exitOpen.value = !exitOpen.value;
}

function tickCount() {
  if (session.phase === phaseStarting) {
    return Math.max(1, pauseSecondsFor(session));
  }
  if (session.phase === phaseHold) {
    return 60;
  }
  if (session.phase === phaseRecover) {
    return 15;
  }
  return session.maxBreaths;
}

export function WhmRunner(props: {
  android: boolean;
  minimize?: () => void;
  volume: () => Element;
  sound: () => Element;
  closeSound: () => void;
  locale: () => number;
  dark: () => boolean;
}) {
  const locale = props.locale;
  paint.value;
  const compact = inPicture.value;
  const size = compact
    ? miniPlayer.value && !systemPicture.value
      ? Math.max(1, miniSize() - (whmWaitingForBreath() ? 36 : 8))
      : Math.max(1, Math.min(viewport().width, viewport().height) - 8)
    : configOpen.value
      ? viewport().width >= 600
        ? 164
        : 108
      : Math.max(96, Math.min(328, viewport().width - 48, viewport().height - 260));
  const look = equippedLook();
  const background = look.background;
  const circleText = String(circleValue());
  const face = (
    <div
      className="practice-ring"
      id="practice-whm-circle"
      role="progressbar"
      aria-label={t(locale(), "practice_home_title_wim_hof")}
      aria-valuetext={cueText(locale()) + " " + circleText}
      aria-valuenow={Math.round(ringValue())}
      style={"width:" + String(size) + "px;height:" + String(size) + "px;"}
    >
      <BreathCircle
        size={size}
        look={look}
        value={circleValue}
        textSize={Math.min(48 / size, compact ? 0.21 : 0.14) * 300}
        radius={() => breathSize(look.curve === 1)}
        ticks={tickCount}
        progress={() => ringValue() / 100}
        dark={configOpen.value || background === 0 ? props.dark : () => background !== 3}
      />
    </div>
  );
  if (compact) {
    resetHoldTaps();
    return (
      <section
        id="practice-picture"
        className={"practice-picture practice-whm practice-number-picture" + breathTheme(background)}
      >
        <BreathBackground background={background} />
        {face}
      </section>
    );
  }
  const rounds = exitOpen.value ? completedRounds() : [];
  const speed = session.speedLevel;
  const breaths = session.maxBreaths;
  const roundsSetting = session.maxRounds;
  const pause = session.pauseSeconds;
  const progressive = session.progressiveSpeed === 1;
  const startSpeed = session.progressiveStartSpeed;
  const inOut = session.breathAnimation === animationInOut;
  const reminder = reminderInterval;
  const doubleTapSetting = doubleTap;
  const sessionView = (
    <div className={"practice-runner practice-whm" + breathTheme(background)}>
      <BreathBackground background={background} />
      <RunnerBar
        id="practice-whm"
        title={filled(t(locale(), "session_round_label"), session.round + 1)}
        locale={locale}
        back={whmBack}
        minimize={props.minimize}
        settings={() => {
          resetHoldTaps();
          detailsOpen.value = false;
          soundOpen.value = false;
          configOpen.value = true;
        }}
      />
      <div
        onPointerDown={(event) => {
          if (event.button !== 0) {
            resetHoldTaps();
          } else {
            holdPointerStart(
              Date.now(),
              event.clientX,
              event.clientY,
              doubleTap,
              !configOpen.value && whmWaitingForBreath()
            );
          }
          return false;
        }}
        onPointerMove={(event) => {
          holdPointerMove(event.clientX, event.clientY);
          return false;
        }}
        onPointerCancel={() => {
          resetHoldTaps();
          return false;
        }}
        onPinch={() => {
          resetHoldTaps();
          return false;
        }}
        onPointerUp={(event) => {
          if (
            holdPointerEnd(
              Date.now(),
              event.clientX,
              event.clientY,
              doubleTap,
              !configOpen.value && whmWaitingForBreath()
            )
          ) {
            endHold();
            return true;
          }
          return false;
        }}
        id="practice-whm-stage"
        className="practice-whm-stage"
        style={"height:" + Math.max(size, viewport().height - 250) + "px"}
      >
        {configOpen.value ? undefined : face}
      </div>
      <div className="practice-whm-action">
        <button
          id="practice-whm-breath"
          className="mui-outlined practice-breath-button"
          when={session.phase === phaseHold}
          disabled={paused.value}
          onClick={endHold}
        >
          {t(locale(), "breath_button")}
        </button>
      </div>
      <PlaybackControls
        locale={locale()}
        previousId="practice-whm-back"
        pauseId="practice-whm-pause-session"
        nextId="practice-whm-next"
        paused={paused.value}
        previous={() => seek(false)}
        toggle={() => {
          resetHoldTaps();
          paused.value = !paused.value;
          lastTime = 0;
          if (paused.value) {
            stopCues();
          }
        }}
        next={() => seek(true)}
      />
    </div>
  );
  return (
    <div>
      {sessionView}
      {exitOpen.value ? (
        <Dialog
          id="practice-whm-exit-dialog"
          open={() => exitOpen.value}
          label={() => t(locale(), "exit_session_title")}
          width={() => Math.min(360, viewport().width - 32)}
          onCancel={() => {
            exitOpen.value = false;
          }}
        >
          <h2>{t(locale(), "exit_session_title")}</h2>
          <p>
            {rounds.length > 0
              ? t(locale(), "save_completed_rounds_message")
              : t(locale(), "all_progress_lost_message")}
          </p>
          <DialogActions>
            <button
              id="practice-whm-exit-save"
              className="mui-filled"
              when={rounds.length > 0}
              onClick={() => {
                exitOpen.value = false;
                whmFinish();
              }}
            >
              {t(locale(), "save_button")}
            </button>
            <button
              id="practice-whm-exit-discard"
              className="mui-tonal"
              onClick={() => {
                stopSessionSounds();
                exitOpen.value = false;
                goHome();
              }}
            >
              {t(locale(), "exit_button")}
            </button>
            <button
              id="practice-whm-exit-cancel"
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
          id="practice-whm-config-dialog"
          scrollable={true}
          open={() => configOpen.value}
          label={() => t(locale(), "practice_configure_button")}
          width={() => Math.min(680, viewport().width - 32)}
          onCancel={() => {
            props.closeSound();
            configOpen.value = false;
          }}
        >
          <h2>{t(locale(), "practice_configure_button")}</h2>
          <SettingsBack
            id="practice-whm-config-back"
            locale={locale}
            onBack={() => {
              props.closeSound();
              configOpen.value = false;
            }}
          />
          <DialogBody>
            <div className="practice-customize whm-settings">
              {props.volume()}
              <button
                id="practice-whm-sound"
                className="mui-text whm-disclosure"
                aria-expanded={soundOpen.value}
                onClick={() => {
                  soundOpen.value = !soundOpen.value;
                }}
              >
                <span className="whm-disclosure-row">
                  <span>{t(locale(), "practice_sounds")}</span>
                  <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden={true}>
                    <path
                      d={soundOpen.value ? "M5 12L10 7L15 12" : "M5 8L10 13L15 8"}
                      stroke="currentColor"
                      fill="none"
                      stroke-width={2}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
              </button>
              {soundOpen.value ? props.sound() : undefined}
              <div className="whm-primary">
                <div className="whm-gauge">
                  {face}
                  {whmWaitingForBreath() ? (
                    <button
                      id="practice-whm-config-breathe"
                      className="mui-outlined practice-breath-button"
                      onClick={endHold}
                    >
                      {t(locale(), "breath_button")}
                    </button>
                  ) : undefined}
                </div>
                <div className="whm-values">
                  {stepper(
                    "practice-whm-speed",
                    t(locale(), "speed_label"),
                    speed,
                    1,
                    8,
                    1,
                    (value) => {
                      setNumberSetting("whm_speed", value, 1, 8);
                      session.speedLevel = value;
                      if (session.progressiveStartSpeed > value) {
                        setNumberSetting("whm_start_speed", value, 1, 8);
                        session.progressiveStartSpeed = value;
                      }
                    },
                    repaint
                  )}
                  {stepper(
                    "practice-whm-breaths",
                    t(locale(), "max_breaths_label"),
                    breaths,
                    1,
                    999,
                    5,
                    (value) => {
                      setNumberSetting("whm_breaths", value, 1, 999);
                      session.maxBreaths = value;
                    },
                    repaint
                  )}
                  {stepper(
                    "practice-whm-rounds",
                    t(locale(), "max_rounds_label"),
                    roundsSetting,
                    1,
                    12,
                    1,
                    (value) => {
                      setNumberSetting("whm_rounds", value, 1, 12);
                      session.maxRounds = value;
                    },
                    repaint
                  )}
                </div>
              </div>
              <div
                className="whm-animation"
                role="group"
                aria-label={t(locale(), "breath_animation_label")}
              >
                <p className="practice-setting-label">
                  {t(locale(), "breath_animation_label")}
                </p>
                <div className="whm-choices">
                  <button
                    id="practice-whm-linear"
                    className={!inOut ? "mui-filled" : "mui-outlined"}
                    aria-pressed={!inOut}
                    onClick={() => selectAnimation(false)}
                  >
                    <svg width={24} height={20} viewBox="0 0 24 20" aria-hidden={true}>
                      <path
                        d="M2 17L22 3"
                        fill="none"
                        stroke="currentColor"
                        stroke-width={2}
                      />
                    </svg>
                    <span>{t(locale(), "breath_animation_linear")}</span>
                  </button>
                  <button
                    id="practice-whm-in-out"
                    className={inOut ? "mui-filled" : "mui-outlined"}
                    aria-pressed={inOut}
                    onClick={() => selectAnimation(true)}
                  >
                    <svg width={24} height={20} viewBox="0 0 24 20" aria-hidden={true}>
                      <path
                        d="M2 17C14 17 10 3 22 3"
                        fill="none"
                        stroke="currentColor"
                        stroke-width={2}
                      />
                    </svg>
                    <span>{t(locale(), "breath_animation_in_out")}</span>
                  </button>
                </div>
              </div>
              <PlaybackPreference id="practice-whm-controls" locale={locale} />
              <button
                id="practice-whm-advanced"
                className="mui-text whm-disclosure"
                aria-expanded={detailsOpen.value}
                onClick={() => {
                  detailsOpen.value = !detailsOpen.value;
                }}
              >
                <span className="whm-disclosure-row">
                  <span>{t(locale(), "advanced_session_controls_label")}</span>
                  <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden={true}>
                    <path
                      d={detailsOpen.value ? "M5 12L10 7L15 12" : "M5 8L10 13L15 8"}
                      stroke="currentColor"
                      fill="none"
                      stroke-width={2}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
              </button>
              {detailsOpen.value ? (
                <div className="whm-values">
                  {stepper(
                    "practice-whm-pause",
                    t(locale(), "pause_after_round_label"),
                    pause,
                    0,
                    60,
                    1,
                    (value) => {
                      setNumberSetting("whm_pause", value, 0, 60);
                      session.pauseSeconds = value;
                    },
                    repaint
                  )}
                  {toggle(
                    locale(),
                    "practice-whm-progressive",
                    t(locale(), "progressive_speed_label"),
                    progressive,
                    (value) => {
                      setFlagSetting("whm_progressive", value);
                      session.progressiveSpeed = value ? 1 : 0;
                    }
                  )}
                  {progressive
                    ? stepper(
                        "practice-whm-start-speed",
                        t(locale(), "progressive_start_speed_label"),
                        startSpeed,
                        1,
                        Math.max(1, session.speedLevel),
                        1,
                        (value) => {
                          setNumberSetting("whm_start_speed", value, 1, 8);
                          session.progressiveStartSpeed = value;
                        },
                        repaint
                      )
                    : undefined}
                  <div className="practice-setting">
                    <p className="practice-setting-label">
                      {t(locale(), "whm_hold_reminder_label")}
                    </p>
                    <button
                      id="practice-whm-reminder"
                      className="mui-tonal"
                      onClick={() => {
                        const next = reminder === 0 ? 30 : reminder === 30 ? 60 : 0;
                        setNumberSetting("whm_reminder", next, 0, 60);
                        reminderInterval = next;
                        paint.value = paint.value + 1;
                      }}
                    >
                      {reminder === 0
                        ? t(locale(), "whm_hold_reminder_off")
                        : reminder === 30
                          ? t(locale(), "whm_hold_reminder_30s")
                          : t(locale(), "whm_hold_reminder_60s")}
                    </button>
                  </div>
                  {toggle(
                    locale(),
                    "practice-whm-double-tap",
                    t(locale(), "double_tap_to_breathe_label"),
                    doubleTapSetting,
                    (value) => {
                      setFlagSetting("whm_double_tap", value);
                      doubleTap = value;
                    }
                  )}
                </div>
              ) : undefined}
            </div>
          </DialogBody>
          <DialogActions>
            <button
              id="practice-whm-config-done"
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

export function whmProgress() {
  return { session, startedAt, remainder: clock.remainder };
}

export function whmPause() {
  resetHoldTaps();
  paused.value = true;
  stopCues();
  lastTime = 0;
}

export function whmResume() {
  paused.value = false;
  lastTime = 0;
}

export function whmRestore(data: unknown) {
  if (!matches(data, whmProgress()) || !(data.session.phase >= 0 && data.session.phase <= 4 && data.session.round >= 0 && data.session.round < data.session.results.length && data.session.maxRounds <= data.session.results.length && data.session.breathHalfTicks > 0)) return false;
  session = data.session;
  clock.remainder = data.remainder;
  startedAt = data.startedAt;
  whmPause();
  return true;
}
