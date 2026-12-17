import { Canvas } from "ziran/three/fiber";

// Shared with React Three Fiber. The host supplies the loaded, posed model.
// Coordinates are in metres and the orthographic zoom is pixels per metre.
type Point = [number, number, number];

export interface FigureBox {
  low: Point;
  high: Point;
  color: string;
}

export interface FigureTransform {
  position: Point;
  rotation: Point;
  scale: Point;
  camera: Point;
  target: Point;
  zoom: number;
}

// The top of the mat is the same y=0 contact plane the solver uses.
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
  let transform: { rotation: Point; scale: Point; target: Point };
  // The camera is represented by the inverse transform of the whole scene.
  // Cache the derived vectors once per solved frame, while keeping every
  // binding live for retained Canvas frames.
  function view() {
    const frame = props.frame();
    if (frame !== viewFrame) {
      viewFrame = frame;
      const x = frame.camera[0] - frame.target[0];
      const y = frame.camera[1] - frame.target[1];
      const z = frame.camera[2] - frame.target[2];
      const zoom = frame.zoom / 100;
      transform = {
        rotation: [Math.atan2(y, Math.sqrt(x * x + z * z)), -Math.atan2(x, z), 0],
        scale: [zoom, zoom, zoom],
        target: [-frame.target[0], -frame.target[1], -frame.target[2]]
      };
    }
    return transform;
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
      camera={{ position: [0, 0, 20], zoom: 100 }}
      style={{ width: props.width, height: props.height }}
      onFrame={frame}
    >
      <group rotation={view().rotation} scale={view().scale}>
        <ambientLight intensity={1.4} />
        <directionalLight position={[2, 4, 6]} intensity={1.2} />
        <group position={view().target}>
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
        </group>
      </group>
    </Canvas>
  );
}
