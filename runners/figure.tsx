import type { Element } from "ziran";
import { asset } from "ziran/assets/assets";
import {
  SkinnedModel,
  type CameraProps,
  type HumanoidPose,
  type Vector3
} from "ziran/three/fiber";

// The practice figures, the woman (0) and the man (1): CC0 VRoid models in
// assets/figure, posed by the Tai Chi and Workout natives. Each practice
// shows its own wardrobe from the meshes in the same file.

export interface FigureFrame {
  pose: HumanoidPose;
  position: Vector3;
  rotation: Vector3;
  scale: Vector3;
  camera: Vector3;
  target: Vector3;
  zoom: number;
}

export type Wardrobe = "taichi" | "workout";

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

/** The camera that frames the figure on an orthographic canvas. */
export function figureCamera(frame: FigureFrame | undefined): CameraProps {
  return frame === undefined
    ? {}
    : { position: frame.camera, lookAt: frame.target, zoom: frame.zoom };
}

/** The posed figure for a character, following `frame` as it changes. */
export function figureModel(
  character: number,
  wardrobe: Wardrobe,
  frame: () => FigureFrame | undefined
): Element {
  if (built !== undefined && builtCharacter === character && builtWardrobe === wardrobe) {
    return built;
  }
  const path = files[character];
  const bytes = asset(path);
  if (bytes === undefined) {
    throw new Error("Practice figure model is missing: " + path);
  }
  const hidden = wardrobe === "taichi" ? taiChiHidden[character] : workoutHidden[character];
  built = (
    <SkinnedModel
      bytes={bytes}
      hiddenMeshes={hidden}
      pose={() => {
        const current = frame();
        return current === undefined ? restPose : current.pose;
      }}
      position={() => {
        const current = frame();
        return current === undefined ? [0, 0, 0] : current.position;
      }}
      rotation={() => {
        const current = frame();
        return current === undefined ? [0, 0, 0] : current.rotation;
      }}
      scale={() => {
        const current = frame();
        return current === undefined ? 1 : current.scale;
      }}
      visible={() => frame() !== undefined}
    />
  );
  builtCharacter = character;
  builtWardrobe = wardrobe;
  return built;
}
