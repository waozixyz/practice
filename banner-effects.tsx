const planeVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const shadowFragment = `
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float falloff = max(0.0, 1.0 - dot(p,p));
  gl_FragColor = vec4(0.045, 0.035, 0.085, 0.46 * falloff * falloff);
}`;

// One draw for all 28 puffs. The third coordinate identifies the puff so
// its four corners sample the same lifetime, origin and wind in the vertex shader.
const corners: number[] = [];
const triangles: number[] = [];
for (let i = 0; i < 28; i++) {
  const n = 4 * i;
  corners.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
  triangles.push(n, n + 1, n + 2, n, n + 2, n + 3);
}

const steamVertex = `
uniform float elapsed;
varying vec2 radial;
varying float density;
float hash(float n) { return fract(sin(n * 12.9898 + 7.0) * 43758.5453); }
void main() {
  float id = position.z;
  float cycle = elapsed / (4.4 + 3.4 * hash(id)) + hash(id + 31.0);
  float age = fract(cycle);
  float seed = id * 11.0 + mod(floor(cycle), 4096.0) * 313.0;
  float climb = age * (1.7 - 0.7 * age);
  float sway = sin(age * (4.0 + 3.0 * hash(seed+4.0)) + 6.283185 * hash(seed+5.0));
  // Let vapour drift from either side of the bath, clear of the face.
  float side = mod(id, 2.)*2. - 1.;
  float x = side * (.24 + .31 * hash(seed+3.) + .08 * climb) + .045 * age * sway;
  float y = .63 + climb * (.27 + .48 * hash(seed+7.));
  float radius = (.055 + .12 * age) * (.75 + .5 * hash(seed+8.));
  density = .45 * smoothstep(0., .12, age) * (1.-age) * (1.-.6*age);
  radial = position.xy;
  vec2 p = vec2(x, y) + radial * vec2(1.4, .83) * radius;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, .49, 1.0);
}`;

const steamFragment = `
uniform float night;
varying vec2 radial;
varying float density;
void main() {
  float a = max(0.0, 1.0-dot(radial,radial));
  vec4 tint = mix(vec4(0.957,0.984,1.0,0.85), vec4(0.714,0.839,0.93,0.65), night);
  gl_FragColor = vec4(tint.rgb, tint.a * density * a * a);
}`;

const boxFragment = `
varying vec2 vUv;
uniform float elapsed;
uniform float night;
uniform vec2 board;
float glow(float d, float radius) {
  float a = max(0.0, 1.0 - d*d/(radius*radius));
  return a*a*a;
}
void main() {
  vec2 screen = vec2(vUv.x, 1.0-vUv.y) * vec2(0.375,0.75) + vec2(0.3125,0.125);
  vec2 origin = mix(vec2(0.3625,0.2275),vec2(0.394,0.340),night);
  float unit = max(0.6, board.y / 320.0);
  vec2 size = mix(vec2(0.269,0.5125),vec2(0.208,0.407),night) * board / unit;
  vec2 p = (screen-origin) * board / unit;
  vec2 q = abs(p-size*0.5)-size*0.5;
  float d = length(max(q,0.0)) + max(0.0,-max(q.x,q.y));
  float corner = length(q);
  vec2 uvBox = clamp(p/size,0.0,1.0);
  // Clockwise perimeter in edge units keeps the trail continuous across zero.
  float edge = q.x > q.y ? (uvBox.x > 0.5 ? 1.0+uvBox.y : 4.0-uvBox.y)
                         : (uvBox.y > 0.5 ? 3.0-uvBox.x : uvBox.x);
  float head = mod(elapsed*0.25,4.0);
  float trail = 1.0-smoothstep(0.0,0.42,mod(head-edge,4.0));
  vec2 marker = clamp(1.5-abs(head-vec2(1.5,2.5)),0.0,1.0);
  float r = length(p-marker*size);
  float beat = 1.0-4.0*fract(head)*(1.0-fract(head));
  float radius = 4.4+0.9*beat*beat;
  float halo = 0.22*glow(d,5.0)+0.58*trail*glow(d,9.0)+0.5*glow(corner,12.0)
             + 0.46*glow(r,radius*4.8)+0.92*glow(r,radius*2.6);
  float line = 1.0-smoothstep(0.12,1.12,d-0.43*trail);
  float dots = 1.0-smoothstep(-0.5,0.5,min(corner-3.2,r-radius));
  float core = 1.0-smoothstep(-0.5,0.5,min(corner-2.3,r-radius+1.0));
  vec3 ink = mix(vec3(1.0,0.96,0.76),vec3(1.0,0.81,0.51),night);
  vec3 color = mix(vec3(1.0,0.68,0.2),ink,line*(1.0-dots));
  gl_FragColor = vec4(mix(color,vec3(1.0,0.99,0.92),max(core,line*trail)),
                      min(1.0,halo+0.86*line+dots));
}`;

export function BannerEffects(props: { index: number; dark: boolean; seconds: () => number }) {
  const { index, dark } = props;
  const radius = index === 0 ? .99 : index === 1 ? .65 : index === 5 ? 1.11 : .58;
  const uniforms = {
    elapsed: { value: props.seconds },
    night: { value: dark ? 1 : 0 }
  };
  return (
    <group>
      <mesh position={[0, index === 2 ? .016 : .001, 0]} rotation={[-Math.PI/2,0,0]} renderOrder={3}>
        <planeGeometry args={[radius*2.55, radius*1.95]} />
        <shaderMaterial transparent depthWrite={false} vertexShader={planeVertex}
          fragmentShader={shadowFragment} />
      </mesh>
      {index === 0 ? (
        <mesh renderOrder={6} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[corners, 3]} />
            <bufferAttribute attach="index" args={[triangles, 1]} />
          </bufferGeometry>
          <shaderMaterial transparent depthWrite={false} vertexShader={steamVertex}
            fragmentShader={steamFragment} uniforms={uniforms} />
        </mesh>
      ) : null}
      {index === 3 ? (
        <mesh position={[0, 1, -.45]} renderOrder={6}>
          <planeGeometry args={[2.25, 2.25]} />
          <shaderMaterial transparent depthWrite={false} vertexShader={planeVertex}
            fragmentShader={boxFragment} uniforms={{
              elapsed: { value: props.seconds }, board: { value: [640,320] }, night: { value: dark ? 1 : 0 }
            }} />
        </mesh>
      ) : null}
    </group>
  );
}
