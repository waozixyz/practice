import { resetHoldTaps } from "./runners/hold-taps";
import { native, signal } from "ziran";
import { Switch } from "ziran/mui/switch";
import { t } from "./locale";
import { pauseNarration, resumeNarration } from "./narration";
import { sessionMusic } from "./music";
import { flagSetting, practiceSettingsScope, setFlagSetting } from "./settings";

type BackgroundConfiguration = (
  enabled: boolean,
  status: string,
  visibility: (visible: boolean, time: number) => void
) => boolean;

const preferenceRevision = signal(0);
let configuredStatus: string | undefined;
let configurationRequested = false;
let visibleWindow = true;
let screenOn: boolean | undefined = false;
let runner: string | undefined;
let hiddenSince: number | undefined;
let endedAt: number | undefined;
let pausedTime = 0;
// Set once the host tells whether the app is in front. Background tabs do not, and
// may tick more than a second apart.
let reportsVisibility = false;
let frontTime: number | undefined;
const longestStep = 250;

function preference(): boolean {
  preferenceRevision.value;
  return flagSetting("play_in_background", true);
}

function syncScreen(): void {
  const requested = visibleWindow && runner !== undefined;
  if (screenOn !== requested) {
    const accepted = (native("window.keepScreenOn") as (enabled: boolean) => boolean)(
      requested
    );
    if (accepted) {
      screenOn = requested;
    }
  }
}

function visibility(visible: boolean, time: number): void {
  if (!visible) {
    resetHoldTaps();
  }
  visibleWindow = visible;
  frontTime = undefined;
  // A newly attached host can report the same visibility as its predecessor.
  // Its window flags belong to that host, so acknowledge them again.
  if (visible && runner !== undefined) {
    screenOn = undefined;
    configuredStatus = undefined;
  }
  syncScreen();
  syncHiddenPause(time);
}

function syncHiddenPause(time: number): void {
  const active = runner;
  if (visibleWindow || preference()) {
    if (hiddenSince !== undefined) {
      pausedTime += Math.max(0, time - hiddenSince);
      hiddenSince = undefined;
      if (active !== undefined) {
        resumeNarration();
        sessionMusic(active, true, false);
      }
    }
  } else if (active !== undefined && hiddenSince === undefined) {
    hiddenSince = time;
    pauseNarration();
    sessionMusic(active, true, true);
  }
}

// Removing the hidden time preserves the runner and any explicit pause.
export function backgroundRunnerTime(time: number): number | undefined {
  // Account settings can change without another OS visibility event.
  syncHiddenPause(time);
  if (hiddenSince !== undefined) {
    return undefined;
  }
  // A guided session waits for a blocked picture instead of jumping over poses and
  // voice lines. Meditation and breath holds count real time.
  if (
    reportsVisibility &&
    visibleWindow &&
    runner !== "whm" &&
    runner !== "meditation"
  ) {
    if (frontTime !== undefined) {
      pausedTime += Math.max(0, time - frontTime - longestStep);
    }
    frontTime = time;
  } else {
    frontTime = undefined;
  }
  return time - pausedTime;
}

// Turning playback off waits for Android's own thread. A frame that gives its time
// does that a second after the exercise, and not while the results open.
export function syncBackgroundPlayback(
  active?: string,
  title = "",
  time?: number
): void {
  runner = active;
  syncScreen();
  if (active !== undefined || time === undefined || !configuredStatus) {
    endedAt = undefined;
  } else {
    endedAt ??= time;
    if (time - endedAt < 1000) return;
  }
  const next = active !== undefined && preference() ? title : "";
  if (configuredStatus !== next) {
    configurationRequested = true;
    const configure = native("window.backgroundPlayback") as BackgroundConfiguration;
    if (configure(next !== "", next, visibility)) {
      configuredStatus = next;
      reportsVisibility = true;
    }
  }
}

export function hideBackgroundPlayback(): void {
  resetHoldTaps();
  if (configurationRequested || screenOn !== false) {
    syncBackgroundPlayback();
  }
}

export function BackgroundPlaybackPreference(props: { locale: () => number }) {
  const label = (): string => t(props.locale(), "play_in_background_label");
  return (
    <div className="mui-form-label" when={practiceSettingsScope() !== undefined}>
      <Switch
        id="practice-background-preference"
        label={label}
        checked={preference}
        onChange={(value) => {
          setFlagSetting("play_in_background", value);
          preferenceRevision.value++;
        }}
      />
      <label htmlFor="practice-background-preference">{label()}</label>
    </div>
  );
}
