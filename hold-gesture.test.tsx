// Production app and runner, generated local preferences, real native input.
import { bounds, print } from "ziran";
import { App } from "./app";
import { setFlagSetting } from "./settings";
import { goHome } from "./state";
import { startExercise } from "./view";
import { whmWaitingForBreath } from "./runners/whm";

let generation = 0,
  last = "";
const ids = [
  "fixture-restart",
  "practice-home-carousel",
  "practice-whm-stage",
  "practice-whm-next",
  "practice-whm-pause-session",
  "practice-whm-breath"
];
function observe(): boolean {
  const visible: Record<
    string,
    { x: number; y: number; width: number; height: number }
  > = {};
  for (const id of ids) {
    const box = bounds(id);
    if (box && box.width > 0 && box.height > 0) visible[id] = box;
  }
  const current = JSON.stringify({
    generation,
    waiting: whmWaitingForBreath(),
    visible
  });
  if (current !== last) {
    print("HOLD_STATE " + current);
    last = current;
  }
  return false;
}
export default (
  <window title="Practice isolated hold gesture" w={720} h={850}>
    <main onFrame={observe}>
      <App />
      <button
        id="fixture-restart"
        style="position:fixed;top:0;right:0;z-index:30000"
        onClick={() => {
          goHome();
          setFlagSetting("whm_double_tap", true);
          if (!startExercise("whm")) throw "WHM did not start";
          generation++;
        }}
      >
        Restart isolated session
      </button>
    </main>
  </window>
);
