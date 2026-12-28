import { DoubleSide } from "ziran/three/fiber";
import limestone from "./content/banners/limestone.webp";
import { Water } from "./banner-water";

const stone = ["#b4d1de", "#ebcdab", "#e2ac93", "#eeba88", "#bbcebd", "#8476bd", "#d9b592", "#efd6a9", "#df976a"];
const grain = `
varying vec2 tex;
varying vec3 face;
void main() {
  face = normalMatrix*normal;
  tex = uv;
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const wood = `
varying vec2 tex;
varying vec3 face;
uniform float night;
void main() {
  float u = tex.x*34.;
  float v = tex.y;
  float ring = min(abs(v-.17),abs(v-.82));
  float x = fract(u);
  float grain = .04*sin(47.*u+sin(v*6.)) + .07*sin(13.*floor(u));
  float relief = smoothstep(.0,.035,min(x,1.-x));
  vec3 cedar = vec3(.72,.39,.18)*(.73+.27*relief+grain);
  vec3 metal = vec3(.18,.23,.28) + vec3(.4,.39,.27)*smoothstep(.018,.025,ring);
  vec3 color = mix(metal,cedar,smoothstep(.022,.03,ring));
  float light = .7+.36*dot(normalize(face),vec3(-.61,.14,.77));
  gl_FragColor = vec4(color*light*mix(vec3(1.),vec3(.6,.68,.92),night),1.);
}`;

function Bath(props: { dark: boolean; seconds: () => number }) {
  const ice = [];
  for (let i = 0; i < 21; i++) {
    const angle = i * 2.4, r = 0.46 + 0.2 * Math.sin(i * 13.1);
    ice.push(
      <mesh key={i} position={[Math.cos(angle)*r, 0.615, Math.sin(angle)*r]}
        rotation={[i*.43, angle, i*.91]}>
        <boxGeometry args={[0.076, 0.089, 0.105]} />
        <meshLambertMaterial color={i % 2 ? "#d6faff" : "#b4e0ff"} />
      </mesh>
    );
  }
  return (
    <group>
      <mesh sceneImmutable={true} position={[0, 0.335, 0]}>
        <cylinderGeometry args={[0.79, 0.745, 0.67, 68, 1, 1]} />
        <shaderMaterial vertexShader={grain} fragmentShader={wood} side={DoubleSide}
          uniforms={{ night: { value: props.dark ? 1 : 0 } }} />
      </mesh>
      <mesh sceneImmutable={true} position={[0, 0.67, 0]} rotation={[-Math.PI/2, 0, 0]}>
        <ringGeometry args={[0.74, 0.8, 68]} />
        <meshLambertMaterial color="#f2b777" />
      </mesh>
      <Water index={0} dark={props.dark} seconds={props.seconds} bath />
      <group sceneImmutable={true}>{ice}</group>
    </group>
  );
}

export function Platform(props: { index: number; custom: boolean; dark: boolean }) {
  const { index, custom, dark } = props;
  const surface = stone[custom ? 8 : index];
  const gold = dark ? "#bfa371" : "#c58540";
  return (
    <group sceneImmutable={true}>
      <mesh position={[0, -0.2, 0]} renderOrder={2}>
        <cylinderGeometry args={[2.14, 2.02, 0.39, 96]} />
        <meshLambertMaterial color={dark ? "#364262" : surface} map={limestone} />
      </mesh>
      <mesh position={[0, -0.068, 0]}>
        <cylinderGeometry args={[2.13, 2.125, 0.026, 96]} />
        <meshLambertMaterial color={gold} />
      </mesh>
      {[1.91,1.966].map((r) => (
        <mesh key={r} position={[0,-.003,0]} rotation={[-Math.PI/2,0,0]}>
          <ringGeometry args={[r,r+.012,96]} />
          <meshBasicMaterial color={gold} />
        </mesh>
      ))}
    </group>
  );
}

export function Equipment(props: { index: number; dark: boolean; seconds: () => number }) {
  const { index, dark } = props;
  return (
    <group>
      {index === 0 ? <Bath dark={dark} seconds={props.seconds} /> : null}
      {index === 1 || index === 3 ? (
        <group sceneImmutable={true}>
          <mesh position={[0, .065, 0]} scale={[.49,.09,.4]}>
            <sphereGeometry args={[1, 40, 16]} />
            <meshLambertMaterial color="#9a3547" />
          </mesh>
          <mesh position={[0, .064, 0]} scale={[1,1,.82]}>
            <cylinderGeometry args={[.494,.494,.013,40]} />
            <meshLambertMaterial color="#fea867" />
          </mesh>
        </group>
      ) : null}
      {index === 2 ? (
        <mesh sceneImmutable={true} position={[0,.005,0]}>
          <boxGeometry args={[.83,.018,2.0]} />
          <meshLambertMaterial color="#a14a62" />
        </mesh>
      ) : null}
    </group>
  );
}
