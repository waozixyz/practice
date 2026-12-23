import type { Element } from "ziran";
import { asset, assetReady } from "ziran/assets/assets";
import { SkinnedModel, type HumanoidPose } from "ziran/three/fiber";
import type { FigureTransform } from "./scene";

// Keep VRM loading and the native animation data at the host boundary.
export interface FigureFrame extends FigureTransform {
  pose: HumanoidPose;
}

export type Wardrobe = "taichi" | "workout" | "salutation";

const files = ["assets/figure/woman.vrm", "assets/figure/man.vrm"];

// Tai Chi keeps the linen wrap with trousers; the Workout wears the
// training clothes, which include their own body.
const taiChiHidden = [
  ["PracticeSkirt", "PracticeTrainingBody"],
  ["PracticeTrainingTrousers", "PracticeTrainingBody"]
];
const workoutHidden = [
  [
    "Body.baked",
    "PracticeClothing",
    "PracticeSkirt",
    "PracticeWrapFacings",
    "PracticeTaiChiTrousers"
  ],
  ["Body.baked", "PracticeClothing", "PracticeWrapFacings"]
];

const restPose: HumanoidPose = {};

// One model is built at a time: reading a figure parses its whole file.
let built: Element | undefined;
let builtCharacter = -1;
let builtWardrobe = "";
let builtFrame: () => FigureFrame | undefined;

/** The posed figure for a character, following `frame` as it changes. */
export function figureModel(
  character: number,
  wardrobe: Wardrobe,
  frame: () => FigureFrame | undefined
): Element {
  builtFrame = frame;
  if (
    built !== undefined &&
    builtCharacter === character &&
    builtWardrobe === wardrobe
  ) {
    return built;
  }
  built = loadFigure(character, wardrobe, () => builtFrame());
  builtCharacter = character;
  builtWardrobe = wardrobe;
  return built;
}

/** Whether the figure's file is read; the first call starts reading it. */
export function figureRead(character: number): boolean {
  return assetReady(files[character]);
}

export function loadFigure(
  character: number,
  wardrobe: Wardrobe,
  frame: () => FigureFrame | undefined
): Element {
  const path = files[character];
  const bytes = asset(path);
  if (bytes === undefined) {
    throw new Error("Practice figure model is missing: " + path);
  }
  const hidden =
    wardrobe === "taichi" ? taiChiHidden[character] : workoutHidden[character];
  return (
    <SkinnedModel
      bytes={bytes}
      hiddenMeshes={hidden}
      pose={() => {
        const current = frame();
        return current === undefined ? restPose : current.pose;
      }}
    />
  );
}
