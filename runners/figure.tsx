import type { Element, Resource } from "ziran";
import { asset, assetReady } from "ziran/assets/assets";
import { modelReady, SkinnedModel, type HumanoidPose } from "ziran/three/fiber";
import type { FigureTransform } from "./scene";

// Keep VRM loading and the native animation data at the host boundary.
export interface FigureFrame extends FigureTransform {
  pose: HumanoidPose;
}

export type Wardrobe = "taichi" | "workout" | "salutation";

const files = ["assets/figure/woman.vrm", "assets/figure/man.vrm"];

// Packaged files are immutable. Keep their small resource handles across
// preparation frames, but always ask Three whether its parsed model is ready.
const handles: (Resource | undefined)[] = [undefined, undefined];

function figureAsset(character: number): Resource | undefined {
  const cached = handles[character];
  if (cached !== undefined) return cached;
  const bytes = asset(files[character]);
  handles[character] = bytes;
  return bytes;
}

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
let builtFrame: (() => FigureFrame | undefined) | undefined;

// The model stays reusable, but its frame reader owns the runner's native
// player and pose stream. A different activity may already own the model.
export function releaseFigureFrame(wardrobe: Wardrobe): void {
  if (builtWardrobe === wardrobe) builtFrame = undefined;
}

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
  built = loadFigure(character, wardrobe, () => builtFrame?.());
  builtCharacter = character;
  builtWardrobe = wardrobe;
  return built;
}

/** Start just the background file read, without copying or parsing the model. */
export function figureFileReady(character: number): boolean {
  return handles[character] !== undefined || assetReady(files[character]);
}

/** Whether the figure can be shown at once; the first calls load and read its file. */
export function figureRead(character: number): boolean {
  if (!figureFileReady(character)) {
    return false;
  }
  const bytes = figureAsset(character);
  return bytes === undefined || modelReady(bytes);
}

export function loadFigure(
  character: number,
  wardrobe: Wardrobe,
  frame: () => { pose: HumanoidPose } | undefined,
  blink?: number | (() => number),
  opacity = 1
): Element {
  const path = files[character];
  const bytes = figureAsset(character);
  if (bytes === undefined) {
    throw new Error("Practice figure model is missing: " + path);
  }
  const hidden =
    wardrobe === "taichi" ? taiChiHidden[character] : workoutHidden[character];
  return (
    <SkinnedModel
      bytes={bytes}
      hiddenMeshes={hidden}
      blink={blink}
      opacity={opacity}
      pose={() => {
        const current = frame();
        return current === undefined ? restPose : current.pose;
      }}
    />
  );
}
