// tests/banner-frames.py --breathing-only drives two complete Box cycles.
import { createTheme } from "ziran/mui/theme";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import { PatternsRunner, patternsFrame, patternsPrepare } from "./runners/patterns";
import "./practice.css";

const theme = createTheme({ mode: "dark", radius: 6, buttonRadius: 20 })!;
patternsPrepare();
export default (
  <window title="Breathing frames" w={390} h={780}>
    <main className={theme.className + " practice"} style={theme.style} onFrame={patternsFrame}>
      <PatternsRunner
        locale={() => 0}
        dark={() => true}
        sound={() => <div />}
        closeSound={() => {}}
      />
    </main>
  </window>
);
