import { native } from "ziran";
import { DoubleSide } from "ziran/three/fiber";

// Mist, distant ridge, bedrock, sunlit ledge, canopy shadow and new growth.
const palettes = [
  [0xd3edfa, 0x719bc5, 0x4775a2, 0xf5ffff, 0x214966, 0x5296a8],
  [0xffe6c8, 0x60979a, 0x416d68, 0x92ba68, 0x155d52, 0x71a94e],
  [0xffcfad, 0xb97789, 0x635576, 0xffdfbf, 0x383c55, 0x76566a],
  [0xffdeb0, 0xad7771, 0x73494b, 0xd68c42, 0xc43e28, 0xffad27],
  [0xcde5d2, 0x548989, 0x276360, 0x549854, 0x064942, 0x35a471],
  [0xedcaff, 0x9671bb, 0x583580, 0xc69bfa, 0x8053bb, 0xff92db],
  [0xffe9cb, 0x678ba0, 0x895f51, 0xe2ad79, 0x285448, 0x80a14c],
  [0xe4f6dc, 0x589e9b, 0x9f865a, 0xbada54, 0x2c8857, 0x82c243],
  [0xffb488, 0xc65d52, 0x9e3936, 0xff8644, 0x5a3442, 0xbd5430]
];

// The native geometry interface carries two UV components. Unpack colour
// before interpolation so every stratum can share vertices around its rim.
const vertex = `
varying vec3 pigment;
varying vec3 point;
void main() {
  point = position;
  pigment = vec3(floor(uv.x / 256.0), mod(uv.x, 256.0), uv.y) / 255.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragment = `
varying vec3 pigment;
varying vec3 point;
uniform vec3 mist;
uniform float night;
uniform float sun;
void main() {
  vec3 n = normalize(cross(dFdx(point), dFdy(point)));
  float light = dot(n, vec3(sun * .79, .59, .16));
  vec3 rock = pigment * (.82 + .32 * light);
  rock += vec3(.115,.075,.035) * max(light, 0.0);
  float haze = smoothstep(4.0, 22.0, -point.z);
  haze += .17 * (1.0-smoothstep(-.3,.32,point.y));
  vec3 day = mix(rock, mist, min(.9,haze));
  vec3 moon = rock * vec3(.35,.46,.68) + vec3(.015,.04,.105);
  gl_FragColor = vec4(mix(day,mix(moon,mist*vec3(.21,.29,.48),min(.9,haze)),night),1.0);
}`;

// Share one immutable mesh across animation frames, theme changes and remounts.
const landscape: (id: number, palette: number[]) => object = native("practice.landscape");
const terrain: object[] = [];

export function Landscape(props: { index: number; custom: boolean; dark: boolean }) {
  const id = props.custom && props.index === 6 ? 8 : props.index;
  if (!terrain[id]) terrain[id] = landscape(id, palettes[id]);
  const fog = palettes[id][0];
  return (
    <mesh sceneImmutable={true} renderOrder={-2}>
      <bufferGeometry geometryBuffer={terrain[id]} />
      <shaderMaterial side={DoubleSide} toneMapped={false} vertexShader={vertex} fragmentShader={fragment}
        uniforms={{
          mist: { value: [(fog >> 16)/255, ((fog >> 8) & 255)/255, (fog & 255)/255] },
          night: { value: props.dark ? 1 : 0 }, sun: { value: id === 1 || id === 8 ? 1 : -1 }
        }} />
    </mesh>
  );
}
