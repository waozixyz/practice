import type { Resource } from "ziran";
import { DoubleSide } from "ziran/three/fiber";

// Texture coordinates measured at the far shore and the start of solid ground.
// Each surface meets the next at the same world-space edge, including on tilt.
const shores = [
  [0.41, 0.736], // Ice bath
  [0.465, 0.645], // Meditation
  [0.41, 0.585], // Terrace
  [0.78, 0.87], // Breathing meadow
  [0.42, 0.545], // Courtyard
  [0.435, 0.59], // Astral lake
  [0.55, 0.72], // Lake workout
  [0.35, 0.55], // Coastal path
  [0.44, 0.71] // Sunset deck
];

// Project the reference painting from the centre of the camera track. The
// perspective division restores its original UVs across the receding lake.
const vertex = `
varying vec3 projected;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  projected = vec3(uv, 1.0) * gl_Position.w;
}`;
const fragment = `
uniform sampler2D artwork;
uniform float night;
uniform float water;
uniform float time;
uniform float horizon;
uniform float bank;
uniform float opaqueSky;
varying vec3 projected;
void main() {
  vec2 p = projected.xy / projected.z;
  vec4 ink = texture2D(artwork, vec2(p.x, 1.0 - p.y));
  if (opaqueSky > 0.0) {
    // The workout paintings include a baked sky. Fade it out above the ridge.
    float h = opaqueSky > 1.5 ? .42 - .17 * smoothstep(.43, .98, p.x)
                             : .395 - .11 * pow(abs(2.0 * p.x - 1.0), 1.3);
    ink.a *= smoothstep(h - .065, h + .015, p.y);
  }
  if (water > 0.0) {
    float t = (p.y-horizon)/(bank-horizon);
    float inset = .14 + .16 * t;
    float openWater = smoothstep(inset, inset+.06, min(p.x, 1.0-p.x));
    float line = sin(p.y * 520.0 + time * 1.7 + sin(39.0*p.x + time*.43));
    float wave = sin(p.y * 327.0 - time * 1.26 + sin(55.0*p.x - time*.34));
    float light = max(0.0, .5 * (line + wave));
    ink.rgb += vec3(.058,.082,.09) * light*light*light * openWater *
               smoothstep(.08,.3,t) * (1.0-smoothstep(.69,.96,t));
  }
  ink.rgb *= mix(vec3(1.0), vec3(.43,.52,.74), night);
  gl_FragColor = ink;
}`;

export function Terrain(props: {
  index: number;
  custom: boolean;
  dark: boolean;
  texture: Resource;
  width: number;
  height: number;
  distance: number;
  seconds: () => number;
}) {
  const { index, custom, width, height, distance, texture } = props;
  const profile = shores[custom ? 8 : index];
  const [horizon, bank] = profile;
  const lake = index === 0 || index === 1 || index === 5 || index === 6 || index === 7;
  const shade = props.dark && index !== 0 && index !== 3 && (index !== 6 || custom);
  function surface(top: number, bottom: number, back: number, front: number, order: number) {
    const upper = (0.5 - top) * height * back;
    const lower = (0.5 - bottom) * height * front;
    const a = width * back * 0.5, b = width * front * 0.5;
    const far = distance * (1 - back), near = distance * (1 - front);
    const vertices = [-a,upper,far, -b,lower,near, a,upper,far, b,lower,near];
    const uv = [0,top, 0,bottom, 1,top, 1,bottom];
    const water = lake && order === 1;
    return (
      <mesh renderOrder={order}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[vertices, 3]} />
          <bufferAttribute attach="attributes-uv" args={[uv, 2]} />
          <bufferAttribute attach="index" args={[[0, 1, 2, 2, 1, 3], 1]} />
        </bufferGeometry>
        <shaderMaterial
          vertexShader={vertex}
          fragmentShader={fragment}
          transparent={true}
          side={DoubleSide}
          depthWrite={false}
          uniforms={{
            artwork: { value: texture },
            night: { value: shade ? 1 : 0 },
            opaqueSky: { value: index === 6 ? (custom ? 2 : 1) : 0 },
            water: { value: water ? 1 : 0 },
            horizon: { value: horizon },
            bank: { value: bank },
            time: { value: water ? props.seconds : 0 }
          }}
        />
      </mesh>
    );
  }
  return (
    <group>
      {surface(0, horizon, 2.6, 2.6, 0)}
      {surface(horizon, bank, 2.6, 1, 1)}
      {surface(bank, 1, 1, 1, 2)}
    </group>
  );
}
