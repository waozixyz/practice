import { signal } from "ziran";
import { PracticeRing } from "./controls";
import { Dialog } from "ziran/ui/dialog";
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
import { sessionMusic } from "../music";
import { t } from "../locale";
import { inPicture, PicturePractice, PictureRing } from "../picture-in-picture";
import { emptyDetails } from "../sessions";
import { stepper } from "./controls";
import { playBell, playBreathIn, playBreathOut, stopSessionSounds } from "./cues";
import {
  animationInOut,
  animationLinear,
  breathEndHold,
  breathProgress,
  breathSessionInit,
  breathStep,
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
let clockRemainder = 0;
let reminderInterval = 0;
let doubleTap = false;
let advanced = false;
const paused = signal(false);

const paint = signal(0);
const exitOpen = signal(false);
const configOpen = signal(false);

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
  advanced = flagSetting("advanced_session_controls", false);
  paused.value = false;
}

export function whmStart(): void {
  session = breathSessionInit();
  configure();
  startedAt = now();
  lastTime = 0;
  clockRemainder = 0;
  exitOpen.value = false;
  configOpen.value = false;
  paint.value = paint.value + 1;
}

export function whmCanPicture(): boolean {
  return session.completed === 0 && !exitOpen.value && !configOpen.value;
}

export function whmDismissPicture(): void {
  const rounds = completedRounds();
  if (rounds.length > 0) {
    saveSession(activity, startedAt, rounds, emptyDetails());
  }
  goHome();
}

export function whmFrame(time: number): boolean {
  const held = exitOpen.value || paused.value || configOpen.value;
  sessionMusic("whm", session.completed === 0, held);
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
  const step = clockAdvance(seconds, clockRemainder);
  clockRemainder = step.remainder;
  for (let i = 0; i < step.ticks; i++) {
    const cue = breathStep(session, reminderInterval);
    if (cue.cue === 1) {
      playBreathIn();
    }
    if (cue.cue === 2) {
      playBreathOut();
    }
    if (cue.heldReminder) {
      playBell();
    }
    if (cue.completed) {
      stopSessionSounds();
      playBell();
      whmFinish();
      return true;
    }
  }
  if (step.ticks > 0) {
    paint.value = paint.value + 1;
  }
  return step.ticks > 0;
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
  stopSessionSounds();
  clockRemainder = 0;
  lastTime = 0;
  breathSeek(session, forward);
  if (session.completed) {
    whmFinish();
  }
  paint.value++;
}

function endHold(): void {
  if (session.phase === 2) {
    breathEndHold(session);
    paint.value = paint.value + 1;
  }
}

function circleText(): string {
  if (session.phase === 0) {
    const left = pauseSecondsFor(session) - Math.floor(session.sectick / 60);
    return String(Math.max(0, left));
  }
  if (session.phase === 4) {
    return "";
  }
  return String(session.count);
}

function ringValue(): number {
  if (session.phase === 1) {
    return breathProgress(session);
  }
  if (session.phase === 2) {
    return 100;
  }
  return 0;
}

function holdHint(locale: () => number): string {
  return session.phase === 2
    ? filled(t(locale(), "notification_hold_seconds"), session.count)
    : "";
}

const repaint = (): void => {
  paint.value = paint.value + 1;
};

function toggle(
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
        {value ? "On" : "Off"}
      </button>
    </div>
  );
}

export function WhmRunner(props: { locale: () => number }) {
  const locale = props.locale;
  paint.value; // The runner repaints when the machine steps.
  if (inPicture.value) {
    const title = t(locale(), "exercise_wim_hof");
    return (
      <PicturePractice
        title={title}
        picture={<PictureRing label={title} value={ringValue} text={circleText} />}
      />
    );
  }
  const rounds = completedRounds();
  const speed = session.speedLevel;
  const breaths = session.maxBreaths;
  const roundsSetting = session.maxRounds;
  const pause = session.pauseSeconds;
  const progressive = session.progressiveSpeed === 1;
  const startSpeed = session.progressiveStartSpeed;
  const inOut = session.breathAnimation === animationInOut;
  const reminder = reminderInterval;
  const doubleTapSetting = doubleTap;
  return (
    <div className="practice-runner">
      <div className="practice-heading">
        <button
          id="practice-whm-exit"
          className="mui-text"
          onClick={() => {
            exitOpen.value = true;
          }}
        >
          {t(locale(), "back_button")}
        </button>
        <button
          id="practice-whm-config"
          className="mui-text"
          onClick={() => {
            configOpen.value = true;
          }}
        >
          {t(locale(), "practice_configure_button")}
        </button>
      </div>
      <p className="practice-round-label">
        {filled(t(locale(), "session_round_label"), session.round + 1)}
      </p>
      <div
        className="practice-circle"
        onClick={(event) => {
          if (doubleTapSetting && event.detail === 2) {
            endHold();
            return true;
          }
          return false;
        }}
      >
        <PracticeRing
          id="practice-whm-circle"
          label={() => t(locale(), "practice_home_title_wim_hof")}
          value={ringValue}
          valueText={() => circleText()}
        />
      </div>
      <p className="practice-hint" when={holdHint(locale) !== ""}>
        {holdHint(locale)}
      </p>
      <p className="practice-hint" when={session.phase === 2 && doubleTapSetting}>
        {t(locale(), "double_tap_to_breathe_hint")}
      </p>
      <button
        id="practice-whm-breath"
        className="mui-filled practice-breath-button"
        when={session.phase === 2}
        onClick={endHold}
      >
        {t(locale(), "breath_button")}
      </button>
      <div className="practice-actions" when={advanced}>
        <button
          className="mui-tonal"
          id="practice-whm-back"
          onClick={() => seek(false)}
        >
          {t(locale(), "back_button")}
        </button>
        <button
          className="mui-filled"
          id="practice-whm-pause-session"
          onClick={() => {
            paused.value = !paused.value;
            lastTime = 0;
            if (paused.value) {
              stopSessionSounds();
            }
          }}
        >
          {t(locale(), paused.value ? "patterns_resume_button" : "pause_button")}
        </button>
        <button className="mui-tonal" id="practice-whm-next" onClick={() => seek(true)}>
          {t(locale(), "skip_button")}
        </button>
      </div>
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
        <div className="practice-dialog-actions">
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
        </div>
      </Dialog>
      <Dialog
        id="practice-whm-config-dialog"
        open={() => configOpen.value}
        label={() => t(locale(), "practice_configure_button")}
        width={() => Math.min(420, viewport().width - 32)}
        onCancel={() => {
          configOpen.value = false;
        }}
      >
        <h2>{t(locale(), "practice_configure_button")}</h2>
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
          "practice-whm-progressive",
          t(locale(), "progressive_speed_label"),
          progressive,
          (value) => {
            setFlagSetting("whm_progressive", value);
            session.progressiveSpeed = value ? 1 : 0;
          }
        )}
        {stepper(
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
        )}
        <div className="practice-setting">
          <p className="practice-setting-label">
            {t(locale(), "breath_animation_label")}
          </p>
          <button
            id="practice-whm-animation"
            className="mui-tonal"
            onClick={() => {
              const next = inOut ? animationLinear : animationInOut;
              setFlagSetting("whm_in_out", next === animationInOut);
              session.breathAnimation = next;
              paint.value = paint.value + 1;
            }}
          >
            {inOut
              ? t(locale(), "breath_animation_in_out")
              : t(locale(), "breath_animation_linear")}
          </button>
        </div>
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
          "practice-whm-double-tap",
          t(locale(), "double_tap_to_breathe_label"),
          doubleTapSetting,
          (value) => {
            setFlagSetting("whm_double_tap", value);
            doubleTap = value;
          }
        )}
        <div className="practice-dialog-actions">
          <button
            id="practice-whm-config-done"
            className="mui-filled"
            onClick={() => {
              configOpen.value = false;
            }}
          >
            {t(locale(), "done_button")}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
