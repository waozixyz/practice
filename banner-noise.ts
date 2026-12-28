// A single filtered sample interpolates four noise values. The extra row
// and column wrap the field at the edges of the 128-cell lattice.
export const noiseField = `
uniform sampler2D lattice;
float field(vec2 p) {
  vec2 f = fract(p);
  vec2 uv = mod(floor(p), 128.0) + f*f*(3.0-2.0*f);
  return textureLod(lattice, (uv + .5) / 129.0, 0.0).r;
}`;
