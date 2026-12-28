import { bounds, print } from "ziran";
import { documents } from "ziran/storage/documents";
import { App, startExercise, practiceBack } from "./view";
import { addHomeBackup } from "./home";
import { snapshot, startPractice } from "./state";
import { figureCharacter, figureBackground } from "./appearance";
import { editWorkout, saveWorkout } from "./runners/workout_plans";
import { defaultBlock } from "./runners/workout_rules";

const mode = documents("practice").read("recovery-test").text;
if (!mode) throw "Run tests/workout-recovery.py";
const pump = startPractice();
const restore = mode.startsWith("restore-");
const practice = restore ? mode.slice(8) : mode;
const width = practice === "workout-short" ? 720 : 390;
const tai = practice === "taichi";
const sun = practice === "sunsalutation";
const wardrobe = sun ? "salutation" : tai ? "taichi" : "workout";
const prefix = sun ? "sun" : wardrobe;
const place = sun ? 3 : tai || practice === "workout-custom" ? 2 : 1;
const pause = sun ? "practice-salutation-pause" : tai ? "practice-taichi-pause" : "workout-pause";
const stage = sun ? "practice-salutation-stage" : tai ? "practice-taichi-figure" : "workout-figure";
let step = 0;
let wait = 0;
function click(id: string) {
  const box = bounds(id);
  if (!box) throw "Missing " + id;
  print("CLICK " + id + " " + Math.round(box.x + box.width / 2) + " " + Math.round(box.y + box.height / 2));
}
function frame(): boolean {
  const changed = pump();
  if (!snapshot.value.data || step > 9) return changed;
  if (++wait < 30) return true;
  wait = 0;
  const card = "custom-" + prefix + "_character";
  if (restore) {
    if (step === 0 && (figureCharacter(wardrobe) !== 1 || figureBackground(wardrobe) !== place)) throw "Choices lost on restart";
    if (step === 0) {
      addHomeBackup([practice]);
    } else if (step === 1) {
      click("skin-shop");
    } else if (step === 2) {
      if (!bounds(card + "-1")) throw "Missing home palette";
      if (!bounds(card + "-model-0") || !bounds(card + "-model-1")) return true;
      click(card + "-0");
    } else {
      if (!bounds(card + "-0") || figureCharacter(wardrobe) !== 0) throw "Cannot switch back";
      print("DONE restored " + practice);
      step = 10;
    }
  } else if (step === 0) {
    if (mode === "workout-custom") {
      const draft = editWorkout(-1);
      if (!draft) throw "Missing draft";
      draft.plan = { name: "Practice", nodes: [defaultBlock(0)] };
      if (saveWorkout(draft) !== "saved") throw "Cannot save plan";
    }
    if (figureCharacter(wardrobe) !== 0 || figureBackground(wardrobe) !== 0) throw "Unexpected default";
    if (!startExercise(mode)) throw "Cannot start " + mode;
  } else if (step === 1) {
    if (tai) click("practice-taichi-item-0");
    else if (mode === "workout-custom") click("workout-play-0");
    else if (!bounds(pause) || bounds("skin-dialog")) throw "Timed start blocked";
  } else if (step === 2) {
    click(pause);
  } else if (step === 3) {
    click("practice-" + wardrobe + "-skins");
  } else if (step === 4) {
    if (!bounds(card + "-model-0") || !bounds(card + "-model-1")) return true;
    click(card + "-1");
  } else if (step === 5) {
    if (figureCharacter(wardrobe) !== 1) throw "Guide not saved";
    click("skin_background");
  } else if (step === 6) {
    click("skin-background-" + place);
  } else if (step === 7) {
    if (figureBackground(wardrobe) !== place) throw "Scene not saved";
    click(prefix + "-guide");
  } else if (step === 8) {
    // Capturing the newly selected scene can delay delivery of the tab click.
    if (bounds("skin-background-" + place)) return true;
    if (!bounds(card + "-1")) throw "Palette closed";
    practiceBack();
  } else {
    if (bounds(card + "-1") || !bounds(stage)) throw "Session lost";
    const image = bounds("practice-place-" + place);
    if (!image || image.width < width || image.height < 760) throw "Scene does not fill the window";
    print("DONE appearance " + mode);
  }
  step++;
  return true;
}
export default <window title="Practice workout recovery test" w={width} h={760}>
  <App frame={frame} locale={() => 0} />
</window>;
