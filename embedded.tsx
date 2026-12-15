import { App as PracticeView } from "./view";
import {
  connectPracticeHost,
  goHome,
  practiceAwardsIdle,
  screen,
  startPractice
} from "./state";
import { AchievementAlert, AchievementAlertPreference } from "./achievement-alert";
import {
  systemPicture,
  pictureAvailable,
  PicturePreference,
  syncPicture
} from "./picture-in-picture";
import {
  BackgroundPlaybackPreference,
  hideBackgroundPlayback
} from "./background-playback";
import { connectPracticeSettings } from "./settings";
import type { Element } from "ziran";
import { createInstalledPractice } from "./installed";
import type { PracticeScope } from "./installed";
import type { PracticeHost } from "./host";
import { createPracticeDataRuntime } from "./runtime";
import type { LinkProvider } from "waozi/habits/links";

export {
  miniPlayer,
  miniHidden,
  miniExitOpen,
  miniSize,
  minimizePractice,
  setMiniPlayerHost,
  expandMiniPlayer
} from "./picture-in-picture";
export {
  pictureAction,
  miniExitLabel,
  practiceBack,
  practiceName,
  runningPractice,
  startExercise
} from "./view";
export type { PracticeScope } from "./installed";
export type { PracticeHost } from "./host";

export { practiceStartId } from "./home";
export { practiceAchievementApp } from "./profile-achievements";

export function practiceRunning(): boolean {
  return screen.value === "runner";
}

/** A host scroll container should reset when Practice changes screens. */
export function practiceScrollKey(): string {
  return "practice-" + screen.value;
}

export interface PracticeTabSession extends PracticeHost {
  openHome?: () => void;
  pictureInPictureUI?: {
    active: () => boolean;
    hide: () => void;
    preference: (locale: () => number, android: boolean) => Element | undefined;
  };
  backgroundPlaybackUI?: {
    hide: () => void;
    preference: (locale: () => number, android: boolean) => Element | undefined;
  };
  achievementAlertUI?: {
    preference: (locale: () => number) => Element;
    notice: (locale: () => number) => Element;
  };
}

/** The full Practice UI; the installed Practice app owns history and purchases. */
export function createPracticeTab(
  selected: () => PracticeScope | undefined,
  preferences?: PracticeHost["preferences"]
): PracticeTabSession {
  return preparePracticeTab(createInstalledPractice(selected), preferences);
}

export interface PracticeRuntime {
  session: PracticeTabSession;
  request: (envelope: string) => string;
  frame: () => boolean;
  links: LinkProvider;
}

/** Run Practice inside its host app, with no standalone installation. */
export function createPracticeRuntime(
  selected: () => PracticeScope | undefined,
  preferences?: PracticeHost["preferences"]
): PracticeRuntime {
  const runtime = createPracticeDataRuntime(selected, undefined, preferences?.ledger);
  return {
    session: preparePracticeTab(runtime.host, preferences),
    request: runtime.request,
    frame: runtime.frame,
    links: runtime.links
  };
}

function preparePracticeTab(
  host: PracticeTabSession,
  preferences: PracticeHost["preferences"]
): PracticeTabSession {
  host.preferences = preferences;
  host.openHome = goHome;
  connectPracticeSettings(host);
  host.pictureInPictureUI = {
    active: () => systemPicture.value,
    hide: () => syncPicture(false),
    preference: (locale, android) =>
      pictureAvailable(android) ? <PicturePreference locale={locale} /> : undefined
  };
  host.backgroundPlaybackUI = {
    hide: hideBackgroundPlayback,
    preference: (locale, android) =>
      android ? <BackgroundPlaybackPreference locale={locale} /> : undefined
  };
  host.achievementAlertUI = {
    preference: (locale) => (
      <AchievementAlertPreference
        locale={locale}
        enabled={host.alertPreference}
        busy={() => host.writeStatus() === "unavailable"}
        change={(enabled) => {
          host.setAlertPreference(enabled);
        }}
      />
    ),
    notice: (locale) => (
      <AchievementAlert
        inline
        locale={locale}
        enabled={host.alertPreference}
        scope={() => host.unlockContext()?.key ?? ""}
        take={() => (practiceAwardsIdle() ? host.takeAwardAlert() : undefined)}
      />
    )
  };
  return host;
}

export function App(props: { session: PracticeTabSession; locale: () => number }) {
  let frame: (() => boolean) | undefined;
  return (
    <PracticeView
      locale={props.locale}
      externalAchievementAlerts={
        props.session.preferences?.externalAchievementAlerts === true
      }
      frame={() => {
        const current = frame;
        if (current === undefined) {
          connectPracticeHost(props.session);
          const started = startPractice();
          frame = started;
          return started();
        }
        return current();
      }}
    />
  );
}
