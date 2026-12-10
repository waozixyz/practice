import { readData, signal } from "ziran";
import { App as PracticeView } from "./view";
import { startPractice } from "./state";

const language = signal(0);
let frame: (() => boolean) | undefined;

function runFrame(): boolean {
  if (frame === undefined) {
    language.value = readData("entity", "language", 0);
    frame = startPractice();
    return true;
  }
  return frame();
}

/** The embedded Practice view for a host application. The host drives
    `App` frames; the view shares the selected Entity account and the
    account-scoped `practice` replica with the standalone app. */
export function App() {
  return <PracticeView frame={runFrame} locale={() => language.value} />;
}
