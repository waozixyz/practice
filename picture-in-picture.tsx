import { native, signal, viewport, type Element } from "ziran";
import { CircularProgress } from "ziran/mui/circular-progress";
import { Switch } from "ziran/mui/switch";
import { t } from "./locale";
import { flagSetting, practiceSettingsScope, setFlagSetting } from "./settings";

// Runners use the compact layout in both presentations. Android owns only
// the outer window and must restore the previous in-app presentation.
export const inPicture = signal(false);
export const systemPicture = signal(false);
export const miniPlayer = signal(false);
export const miniHidden = signal(false);
export const miniExitOpen = signal(false);
let checkpoint: (() => void) | undefined;
export function onPictureTransition(save: () => void) {
  checkpoint = save;
}

let minimize: (() => void) | undefined;

export function setMiniPlayerHost(show: () => void): void {
  minimize = show;
}

export function expandMiniPlayer(): void {
  if (miniPlayer.value) checkpoint?.();
  miniExitOpen.value = false;
  miniHidden.value = false;
  miniPlayer.value = false;
  inPicture.value = systemPicture.value;
}

export function miniSize(): number {
  const size = viewport();
  return Math.max(1, Math.min(156, size.width - 24, size.height - 160));
}

const preferenceRevision = signal(0);
let supported: boolean | undefined;
let enabled = false;
let primary: { label: string; run: () => void } | undefined;
let dismiss: (() => void) | undefined;

export function pictureAvailable(android: boolean): boolean {
  if (android && supported === undefined) {
    supported = (native("window.pictureInPictureAvailable") as () => boolean)();
  }
  return minimize !== undefined || (android && supported === true);
}

export function picturePreference(): boolean {
  preferenceRevision.value;
  return flagSetting("picture_in_picture", true);
}

function onPictureEvent(event: string): void {
  if (event === "action" && systemPicture.value) {
    primary?.run();
  } else if (event === "picture" && enabled && !systemPicture.value) {
    checkpoint?.();
    miniExitOpen.value = false;
    systemPicture.value = true;
    inPicture.value = true;
  } else if (event === "restore" && systemPicture.value) {
    checkpoint?.();
    systemPicture.value = false;
    inPicture.value = miniPlayer.value;
  } else if (event === "dismiss" && systemPicture.value) {
    systemPicture.value = false;
    inPicture.value = miniPlayer.value;
    const close = dismiss;
    dismiss = undefined;
    if (close !== undefined) {
      close();
    }
  }
}

export function syncPicture(
  allow: boolean,
  close?: () => void,
  action?: { label: string; run: () => void }
): void {
  const previous = primary?.label;
  primary = allow ? action : undefined;
  dismiss = allow ? close : undefined;
  if (supported === true && (allow !== enabled || previous !== primary?.label)) {
    enabled = allow;
    const configure = native("window.pictureInPicture") as (
      enabled: boolean,
      handler: (event: string) => void,
      action: string
    ) => void;
    configure(allow, onPictureEvent, primary?.label ?? "");
  }
}

// A tap on the minimize button asks to see the window. Leaving the session tab
// follows the floating preference.
export function minimizePractice(show = false): void {
  checkpoint?.();
  miniExitOpen.value = false;
  miniHidden.value = !show && !picturePreference();
  miniPlayer.value = true;
  inPicture.value = true;
}

export function enterPicture(close: () => void): void {
  syncPicture(minimize === undefined || picturePreference(), close, primary);
  if (minimize !== undefined) {
    minimizePractice(true);
    minimize();
    return;
  }
  (native("window.enterPictureInPicture") as () => boolean)();
}

export function PicturePreference(props: { locale: () => number }) {
  const label = (): string => t(props.locale(), "picture_in_picture_label");
  return (
    <div className="mui-form-label" when={practiceSettingsScope() !== undefined}>
      <Switch
        id="practice-picture-preference"
        label={label}
        checked={picturePreference}
        onChange={(value) => {
          setFlagSetting("picture_in_picture", value);
          preferenceRevision.value++;
        }}
      />
      <label htmlFor="practice-picture-preference">{label()}</label>
    </div>
  );
}

export function PicturePractice(props: {
  title: string;
  status?: string;
  picture: Element;
}) {
  return (
    <section id="practice-picture" className="practice-picture">
      <div className="practice-picture-art">{props.picture}</div>
      <p className="practice-picture-title">{props.title}</p>
      <p className="practice-picture-status" when={props.status !== undefined}>
        {props.status}
      </p>
    </section>
  );
}

export function pictureSize(): number {
  if (miniPlayer.value && !systemPicture.value) {
    return Math.max(1, miniSize() - 16);
  }
  const size = viewport();
  return Math.max(1, Math.min(size.width - 16, size.height - 44));
}

export function PictureRing(props: {
  label: string;
  value: () => number;
  text: () => string;
}) {
  const size = pictureSize();
  const text = props.text();
  return (
    <div
      className="practice-ring"
      style={"width:" + String(size) + "px;height:" + String(size) + "px;"}
    >
      <div className="practice-ring-track">
        <CircularProgress
          id="practice-picture-circle"
          label={() => props.label}
          value={props.value}
          valueText={props.text}
          size={pictureSize}
          thickness={4}
          track
        />
      </div>
      <p
        className="practice-ring-value"
        style={
          "font-size:" +
          String(Math.min(size * 0.29, (size * 1.05) / Math.max(1, text.length))) +
          "px;"
        }
      >
        {text}
      </p>
    </div>
  );
}

export function PictureFinished(props: {
  locale: () => number;
  title: string;
  primary: string;
  secondary?: string;
}) {
  return (
    <section
      id="practice-picture-results"
      className="practice-picture practice-picture-finished"
    >
      <h1>{t(props.locale(), "session_window_finished")}</h1>
      <p className="practice-picture-title">{props.title}</p>
      <p>{props.primary}</p>
      <p when={props.secondary !== undefined}>{props.secondary}</p>
    </section>
  );
}
