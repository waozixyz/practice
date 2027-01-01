import { matches } from "../picture-progress";
import { PatternAction, PatternExitActions, canSavePattern } from "./pattern-actions";
import { PatternSession, patternDimensions } from "./pattern-session";
import { equippedLook } from "../skins";
import { BreathBackground, breathTheme } from "./breath-background";
import { BreathCircle } from "./breath-circle";
import {
  bindingFrames,
  PlaybackControls,
  PlaybackPreference,
  SettingsBack
} from "./controls";
import { signal } from "ziran";
import { PatternSettings } from "./pattern-settings";
import { PatternProgress } from "./pattern-face";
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
  canStepBack as paceCanStepBack,
  clampPatternPart,
  cueExhale,
  cueHold,
  cueInhale,
  PatternPace,
  patternBreathSize,
  patternMaxSeconds,
  patternParts,
  patternPaceStart,
  patternPhaseCountdown,
  patternRatio,
  patternRingValue,
  patternTick,
  phaseCue,
  phaseExhale,
  phaseHoldIn,
  phaseHoldOut,
  preset478,
  presetBox,
  presetCoherent,
  presetCount,
  presetCustom,
  presetExtendedExhale,
  stepPhase
} from "./pattern-phases";
import "../practice.css";

// The breathing patterns runner: the original four-phase circle with its
// presets, the per-second phase advance, cues on inhale and exhale (and, if asked,
// on holds) and the pause, duration and custom pattern settings.

const activity = 3;

interface PatternsState extends PatternPace {
  preset: number;
  custom: number[];
  /** The four part seconds of the current preset, computed once per session
   * so the frame bindings never rebuild the array. */
  parts: number[];
  durationMinutes: number;
  active: boolean;
  paused: boolean;
  accumulator: number;
}

let state: PatternsState = {
  ...patternPaceStart(),
  preset: presetBox,
  custom: [4, 4, 4, 4],
  parts: [4, 4, 4, 4],
  durationMinutes: 5,
  active: false,
  paused: false,
  accumulator: 0
};

let startedAt = 0;
let lastTime = 0;

const paint = signal(0);
// Counts seconds on screen. Only live bindings read it; a tick never rebuilds.
let ticks = 0;
const exitOpen = signal(false);
const configOpen = signal(false);

const actionColors = {
  primary: "var(--mui-primary-main)",
  onPrimary: "var(--mui-primary-contrast)",
  tonal: "var(--mui-primary-container)",
  onTonal: "var(--mui-primary-on-container)"
};
const presetKeys = ["box", "478", "coherent", "extended", "custom"];

export function savedPatternPreset(): number {
  return numberSetting("patterns_preset", presetBox, 0, presetCount - 1);
}

export function savedPatternMinutes(): number {
  return numberSetting("patterns_minutes", 5, 0, 120);
}

/** Sets a new session up without a sound. */
export function patternsPrepare(): void {
  const savedCustom = [
    numberSetting("patterns_custom_0", 4, 0, patternMaxSeconds),
    numberSetting("patterns_custom_1", 4, 0, patternMaxSeconds),
    numberSetting("patterns_custom_2", 4, 0, patternMaxSeconds),
    numberSetting("patterns_custom_3", 4, 0, patternMaxSeconds)
  ];
  const custom = savedCustom.map((value, part) => clampPatternPart(part, value));
  for (let part = 0; part < 4; part++) {
    if (custom[part] !== savedCustom[part]) {
      setNumberSetting(
        "patterns_custom_" + String(part),
        custom[part],
        0,
        patternMaxSeconds
      );
    }
  }
  const preset = savedPatternPreset();
  state = {
    ...patternPaceStart(),
    preset,
    custom,
    parts: patternParts(preset, custom),
    durationMinutes: savedPatternMinutes(),
    active: true,
    paused: false,
    accumulator: 0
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

export function patternsStart(draft?: unknown): void {
  patternsPrepare();
  if (!draft || !patternsRestore(draft)) playBreathIn();
}

function ratioPart(part: number): number {
  return state.parts[part];
}

// Only the clock earns practice time; this just moves between phases and
// names the sound the new phase starts with.
function movePhase(direction: number): number {
  const next = stepPhase(state.phase, state.cycle, state.parts, direction);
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
  return paceCanStepBack(state);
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
  return patternTick(
    state,
    state.parts,
    state.durationMinutes * 60,
    flagSetting("patterns_hold_cue", false)
  );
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
    title: patternRatio(state.parts)
  };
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

function breathSize(): number {
  return patternBreathSize(
    state.phase,
    state.phaseSecond,
    state.accumulator,
    ratioPart(state.phase)
  );
}

function ringValue(): number {
  return patternRingValue(state, state.accumulator, state.parts);
}

function circleText(): string {
  return String(patternPhaseCountdown(state.phaseSecond, ratioPart(state.phase)));
}

function timeText(): string {
  if (state.durationMinutes <= 0) {
    return durationText(state.elapsedSeconds);
  }
  const left = Math.max(0, state.durationMinutes * 60 - state.elapsedSeconds);
  return durationText(left);
}

function exitMessage(locale: () => number): string {
  return canSavePattern(state.elapsedSeconds)
    ? t(locale(), "patterns_save_elapsed_message")
    : t(locale(), "patterns_under_minute_exit_message");
}

export function setCustomPart(part: number, value: number): void {
  const clamped = clampPatternPart(part, value);
  state.custom[part] = clamped;
  state.parts = patternParts(state.preset, state.custom);
  setNumberSetting("patterns_custom_" + String(part), clamped, 0, patternMaxSeconds);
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
  const look = equippedLook();
  const background = look.background;
  const screen = viewport();
  const dimensions = patternDimensions(screen.width, screen.height);
  const size = compact
    ? pictureSize()
    : Math.min(dimensions.size, dimensions.stage - 24);
  const remaining = () =>
    patternPhaseCountdown(state.phaseSecond, ratioPart(state.phase));
  const marks = state.parts[0] + state.parts[1] + state.parts[2] + state.parts[3];
  const face = (
    <div
      onFrame={bindingFrames(() => ticks)}
      role="progressbar"
      aria-label={title}
      aria-valuenow={() => Math.round(ringValue())}
      aria-valuetext={() => cycle() + " · " + phase() + " " + circleText()}
    >
      <div id="practice-patterns-circle">
        <BreathCircle
          size={size}
          look={look}
          radius={breathSize}
          dark={background === 0 ? props.dark : () => background !== 3}
          ticks={() => marks}
          progress={() => ringValue() / 100}
          value={remaining}
          textSize={compact ? 40 : 36}
        />
      </div>
      {compact ? null : (
        <p style="margin:0;text-align:center;font-size:16px;">{phase}</p>
      )}
    </div>
  );
  if (compact) {
    return (
      <div className={breathTheme(background)} onFrame={bindingFrames(() => ticks)}>
        <BreathBackground background={background} />
        <PicturePractice
          title={cycle()}
          status={showTimer ? phase() + " · " + timeText() : phase()}
          picture={face}
        />
      </div>
    );
  }
  const sessionView = (
    <div className={"practice-runner" + breathTheme(background)}>
      <BreathBackground background={background} />
      <PatternSession
        title={title}
        color="currentColor"
        divider="var(--mui-divider)"
        labels={{
          back: t(locale(), "back_button"),
          settings: t(locale(), "practice_configure_button"),
          minimize: t(locale(), "session_minimize_button")
        }}
        back={patternsBack}
        minimize={props.minimize}
        settings={() => {
          configOpen.value = true;
        }}
        stageHeight={dimensions.stage}
        face={face}
        progress={
          <div style="width:100%;max-width:400px;" onFrame={bindingFrames(() => ticks)}>
            <PatternProgress
              cycleText={cycle}
              showTimer={showTimer}
              timeText={timeText}
              color="currentColor"
              timerStyle={{ color: "var(--mui-text-secondary)" }}
              parts={state.parts}
              phase={state.phase}
              phaseStyles={{
                current: { backgroundColor: "var(--mui-primary-main)" },
                complete: { backgroundColor: "var(--mui-primary-main)", opacity: 0.45 },
                idle: { backgroundColor: "var(--mui-divider)" }
              }}
              renderBar={(part) => (
                <span
                  key={String(part)}
                  className={() =>
                    part === state.phase
                      ? "practice-phase current"
                      : part < state.phase
                        ? "practice-phase complete"
                        : "practice-phase"
                  }
                />
              )}
            />
          </div>
        }
        controls={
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
        }
      />
    </div>
  );
  return (
    <div>
      {sessionView}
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
            <PatternExitActions
              seconds={state.elapsedSeconds}
              colors={actionColors}
              labels={{
                save: t(locale(), "save_button"),
                discard: t(locale(), "exit_button"),
                cancel: t(locale(), "cancel_button")
              }}
              onSave={() => {
                exitOpen.value = false;
                patternsFinish();
              }}
              onDiscard={() => {
                stopSessionSounds();
                exitOpen.value = false;
                goHome();
              }}
              onCancel={() => {
                exitOpen.value = false;
              }}
            />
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
              <PatternSettings
                presetName={presetName(locale, preset)}
                labels={{
                  preset: t(locale(), "patterns_preset_label"),
                  timer: t(locale(), "patterns_show_timer_label"),
                  custom: t(locale(), "patterns_custom_label"),
                  savedHint: t(locale(), "patterns_saved_hint"),
                  duration: t(locale(), "patterns_duration_label"),
                  durationOpen: t(locale(), "patterns_duration_open"),
                  phases: [
                    t(locale(), "patterns_phase_inhale"),
                    t(locale(), "patterns_phase_hold_in"),
                    t(locale(), "patterns_phase_exhale"),
                    t(locale(), "patterns_phase_hold_out")
                  ]
                }}
                theme={{
                  label: "var(--mui-text)",
                  value: "var(--mui-text)",
                  hint: "var(--mui-text-secondary)",
                  button: "var(--mui-primary-container)",
                  buttonText: "var(--mui-primary-on-container)",
                  buttonDisabled: "var(--mui-divider)",
                  buttonDisabledText: "var(--mui-text-secondary)"
                }}
                customVisible={preset === presetCustom}
                showTimer={showTimer}
                customParts={state.custom}
                durationMinutes={duration}
                onCyclePreset={() => {
                  const next = (preset + 1) % presetCount;
                  setNumberSetting("patterns_preset", next, 0, presetCount - 1);
                  state.preset = next;
                  state.parts = patternParts(next, state.custom);
                  paint.value++;
                }}
                onShowTimerChange={(value) => {
                  setPatternShowsTimer(state.preset, value);
                  paint.value++;
                }}
                onCustomPart={setCustomPart}
                onDurationChange={(next) => {
                  setNumberSetting("patterns_minutes", next, 0, 120);
                  state.durationMinutes = next;
                  paint.value++;
                }}
              />
            </div>
          </DialogBody>
          <DialogActions>
            <PatternAction
              id="practice-patterns-config-done"
              colors={actionColors}
              label={t(locale(), "done_button")}
              onPress={() => {
                props.closeSound();
                configOpen.value = false;
              }}
            />
          </DialogActions>
        </Dialog>
      ) : undefined}
    </div>
  );
}

export function patternsProgress() {
  return { state, startedAt };
}

export function patternsPause() {
  state.paused = true;
  stopCues();
  paint.value++;
  lastTime = 0;
}

export function patternsResume() {
  state.paused = false;
  paint.value++;
  lastTime = 0;
}

export function patternsRestore(data: unknown) {
  if (!matches(data, patternsProgress()) || !(data.state.phase >= 0 && data.state.phase < 4 && data.state.parts[data.state.phase] > 0 && data.state.accumulator >= 0 && data.state.accumulator < 1 && data.state.preset >= 0 && data.state.preset < presetCount)) return false;
  state = data.state;
  startedAt = data.startedAt;
  patternsPause();
  return true;
}
