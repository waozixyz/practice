#include "banner_sky.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#define SKY_PI 3.141592653589793
#define NOISE_SIDE SKY_LOOKUP

static double step(double edge0, double edge1, double value) {
  double t = (value - edge0) / (edge1 - edge0);
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }
  return t * t * (3 - 2 * t);
}

static double hash(int seed, int index, int salt) {
  uint32_t h = (uint32_t)seed * 374761393u + (uint32_t)index * 668265263u +
               (uint32_t)salt * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  h ^= h >> 16;
  return (double)(h & 16777215u) / 16777216.0;
}

static PracticeSkyColor rgb(uint32_t value) {
  return (PracticeSkyColor){(value >> 16) & 255, (value >> 8) & 255, value & 255};
}

static PracticeSkyColor mix(PracticeSkyColor a, PracticeSkyColor b, double t) {
  return (PracticeSkyColor){a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t,
                            a.b + (b.b - a.b) * t};
}

static PracticeSkyCloudLayer cloud_layer(int night, int index, double opacity) {
  int seed = night ? 12 : 11;
  double top = 0.59, bottom = 0.98;
  PracticeSkyCloudLayer layer = {0};
  layer.depth = index / 2.0;
  double size = (night ? 0.65 : 0.6) * (0.5 + 0.5 * layer.depth);
  layer.scale_y = 1 / size;
  layer.scale_x = layer.scale_y / (night ? 3.4 : 3.0);
  double band = bottom - top;
  double centre = bottom - band * (0.22 + 0.5 * layer.depth);
  double half = band * (0.24 + 0.1 * layer.depth);
  layer.top = fmax(centre - half, top);
  layer.bottom = fmin(centre + half, bottom);
  layer.drift_x = hash(seed, index, 1) * 64;
  layer.drift_y = hash(seed, index, 2) * 64;
  layer.detail_x = hash(seed, index, 3) * 64;
  layer.detail_y = hash(seed, index, 4) * 64;
  layer.threshold = 0.62 - 0.5 * (0.8 + 0.2 * layer.depth) * 0.35;
  layer.soft = (night ? 0.18 : 0.14) * (1.3 - 0.3 * layer.depth);
  layer.opacity = opacity * (0.5 + 0.5 * layer.depth);
  layer.haze = 0.5 * (1 - layer.depth);
  return layer;
}

PracticeSky practice_breath_sky(int background) {
  int sunrise = background == 3, twilight = background == 2;
  PracticeSky sky = {0};
  sky.night = !sunrise;
  sky.horizon_line = 0.97;
  sky.light_x = 0.82;
  double hour = sunrise ? 6.5 : twilight ? 19 : 0;
  double turn = (hour - 6) / 12;
  double arc = turn - floor(turn);
  sky.light_y = 0.86 + (1 - sin(arc * SKY_PI)) * (sky.horizon_line - 0.86) * 0.52;
  sky.light_radius = sunrise ? 0.031 : 0.047;
  sky.twilight = 1 - step(0, 0.2, arc);
  sky.glow_strength = sunrise ? 0.75 + 0.12 * sky.twilight : twilight ? 0.38 : 0.14;
  sky.glow = rgb(sunrise ? 0xfff5cb : twilight ? 0xd47cab : 0x6493d8);
  if (sunrise) {
    sky.glow = mix(sky.glow, rgb(0xf7b59a), 0.7 * sky.twilight);
    sky.cloud_rim = sky.glow;
    sky.cloud_light = mix(rgb(0xfff0d6), sky.glow, 0.35 * sky.twilight);
    sky.cloud_shade = mix(rgb(0xb9c3d6), mix(rgb(0xf5d9b7), rgb(0xf7b59a),
                          0.9 * sky.twilight), 0.25 * sky.twilight);
  } else {
    sky.cloud_rim = mix(sky.glow, rgb(0x6d5c96), 0.6 * sky.twilight);
    sky.cloud_light = rgb(twilight ? 0xd47cab : 0x6582aa);
    sky.cloud_shade = rgb(twilight ? 0x493364 : 0x243b68);
    if (twilight) sky.twilight = 0.28;
  }
  double opacity = sunrise ? 0.76 : twilight ? 0.45 : 0.23;
  for (int i = 0; i < 3; i++) sky.layers[i] = cloud_layer(sky.night, i, opacity);
  sky.zenith = rgb(sunrise ? 0x86cbea : twilight ? 0x24214e : 0x040923);
  sky.middle = rgb(sunrise ? 0xffe5cf : twilight ? 0x493d78 : 0x132852);
  sky.horizon = rgb(sunrise ? 0xffdc94 : twilight ? 0x834571 : 0x345b86);
  return sky;
}

/* Every octave samples a regular grid. Reuse the two horizontal spans
   bracketing a scanline, including the wrap to the first lattice point. */
static double smooth(double t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

static void lattice_row(double *row, int seed, int y, int frequency) {
  int stride = NOISE_SIDE / frequency;
  double left = hash(seed, 0, y);
  for (int x = 0; x < frequency; x++) {
    double right = hash(seed, (x + 1) % frequency, y);
    for (int offset = 0; offset < stride; offset++) {
      row[x * stride + offset] =
          left + (right - left) * smooth((double)offset / stride);
    }
    left = right;
  }
}

static void noise_fill(PracticeSkyPainter *p) {
  double totals[NOISE_SIDE];
  for (int field = 0; field < 2; field++) {
    int first = field * NOISE_SIDE * NOISE_SIDE;
    double lowest = 1, highest = 0;
    double rows[4][2][NOISE_SIDE];
    for (int y = 0; y < NOISE_SIDE; y++) {
      memset(totals, 0, sizeof totals);
      double weight = 0.5;
      for (int octave = 0; octave < 4; octave++) {
        int frequency = 4 << octave, stride = NOISE_SIDE / frequency;
        int line = y / stride, offset = y % stride;
        double *top = rows[octave][line % 2];
        double *bottom = rows[octave][(line + 1) % 2];
        if (!offset) {
          int seed = 31 + field * 101 + octave * 17;
          if (!y) {
            lattice_row(top, seed, 0, frequency);
          }
          lattice_row(bottom, seed, (line + 1) % frequency, frequency);
        }
        double sy = smooth((double)offset / stride);
        for (int x = 0; x < NOISE_SIDE; x++) {
          totals[x] += (top[x] + (bottom[x] - top[x]) * sy) * weight;
        }
        weight *= 0.5;
      }
      for (int x = 0; x < NOISE_SIDE; x++) {
        double total = totals[x];
        if (total < lowest) {
          lowest = total;
        }
        if (total > highest) {
          highest = total;
        }
        p->noise[first + y * NOISE_SIDE + x] = (float)total;
      }
    }
    for (int at = first; at < first + NOISE_SIDE * NOISE_SIDE; at++) {
      p->noise[at] = (float)((p->noise[at] - lowest) / (highest - lowest));
    }
  }
  for (int i = 0; i < NOISE_SIDE * NOISE_SIDE; i++) {
    p->lookup[i * 4] = (unsigned char)(255 * p->noise[i] + 0.5);
    p->lookup[i * 4 + 1] =
        (unsigned char)(255 * p->noise[i + NOISE_SIDE * NOISE_SIDE] + 0.5);
    p->lookup[i * 4 + 2] = 0;
    p->lookup[i * 4 + 3] = 255;
  }
  p->noise_ready = 1;
}

/* RG stores two scales of periodic cloud noise.
   UV spans the entire overscanned layer independently of lookup dimensions. */
static const char fragment[] =
    "float cloud(vec2 p, vec4 band, vec4 drift, vec4 style) {\n"
    "  if (p.y < band.x || p.y > band.y) return 0.;\n"
    "  float rise = (band.y-p.y)/(band.y-band.x);\n"
    "  vec2 q = p*band.zw;\n"
    "  vec2 halfPixel = .5/vec2(textureSize(image,0));\n"
    "  float broad = textureLod(image,q*vec2(1.,.3)+drift.xy+halfPixel,0.).r;\n"
    "  float fine = textureLod(image,q*2.3+drift.zw+halfPixel,0.).g;\n"
    "  float high = rise*rise;\n"
    "  float edge = style.x + rise*.26 + high*high*.5;\n"
    "  return smoothstep(edge,edge+style.y,mix(broad,fine,.28)) *\n"
    "         smoothstep(0.,.12,rise+(fine-.5)*.1);\n"
    "}\n"
    "vec4 shade(vec2 uv, vec2 extent) {\n"
    "  float height = data[0].w;\n"
    "  float aspect = extent.x*height/extent.y;\n"
    "  vec2 p = vec2(uv.x*aspect,uv.y*height);\n"
    "  float down = min(p.y/data[1].w,1.);\n"
    "  vec3 air = mix(data[0].rgb,data[1].rgb,min(down/.55,1.));\n"
    "  air = mix(air,data[2].rgb,max((down-.55)/.45,0.));\n"
    "  vec2 light = data[7].xy*vec2(aspect,1.);\n"
    "  vec2 d = p-light;\n"
    "  float glow = 1./(1.+dot(d,d)*data[7].z);\n"
    "  float rim = data[2].w*.55;\n"
    "  float amount = data[3].w*glow*glow + "
    "smoothstep(.4,1.,down)*rim/(1.+5.*d.x*d.x);\n"
    "  air = mix(air,data[3].rgb,min(amount,1.));\n"
    // Thin high clouds catch the same light as the lower banks. Stretch the
    // noise along the horizon and move it with the most distant cloud layer.
    "  vec2 high=p*vec2(.48,1.65)+data[17].xy;\n"
    "  vec2 veil=textureLod(image,high,0.).rg;\n"
    "  float mist=smoothstep(.4,.84,veil.r*.72+veil.g*.28);\n"
    "  float softness=(1.-smoothstep(.25,.85,down))*(.08+.14*glow);\n"
    "  air=mix(air,data[5].rgb,softness*mist);\n"
    "  for (int i=8; i<20; i+=4) {\n"
    "    vec4 band=data[i], drift=data[i+1], style=data[i+2];\n"
    "    float density=cloud(p,band,drift,style);\n"
    "    if (density<=.004) continue;\n"
    "    vec2 toward=light-vec2(.5*aspect,.5*(band.x+band.y));\n"
    "    vec2 delta=toward/max(length(toward),.001)*data[i+3].x;\n"
    "    float shadow=cloud(p+delta,band,drift,style);\n"
    "    float rise=(band.y-p.y)/(band.y-band.x);\n"
    "    float lit=clamp(.42+(density-shadow)*.9+rise*.3,0.,1.);\n"
    "    vec3 color=mix(mix(data[4].rgb,data[5].rgb,lit),data[2].rgb,style.w);\n"
    "    color=mix(color,data[6].rgb,(1.-density)*rim);\n"
    "    air=mix(air,color,density*style.z);\n"
    "  }\n"
    "  return vec4(air,1.);\n"
    "}\n";

size_t practice_sky_extra(void) {
  return 20 * 4 * sizeof(float) + sizeof fragment;
}

#define COLOR(c) (c).r / 255, (c).g / 255, (c).b / 255

void practice_sky_fragment(PracticeSkyPainter *p, const PracticeSky *s,
                           unsigned char *pixels) {
  if (!p->noise_ready) {
    noise_fill(p);
  }
  memcpy(pixels, p->lookup, sizeof p->lookup);
  double reach = s->light_radius > 0 ? s->light_radius * (s->night ? 3.4 : 5) : 0.52;
  float params[20][4] = {{COLOR(s->zenith), s->horizon_line + .03},
                         {COLOR(s->middle), s->horizon_line},
                         {COLOR(s->horizon), s->twilight},
                         {COLOR(s->glow), s->glow_strength},
                         {COLOR(s->cloud_shade), 0},
                         {COLOR(s->cloud_light), 0},
                         {COLOR(s->cloud_rim), 0},
                         {s->light_x, s->light_y, 1 / (reach * reach), s->night}};
  for (int i = 0; i < 3; i++) {
    PracticeSkyCloudLayer l = s->layers[i];
    float layer[4][4] = {{l.top, l.bottom, l.scale_x, l.scale_y},
                         {l.drift_x - floor(l.drift_x), l.drift_y - floor(l.drift_y),
                          l.detail_x - floor(l.detail_x),
                          l.detail_y - floor(l.detail_y)},
                         {l.threshold, l.soft, l.opacity, l.haze},
                         {s->horizon_line * .03 + 1.5 / 96, 0, 0, 0}};
    memcpy(params + 8 + i * 4, layer, sizeof layer);
  }
  unsigned char *extra = pixels + sizeof p->lookup;
  memcpy(extra, params, sizeof params);
  memcpy(extra + sizeof params, fragment, sizeof fragment);
}

#undef COLOR
