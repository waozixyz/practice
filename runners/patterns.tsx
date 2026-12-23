import { PaceDisc } from "./pace-disc";
import {
  bindingFrames,
  RunnerBar,
  PlaybackControls,
  PlaybackPreference,
  SettingsBack
} from "./controls";
import { signal } from "ziran";
import { Switch } from "ziran/mui/switch";
import { viewport } from "ziran";

import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import type { Element } from "ziran";
import { now } from "ziran/time/time";
import { durationText } from "ziran/time/duration";
import { filled } from "ziran/text/format";
import {
  flagSetting,
  numberSetting,
  setFlagSetting,
  setNumberSetting
} from "../settings";
import { finishSession, goHome, saveSession } from "../state";
import { sessionMusic } from "../music";
import { t } from "../locale";
import { inPicture, PicturePractice, pictureSize } from "../picture-in-picture";
import {
  playBell,
  playBreathIn,
  playBreathOut,
  playHold,
  cueNotice,
  prepareBreathCues,
  stopCues,
  stopSessionSounds
} from "./cues";
import {
  cueExhale,
  cueHold,
  cueInhale,
  cueNone,
  phaseCue,
  phaseExhale,
  phaseHoldIn,
  phaseHoldOut,
  phaseInhale,
  stepPhase
} from "./pattern-phases";
import "../practice.css";

// The breathing patterns runner: the original four-phase circle with its
// presets, the per-second phase advance, cues on inhale and exhale (and, if asked,
// on holds) and the pause, duration and custom pattern settings.

const activity = 3;

const presetBox = 0;
const preset478 = 1;
const presetCoherent = 2;
const presetExtendedExhale = 3;
const presetCustom = 4;
const presetCount = 5;

const maxSeconds = 60;

// A breath needs an inhale and an exhale; holds may stay empty. Imported
// legacy values can still carry a zero there, so every reader clamps first.
export function patternPartMinimum(part: number): number {
  return part === phaseInhale || part === phaseExhale ? 1 : 0;
}

function clampPatternPart(part: number, value: number): number {
  return Math.min(maxSeconds, Math.max(patternPartMinimum(part), value));
}

interface PatternsState {
  preset: number;
  custom: number[];
  durationMinutes: number;
  active: boolean;
  paused: boolean;
  phase: number;
  phaseSecond: number;
  accumulator: number;
  cycle: number;
  elapsedSeconds: number;
}

let state: PatternsState = {
  preset: presetBox,
  custom: [4, 4, 4, 4],
  durationMinutes: 5,
  active: false,
  paused: false,
  phase: phaseInhale,
  phaseSecond: 0,
  accumulator: 0,
  cycle: 0,
  elapsedSeconds: 0
};

let startedAt = 0;
let lastTime = 0;

const paint = signal(0);
// Counts seconds on screen. Only live bindings read it; a tick never rebuilds.
let ticks = 0;
const exitOpen = signal(false);
const configOpen = signal(false);

const presetKeys = ["box", "478", "coherent", "extended", "custom"];

/** Sets a new session up without a sound. */
export function patternsPrepare(): void {
  const savedCustom = [
    numberSetting("patterns_custom_0", 4, 0, maxSeconds),
    numberSetting("patterns_custom_1", 4, 0, maxSeconds),
    numberSetting("patterns_custom_2", 4, 0, maxSeconds),
    numberSetting("patterns_custom_3", 4, 0, maxSeconds)
  ];
  const custom = savedCustom.map((value, part) => clampPatternPart(part, value));
  for (let part = 0; part < 4; part++) {
    if (custom[part] !== savedCustom[part]) {
      setNumberSetting("patterns_custom_" + String(part), custom[part], 0, maxSeconds);
    }
  }
  state = {
    preset: numberSetting("patterns_preset", presetBox, 0, presetCount - 1),
    custom,
    durationMinutes: numberSetting("patterns_minutes", 5, 0, 120),
    active: true,
    paused: false,
    phase: phaseInhale,
    phaseSecond: 0,
    accumulator: 0,
    cycle: 0,
    elapsedSeconds: 0
  };
  startedAt = now();
  lastTime = 0;
  exitOpen.value = false;
  configOpen.value = false;
  cueNotice.value = "";
  // Decode every cue now so none is decoded on a phase boundary.
  prepareBreathCues();
  paint.value = paint.value + 1;
}

export function patternsStart(): void {
  patternsPrepare();
  playBreathIn();
}

function ratioPart(state_: PatternsState, part: number): number {
  return patternSeconds(state_.preset, state_.custom, part);
}

export function patternSeconds(preset: number, custom: number[], part: number): number {
  if (part < 0 || part >= 4) {
    return 0;
  }
  if (preset < 0 || preset >= presetCount) {
    preset = presetBox;
  }
  let value: number;
  if (preset === presetCustom) {
    value = custom[part];
  } else if (preset === presetBox) {
    value = 4;
  } else if (preset === preset478) {
    value = part === 0 ? 4 : part === 1 ? 7 : part === 2 ? 8 : 0;
  } else if (preset === presetCoherent) {
    value = part === 0 || part === 2 ? 5 : 0;
  } else {
    value = part === 0 ? 4 : part === 2 ? 6 : 0;
  }
  if (value < 0) {
    return 0;
  }
  if (value > maxSeconds) {
    return maxSeconds;
  }
  return value;
}

// Only the clock earns practice time; this just moves between phases and
// names the sound the new phase starts with.
function movePhase(direction: number): number {
  const parts = [0, 1, 2, 3].map((part) => ratioPart(state, part));
  const next = stepPhase(state.phase, state.cycle, parts, direction);
  state.phase = next.phase;
  state.cycle = next.cycle;
  state.phaseSecond = 0;
  const held = state.phase === phaseHoldIn || state.phase === phaseHoldOut;
  return phaseCue(state.phase, held && flagSetting("patterns_hold_cue", false));
}

function playCue(cue: number): void {
  if (cue === cueInhale) {
    playBreathIn();
  } else if (cue === cueExhale) {
    playBreathOut();
  } else if (cue === cueHold) {
    playHold();
  }
}

function canStepBack(): boolean {
  return state.cycle > 0 || state.phase !== phaseInhale || state.phaseSecond > 0;
}

export function patternShowsTimer(preset: number): boolean {
  return flagSetting("patterns_timer_" + presetKeys[preset], false);
}

export function setPatternShowsTimer(preset: number, show: boolean): void {
  setFlagSetting("patterns_timer_" + presetKeys[preset], show);
}

function seekPhase(direction: number): void {
  stopCues();
  state.accumulator = 0;
  lastTime = 0;
  const cue = movePhase(direction);
  if (!state.paused) {
    playCue(cue);
  }
  paint.value++;
}

function advanceSecond(): { cue: number; completed: boolean } {
  let total = 0;
  for (let i = 0; i < 4; i++) {
    total += ratioPart(state, i);
  }
  if (total <= 0) {
    return { cue: cueNone, completed: false };
  }
  if (state.phase < phaseInhale || state.phase > phaseHoldOut) {
    state.phase = phaseInhale;
    state.phaseSecond = 0;
  }
  state.elapsedSeconds += 1;
  state.phaseSecond += 1;
  let cue = cueNone;
  if (state.phaseSecond >= ratioPart(state, state.phase)) {
    cue = movePhase(1);
  }
  const completed =
    state.durationMinutes > 0 && state.elapsedSeconds >= state.durationMinutes * 60;
  return { cue, completed };
}

function sessionDetails() {
  return {
    version: 1,
    duration_seconds: state.elapsedSeconds,
    repetitions: 0,
    start_seconds: 0,
    end_seconds: 0,
    cycles: state.cycle,
    item: presetKeys[Math.max(0, Math.min(presetCount - 1, state.preset))],
    title: ratioTitle()
  };
}

function ratioTitle(): string {
  let title = "";
  for (let i = 0; i < 4; i++) {
    title += (i === 0 ? "" : "-") + String(ratioPart(state, i));
  }
  while (title.length > 1 && title.charAt(title.length - 1) === "0") {
    title = title.substring(0, title.length - 1);
  }
  return title;
}

function patternsFinish(): void {
  stopSessionSounds();
  finishSession(activity, startedAt, [], sessionDetails(), state.elapsedSeconds >= 60);
}

export function patternsCanPicture(): boolean {
  return state.active && !state.paused && !exitOpen.value;
}

export function patternsDismissPicture(): void {
  if (state.elapsedSeconds >= 60) {
    saveSession(activity, startedAt, [], sessionDetails());
  }
  goHome();
}

export function patternsFrame(time: number): boolean {
  const held = state.paused || exitOpen.value;
  sessionMusic("patterns", state.active, held);
  if (!state.active || held) {
    lastTime = 0;
    return false;
  }
  if (lastTime === 0) {
    lastTime = time;
    return true;
  }
  const seconds = (time - lastTime) / 1000;
  lastTime = time;
  if (seconds <= 0) {
    return false;
  }
  state.accumulator += Math.min(300, seconds);
  const couldStepBack = canStepBack();
  while (state.accumulator >= 1) {
    state.accumulator -= 1;
    const result = advanceSecond();
    playCue(result.cue);
    ticks++;
    if (result.completed) {
      patternsFinish();
      playBell();
      return true;
    }
  }
  // The disc and the live text update themselves. Rebuild only when the
  // previous button becomes usable.
  if (canStepBack() !== couldStepBack) {
    paint.value = paint.value + 1;
    return true;
  }
  return false;
}

function phaseLabel(locale: () => number): string {
  const key =
    state.phase === phaseHoldIn
      ? "patterns_phase_hold_in"
      : state.phase === phaseExhale
        ? "patterns_phase_exhale"
        : state.phase === phaseHoldOut
          ? "patterns_phase_hold_out"
          : "patterns_phase_inhale";
  return t(locale(), key);
}

function phaseProgress(): number {
  const ratio = ratioPart(state, state.phase);
  return ratio > 0 ? Math.min(1, (state.phaseSecond + state.accumulator) / ratio) : 0;
}

function breathSize(): number {
  if (state.phase === phaseHoldIn) {
    return 1;
  }
  if (state.phase === phaseHoldOut) {
    return 0;
  }
  return state.phase === phaseExhale ? 1 - phaseProgress() : phaseProgress();
}

function ringValue(): number {
  let total = 0;
  let elapsed = state.phaseSecond + state.accumulator;
  for (let part = 0; part < 4; part++) {
    const seconds = ratioPart(state, part);
    total += seconds;
    if (part < state.phase) {
      elapsed += seconds;
    }
  }
  return (100 * elapsed) / Math.max(1, total);
}

function circleText(): string {
  const ratio = ratioPart(state, state.phase);
  const left = Math.max(1, ratio - state.phaseSecond);
  return String(left);
}

function timeText(): string {
  if (state.durationMinutes <= 0) {
    return durationText(state.elapsedSeconds);
  }
  const left = Math.max(0, state.durationMinutes * 60 - state.elapsedSeconds);
  return durationText(left);
}

function exitMessage(locale: () => number): string {
  return state.elapsedSeconds >= 60
    ? t(locale(), "patterns_save_elapsed_message")
    : t(locale(), "patterns_under_minute_exit_message");
}

export function setCustomPart(part: number, value: number): void {
  const clamped = clampPatternPart(part, value);
  state.custom[part] = clamped;
  setNumberSetting("patterns_custom_" + String(part), clamped, 0, maxSeconds);
  paint.value = paint.value + 1;
}

export function presetName(locale: () => number, preset: number): string {
  const key =
    preset === preset478
      ? "patterns_preset_478"
      : preset === presetCoherent
        ? "patterns_preset_coherent"
        : preset === presetExtendedExhale
          ? "patterns_preset_extended_exhale"
          : preset === presetCustom
            ? "patterns_preset_custom"
            : "patterns_preset_box";
  return t(locale(), key);
}

// Saved sessions keep the stable preset key in their item. Results render it
// with the current catalog, so every run labels its pattern by name.
export function presetItemName(locale: () => number, item: string): string {
  const index = presetKeys.indexOf(item);
  return index >= 0 ? presetName(locale, index) : "";
}

function settingRow(id: string, label: string, control: JSX.Element) {
  return (
    <div className="practice-setting" key={id}>
      <p className="practice-setting-label">{label}</p>
      {control}
    </div>
  );
}

function partStepper(id: string, part: number, value: number, locale: () => number) {
  const min = patternPartMinimum(part);
  return (
    <div className="practice-stepper" key={id}>
      <button
        id={id + "-minus"}
        className="mui-tonal"
        disabled={value <= min}
        onClick={() => {
          setCustomPart(part, Math.max(min, value - 1));
        }}
      >
        −
      </button>
      <p className="practice-setting-value">{String(value)}</p>
      <button
        id={id + "-plus"}
        className="mui-tonal"
        disabled={value >= maxSeconds}
        onClick={() => {
          setCustomPart(part, Math.min(maxSeconds, value + 1));
        }}
      >
        +
      </button>
      <p className="practice-setting-label">
        {t(
          locale(),
          part === 0
            ? "patterns_phase_inhale"
            : part === 1
              ? "patterns_phase_hold_in"
              : part === 2
                ? "patterns_phase_exhale"
                : "patterns_phase_hold_out"
        )}
      </p>
    </div>
  );
}

export function patternsBack(): void {
  exitOpen.value = !exitOpen.value;
}

export function PatternsRunner(props: {
  dark: () => boolean;
  minimize?: () => void;
  sound: () => Element;
  closeSound: () => void;
  locale: () => number;
}) {
  const locale = props.locale;
  paint.value; // The runner rebuilds on settings, pause, skip and size changes.
  const preset = state.preset;
  const duration = state.durationMinutes;
  const showTimer = patternShowsTimer(preset);
  const cycle = () =>
    filled(t(locale(), "patterns_cycle_label") + " %d", state.cycle + 1);
  const phase = () => phaseLabel(locale);
  const title =
    preset === presetBox
      ? t(locale(), "practice_home_title_patterns")
      : presetName(locale, preset);
  const compact = inPicture.value;
  const screen = viewport();
  const stageHeight = Math.max(
    112,
    Math.min(screen.height * 0.55, screen.height - 315)
  );
  const size = compact
    ? pictureSize()
    : Math.max(112, Math.min(240, screen.width - 48, Math.floor(stageHeight) - 2));
  const face = (
    <div
      id="practice-patterns-circle"
      className="practice-pattern-face"
      role="progressbar"
      aria-label={title}
      aria-valuenow={() => Math.round(ringValue())}
      aria-valuetext={() => cycle() + " · " + phase() + " " + circleText()}
      style={"width:" + String(size) + "px;height:" + String(size) + "px;"}
      onFrame={bindingFrames(() => ticks)}
    >
      <PaceDisc size={size} radius={breathSize} dark={props.dark} />
      <div
        className="practice-pattern-cue"
        style={
          "color:" +
          (props.dark() ? "#102e2b" : "#ffffff") +
          ";width:" +
          String(Math.floor(size * 0.48)) +
          "px;"
        }
      >
        {compact ? undefined : <p style="font-size:16px;">{phase}</p>}
        <p
          style={
            "font-size:" +
            String(Math.min(40, Math.floor(size * (compact ? 0.21 : 0.15)))) +
            "px;"
          }
        >
          {circleText}
        </p>
      </div>
    </div>
  );
  if (compact) {
    return (
      <div onFrame={bindingFrames(() => ticks)}>
        <PicturePractice
          title={cycle()}
          status={showTimer ? phase() + " · " + timeText() : phase()}
          picture={face}
        />
      </div>
    );
  }
  return (
    <div className="practice-runner">
      <RunnerBar
        id="practice-patterns"
        title={title}
        locale={locale}
        back={patternsBack}
        minimize={props.minimize}
        settings={() => {
          configOpen.value = true;
        }}
      />
      <div className="practice-pattern-progress" onFrame={bindingFrames(() => ticks)}>
        <div className="practice-pattern-summary">
          <p id="practice-patterns-cycle">{cycle}</p>
          {showTimer ? (
            <div id="practice-patterns-timer" className="practice-pattern-clock">
              <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden={true}>
                <circle
                  cx={12}
                  cy={12}
                  r={9}
                  fill="none"
                  stroke="currentColor"
                  stroke-width={1.8}
                />
                <path
                  d="M12 7v5l3 2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width={1.8}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <p>{timeText}</p>
            </div>
          ) : undefined}
        </div>
        <div className="practice-pattern-phases" aria-hidden={true}>
          {[phaseInhale, phaseHoldIn, phaseExhale, phaseHoldOut].map((part) =>
            ratioPart(state, part) > 0 ? (
              <span
                key={String(part)}
                className={() =>
                  part === state.phase
                    ? "current"
                    : part < state.phase
                      ? "complete"
                      : ""
                }
              />
            ) : undefined
          )}
        </div>
      </div>
      <div
        className="practice-pattern-stage"
        style={"height:" + Math.floor(stageHeight) + "px"}
      >
        {face}
      </div>
      <PlaybackControls
        locale={locale()}
        previousId="practice-patterns-back"
        pauseId="practice-patterns-pause"
        nextId="practice-patterns-skip"
        paused={state.paused}
        previous={() => seekPhase(-1)}
        toggle={() => {
          state.paused = !state.paused;
          lastTime = 0;
          if (state.paused) {
            stopCues();
          }
          paint.value++;
        }}
        next={() => seekPhase(1)}
        disablePrevious={!canStepBack()}
      />
      {exitOpen.value ? (
        <Dialog
          id="practice-patterns-exit-dialog"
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
              id="practice-patterns-exit-save"
              className="mui-filled"
              when={state.elapsedSeconds >= 60}
              onClick={() => {
                exitOpen.value = false;
                patternsFinish();
              }}
            >
              {t(locale(), "save_button")}
            </button>
            <button
              id="practice-patterns-exit-discard"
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
              id="practice-patterns-exit-cancel"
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
          id="practice-patterns-config-dialog"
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
            id="practice-patterns-config-back"
            locale={locale}
            onBack={() => {
              props.closeSound();
              configOpen.value = false;
            }}
          />
          <DialogBody>
            <div className="practice-customize">
              {props.sound()}
              <PlaybackPreference id="practice-patterns-controls" locale={locale} />
              {settingRow(
                "practice-patterns-preset",
                t(locale(), "patterns_preset_label"),
                <button
                  id="practice-patterns-preset-cycle"
                  className="mui-tonal"
                  onClick={() => {
                    const next = (preset + 1) % presetCount;
                    setNumberSetting("patterns_preset", next, 0, presetCount - 1);
                    state.preset = next;
                    paint.value = paint.value + 1;
                  }}
                >
                  {presetName(locale, preset)}
                </button>
              )}
              {settingRow(
                "practice-patterns-timer-setting",
                t(locale(), "patterns_show_timer_label"),
                <Switch
                  id="practice-patterns-show-timer"
                  label={() => t(locale(), "patterns_show_timer_label")}
                  checked={() => patternShowsTimer(state.preset)}
                  onChange={(value) => {
                    setPatternShowsTimer(state.preset, value);
                    paint.value = paint.value + 1;
                  }}
                />
              )}
              <div className="practice-custom-parts" when={preset === presetCustom}>
                <p className="practice-setting-label">
                  {t(locale(), "patterns_custom_label")}
                </p>
                {partStepper("practice-patterns-custom-0", 0, state.custom[0], locale)}
                {partStepper("practice-patterns-custom-1", 1, state.custom[1], locale)}
                {partStepper("practice-patterns-custom-2", 2, state.custom[2], locale)}
                {partStepper("practice-patterns-custom-3", 3, state.custom[3], locale)}
                <p className="practice-hint">{t(locale(), "patterns_saved_hint")}</p>
              </div>
              {settingRow(
                "practice-patterns-duration",
                t(locale(), "patterns_duration_label"),
                <div className="practice-stepper">
                  <button
                    id="practice-patterns-duration-minus"
                    className="mui-tonal"
                    disabled={duration <= 0}
                    onClick={() => {
                      const next = Math.max(0, duration - 5);
                      setNumberSetting("patterns_minutes", next, 0, 120);
                      state.durationMinutes = next;
                      paint.value = paint.value + 1;
                    }}
                  >
                    −
                  </button>
                  <p className="practice-setting-value">
                    {duration === 0
                      ? t(locale(), "patterns_duration_open")
                      : String(duration)}
                  </p>
                  <button
                    id="practice-patterns-duration-plus"
                    className="mui-tonal"
                    disabled={duration >= 120}
                    onClick={() => {
                      const next = Math.min(120, duration + 5);
                      setNumberSetting("patterns_minutes", next, 0, 120);
                      state.durationMinutes = next;
                      paint.value = paint.value + 1;
                    }}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          </DialogBody>
          <DialogActions>
            <button
              id="practice-patterns-config-done"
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
