import { matches } from "../picture-progress";
import {
  RunnerBar,
  PlaybackControls,
  PlaybackPreference,
  SettingsBack
} from "./controls";
import { signal, viewport } from "ziran";
import { equippedLook } from "../skins";
import { BreathBackground, breathTheme } from "./breath-background";
import { BreathCircle } from "./breath-circle";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import type { Element } from "ziran";
import { now } from "ziran/time/time";
import {
  flagSetting,
  numberSetting,
  setFlagSetting,
  setNumberSetting
} from "../settings";
import { durationLine } from "../results";
import { finishSession, goHome, saveSession } from "../state";
import { sessionMusic } from "../music";
import { t } from "../locale";
import {
  inPicture,
  PictureFinished,
  PicturePractice,
  pictureSize,
  miniPlayer,
  systemPicture
} from "../picture-in-picture";
import { playBell, stopCues, stopSessionSounds } from "./cues";
import "../practice.css";

// The meditation runner: the original quiet timer with its interval bell,
// the overtime count-up and the add-time controls, saving through the
// shared session flow.

const activity = 1;

interface MeditationState {
  duration: number;
  remaining: number;
  overtimeSeconds: number;
  overtime: boolean;
  extendControls: boolean;
  intervalBellMinutes: number;
  bellIndex: number;
  completeWaiting: boolean;
  paused: boolean;
  elapsedSeconds: number;
}

let state: MeditationState = {
  duration: 900,
  remaining: 900,
  overtimeSeconds: 0,
  overtime: true,
  extendControls: true,
  intervalBellMinutes: 0,
  bellIndex: 0,
  completeWaiting: false,
  paused: false,
  elapsedSeconds: 0
};

let startedAt = 0;
let lastTime = 0;
let remainderMs = 0;

const paint = signal(0);
const exitOpen = signal(false);
const configOpen = signal(false);

export const durationPresets = [5, 15, 30, 60, 120];
export const bellPresets = [0, 1, 2, 5, 10, 15, 30];

/** Sets a new session up without a sound. */
export function meditationPrepare(): void {
  const minutes = numberSetting("meditation_minutes", 15, 1, 240);
  state = {
    duration: minutes * 60,
    remaining: minutes * 60,
    overtimeSeconds: 0,
    overtime: flagSetting("meditation_overtime", true),
    extendControls: flagSetting("meditation_extend", true),
    intervalBellMinutes: numberSetting("meditation_bell", 0, 0, 30),
    bellIndex: 0,
    completeWaiting: false,
    paused: false,
    elapsedSeconds: 0
  };
  startedAt = now();
  lastTime = 0;
  remainderMs = 0;
  exitOpen.value = false;
  configOpen.value = false;
  paint.value = paint.value + 1;
}

export function meditationStart(draft?: unknown): void {
  meditationPrepare();
  if (!draft || !meditationRestore(draft)) playBell();
}

// The original meditation clock: whole seconds with a millisecond carry.
function advanceTime(
  remaining: number,
  carry: number,
  elapsedMs: number
): {
  remaining: number;
  elapsedSeconds: number;
  carry: number;
  completed: boolean;
} {
  const total = elapsedMs + carry;
  const elapsedSeconds = Math.floor(total / 1000);
  const newCarry = total - elapsedSeconds * 1000;
  if (elapsedSeconds <= 0) {
    return { remaining, elapsedSeconds: 0, carry: newCarry, completed: false };
  }
  if (elapsedSeconds >= remaining) {
    return { remaining: 0, elapsedSeconds, carry: newCarry, completed: true };
  }
  return {
    remaining: remaining - elapsedSeconds,
    elapsedSeconds,
    carry: newCarry,
    completed: false
  };
}

// Overtime seconds added by a step that reached or continued past 00:00.
function overtimeDelta(
  previousRemaining: number,
  stepElapsed: number,
  wasComplete: boolean
): number {
  if (!state.overtime || stepElapsed <= 0) {
    return 0;
  }
  if (wasComplete) {
    return stepElapsed;
  }
  const previous = Math.max(0, previousRemaining);
  return stepElapsed > previous ? stepElapsed - previous : 0;
}

function consumeIntervalBell(): boolean {
  if (state.intervalBellMinutes <= 0 || (state.completeWaiting && !state.overtime)) {
    return false;
  }
  const index = Math.floor(state.elapsedSeconds / (state.intervalBellMinutes * 60));
  if (index <= state.bellIndex) {
    return false;
  }
  state.bellIndex = index;
  return true;
}

function sessionDetails() {
  return {
    version: 1,
    duration_seconds: state.elapsedSeconds,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: 0,
    item: "",
    title: ""
  };
}

function meditationFinish(): void {
  stopSessionSounds();
  finishSession(activity, startedAt, [], sessionDetails(), state.elapsedSeconds >= 60);
}

export function meditationCanPicture(): boolean {
  return !state.paused && !exitOpen.value && (!state.completeWaiting || state.overtime);
}

export function meditationDismissPicture(): void {
  if (state.elapsedSeconds >= 60) {
    saveSession(activity, startedAt, [], sessionDetails());
  }
  goHome();
}

export function meditationFrame(time: number): boolean {
  const held =
    state.paused || (state.completeWaiting && !state.overtime) || exitOpen.value;
  sessionMusic("meditation", true, held);
  if (held) {
    lastTime = 0;
    return false;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const elapsedMs = Math.max(0, Math.min(300000, time - lastTime));
  lastTime = time;
  const wasComplete = state.completeWaiting;
  const step = advanceTime(wasComplete ? 0 : state.remaining, remainderMs, elapsedMs);
  remainderMs = step.carry;
  if (step.elapsedSeconds <= 0) {
    return false;
  }
  state.elapsedSeconds += step.elapsedSeconds;
  const delta = overtimeDelta(state.remaining, step.elapsedSeconds, wasComplete);
  if (wasComplete) {
    if (delta > 0) {
      state.overtimeSeconds += delta;
      if (consumeIntervalBell()) {
        playBell();
      }
    }
    paint.value = paint.value + 1;
    return true;
  }
  if (!step.completed) {
    state.remaining = step.remaining;
    if (consumeIntervalBell()) {
      playBell();
    }
    paint.value = paint.value + 1;
    return true;
  }
  return completeTimer(delta);
}

export function meditationFrameDelay(): number {
  if (state.paused || exitOpen.value || (state.completeWaiting && !state.overtime)) {
    return 1000;
  }
  return lastTime === 0 ? 0 : Math.max(0, 1000 - remainderMs);
}

function completeTimer(delta: number): boolean {
  if (!state.overtime && !state.extendControls) {
    meditationFinish();
    if (!state.paused) {
      playBell();
    }
    return true;
  }
  state.remaining = 0;
  state.completeWaiting = true;
  consumeIntervalBell();
  if (!state.paused) {
    playBell();
  }
  state.overtimeSeconds += delta;
  paint.value = paint.value + 1;
  return true;
}

// Moving the timer never changes the duration credited to the user.
function seekTimer(seconds: number): void {
  lastTime = 0;
  remainderMs = 0;
  stopCues();
  const position = state.duration - state.remaining + state.overtimeSeconds;
  const target = Math.max(0, position + seconds);
  if (target >= state.duration && !state.completeWaiting) {
    completeTimer(0);
    return;
  }
  state.remaining = Math.max(0, state.duration - target);
  state.overtimeSeconds = Math.max(0, target - state.duration);
  state.completeWaiting = state.remaining === 0;
  paint.value++;
}

function extend(minutes: number): void {
  state.duration += minutes * 60;
  state.remaining += minutes * 60;
  state.overtimeSeconds = 0;
  state.completeWaiting = false;
  paint.value = paint.value + 1;
}

function circleSeconds(): number {
  return state.completeWaiting ? state.overtimeSeconds : state.remaining;
}

// Keep seconds visible even for sessions of an hour or more.
function circleText(): string {
  const time = circleSeconds();
  const seconds = time % 60;
  return Math.floor(time / 60) + "m " + (seconds < 10 ? "0" : "") + seconds + "s";
}

function ringValue(): number {
  if (state.completeWaiting) {
    return 100;
  }
  if (state.duration <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (state.remaining / state.duration) * 100));
}

function exitMessage(locale: () => number): string {
  return state.elapsedSeconds >= 60
    ? t(locale(), "meditation_save_elapsed_message")
    : t(locale(), "meditation_under_minute_exit_message");
}

function setMinutes(minutes: number): void {
  const custom = !durationPresets.includes(minutes);
  setFlagSetting("meditation_custom_mode", custom);
  if (custom) {
    setNumberSetting("meditation_custom_minutes", minutes, 1, 240);
  }
  setNumberSetting("meditation_minutes", minutes, 1, 240);
  state.duration = minutes * 60;
  if (!state.completeWaiting) {
    state.remaining = minutes * 60;
  }
  paint.value = paint.value + 1;
}

function cycleButton(id: string, label: string, value: string, onClick: () => void) {
  return (
    <div className="practice-setting" key={id}>
      <p className="practice-setting-label">{label}</p>
      <button id={id + "-cycle"} className="mui-tonal" onClick={onClick}>
        {value}
      </button>
    </div>
  );
}

function presetIndex(presets: number[], value: number): number {
  for (let i = 0; i < presets.length; i++) {
    if (presets[i] === value) {
      return i;
    }
  }
  return -1;
}

function minutesLabel(minutes: number): string {
  return String(minutes);
}

export function meditationBack(): void {
  if (state.completeWaiting) {
    meditationFinish();
    return;
  }
  exitOpen.value = !exitOpen.value;
}

export function MeditationRunner(props: {
  dark: () => boolean;
  minimize?: () => void;
  sound: () => Element;
  closeSound: () => void;
  locale: () => number;
}) {
  const locale = props.locale;
  paint.value; // The runner repaints when the clock steps.
  const compact = inPicture.value;
  const title = t(locale(), "exercise_meditation");
  if (compact && state.completeWaiting && !state.overtime) {
    return (
      <PictureFinished
        locale={locale}
        title={title}
        primary={durationLine(locale, state.elapsedSeconds)}
      />
    );
  }
  const look = equippedLook();
  const background = look.background;
  const screen = viewport();
  const size = compact
    ? pictureSize()
    : Math.max(96, Math.min(520, screen.width, screen.height - 250));
  const face = (
    <div
      id={compact ? "practice-picture-circle" : "practice-meditation-circle"}
      role="progressbar"
      aria-label={compact ? title : t(locale(), "meditation_title")}
      aria-valuenow={() => Math.round(ringValue())}
      aria-valuetext={circleText}
      style={"width:" + size + "px;height:" + size + "px;"}
    >
      <BreathCircle
        size={size}
        look={look}
        radius={() => 1}
        ticks={() => 60}
        progress={() => ringValue() / 100}
        dark={background === 0 ? props.dark : () => background !== 3}
        value={circleSeconds}
        valueText={circleText}
        textSize={compact ? 30 : Math.min(30, 9600 / size)}
      />
    </div>
  );
  if (compact) {
    return (
      <div className={breathTheme(background)} style="position:relative;">
        <BreathBackground
          background={background}
          preview={miniPlayer.value && !systemPicture.value}
        />
        <PicturePractice
          title={title}
          status={
            state.completeWaiting ? t(locale(), "meditation_overtime_label") : undefined
          }
          picture={face}
        />
      </div>
    );
  }
  const minutes = Math.round(state.duration / 60);
  const bell = state.intervalBellMinutes;
  return (
    <div className={"practice-runner" + breathTheme(background)}>
      <BreathBackground background={background} />
      <RunnerBar
        id="practice-meditation"
        title={t(locale(), "meditation_title")}
        locale={locale}
        back={meditationBack}
        minimize={props.minimize}
        settings={() => {
          configOpen.value = true;
        }}
      />
      <div
        className="practice-circle"
        style={"height:" + Math.max(size, screen.height - 250) + "px;"}
      >
        {face}
      </div>
      <p
        className="practice-hint"
        style="position:relative;color:var(--mui-text-secondary);"
        when={state.completeWaiting && state.overtime}
      >
        {t(locale(), "meditation_overtime_label")}
      </p>
      {!state.completeWaiting || state.overtime ? (
        <PlaybackControls
          locale={locale()}
          previousId="practice-meditation-back"
          pauseId="practice-meditation-pause"
          nextId="practice-meditation-skip"
          paused={state.paused}
          previous={() => seekTimer(-15)}
          toggle={() => {
            state.paused = !state.paused;
            lastTime = 0;
            if (state.paused) {
              stopCues();
            }
            paint.value++;
          }}
          next={() => seekTimer(15)}
          timed={true}
          disablePrevious={state.remaining >= state.duration}
          disableNext={state.completeWaiting}
        />
      ) : undefined}
      <div className="practice-actions">
        <button
          id="practice-meditation-extend-1"
          className="mui-text"
          style="color:var(--mui-text);"
          when={state.extendControls}
          onClick={() => extend(1)}
        >
          +1
        </button>
        <button
          id="practice-meditation-extend-5"
          className="mui-text"
          style="color:var(--mui-text);"
          when={state.extendControls}
          onClick={() => extend(5)}
        >
          +5
        </button>
        <button
          id="practice-meditation-extend-10"
          className="mui-text"
          style="color:var(--mui-text);"
          when={state.extendControls}
          onClick={() => extend(10)}
        >
          +10
        </button>
        <button
          id="practice-meditation-finish"
          className="mui-filled"
          when={state.completeWaiting}
          onClick={meditationFinish}
        >
          {t(locale(), "finish_button")}
        </button>
      </div>
      {exitOpen.value ? (
        <Dialog
          id="practice-meditation-exit-dialog"
          open={() => exitOpen.value}
          label={() => t(locale(), "exit_session_title")}
          width={() => Math.min(360, viewport().width - 32)}
          onCancel={() => {
            exitOpen.value = false;
          }}
        >
          <h2>{t(locale(), "exit_session_title")}</h2>
          <p>{exitMessage(locale)}</p>
          <DialogActions>
            <button
              id="practice-meditation-exit-save"
              className="mui-filled"
              when={state.elapsedSeconds >= 60}
              onClick={() => {
                exitOpen.value = false;
                meditationFinish();
              }}
            >
              {t(locale(), "save_button")}
            </button>
            <button
              id="practice-meditation-exit-discard"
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
              id="practice-meditation-exit-cancel"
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
          id="practice-meditation-config-dialog"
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
            id="practice-meditation-config-back"
            locale={locale}
            onBack={() => {
              props.closeSound();
              configOpen.value = false;
            }}
          />
          <DialogBody>
            <div className="practice-customize">
              {props.sound()}
              <PlaybackPreference id="practice-meditation-controls" locale={locale} />
              {cycleButton(
                "practice-meditation-duration",
                t(locale(), "meditation_duration_setting"),
                minutesLabel(minutes),
                () => {
                  const index = presetIndex(durationPresets, minutes);
                  const next =
                    index < 0
                      ? durationPresets[0]
                      : durationPresets[(index + 1) % durationPresets.length];
                  setMinutes(next);
                }
              )}
              <div className="practice-setting">
                <p className="practice-setting-label">
                  {t(locale(), "meditation_custom_minutes")}
                </p>
                <div className="practice-stepper">
                  <button
                    id="practice-meditation-custom-minus"
                    className="mui-tonal"
                    disabled={minutes <= 1}
                    onClick={() => {
                      setMinutes(Math.max(1, minutes - 1));
                    }}
                  >
                    −
                  </button>
                  <p className="practice-setting-value">{String(minutes)}</p>
                  <button
                    id="practice-meditation-custom-plus"
                    className="mui-tonal"
                    disabled={minutes >= 240}
                    onClick={() => {
                      setMinutes(Math.min(240, minutes + 1));
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
              {cycleButton(
                "practice-meditation-bell",
                t(locale(), "meditation_interval_bell_label"),
                bell === 0
                  ? t(locale(), "meditation_interval_bell_off")
                  : minutesLabel(bell),
                () => {
                  const index = presetIndex(bellPresets, bell);
                  const next = bellPresets[(index + 1) % bellPresets.length];
                  setNumberSetting("meditation_bell", next, 0, 30);
                  state.intervalBellMinutes = next;
                  state.bellIndex = 0;
                  paint.value = paint.value + 1;
                }
              )}
              <div className="practice-setting">
                <p className="practice-setting-label">
                  {t(locale(), "meditation_overtime_label")}
                </p>
                <button
                  id="practice-meditation-overtime"
                  className="mui-tonal"
                  onClick={() => {
                    const next = !state.overtime;
                    setFlagSetting("meditation_overtime", next);
                    state.overtime = next;
                    paint.value = paint.value + 1;
                  }}
                >
                  {t(
                    locale(),
                    state.overtime ? "practice_voice_on" : "practice_voice_off"
                  )}
                </button>
              </div>
              <div className="practice-setting">
                <p className="practice-setting-label">
                  {t(locale(), "meditation_extend_controls_label")}
                </p>
                <button
                  id="practice-meditation-extend-toggle"
                  className="mui-tonal"
                  onClick={() => {
                    const next = !state.extendControls;
                    setFlagSetting("meditation_extend", next);
                    state.extendControls = next;
                    paint.value = paint.value + 1;
                  }}
                >
                  {t(
                    locale(),
                    state.extendControls ? "practice_voice_on" : "practice_voice_off"
                  )}
                </button>
              </div>
            </div>
          </DialogBody>
          <DialogActions>
            <button
              id="practice-meditation-config-done"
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

export function meditationProgress() {
  return { state, startedAt, remainderMs };
}

export function meditationPause() {
  state.paused = true;
  stopCues();
  paint.value++;
  lastTime = 0;
}

export function meditationResume() {
  state.paused = false;
  paint.value++;
  lastTime = 0;
}

export function meditationRestore(data: unknown) {
  if (!matches(data, meditationProgress()) || !(data.state.duration > 0 && data.state.remaining >= 0 && data.state.elapsedSeconds >= 0)) return false;
  state = data.state;
  remainderMs = data.remainderMs;
  startedAt = data.startedAt;
  meditationPause();
  return true;
}
