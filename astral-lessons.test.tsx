import { bounds, print, viewport } from "ziran";
import { createTheme } from "ziran/mui/theme";
import { languageCodes } from "ziran/i18n/languages";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import "./practice.css";
import { t } from "./locale";
import { astralCatalogue, astralCourse } from "./runners/astral_rules";
import { AstralRunner, astralStart } from "./runners/astral";

// The lesson chooser and the lessons show only short lines, in every language.
const theme = createTheme({ mode: "light", radius: 6, buttonRadius: 20 })!;
const longest = 64;

function short(language: number, key: string): void {
  const text = t(language, key);
  if (text === "" || text === key || text.length > longest) {
    throw languageCodes[language] + " " + key + ": " + text;
  }
}

let checked = false;
function verify(): boolean {
  if (checked || !bounds("practice-astral-lesson-0")) {
    return false;
  }
  const practices = astralCatalogue()!;
  for (let language = 0; language < languageCodes.length; language++) {
    for (const practice of practices) {
      short(language, practice.descriptionKey);
      for (let point = 1; point <= 3; point++) {
        short(language, practice.guideKey + "_" + point);
      }
      for (const cue of astralCourse(practice)!.cues) {
        short(language, cue.key);
      }
    }
  }
  const second = bounds("practice-astral-lesson-1");
  if (!second || second.y + second.height > viewport().height) {
    throw "The open lesson pushes the next one off a phone screen";
  }
  print("PASS astral lessons");
  checked = true;
  return false;
}

astralStart();

export default (
  <window title="Astral lessons test" w={360} h={640}>
    <main className={theme.className + " practice"} style={theme.style} onFrame={verify}>
      <AstralRunner locale={() => 0} />
    </main>
  </window>
);
