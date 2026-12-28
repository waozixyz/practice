import { FrontSide } from "ziran/three/fiber";

// Day/night pairs for each practice. Positions run down from the top.
// Palette: zenith, horizon, twilight, cloud light/shade, disc and halo (sRGB).
// Source: x, y, radius, travel. Band: top, bottom, scale, stretch.
// Clouds: cover, softness, opacity, wind. Light: horizon line, glow, tilt, seed.
const scenes = [
  // WHM
  {
    palette: [0x78addc, 0xf5d9b7, 0xf7b59a, 0xfff0d6, 0xb9c3d6, 0xfffefa, 0xd5efff],
    source: [0.371, 0.09, 0.031, 0.038],
    band: [0.03, 0.27, 0.6, 3.0],
    clouds: [0.38, 0.14, 0.85, 0.007],
    light: [0.32, 0.52, 0, 11]
  },
  {
    palette: [0x0a1b41, 0x274774, 0x6d5c96, 0x6582aa, 0x243b68, 0xe6f6ff, 0x8ccaff],
    source: [0.632, 0.099, 0.047, -0.044],
    band: [0.03, 0.27, 0.65, 3.4],
    clouds: [0.36, 0.18, 0.7, 0.005],
    light: [0.32, 0.37, -0.36, 12]
  },
  // Meditation
  {
    palette: [0x90b9e1, 0xffe3cc, 0xf9b9a8, 0xfff4e6, 0xbcc5db, 0xfff0cf, 0xffcd9c],
    source: [0.63, 0.21, 0.061, -0.058],
    band: [0.04, 0.38, 0.8, 2.2],
    clouds: [0.32, 0.1, 0.9, 0.004],
    light: [0.47, 0.62, 0, 31]
  },
  {
    palette: [0x0a2549, 0x34577e, 0x5a5f96, 0x7194b3, 0x223a62, 0xfff2d6, 0xe9b2a5],
    source: [0.36, 0.176, 0.068, 0.043],
    band: [0.04, 0.38, 0.8, 2.6],
    clouds: [0.28, 0.15, 0.65, 0.0035],
    light: [0.47, 0.34, 0.43, 32]
  },
  // Yoga
  {
    palette: [0x3574bd, 0xffcc88, 0xffb27a, 0xffeed0, 0xe0baac, 0xfff5c9, 0xffd680],
    source: [0.39, 0.182, 0, 0.024],
    band: [0.055, 0.35, 0.8, 2.4],
    clouds: [0.32, 0.11, 0.68, 0.0055],
    light: [0.46, 0.71, 0, 51]
  },
  {
    palette: [0x040d31, 0xf59b9a, 0xe07a8c, 0xd68ca4, 0x5e4579, 0xfff1ca, 0x94bdff],
    source: [0.39, 0.182, 0, -0.029],
    band: [0.055, 0.35, 0.75, 2.8],
    clouds: [0.32, 0.15, 0.4, 0.0045],
    light: [0.46, 0.29, -0.57, 52]
  },
  // Patterns
  {
    palette: [0x78b4d9, 0xe5e7c7, 0xf6c6a0, 0xfff3c4, 0xeecf95, 0xfffdee, 0xfff3bb],
    source: [0.21, 0.17, 0, 0.08],
    band: [0.05, 0.6, 1.0, 1.7],
    clouds: [0.4, 0.07, 0.95, -0.006],
    light: [0.705, 0.41, 0, 21]
  },
  {
    palette: [0x262052, 0x925082, 0xd9779b, 0xad7a9f, 0x4b3867, 0xfaf1ff, 0xbcb2ff],
    source: [0.78, 0.26, 0, -0.053],
    band: [0.05, 0.6, 0.9, 2.1],
    clouds: [0.34, 0.11, 0.8, -0.0045],
    light: [0.705, 0.44, 0, 22]
  },
  // Tai Chi
  {
    palette: [0x5992c7, 0xd6e5ec, 0xf3c3a4, 0xfff2d5, 0xb1bcd1, 0xfffcde, 0xffe1a8],
    source: [0.663, 0.13, 0.037, -0.032],
    band: [0.03, 0.38, 1.0, 1.5],
    clouds: [0.44, 0.07, 0.95, -0.0075],
    light: [0.458, 0.45, 0, 61]
  },
  {
    palette: [0x171c58, 0x424485, 0x7a62a8, 0x8589b4, 0x3a3e75, 0xe5edff, 0xabacfc],
    source: [0.37, 0.095, 0.041, 0.05],
    band: [0.03, 0.38, 0.9, 1.9],
    clouds: [0.36, 0.11, 0.7, -0.006],
    light: [0.458, 0.41, 0.15, 62]
  },
  // Astral
  {
    palette: [0x586893, 0xf89977, 0xff8f6b, 0xfdd2b8, 0x8e779c, 0xffd8a6, 0xf8a684],
    source: [0.367, 0.15, 0.055, 0.039],
    band: [0.03, 0.34, 0.7, 3.0],
    clouds: [0.36, 0.13, 0.85, -0.005],
    light: [0.417, 0.57, 0, 41]
  },
  {
    palette: [0x14204f, 0x2c4f79, 0x5d5a92, 0x6c8eae, 0x233c60, 0xf7efff, 0xb59cff],
    source: [0.605, 0.154, 0.085, -0.049],
    band: [0.03, 0.34, 0.7, 3.4],
    clouds: [0.28, 0.18, 0.6, -0.004],
    light: [0.417, 0.48, -0.32, 42]
  },
  // Workout
  {
    palette: [0x5c9dcc, 0xd5e9e6, 0xf5c7a2, 0xffefd2, 0xb5c2d4, 0xfff6d4, 0xffdfa1],
    source: [0.358, 0.185, 0.05, 0.055],
    band: [0.04, 0.44, 0.95, 1.7],
    clouds: [0.4, 0.08, 0.95, 0.0085],
    light: [0.548, 0.58, 0, 71]
  },
  {
    palette: [0x0d264e, 0x3d5b82, 0x5f6ea3, 0x7696b9, 0x253e64, 0xd7fff4, 0x77dbd4],
    source: [0.646, 0.21, 0.059, -0.05],
    band: [0.04, 0.44, 0.85, 2.0],
    clouds: [0.32, 0.13, 0.7, 0.007],
    light: [0.548, 0.38, 0.6, 72]
  },
  // Short workout
  {
    palette: [0x86b1cd, 0xffe1b5, 0xf8b48e, 0xffedcc, 0xb6acb8, 0xfff8e0, 0xffecab],
    source: [0.608, 0.112, 0.042, -0.043],
    band: [0.04, 0.42, 0.75, 2.8],
    clouds: [0.3, 0.13, 0.85, -0.0065],
    light: [0.51, 0.57, 0, 81]
  },
  {
    palette: [0x192741, 0x526b76, 0x6f7fa0, 0x839eb0, 0x384a61, 0xfff7dc, 0x9dbdda],
    source: [0.383, 0.142, 0.051, 0.035],
    band: [0.04, 0.42, 0.7, 3.0],
    clouds: [0.28, 0.17, 0.65, -0.005],
    light: [0.51, 0.38, -0.4, 82]
  },
  // Custom workout
  {
    palette: [0x835682, 0xff9964, 0xffb260, 0xffdaba, 0xb66e82, 0xffefb4, 0xff8a52],
    source: [0.68, 0.19, 0.064, -0.04],
    band: [0.03, 0.35, 0.74, 2.4],
    clouds: [0.32, 0.11, 0.74, 0.0065],
    light: [0.38, 0.55, 0, 91]
  },
  {
    palette: [0x140f37, 0x773d65, 0xd7796d, 0xb27483, 0x3b2f62, 0xffe7cf, 0xffae94],
    source: [0.29, 0.15, 0.047, 0.035],
    band: [0.04, 0.37, 0.75, 2.1],
    clouds: [0.28, 0.14, 0.68, 0.005],
    light: [0.4, 0.35, 0.42, 92]
  },
];

const vertex = `
varying vec2 skyUV;
void main() {
  skyUV = vec2(uv.x, 1.0 - uv.y);
  gl_Position = vec4(position.xy, .99999, 1.0);
}`;

const fragment = `
varying vec2 skyUV;
uniform float seconds, hour, night, aspect;
uniform vec3 zenith, horizon, twilight, cloudLight, cloudShade, disc, halo;
uniform vec4 source, band, clouds, light;

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float field(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(cell), hash(cell+vec2(1,0)), f.x),
             mix(hash(cell+vec2(0,1)), hash(cell+1.0), f.x), f.y);
}

float billows(vec2 p) {
  mat2 turn = mat2(1.8, 1.2, -1.2, 1.8);
  vec2 detail = turn*p + vec2(0.0, seconds*.017);
  return .54*field(p) + .26*field(detail) + .14*field(turn*detail)
       + .06*field(turn*turn*detail);
}

void main() {
  float arc = fract((hour-6.0)/12.0);
  float low = 1.0-sin(3.141593*arc);
  float dusk = 1.0-smoothstep(0.0, .2, min(arc, 1.0-arc));
  vec3 rim = mix(twilight, mix(vec3(1,.48,.24), vec3(.31,.56,.65), night),
                 step(.5,arc)*.55);
  vec3 top = mix(zenith, horizon, low*mix(.22,.30,night));
  top = mix(top, vec3(.43,.42,.66), dusk*.45*(1.0-night));
  vec3 base = mix(horizon, rim, dusk*mix(.9,.6,night));
  float down = min(1.0, skyUV.y/light.x);
  vec3 sky = mix(top, base, mix(down, smoothstep(0.0,1.0,down),.6));

  vec2 center = source.xy + vec2(source.w*(2.0*arc-1.0), .52*low*(light.x-source.y));
  vec2 d = (skyUV-center)*vec2(aspect,1.0);
  float r = length(d);
  float glow = 1.0/(1.0+dot(d,d)*65.0);
  vec3 aura = mix(halo, rim, .7*dusk*(1.0-night));
  sky = mix(sky, aura, light.y*glow);
  float edge = max(fwidth(r), .0001);
  if (source.z > 0.0) {
    vec3 sun = mix(disc, vec3(1,.79,.54), dusk);
    float side = dot(d, vec2(cos(light.z),sin(light.z)));
    float depth = sqrt(max(0.0, source.z*source.z-r*r+side*side));
    float lit = smoothstep(-edge,edge,side-.22*depth);
    vec3 moon = mix(mix(top,halo,.28), disc, lit);
    sky = mix(sky, mix(sun,moon,night), 1.0-smoothstep(source.z-edge,source.z+edge,r));
  }

  float y = (skyUV.y-band.x)/(band.y-band.x);
  if (y > 0.0 && y < 1.0) {
    float fade = smoothstep(0.0,.26,y)*(1.0-smoothstep(.74,1.0,y));
    for (int i=0; i<2; ++i) {
      float layer = float(i);
      vec2 p = vec2(skyUV.x*aspect - seconds*clouds.w*(.65+.35*layer), skyUV.y);
      p = p*vec2(1.0,band.w)*(5.0-2.0*layer)/band.z + light.w + layer*17.0;
      float n = billows(p);
      float limit = .64-.35*clouds.x+.14*abs(y-.72+.3*layer);
      float density = smoothstep(limit-clouds.y,limit+clouds.y,n);
      float shade = clamp(.32+.55*y-.4*glow+.8*(n-limit),0.0,1.0);
      vec3 cloud = mix(mix(cloudLight,aura,.35*dusk),mix(cloudShade,base,.25*dusk),shade);
      sky = mix(sky, cloud, density*fade*clouds.z*(.6+.4*layer));
    }
  }
  // Palette values are already display RGB. Emit them without tone mapping.
  gl_FragColor = vec4(sky,1.0);
}`;

function rgb(color: number) {
  return [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
}

export function Atmosphere(props: {
  index: number;
  dark: boolean;
  width: number;
  height: number;
  seconds: () => number;
  hour: number;
}) {
  const scene = scenes[props.index * 2 + (props.dark ? 1 : 0)];
  const colors = scene.palette;
  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        side={FrontSide}
        depthWrite={false}
        toneMapped={false}
        vertexShader={vertex}
        fragmentShader={fragment}
        uniforms={{
          seconds: { value: props.seconds },
          hour: { value: props.hour },
          aspect: { value: props.width / props.height },
          night: { value: props.dark ? 1 : 0 },
          zenith: { value: rgb(colors[0]) },
          horizon: { value: rgb(colors[1]) },
          twilight: { value: rgb(colors[2]) },
          cloudLight: { value: rgb(colors[3]) },
          cloudShade: { value: rgb(colors[4]) },
          disc: { value: rgb(colors[5]) },
          halo: { value: rgb(colors[6]) },
          source: { value: scene.source },
          band: { value: scene.band },
          clouds: { value: scene.clouds },
          light: { value: scene.light }
        }}
      />
    </mesh>
  );
}
