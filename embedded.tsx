import { App as PracticeView } from "./view";
import { connectPracticeHost, startPractice } from "./state";
import { createInstalledPractice } from "./installed";
import type { PracticeScope } from "./installed";
import type { PracticeHost } from "./host";

export type { PracticeScope } from "./installed";
export type { PracticeHost } from "./host";
export type PracticeTabSession = PracticeHost;

/** The full Practice UI; the installed Practice app owns history and purchases. */
export function createPracticeTab(
  selected: () => PracticeScope | undefined,
  preferences?: { legacySetting: (key: string) => string | undefined }
): PracticeTabSession {
  const host = createInstalledPractice(selected);
  host.preferences = preferences;
  return host;
}

export function App(props: { session: PracticeTabSession; locale: () => number }) {
  let frame: (() => boolean) | undefined;
  return (
    <PracticeView
      locale={props.locale}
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
