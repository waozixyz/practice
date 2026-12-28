import { bounds, print, signal } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, appearance } from "./view";
import { App as Embedded, createPracticeRuntime } from "./embedded";
import { practiceIsHosted, snapshot, startPractice } from "./state";

if (documents("practice").read("isolated-test").text !== "1") {
  throw "Run tests/minimize-button.py home-theme";
}
const pump = startPractice();
const hosted = signal(false);
const runtime = createPracticeRuntime(() => undefined);
let clicks = 0;
let initial = "";
let since = Date.now();

function verify(): boolean {
  if (clicks === 4) return false;
  const result = appearance.result.value;
  if (result.state !== "ready" || (!hosted.value && !snapshot.value.data) ||
      Date.now() - since < 900) return true;
  const button = bounds("practice-theme");
  const settings = bounds("practice-preferences");
  const stats = bounds("practice-statistics");
  const shop = bounds("skin-shop");
  if (!button || !settings || !stats || button.width < 44 || button.height < 44 ||
      button.y !== settings.y || button.x + button.width > settings.x ||
      stats.x + stats.width > button.x || (shop && shop.x + shop.width > stats.x)) {
    throw "Theme button or neighboring actions misplaced";
  }
  if (practiceIsHosted() !== hosted.value) throw "Wrong Practice layout";
  if (!initial) initial = result.theme.mode;
  if ((result.theme.mode === initial) !== (clicks % 2 === 0)) throw "Theme did not switch";
  since = Date.now();
  if (clicks === 2) {
    print(hosted.value ? "PASS hosted" : "PASS standalone");
    if (hosted.value) {
      clicks = 4;
      print("DONE all");
    } else {
      hosted.value = true;
      clicks = 0;
    }
    return true;
  }
  print("CLICK theme " + Math.round(button.x + button.width / 2) + " " +
    Math.round(button.y + button.height / 2));
  clicks++;
  return true;
}

export default (
  <window title="Practice theme" w={320} h={720}>
    <main onFrame={verify}>
      {hosted.value ? <Embedded session={runtime.session} locale={() => 0} /> :
        <App frame={pump} locale={() => 0} />}
    </main>
  </window>
);
