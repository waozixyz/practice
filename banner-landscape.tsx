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

// Each row gives height, radius and pigment for a broken elliptical contour.
// The same radial faults continue through successive layers of a rock face.
type Profile = number[][];
// The palette and camera can change without rebuilding the terrain arrays.
const terrain: { vertices: number[]; uv: number[]; indices: number[] }[] = [];
function sculpt(id: number) {
  if (terrain[id]) return terrain[id];
  const [, ridge, stone, cap, leaf, bud] = palettes[id];
  const vertices: number[] = [], uv: number[] = [], indices: number[] = [];
  let seed = 157 + id * 31;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function mass(x: number, y: number, z: number, w: number, h: number, d: number,
                profile: Profile, count: number, lean = 0) {
    const phase = random() * 6.28;
    const start = vertices.length / 3;
    for (let j = 0; j < profile.length; j++) {
      const [rise, radius, color] = profile[j];
      const base = start + j * count;
      for (let i = 0; i < count; i++) {
        const a = i * 6.283185 / count + phase;
        const r = radius * (.94 + .11 * Math.sin(3*a + phase) + .12 * random());
        const fault = radius * (.048 * Math.cos(5*a) + .05 * (random() - .5));
        vertices.push(x + w * (r*Math.cos(a) + lean*rise), y + h*(rise + fault), z + d*r*Math.sin(a));
        uv.push(color >> 8, color & 255);
        if (j > 0) {
          const b = base + i, c = base + (i+1)%count;
          if (radius > 0) indices.push(b-count, b, c);
          if (profile[j-1][1] > 0) indices.push(b-count, c, c-count);
        }
      }
    }
  }

  const snow = id === 0 || id === 2, floating = id === 5;
  const cliff = id === 6 || id === 8;
  const dome = id === 1 || id === 4 || id === 7;
  const distant = [[0,1,ridge],[.55,dome ? .8 : .48,ridge],[1,0,ridge]];
  const summit = snow ? [[0,1,stone],[.47,.55,stone],[.62,.42,cap],[1,0,cap]] :
    cliff ? [[0,1,stone],[.34,.76,stone],[.4,.74,cap],[.46,.65,stone],[.89,.59,stone],[.94,.58,cap],[1,0,cap]] :
    [[0,1,stone],[.48,id === 1 ? .88 : .72,stone],[.81,.53,leaf],[1,0,cap]];
  const boulder = [[0,1,stone],[.62,.79,stone],[1,0,cap]];
  const crown = [[0,0,leaf],[.32,1,leaf],[.74,.82,bud],[1,0,bud]];
  const pine = [[0,1,leaf],[.48,.48,leaf],[.43,.78,bud],[1,0,leaf]];
  const trunk = [[0,1,stone],[1,.63,stone]];
  function tree(x: number, y: number, z: number, h: number) {
    const round = id === 3 || id === 7 || floating || id === 1;
    mass(x,y,z,h*.055,h*.56,h*.055,trunk,4);
    if (round) {
      mass(x,y+h*.28,z,h*.43,h*.74,h*.37,crown,7);
      mass(x+h*.26,y+h*.3,z+.04,h*.3,h*.51,h*.27,crown,5);
    } else {
      mass(x,y+h*.15,z,h*.24,h*.85,h*.24,pine,6);
    }
  }

  // Positions are spaced by x / camera distance to hold the valley open
  // across aspect ratios. The lower slopes continue beneath the lake.
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 10; i++) {
      const z = -15 - random()*3;
      mass(side*(2+i*1.75),-.54,z,3.2,1.1 + Math.min(i,3)*.22 + random()*.66,
           1.65,distant,10,random()*.46-.23);
    }
    if (floating) {
      const shard = [[0,0,stone],[.54,.76,stone],[.78,1,ridge],[.87,.96,cap],[1,0,cap]];
      for (let i = 0; i < 4; i++) {
        const x = side * [4.5,2.65,7.6,6.6][i], z = [-6.7,-8,-8.4,-5.4][i];
        const w = [1.24,.46,1.5,.37][i], y = [.61,.27,.46,.82][i] + side*.09;
        mass(x,y-w*.54,z,w,w*.54,w*.58,shard,10,side*.14);
        for (let k = 0; k < 3; k++) tree(x+side*w*(k*.32-.2),y-.09*w,z,w*(.22+random()*.25));
      }
      continue;
    }
    for (let i = 0; i < 7; i++) {
      const z = -9.6 - random()*2.7;
      const x = side * (2.31+i*1.53+random()*.53);
      const w = id === 1 ? .46+random()*.48 : id === 8 ? .76+random()*.72 :
        snow ? 1.08+random()*1.05 : 1.8+random()*1.4;
      const h = .62 + random()*.36 + (i === (side < 0 ? 2 : 4) ? .46 : 0);
      const height = h * (snow ? 2.35 : id === 1 ? 2.16 : cliff ? 1.65 : 1.85);
      mass(x,-.5,z,w,height,1.35,summit,12,random()*.52-.26);
      if (id === 0 || id === 1) {
        mass(x+side*.64,-.5,z+.62,w*.58,height*.83,.76,summit,9,-side*.21);
      }
    }
    for (let i = 0; i < 3; i++) {
      const z = [-7.8,-5.75,-6.45][i];
      const x = side * ([2.96,6.46,8.85][i] + random()*.61);
      const w = i === 0 ? 1.43 : 2.26;
      const h = (i === 0 ? .46 : id === 6 ? .97 : .7) + random()*.22;
      const turf = id === 2 ? ridge : snow || cliff ? cap : bud;
      mass(x,-.49,z,w,h,1.12,[[0,1,stone],[.46,.87,stone],[.6,.8,turf],[1,0,turf]],13);
      if (id !== 8) {
        for (let k = 0; k < 9; k++) {
          const t = random()*1.34-.67;
          const height = (.25+random()*(cliff ? .34 : .6))*(i === 0 ? .9 : 1)*(id === 4 ? 1.25 : 1);
          tree(x+t*w,-.55+h*(.96-.52*Math.abs(t)),z+random()*.26,height);
        }
      } else {
        for (let k = 0; k < 3; k++) mass(x+side*k*.46,-.25,z,.38+random()*.26,1.33-.34*k,.55,summit,8);
      }
      for (let k = 0; k < 6; k++) {
        const r = .12+random()*.32;
        mass(x+w*(random()*2-1),-.36,z+1+random()*.16,r,r*.92,r*.45,boulder,6);
      }
    }
  }
  terrain[id] = { vertices, uv, indices };
  return terrain[id];
}

export function Landscape(props: { index: number; custom: boolean; dark: boolean }) {
  const id = props.custom && props.index === 6 ? 8 : props.index;
  const { vertices, uv, indices } = sculpt(id);
  const fog = palettes[id][0];
  return (
    <mesh renderOrder={-2}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[vertices, 3]} />
        <bufferAttribute attach="attributes-uv" args={[uv, 2]} />
        <bufferAttribute attach="index" args={[indices, 1]} />
      </bufferGeometry>
      <shaderMaterial side={DoubleSide} toneMapped={false} vertexShader={vertex} fragmentShader={fragment}
        uniforms={{
          mist: { value: [(fog >> 16)/255, ((fog >> 8) & 255)/255, (fog & 255)/255] },
          night: { value: props.dark ? 1 : 0 }, sun: { value: id === 1 || id === 8 ? 1 : -1 }
        }} />
    </mesh>
  );
}
