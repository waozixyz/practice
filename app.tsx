import { readData, signal } from "ziran";
import { languageCodes } from "ziran/i18n/languages";
import { profileLanguage } from "waozi/entity/profile";
import { App as PracticeView, appearance, startExercise } from "./view";
import { practiceService, practiceServiceFrame, startPractice } from "./state";

const language = signal(0);
let deviceLanguage = 0;
let appliedLanguage = "";
let frame: (() => boolean) | undefined;

function runFrame(): boolean {
  if (frame === undefined) {
    const stored = readData<number>("entity", "language", 0);
    deviceLanguage = languageCodes[stored] === undefined ? 0 : stored;
    language.value = deviceLanguage;
    frame = startPractice();
    return true;
  }
  const changed = frame();
  const chosen = profileLanguage();
  if (chosen === appliedLanguage) {
    return changed;
  }
  appliedLanguage = chosen;
  const index = languageCodes.indexOf(chosen);
  language.value = index < 0 ? deviceLanguage : index;
  return true;
}

export function App() {
  return <PracticeView frame={runFrame} locale={() => language.value} />;
}

/** The installed link service (api 1): the identity probe plus the
    xyz.waozi.habits.links version 1 operations of the active Entity
    account. The app runtime hosts the real replica and signed sync; a
    transport forwards service requests into this export. */
export function PracticeService(request: string): string {
  if (request.startsWith("start-exercise:")) {
    return startExercise(request.slice(15))
      ? '{"status":"ok"}'
      : '{"status":"unavailable"}';
  }
  return practiceService(request);
}

/** Advance the work requested through the installed service. */
export function PracticeServiceFrame(): boolean {
  return practiceServiceFrame();
}

export default (
  <window
    title="Practice"
    w={720}
    h={760}
    bg={
      appearance.result.value.state === "ready"
        ? appearance.result.value.theme.colors.window
        : undefined
    }
  >
    <App />
  </window>
);
