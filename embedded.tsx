import { App as PracticeView } from "./view";
import { connectPracticeHost, practiceAwardsIdle, startPractice } from "./state";
import { AchievementAlert, AchievementAlertPreference } from "./achievement-alert";
import { inPicture, pictureAvailable, PicturePreference, syncPicture } from "./picture-in-picture";
import { BackgroundPlaybackPreference, hideBackgroundPlayback } from "./background-playback";
import { connectPracticeSettings } from "./settings";
import type { Element } from "ziran";
import { createInstalledPractice } from "./installed";
import type { PracticeScope } from "./installed";
import type { PracticeHost } from "./host";

export type { PracticeScope } from "./installed";
export type { PracticeHost } from "./host";

export interface PracticeTabSession extends PracticeHost {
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
  const host: PracticeTabSession = createInstalledPractice(selected);
  host.preferences = preferences;
  connectPracticeSettings(host);
  host.pictureInPictureUI = {
    active: () => inPicture.value,
    hide: () => syncPicture(false),
    preference: (locale, android) =>
      pictureAvailable(android) ? <PicturePreference locale={locale} /> : undefined
  };
  host.backgroundPlaybackUI = {
    hide: hideBackgroundPlayback,
    preference: (locale, android) => android ? <BackgroundPlaybackPreference locale={locale} /> : undefined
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
