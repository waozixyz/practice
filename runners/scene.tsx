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
  position: Point;
  rotation: Point;
  scale: Point;
  camera: FigureCamera;
}

// The top of the mat, the boxes and the figure live at the world's ground
// plane; the camera frames them.
function YogaMat() {
  return (
    <group position={[0, 0, -0.09]}>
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
        <meshBasicMaterial color="#1e4243" />
      </mesh>
      <mesh position={[0, 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.72, 1.97]} />
        <meshBasicMaterial color="#2b5c5d" />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[0, 0.002, side * 0.89]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.72, 0.023]} />
            <meshBasicMaterial color="#e3b66c" />
          </mesh>
          <mesh position={[0, 0, -side * 0.032]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.72, 0.008]} />
            <meshBasicMaterial color="#f2e0b5" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// Keep the shadow on the floor as the guide turns, steps or lowers into a pose.
function GroundShadow(props: { position: Point }) {
  return (
    <group position={[props.position[0], -0.012, props.position[2]]}>
      {[0.65, 0.49, 0.33].map((radius) => (
        <mesh key={radius} rotation={[-Math.PI / 2, 0, 0]} scale={[radius, radius, 1]}>
          <circleGeometry args={[1, 40]} />
          <meshBasicMaterial color="#0b1724" transparent opacity={0.11} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

// The mat contains no pose, viewport or session bindings.
let mat: ReturnType<typeof YogaMat> | undefined;
export function yogaMat() {
  if (mat === undefined) mat = YogaMat();
  return mat;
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
  nativeResolution?: boolean;
}) {
  let displayed = props.frame();
  // The lights sit in plain world space beside the figure, like any
  // three.js studio: the old scaled studio turned its light rig with the
  // framing, but that turn canceled out of every dot(normal, light)
  // product, so the rendered look is the unrotated one. World-space
  // lighting keeps that look under the standard camera.
  function opacity() {
    return props.boxOpacity === undefined ? 1 : props.boxOpacity();
  }
  function frame() {
    if (props.active !== undefined && !props.active()) {
      return false;
    }
    const next = props.frame();
    if (next === displayed) {
      return false;
    }
    displayed = next;
    return { scene: true as const };
  }
  return (
    <Canvas
      id={props.id}
      gl={props.nativeResolution ? { antialias: false } : undefined}
      orthographic
      flat
      camera={() => props.frame().camera}
      style={{ width: props.width, height: props.height }}
      onFrame={frame}
    >
      <ambientLight color="#e2efff" intensity={1.38} />
      <directionalLight position={[-3, 4, 4]} color="#fff1df" intensity={2.05} />
      <directionalLight position={[3, 2, -4]} color="#ffcf88" intensity={1.15} />
      {props.yoga ? yogaMat() : <GroundShadow position={props.frame().position} />}
      {(props.boxes === undefined ? [] : props.boxes()).map((box, index) => (
        <mesh
          key={index}
          position={[
            (box.low[0] + box.high[0]) / 2,
            (box.low[1] + box.high[1]) / 2,
            (box.low[2] + box.high[2]) / 2
          ]}
        >
          <boxGeometry
            args={[
              box.high[0] - box.low[0],
              box.high[1] - box.low[1],
              box.high[2] - box.low[2]
            ]}
          />
          <meshLambertMaterial
            color={box.color}
            transparent={opacity() < 1}
            opacity={opacity()}
          />
        </mesh>
      ))}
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
