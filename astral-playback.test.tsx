// Run with python3 tests/minimize-button.py astral-playback. The private Xvfb
// driver taps the actual controls. Only the session clock is accelerated.
import { bounds, focus, print, setWindowBounds, viewport } from "ziran";
import { createTheme } from "ziran/mui/theme";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import { documents } from "ziran/storage/documents";
import { Banner, bannerHeight, homeBannerFrame } from "./banner";
import {
  goHome, openPractice, result, screen, snapshot, startPractice, writeStatus
} from "./state";
import { astralCatalogue, astralCourse } from "./runners/astral_rules";
import {
  astralCanPicture,
  astralFrame,
  AstralRunner,
  astralStart
} from "./runners/astral";
import "./practice.css";

if (documents("practice").read("isolated-test").text !== "1")
  throw "Use the private driver";
const theme = createTheme({ mode: "light", radius: 6, buttonRadius: 20 })!;
const lessons = astralCatalogue()!;
const pump = startPractice();
const saved: string[] = [];
let lesson = 0;
let phase = 0;
let since = Date.now();
let clock = 1000;
let desktop = false;

function box(id: string) {
  const b = bounds(id);
  if (!b || !b.width || !b.height) throw "Missing " + id;
  return b;
}

function tap(name: string) {
  const id = "practice-astral-" + name;
  const b = box(id);
  const y = Math.round(b.y + b.height / 2);
  if (y < 0 || y >= viewport().height) throw "Control offscreen " + id;
  print("CLICK " + id + " " + Math.round(b.x + b.width / 2) + " " + y);
}

function frame(time: number): boolean {
  if (lesson === lessons.length) return false;
  const updated = pump();
  const history = snapshot.value.data?.days;
  if (!history) return updated;
  const home = screen.value === "home";
  const changed = home && homeBannerFrame(time, false, false, true);
  if (Date.now() - since < 420) return changed || updated;
  const selected = lessons[lesson];
  const header = "practice-astral-lesson-" + lesson;
  if (phase === 0) {
    const spirit = box("practice-astral-spirit");
    const rest = box("practice-banner-person-astral_projection");
    for (const b of [spirit, rest]) {
      if (Math.abs(2 * b.x + b.width - viewport().width) > 3) throw "Off-center banner";
    }
    if (
      viewport().width !== (desktop ? 960 : 360) ||
      Math.abs(spirit.y + rest.y + rest.height - bannerHeight()) > 4
    ) {
      throw "Astral art must be vertically centered";
    }
    print("BANNER " + viewport().width + " " + spirit.y + " " + (rest.y + rest.height));
    openPractice("astral_projection");
    astralStart();
  } else if (phase === 1) {
    focus(header);
  } else if (phase === 2) {
    tap("lesson-" + lesson);
  } else if (phase === 3) {
    const start = box("practice-astral-choice-start");
    const title = box(header);
    if (start.y < title.y + title.height || start.y > title.y + title.height + 24) {
      throw "Start must immediately follow the selected lesson";
    }
    tap("choice-start");
  } else if (phase === 4) {
    const stage = box("practice-astral-stage");
    const pause = box("practice-astral-pause");
    if (
      !astralCanPicture() ||
      Math.abs(2 * stage.x + stage.width - viewport().width) > 2 ||
      stage.y + stage.height > pause.y ||
      pause.y + pause.height > viewport().height
    ) {
      throw "Playback scene or controls misplaced";
    }
    print("SCENE " + lesson + " " + JSON.stringify(stage));
    astralFrame(clock);
    // Fractional frame deltas add up to just over three seconds.
    for (let frame = 1; frame <= 180; frame++) {
      clock += 16.75;
      astralFrame(clock);
    }
  } else if (phase === 5) {
    tap("pause");
  } else if (phase === 6) {
    clock += 90000;
    if (astralCanPicture() || astralFrame(clock)) throw "Pause advanced playback";
    tap("skip");
  } else if (phase === 7) {
    tap("back");
  } else if (phase === 8) {
    tap("pause");
  } else if (phase === 9) {
    if (!astralCanPicture()) throw "Resume failed";
    tap("skip");
  } else if (phase === 10) {
    astralFrame(clock);
    clock += selected.duration * 1000;
    astralFrame(clock);
  } else {
    const summary = result.value;
    const skipped = astralCourse(selected)!.cues[1].second;
    if (
      !summary?.sessionId ||
      summary.item !== selected.id ||
      summary.rounds[0] !== selected.duration - skipped + 3
    ) {
      throw "Wrong playback result " + JSON.stringify(summary);
    }
    if (writeStatus.value === "unavailable") {
      if (Date.now() - since > 5000) throw "Astral save still pending";
      return updated;
    }
    const row = history.find((item) => item.id === summary.sessionId);
    if (
      writeStatus.value !== "ok" || !row || row.details.item !== selected.id ||
      row.details.duration_seconds !== summary.rounds[0] ||
      row.rounds[0] !== summary.rounds[0] || history.length !== saved.length + 1 ||
      saved.some((id) => !history.some((item) => item.id === id))
    ) throw "Wrong saved history for " + selected.id;
    saved.push(row.id);
    print(
      "PASS " +
        selected.id +
        " at " +
        viewport().width +
        "px " +
        summary.rounds[0] +
        "s"
    );
    goHome();
    lesson++;
    phase = -1;
    if (lesson === lessons.length) {
      if (desktop) print("DONE all");
      else {
        desktop = true;
        lesson = 0;
        setWindowBounds(0, 0, 960, 768);
      }
    }
  }
  phase++;
  since = Date.now();
  return true;
}

export default (
  <window title="Astral playback" w={360} h={640}>
    <main className={theme.className} style={theme.style} onFrame={frame}>
      {screen.value === "home" ? (
        <Banner
          id="astral_projection"
          practice="astral_projection"
          active
          dark={() => false}
          short={() => false}
        />
      ) : (
        <div className="practice">
          <div style="height:44px;" />
          <AstralRunner locale={() => 0} />
        </div>
      )}
    </main>
  </window>
);
