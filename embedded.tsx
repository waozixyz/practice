import {
  App as PracticeView,
  practiceTakeOver,
  startExercise as launchRunner
} from "./view";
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
import type { LinkProvider } from "ziran/app/links";
import type { PracticeRows } from "./runtime";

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
  practiceHandOver,
  practiceName,
  runningPractice,
  startAhead,
  startExercise
} from "./view";
export type { PracticeScope } from "./installed";
export type { PracticeHost } from "./host";

export type { PracticeRows } from "./runtime";
export { homeDialogs, practiceStartId } from "./home";
export { practiceAchievementApp } from "./profile-achievements";

export function practiceRunning(): boolean {
  return screen.value === "runner";
}

/** Start from another tab, before the hosted view has had a frame of its own. */
export function startHostedExercise(session: PracticeTabSession, key: string): boolean {
  return openHosted(session, () => launchRunner(key));
}

/** Go on with a session of practiceHandOver. False while the account is not ready yet. */
export function takeOverPractice(session: PracticeTabSession, saved: unknown): boolean {
  return openHosted(session, () => practiceTakeOver(saved));
}

function openHosted(session: PracticeTabSession, open: () => boolean): boolean {
  if (screen.value === "runner" || screen.value === "results") return false;
  const binding = session.unlockContext();
  if (!binding?.current()) return false;
  connectPracticeHost(session);
  const poll = startPractice();
  poll();
  // A change of account resets the runner. Resolve it before starting and
  // reject a request that belonged to the previous account.
  return binding.current() && session.scope() !== undefined && open();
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
  frame: (linksOnly?: boolean) => boolean;
  links: LinkProvider;
  /** The stored records of the open account, for waozi/practice/backup. */
  rows: () => PracticeRows | undefined;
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
    links: runtime.links,
    rows: runtime.rows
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
        locale={locale}
        enabled={host.alertPreference}
        scope={() => host.unlockContext()?.key ?? ""}
        take={() => (practiceAwardsIdle() ? host.takeAwardAlert() : undefined)}
        art={host.preferences?.badges?.art}
        open={(id) => host.preferences?.badges?.open(id)}
      />
    )
  };
  return host;
}

// Embedding apps report their own status with the same toast.
export { setToastLocale, toast } from "./toast";

export function App(props: { session: PracticeTabSession; locale: () => number }) {
  // Banner geometry and profile controls consult the host during layout.
  // Connect it before building the view, rather than after its first paint.
  connectPracticeHost(props.session);
  const frame = startPractice();
  return (
    <PracticeView
      locale={props.locale}
      externalAchievementAlerts={
        props.session.preferences?.externalAchievementAlerts === true
      }
      frame={frame}
    />
  );
}
