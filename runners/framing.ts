import type { HumanoidPose } from "ziran/three/fiber";

// The studio's camera, in metres and pixels per metre. The four Tai Chi
// stage views and their fitting on the figure come from the course's
// camera; the workout and Sun Salutation emit their framing from their
// choreography, and every runner computes its standard camera from a
// studio view with frameCamera.

// A point in metres on the picture, following the three.js axes.
export type Point = [number, number, number];

// The studio view a choreography's framing describes: the camera line
// (a yaw about +Y with a slight downward tilt), the ground centre it
// frames, the metres of the picture's height and the height its middle
// shows.
export interface StudioView {
  yaw: number;
  tilt: number;
  center: Point;
  viewHeight: number;
  viewCenter: number;
}

// The standard camera that shows a studio view: positioned along the
// view line, aimed at the framed centre, orthographic at pixels per
// metre.
export interface FigureCamera {
  position: Point;
  lookAt: Point;
  zoom: number;
}

// The native figure record every choreography emits: the posed VRM
// figure.
export interface NativePoseFrame {
  pose: HumanoidPose;
  position: Point;
  rotation: Point;
  scale: Point;
}

// The native record with the studio view its runner's camera shows it in.
export interface NativeViewFrame extends NativePoseFrame {
  view: StudioView;
}

// The Tai Chi stage record: the posed figure with the framed foot extents
// and first facing its stage views read.
export interface NativeStageFrame extends NativePoseFrame {
  bounds: number[];
  facing: number;
}

const DEGREE = Math.PI / 180;

// The camera's axes: toward the viewer, right and up on the picture.
// +Y is up; a yaw of t faces (sin t, 0, cos t).
export function cameraAxes(
  yaw: number,
  tilt: number
): { toward: Point; right: Point; up: Point } {
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const cosTilt = Math.cos(tilt);
  const toward: Point = [sinYaw * cosTilt, Math.sin(tilt), cosYaw * cosTilt];
  const right: Point = [cosYaw, 0, -sinYaw];
  const up: Point = [
    toward[1] * right[2] - toward[2] * right[1],
    toward[2] * right[0] - toward[0] * right[2],
    toward[0] * right[1] - toward[1] * right[0]
  ];
  return { toward, right, up };
}

// A stage can pan or zoom for many frames without changing direction.
// Keep these vectors private so callers of cameraAxes still own their result.
let direction: { yaw: number; tilt: number; axes: ReturnType<typeof cameraAxes> } | undefined;
function viewAxes(yaw: number, tilt: number) {
  if (direction === undefined || direction.yaw !== yaw || direction.tilt !== tilt) {
    direction = { yaw, tilt, axes: cameraAxes(yaw, tilt) };
  }
  return direction.axes;
}

/* The studio's four Tai Chi stage views. The front stays with the
   audience; the others travel with the figure's facing. */
interface StageSpec {
  yaw: number;
  fixed: boolean;
  distance: number;
  height: number;
  target: number;
}

const VIEWS: StageSpec[] = [
  { yaw: 0, fixed: true, distance: 5.2, height: 1.35, target: 0.88 },
  { yaw: Math.PI, fixed: false, distance: 4.4, height: 1.75, target: 0.95 },
  { yaw: -Math.PI / 2, fixed: false, distance: 4.6, height: 1.2, target: 0.85 },
  { yaw: Math.PI / 4, fixed: false, distance: 4.8, height: 1.6, target: 0.85 }
];

/* The frame is fixed for the piece. Foot keys are world-space positions,
   so the timeline's foot extents determine the room needed on either
   side. The figure is seen in parallel projection along the camera's
   direction, framed a little closer than the camera would show it.
   `bounds` is the timeline's foot extents and `facing` its first key's
   facing. */
export function stageView(
  view: number,
  bounds: number[],
  facing: number,
  aspect: number
): StudioView {
  const spec = VIEWS[view];
  const yaw = spec.fixed ? spec.yaw : spec.yaw + facing;
  const tilt = Math.min(
    14 * DEGREE,
    Math.max(0, Math.atan2(spec.height - spec.target, spec.distance))
  );
  const distance = Math.max(2.5, Math.hypot(spec.distance, spec.height - spec.target));
  /* tan(17°), half of the camera's 34° field of view. */
  let viewHeight = 2 * distance * 0.30573068145866034 * 0.8;
  const viewCenter = Math.max(0.85, spec.target);
  const axes = viewAxes(yaw, tilt);
  const spanX = bounds[1] - bounds[0];
  const spanZ = bounds[3] - bounds[2];
  const width =
    1.66 + spanX * Math.abs(axes.right[0]) + spanZ * Math.abs(axes.right[2]);
  const pitchSpan = spanX * Math.abs(axes.up[0]) + spanZ * Math.abs(axes.up[2]);
  viewHeight = Math.max(viewHeight + pitchSpan, width / aspect);
  return {
    yaw,
    tilt,
    center: [(bounds[0] + bounds[1]) / 2, 0, (bounds[2] + bounds[3]) / 2],
    viewHeight,
    viewCenter
  };
}

// The pose changes independently of the camera. Keep one immutable camera
// and compare its numeric inputs, since native frames supply fresh arrays.
let lastCamera: {
  axes: ReturnType<typeof cameraAxes>;
  x: number;
  y: number;
  z: number;
  viewCenter: number;
  camera: FigureCamera;
} | undefined;

// The camera that shows a studio view in a picture `height` pixels tall:
// five metres back along the view line, aimed at the framed centre.
export function frameCamera(view: StudioView, height: number): FigureCamera {
  const axes = viewAxes(view.yaw, view.tilt);
  const zoom = height / view.viewHeight;
  const previous = lastCamera;
  if (
    previous !== undefined && previous.axes === axes && previous.camera.zoom === zoom &&
    previous.viewCenter === view.viewCenter && previous.x === view.center[0] &&
    previous.y === view.center[1] && previous.z === view.center[2]
  ) {
    return previous.camera;
  }
  const lookAt: Point = [
    view.center[0] + axes.up[0] * view.viewCenter,
    view.center[1] + axes.up[1] * view.viewCenter,
    view.center[2] + axes.up[2] * view.viewCenter
  ];
  const camera: FigureCamera = {
    position: [
      lookAt[0] + axes.toward[0] * 5,
      lookAt[1] + axes.toward[1] * 5,
      lookAt[2] + axes.toward[2] * 5
    ],
    lookAt,
    zoom
  };
  lastCamera = {
    axes, x: view.center[0], y: view.center[1], z: view.center[2],
    viewCenter: view.viewCenter, camera
  };
  return camera;
}

/* Seen from the front the figure is mirrored, so her left is on your
   left, as in a mirror. */
export function mirrorAbout(frame: { position: Point; scale: Point }, centerX: number): void {
  frame.position = [2 * centerX - frame.position[0], frame.position[1], frame.position[2]];
  frame.scale = [-frame.scale[0], frame.scale[1], frame.scale[2]];
}

// The runner's frame for a native record: its studio view turned into the
// standard camera.
export function viewFrame(
  record: NativeViewFrame,
  height: number
): {
  pose: HumanoidPose;
  position: Point;
  rotation: Point;
  scale: Point;
  camera: FigureCamera;
} {
  return {
    pose: record.pose,
    position: record.position,
    rotation: record.rotation,
    scale: record.scale,
    camera: frameCamera(record.view, height)
  };
}
