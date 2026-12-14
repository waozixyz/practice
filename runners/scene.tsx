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
  frame: FigureTransform;
  model: ReturnType<typeof Canvas>;
  boxes?: FigureBox[];
  boxOpacity?: number;
  yoga?: boolean;
}) {
  const frame = props.frame;
  const target = frame.target;
  const camera = frame.camera;
  const opacity = props.boxOpacity ?? 1;
  // Fiber creates its default camera when the Canvas mounts. Express the
  // changing view as an inverse camera transform on the whole scene so a
  // change of angle or zoom also works on an already mounted canvas.
  const x = camera[0] - target[0];
  const y = camera[1] - target[1];
  const z = camera[2] - target[2];
  const yaw = Math.atan2(x, z);
  const tilt = Math.atan2(y, Math.sqrt(x * x + z * z));
  const scale = frame.zoom / 100;
  return (
    <Canvas
      id={props.id}
      orthographic
      flat
      camera={{ position: [0, 0, 20], zoom: 100 }}
      style={{ width: props.width, height: props.height }}
    >
      <group rotation={[tilt, -yaw, 0]} scale={[scale, scale, scale]}>
        <ambientLight intensity={1.4} />
        <directionalLight position={[2, 4, 6]} intensity={1.2} />
        <group position={[-target[0], -target[1], -target[2]]}>
          {props.yoga ? <YogaMat /> : null}
          {(props.boxes ?? []).map((box, index) => (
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
                transparent={opacity < 1}
                opacity={opacity}
              />
            </mesh>
          ))}
          <group
            position={frame.position}
            rotation={frame.rotation}
            scale={frame.scale}
          >
            {props.model}
          </group>
        </group>
      </group>
    </Canvas>
  );
}
