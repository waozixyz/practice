import { bounds } from "ziran";
import { figurePlace } from "./figure-places";
import { Canvas } from "ziran/three/fiber";
import { type FigureCamera, type Point } from "./framing";

// Shared with React Three Fiber. The host supplies the loaded, posed model.
// Coordinates are in metres and the camera zoom is pixels per metre.
export type { Point } from "./framing";

export interface FigureBox {
  low: Point;
  high: Point;
  color: string;
}

export interface FigureTransform {
  // A stream can update the same transform in place between scene paints.
  revision?: number;
  position: Point;
  rotation: Point;
  scale: Point;
  camera: FigureCamera;
}

// The top of the mat, the boxes and the figure live at the world's ground
// plane; the camera frames them.
function YogaMat() {
  return (
    <group sceneImmutable={true} position={[0, 0, -0.09]}>
      <mesh
        position={[0, -0.012, 0]}
        scale={[0.59, 1.28, 1]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[1, 48]} />
        <meshBasicMaterial
          color="#1d393a"
          transparent
          opacity={0.09}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, -0.005, 0]}>
        <boxGeometry args={[0.74, 0.01, 1.99]} />
        <meshBasicMaterial color="#2b5c5d" />
      </mesh>
      {/* The mat is nearly edge-on in Mountain. One broad woven band stays
          continuous where two narrow stripes project to fractional pixels. */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[0, 0.002, side * 0.89]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.72, 0.06]} />
          <meshBasicMaterial color="#bdac78" />
        </mesh>
      ))}
    </group>
  );
}

// Keep the shadow on the floor as the guide turns, steps or lowers into a pose.
// Only its place follows the guide. The discs never change.
let discs: ReturnType<typeof ShadowDisc>[] | undefined;
function ShadowDisc(props: { radius: number }) {
  const radius = props.radius;
  return (
    <mesh
      key={radius}
      sceneImmutable={true}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[radius, radius, 1]}
    >
      <circleGeometry args={[1, 40]} />
      <meshBasicMaterial color="#0b1724" transparent opacity={0.11} depthWrite={false} />
    </mesh>
  );
}

function GroundShadow(props: { position: Point }) {
  if (discs === undefined) {
    discs = [0.65, 0.49, 0.33].map((radius) => ShadowDisc({ radius }));
  }
  return (
    <group position={[props.position[0], -0.012, props.position[2]]}>
      {discs}
    </group>
  );
}

let lights: ReturnType<typeof studioLights> | undefined;
function studioLights() {
  return [
    <ambientLight key="fill" sceneImmutable={true} color="#e2efff" intensity={1.38} />,
    <directionalLight key="front" sceneImmutable={true} position={[-3, 4, 4]} color="#fff1df" intensity={2.05} />,
    <directionalLight key="back" sceneImmutable={true} position={[3, 2, -4]} color="#ffcf88" intensity={1.15} />
  ];
}

// The mat contains no pose, viewport or session bindings.
let mat: ReturnType<typeof YogaMat> | undefined;
export function yogaMat() {
  if (mat === undefined) mat = YogaMat();
  return mat;
}

// The wall and the bench of the workout: at most five boxes. Each keeps its place
// in the scene while it is hidden, so a box that appears needs no new page.
const boxSlots = [0, 1, 2, 3, 4];
const noBox: FigureBox = { low: [0, 0, 0], high: [1, 1, 1], color: "#000000" };

function Thing(props: {
  key?: number;
  box: () => FigureBox | undefined;
  opacity: () => number;
}) {
  const box = () => props.box() ?? noBox;
  function middle(): Point {
    const { low, high } = box();
    return [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
  }
  function size(): Point {
    const { low, high } = box();
    return [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  }
  return (
    <group suspendWhenHidden visible={props.box() !== undefined}>
      <mesh position={middle()}>
        <boxGeometry args={size()} />
        <meshLambertMaterial
          color={box().color}
          transparent={props.opacity() < 1}
          opacity={props.opacity()}
        />
      </mesh>
    </group>
  );
}

export function FigureScene(props: {
  id: string;
  width: number;
  height: number;
  frame: () => FigureTransform;
  active?: () => boolean;
  model: ReturnType<typeof Canvas>;
  boxes?: () => FigureBox[];
  boxOpacity?: () => number;
  yoga?: boolean;
  place?: number;
  poseSlot?: string;
  nativeResolution?: boolean;
}) {
  if (lights === undefined) lights = studioLights();
  const redraw = { scene: true as const };
  const style = `width:${props.width}px;height:${props.height}px`;
  // The canvas grows behind the controls. Keep the centre of the mat and guide
  // in the same slot between the breath bar and the instructions. Both camera
  // points move together so this never tilts the floor or offsets the model.
  let slot = props.poseSlot;
  let shift = 0;
  let source: FigureCamera | undefined;
  let shifted: FigureCamera | undefined;
  function camera(): FigureCamera {
    const view = props.frame().camera;
    if (!props.place) return view;
    if (source === view && shifted !== undefined) return shifted;
    source = view;
    const eye = view.position, target = view.lookAt;
    const dx = eye[0] - target[0], dz = eye[2] - target[2];
    const dy = eye[1] - target[1];
    const horizontal = Math.sqrt(dx * dx + dz * dz);
    const distance = Math.sqrt(horizontal * horizontal + dy * dy);
    const amount = shift / (view.zoom * distance);
    const x = amount * dy * dx / horizontal;
    const y = -amount * horizontal;
    const z = amount * dy * dz / horizontal;
    // Pull the orthographic eye back along its axis to include the near
    // floor at shallow angles. This does not change the projected scale.
    const back = 80 / distance - 1;
    shifted = {
      zoom: view.zoom,
      position: [eye[0] + x + back * dx, eye[1] + y + back * dy, eye[2] + z + back * dz],
      lookAt: [target[0] + x, target[1] + y, target[2] + z]
    };
    return shifted;
  }
  let displayed = props.frame();
  let revision = displayed.revision;
  // The lights sit in plain world space beside the figure, like any
  // three.js studio: the old scaled studio turned its light rig with the
  // framing, but that turn canceled out of every dot(normal, light)
  // product, so the rendered look is the unrotated one. World-space
  // lighting keeps that look under the standard camera.
  function opacity() {
    return props.boxOpacity === undefined ? 1 : props.boxOpacity();
  }
  const boxes = props.boxes;
  const things =
    boxes === undefined
      ? []
      : boxSlots.map((slot) => (
          <Thing key={slot} box={() => boxes()[slot]} opacity={opacity} />
        ));
  function frame() {
    if (props.active !== undefined && !props.active()) {
      return false;
    }
    // A prepared stage has no layout until it is mounted. Measure once per
    // canvas, after layout, so resizing and translated controls are respected.
    if (slot !== undefined) {
      const box = bounds(slot);
      if (box && box.height > 0) {
        shift = (props.height - box.height) / 2 - box.y;
        slot = undefined;
        source = undefined;
        return redraw;
      }
    }
    const next = props.frame();
    if (next === displayed && next.revision === revision) {
      return false;
    }
    displayed = next;
    revision = next.revision;
    return redraw;
  }
  return (
    <Canvas
      id={props.id}
      gl={props.nativeResolution || props.place ? { antialias: false } : undefined}
      orthographic
      flat
      camera={camera}
      style={style}
      onFrame={frame}
    >
      {lights}
      {props.place ? figurePlace(props.place) : undefined}
      {props.yoga ? yogaMat() : <GroundShadow position={props.frame().position} />}
      {things}
      <group
        position={props.frame().position}
        rotation={props.frame().rotation}
        scale={props.frame().scale}
      >
        {props.model}
      </group>
    </Canvas>
  );
}
