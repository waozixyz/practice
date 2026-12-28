import type { Element } from "ziran";
import { Canvas, DoubleSide, SkinnedModel, type Vector3 } from "ziran/three/fiber";
import { RecliningGuide } from "../banner-people";
import figures from "../content/lessons/astral-models.bin";
import lake from "../content/banners/astral_projection-scene.webp";

// Retain the glTF buffers across cues, seeks and lesson changes. Each mesh
// has its own transform, and only Rope Exit needs to load the braid.
const names = ["Cord", "Rope"];
const models: Record<string, Element> = {};
export function astralModel(name: string): Element {
  if (!models[name]) {
    models[name] = name === "Rest" || name === "Spirit" ? (
      <RecliningGuide spirit={name === "Spirit"} />
    ) : (
      <SkinnedModel bytes={figures} hiddenMeshes={names.filter((n) => n !== name)} />
    );
  }
  return models[name];
}

export function Daybed() {
  return (
    <group>
      <mesh
        position={[0, -0.208, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1.04, 0.42, 1]}
      >
        <circleGeometry args={[1, 48]} />
        <meshBasicMaterial
          color="#1a1539"
          transparent
          opacity={0.52}
          depthWrite={false}
        />
      </mesh>
      {[-0.87, 0.87].map((x) => (
        <group key={x} position={[x, -0.14, 0]}>
          {[-0.26, 0.26].map((z) => (
            <mesh key={z} position={[0, 0, z]}>
              <cylinderGeometry args={[0.043, 0.021, 0.14, 12]} />
              <meshStandardMaterial color="#e8ad65" />
            </mesh>
          ))}
        </group>
      ))}
      {[-0.934, 0.934].map((x) => (
        <mesh key={x} position={[x, 0.003, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.035, 0.035, 0.68, 16]} />
          <meshStandardMaterial color="#f2bb76" />
        </mesh>
      ))}
      <mesh position={[0, -0.08, 0]}>
        <boxGeometry args={[1.91, 0.045, 0.67]} />
        <meshStandardMaterial color="#b9673e" />
      </mesh>
      <mesh position={[0, -0.058, 0]}>
        <boxGeometry args={[1.93, 0.014, 0.68]} />
        <meshLambertMaterial color="#ffd583" />
      </mesh>
      <mesh position={[0, -0.096, 0]}>
        <boxGeometry args={[1.917, 0.007, 0.674]} />
        <meshLambertMaterial color="#ffd583" />
      </mesh>
      <mesh position={[0, -0.027, 0]}>
        <boxGeometry args={[1.89, 0.055, 0.65]} />
        <meshLambertMaterial color="#d7a6b9" />
      </mesh>
      <mesh position={[-0.735, 0.025, 0]} scale={[0.202, 0.055, 0.268]}>
        <sphereGeometry args={[1, 24, 12]} />
        <meshLambertMaterial color="#ffe1b9" />
      </mesh>
    </group>
  );
}

// A light follows the current instruction in the two body-awareness lessons.
function attention(id: string, cue: number, time: number): Vector3 {
  const sweep = 0.5 - 0.5 * Math.cos(time * 1.2);
  if (id === "bruce_foundation_touch") {
    if (cue >= 5 && cue <= 7) {
      return [0.79 - 0.77 * sweep, 0.21, cue === 5 ? -0.1 : cue === 6 ? 0.1 : 0];
    }
    return [0.025 + 0.02 * Math.cos(time), 0.09 + 0.02 * Math.sin(time), 0.25];
  }
  if (cue === 1 || cue === 2) return [0.8 - 0.81 * sweep, 0.21, cue === 1 ? 0.1 : -0.1];
  if (cue === 3 || cue === 5) return [0.07 - 0.47 * sweep, 0.14, 0.22];
  return [0.8 - (cue === 4 ? 0.95 : 1.52) * sweep, 0.3, 0];
}

export function AstralScene(props: {
  width: number;
  height: number;
  lesson: string;
  cue: number;
  milliseconds: () => number;
}) {
  const { width, height, lesson, cue } = props;
  const body =
    lesson === "bruce_foundation_touch" || lesson === "bruce_full_body_current";
  const rope = lesson === "bruce_rope_exit";
  const elevator = lesson === "bruce_elevator_trance";
  const spin = lesson === "bruce_spin_loosening";
  const roll = lesson === "bruce_roll_out_exit";
  const zoom = Math.min(width / 2.32, height / 1.44);
  // The lesson clock also stops under pause and the exit dialog. Limit slow
  // motion to 15 scene updates a second without invalidating the whole view.
  const tick = () => Math.floor(props.milliseconds() * 0.015);
  let displayed = tick();
  const seconds = () => displayed / 15;
  const wave = () => Math.sin(seconds() * 0.72);
  const lift = () => 0.52 + wave() * (elevator && cue >= 6 && cue < 13 ? 0.086 : 0.038);
  const turn = () => (spin && cue >= 6 && cue < 13 ? wave() * 0.42 : 0);
  const tilt = () => {
    if (!roll || cue < 6 || cue >= 13) return 0;
    if (cue === 7) return -0.28 * (1 + wave());
    if (cue === 8) return 0.28 * (1 + wave());
    return wave() * 0.52;
  };
  const pulse = () => 0.5 + 0.27 * wave();
  const light = () => attention(lesson, cue, seconds());
  return (
    <div
      style={
        "position:relative;overflow:hidden;border-radius:20px;background:linear-gradient(to bottom,#181544,#7753a3 30%,#feb298 55%);width:" +
        width +
        "px;height:" +
        height +
        "px;"
      }
    >
      <img
        src={lake}
        alt=""
        style="position:absolute;left:0;top:0;width:100%;height:100%;"
      />
      <Canvas
        id="practice-astral-stage"
        style={{ position: "absolute", left: 0, top: 0, width, height }}
        orthographic
        flat
        camera={{ position: [0.85, 1.65, 6], lookAt: [0, 0.32, 0], zoom }}
        onFrame={() => {
          const next = tick();
          if (displayed === next) return false;
          displayed = next;
          return { scene: true as const };
        }}
      >
        <ambientLight intensity={0.94} />
        <directionalLight position={[-2, 4, 2]} intensity={2.32} />
        <directionalLight position={[2, 2, -3]} color="#a8edff" intensity={2.18} />
        <Daybed />
        <mesh
          position={[0, 0.002, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[0.88, 0.262, 1]}
        >
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial
            color="#48234d"
            transparent
            opacity={0.32}
            depthWrite={false}
          />
        </mesh>
        {astralModel("Rest")}
        <group position={[0, lift(), 0]} rotation={[tilt(), turn(), -0.05]}>
          {astralModel("Spirit")}
        </group>
        <group
          position={[-0.21, 0.16, 0]}
          rotation={[0, 0, Math.PI / 2]}
          scale={[lift(), 1, 1]}
        >
          {astralModel("Cord")}
        </group>
        <mesh
          position={[
            -0.21 - 0.026 * Math.sin(2 * Math.PI * pulse()),
            0.16 + pulse() * lift(),
            0
          ]}
        >
          <sphereGeometry args={[0.015, 12, 8]} />
          <meshBasicMaterial color="#fffdee" />
        </mesh>
        {rope ? (
          <group position={[-0.33, 0.26, 0.24]} rotation={[0, 0, 1.45]}>
            {astralModel("Rope")}
          </group>
        ) : null}
        {body ? (
          <group position={light()}>
            <mesh>
              <sphereGeometry args={[0.024, 12, 8]} />
              <meshBasicMaterial color="#fffacc" />
            </mesh>
            <mesh scale={1 + wave() * 0.15}>
              <sphereGeometry args={[0.065, 16, 10]} />
              <meshBasicMaterial
                color="#ffe784"
                transparent
                opacity={0.36}
                depthWrite={false}
              />
            </mesh>
          </group>
        ) : null}
        {elevator || spin || roll ? (
          <group position={[0, lift() + 0.12, 0]} rotation={[tilt(), turn(), 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} scale={[1.025, 0.43, 1]}>
              <ringGeometry args={[0.988, 1, 80]} />
              <meshBasicMaterial color="#fff1a9" side={DoubleSide} />
            </mesh>
          </group>
        ) : null}
      </Canvas>
    </div>
  );
}
