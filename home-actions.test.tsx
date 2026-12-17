import { bounds, print, viewport } from "ziran";
import { createTheme } from "ziran/mui/theme";
import { t } from "./locale";
import { languageCodes } from "ziran/i18n/languages";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import "./practice.css";
import { PracticeOffer } from "./downloads";
const theme = createTheme({ mode: "dark", radius: 6, buttonRadius: 6 })!;
const languages = ["en", "es", "fr", "de", "pt"];
let checkedWidth = 0;
function verify() {
  const width = viewport().width;
  if (checkedWidth === width) return false;
  for (const code of languages) {
    const start = bounds("practice-start-whm-" + code);
    const customize = bounds("practice-customize-whm-" + code);
    if (!start || !customize) return false;
    if (
      Math.abs(start.y - customize.y) > 1 ||
      start.height !== customize.height ||
      start.height < 48 ||
      start.width < 100 ||
      customize.width < 100 ||
      start.x + start.width > customize.x + 1 ||
      customize.x + customize.width > width
    )
      throw "Practice actions must stay side by side within the viewport";
  }
  print("PASS actions " + width);
  checkedWidth = width;
  return false;
}
export default (
  <window title="Practice action layout test" w={320} h={600}>
    <main
      className={theme.className + " practice practice-home-screen"}
      style={theme.style}
      onFrame={verify}
    >
      <section className="practice-home">
        {languages.map((code) => (
          <div className="practice-offer" key={code}>
            <PracticeOffer
              id={"whm-" + code}
              practice="whm"
              locale={() => languageCodes.indexOf(code)}
              label={() => t(languageCodes.indexOf(code), "practice_start_button")}
              start={() => {}}
            />
          </div>
        ))}
      </section>
    </main>
  </window>
);
