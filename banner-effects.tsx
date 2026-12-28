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

// Three indexed quads share the steam corner layout. Collapse each quad
// outside its lifetime so the holds and inhale shade no pixels.
const squareCorners = corners.slice(0, 36);
const squareTriangles = triangles.slice(0, 18);
const squareVertex = `
uniform float elapsed;
uniform float unit;
varying vec2 local;
varying float sizeMark;
varying float fade;
void main() {
  float id = position.z;
  float u = clamp((mod(elapsed,16.0)-8.0-.78*id)/2.44,0.,1.);
  vec3 mark = id < .5 ? vec3(160.,60.,1.) : id < 1.5 ? vec3(138.,19.,.84) : vec3(114.,43.,.71);
  float travel = u*(1.56-.56*u);
  fade = smoothstep(0.,1.,min(u/.32,(1.-u)/.38));
  sizeMark = mark.z*(.54+.46*smoothstep(0.,.62,u));
  local = position.xy*(9.*sizeMark+3.);
  float a = .09*travel;
  vec2 offset = mat2(cos(a),sin(a),-sin(a),cos(a))*local;
  vec2 drift = vec2(mark.x*travel,mark.y*u+6.*sin(3.141593*u));
  vec2 p = vec2(0.,.63)+unit*(drift+(fade > 0. ? offset : vec2(0.)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p,.34,1.);
}`;

const squareFragment = `
uniform float night;
varying vec2 local;
varying float sizeMark;
varying float fade;
void main() {
  vec2 q = abs(local)-5.*sizeMark;
  float d = abs(length(max(q,0.))+min(max(q.x,q.y),0.)-4.*sizeMark);
  float aa = max(.5,.5*fwidth(d));
  float line = (1.-smoothstep(.875-aa,.875+aa,d))*fade*mix(.92,.8,night);
  float rim = (1.-smoothstep(1.5-aa,1.5+aa,d))*.42*fade*(1.-night)*(1.-line);
  vec3 ink = mix(vec3(255.,249.,230.),vec3(255.,233.,191.),night);
  gl_FragColor = vec4((ink*line+vec3(29.,65.,68.)*rim)/(255.*max(.0001,line+rim)),line+rim);
}`;

export function BannerEffects(props: { aspect: number; index: number; dark: boolean; seconds: () => number }) {
  const { index, dark } = props;
  const radius = index === 0 ? .99 : index === 1 || index === 3 ? .65 : index === 5 ? 1.11 : .58;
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
        <mesh renderOrder={6} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[squareCorners, 3]} />
            <bufferAttribute attach="index" args={[squareTriangles, 1]} />
          </bufferGeometry>
          <shaderMaterial transparent depthWrite={false} vertexShader={squareVertex}
            fragmentShader={squareFragment} uniforms={{
              elapsed: uniforms.elapsed, night: uniforms.night,
              // Leave room for the full 160-unit flight on portrait screens.
              unit: { value: .0049 * Math.min(1, props.aspect * .95) }
            }} />
        </mesh>
      ) : null}
    </group>
  );
}
