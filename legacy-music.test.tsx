import { print } from "ziran";
import type { PracticeHost } from "./host";
import { connectPracticeSettings, numberSetting, setNumberSetting } from "./settings";
import { restoreLegacyMusic, selectedMusic } from "./music";

let user = "upgrade";
connectPracticeSettings({
  scope: () => ({ owner: "", node: "", localUser: user }),
  preferences: {
    legacySetting: (key: string) => key === "practice_music_mask" ? "2" : "3"
  }
} as unknown as PracticeHost);
function check(condition: boolean, label: string) {
  if (!condition) throw new Error(label);
}
check(selectedMusic("meditation") === 3, "old slot");
restoreLegacyMusic("meditation", 5);
check(selectedMusic("meditation") === 5, "move old choice to free slot");
restoreLegacyMusic("whm", 6);
check(selectedMusic("whm") === -1, "disabled music stays off");
check(numberSetting("practice_music_track_wim_hof", -1, -1, 18) === 6, "remember disabled choice");
setNumberSetting("practice_music_track_meditation", 0, -1, 18);
restoreLegacyMusic("meditation", 5);
check(selectedMusic("meditation") === 0, "keep explicit default");
user = "other";
check(selectedMusic("meditation") === 3, "other account unchanged");
print("PASS music slot remapping, disabled music and newer choices");

export default <window title="Legacy music settings" w={240} h={200}><main /></window>;
