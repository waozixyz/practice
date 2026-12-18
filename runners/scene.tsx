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
          color="#496b64"
          transparent
          opacity={0.09}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, -0.005, 0]}>
        <boxGeometry args={[0.74, 0.01, 1.99]} />
        <meshBasicMaterial color="#90bfb2" />
      </mesh>
      <mesh position={[0, 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.72, 1.97]} />
        <meshBasicMaterial color="#bbdcd0" />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[0, 0.002, side * 0.89]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.72, 0.023]} />
            <meshBasicMaterial color="#7dafaa" />
          </mesh>
          <mesh position={[0, 0, -side * 0.032]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.72, 0.008]} />
            <meshBasicMaterial color="#fff6da" />
          </mesh>
        </group>
      ))}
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
}) {
  let displayed = props.frame();
  let viewFrame: FigureTransform | undefined;
  let rig: { rotation: Point; scale: number } = { rotation: [0, 0, 0], scale: 1 };
  // The lights ride the studio rig's turn to the view line, exactly as the
  // old inverse-camera group did: rotated to the view line and scaled with
  // the scene zoom (zoom/100), so the lights sit at the same world distance
  // the old scaled studio kept, and the directional light's normalized
  // direction is unchanged by the uniform scale. The scene itself sits in
  // world space under the standard camera.
  function viewRig() {
    const frame = props.frame();
    if (frame !== viewFrame) {
      viewFrame = frame;
      const x = frame.camera.position[0] - frame.camera.lookAt[0];
      const y = frame.camera.position[1] - frame.camera.lookAt[1];
      const z = frame.camera.position[2] - frame.camera.lookAt[2];
      rig = {
        rotation: [
          Math.atan2(y, Math.sqrt(x * x + z * z)),
          -Math.atan2(x, z),
          0
        ],
        scale: frame.camera.zoom / 100
      };
    }
    return rig;
  }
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
      orthographic
      flat
      camera={() => props.frame().camera}
      style={{ width: props.width, height: props.height }}
      onFrame={frame}
    >
      <group rotation={viewRig().rotation} scale={viewRig().scale}>
        <ambientLight intensity={1.4} />
        <directionalLight position={[2, 4, 6]} intensity={1.2} />
      </group>
      {props.yoga ? <YogaMat /> : null}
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
