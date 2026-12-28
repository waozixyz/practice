import { DoubleSide } from "ziran/three/fiber";

// Ripples use world coordinates. Moving the viewpoint changes the reflected
// light without pulling the water along with the edge of the platform.
const vertex = `
varying vec3 point;
void main() {
  point = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragment = `
varying vec3 point;
uniform vec3 deep;
uniform vec3 shallow;
uniform float clockTime;
uniform float night;
uniform float bath;
float hash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y)*a.z);
}
float noise2d(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
void main() {
  float t = clockTime * .32;
  vec2 p = point.xz * mix(1.0, 3.2, bath);
  float farBank = smoothstep(0., 17., -p.y);
  float swell = noise2d(p*vec2(1.6,2.)+vec2(t,-t));
  vec2 st = p*vec2(3.8,8.7) + swell * 2.3;
  float wave = .58*noise2d(st+vec2(t,-t)) + .42*noise2d(st*1.86-vec2(t,t));
  float band = abs(point.x/(6.0-point.z) - .24 + (swell-.5)*.11);
  float light = 1.0/(1.0+band*band*200.0);
  vec3 water = mix(deep,shallow,clamp(.15+.64*farBank+.32*swell+.3*(wave-.5),0.,1.));
  float glint = smoothstep(.64,.83,wave);
  vec3 sun = mix(vec3(1.,.87,.62),vec3(.56,.84,1.),night);
  water = mix(water,sun,.17*light+glint*(.14+.66*light));
  vec3 haze = mix(vec3(.89,.85,.8), vec3(.20,.27,.44), night);
  water = mix(water,haze,.84*smoothstep(10.,36.,-point.z));
  float edge = length(point.xz);
  water *= mix(.65,1.,smoothstep(1.98,2.74,edge)+bath*(1.-smoothstep(.56,.77,edge)));
  gl_FragColor = vec4(water,1.);
}`;

export function Water(props: { index: number; dark: boolean; bath?: boolean; seconds: () => number }) {
  const { index, dark, bath } = props;
  const winter = index === 0, astral = index === 5;
  const deep = dark ? [0.025, 0.086, 0.205] : winter ? [0.06, 0.27, 0.46]
    : astral ? [0.1, 0.09, 0.33] : [0.008, 0.29, 0.34];
  const shallow = dark ? [0.13, 0.37, 0.53] : winter ? [0.42, 0.83, 0.94]
    : astral ? [0.59, 0.49, 0.89] : [0.36, 0.81, 0.79];
  return (
    <mesh position={bath ? [0, 0.62, 0] : [0, -0.28, -17]} rotation={[-Math.PI / 2, 0, 0]}>
      {bath ? <circleGeometry args={[0.76, 64]} /> : <planeGeometry args={[72, 42]} />}
      <shaderMaterial vertexShader={vertex} fragmentShader={fragment} side={DoubleSide}
        uniforms={{
          deep: { value: deep }, shallow: { value: shallow },
          clockTime: { value: props.seconds }, night: { value: dark ? 1 : 0 },
          bath: { value: bath ? 1 : 0 }
        }} />
    </mesh>
  );
}
