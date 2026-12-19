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
let visibleWindow = true;
let screenOn = false;
let runner: string | undefined;
let hiddenSince: number | undefined;
let pausedTime = 0;

function preference(): boolean {
  preferenceRevision.value;
  return flagSetting("play_in_background", true);
}

function syncScreen(): void {
  const requested = visibleWindow && runner !== undefined;
  if (screenOn !== requested) {
    (native("window.keepScreenOn") as (enabled: boolean) => boolean)(requested);
    screenOn = requested;
  }
}

function visibility(visible: boolean, time: number): void {
  if (!visible) {
    resetHoldTaps();
  }
  visibleWindow = visible;
  syncScreen();
  const active = runner;
  if (visible) {
    if (hiddenSince !== undefined) {
      pausedTime += Math.max(0, time - hiddenSince);
      hiddenSince = undefined;
      if (active !== undefined) {
        resumeNarration();
        sessionMusic(active, true, false);
      }
    }
  } else if (active !== undefined && !preference() && hiddenSince === undefined) {
    hiddenSince = time;
    pauseNarration();
    sessionMusic(active, true, true);
  }
}

// Removing the hidden time preserves the runner and any explicit pause.
export function backgroundRunnerTime(time: number): number | undefined {
  return hiddenSince === undefined ? time - pausedTime : undefined;
}

export function syncBackgroundPlayback(active?: string, title = ""): void {
  runner = active;
  syncScreen();
  const next = active !== undefined && preference() ? title : "";
  if (configuredStatus !== next) {
    configuredStatus = next;
    const configure = native("window.backgroundPlayback") as BackgroundConfiguration;
    configure(next !== "", next, visibility);
  }
}

export function hideBackgroundPlayback(): void {
  if (configuredStatus !== undefined || screenOn) {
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
