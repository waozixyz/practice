import { bounds, print, signal, viewport } from "ziran";
import { createTheme } from "ziran/mui/theme";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import { MeditationRunner, meditationPrepare } from "./runners/meditation";
import "./practice.css";

const theme = createTheme({ mode: "dark", radius: 6, buttonRadius: 20 })!;
const ready = signal(false);
let width = 0;
let height = 0;
let checked = false;
function frame(): boolean {
  const screen = viewport();
  if (screen.width !== width || screen.height !== height) {
    width = screen.width;
    height = screen.height;
    ready.value = false;
    checked = false;
    return true;
  }
  if (!ready.value) {
    meditationPrepare();
    ready.value = true;
    return true;
  }
  if (checked) return false;
  const face = bounds("practice-meditation-circle");
  const pause = bounds("practice-meditation-pause");
  const extend = bounds("practice-meditation-extend-5");
  if (!face || !pause || !extend) throw "Missing meditation controls";
  if (face.width < Math.min(width, height - 250, 500) || face.width !== face.height ||
      Math.abs(2 * face.x + face.width - width) > 2 ||
      Math.abs(2 * pause.x + pause.width - width) > 2 ||
      face.y + face.height > pause.y || extend.y + extend.height > height)
    throw "Incorrect meditation layout " + JSON.stringify(face) + JSON.stringify(pause);
  print("PASS meditation " + width + "x" + height + " face " + face.width);
  checked = true;
  return false;
}
export default (
  <window title="Meditation layout" w={360} h={716}>
    <main className={theme.className + " practice"} style={theme.style} onFrame={frame}>
      {ready.value ? <MeditationRunner
        locale={() => 0}
        dark={() => true}
        sound={() => <div />}
        closeSound={() => {}}
      /> : null}
    </main>
  </window>
);
