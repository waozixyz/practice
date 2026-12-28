/* Original Breeze banner sky, ported from practice_banner_sky.zi,
   practice_banner_sky_paint.zi and practice_banner_steam.zi. The painted
   landscape and character remain separate, unchanged artist resources. */
#include "banner_sky.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#define SKY_PI 3.141592653589793
#define NOISE_SIDE SKY_LOOKUP

typedef struct {
  int hip;
  double ra, dec;
  int magnitude;
} PracticeBannerStar;

#include "banner_stars.h"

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

static PracticeSkyCloudLayer cloud_layer(const PracticeSkyScenery *s, int index,
                                         double seconds) {
  PracticeSkyCloudLayer layer = {0};
  layer.depth = index / 2.0;
  double size = s->cloud_scale * (0.5 + 0.5 * layer.depth);
  layer.scale_y = 1 / size;
  layer.scale_x = layer.scale_y / s->cloud_stretch;
  double band = s->cloud_bottom - s->cloud_top;
  double centre = s->cloud_bottom - band * (0.22 + 0.5 * layer.depth);
  double half = band * (0.24 + 0.1 * layer.depth);
  layer.top = fmax(centre - half, s->cloud_top);
  layer.bottom = fmin(centre + half, s->cloud_bottom);
  double travelled =
      s->wind * (0.35 + 0.65 * layer.depth) * seconds * 2 * layer.scale_x;
  layer.drift_x = hash(s->seed, index, 1) * 64 - travelled;
  layer.drift_y = hash(s->seed, index, 2) * 64;
  layer.detail_x = hash(s->seed, index, 3) * 64 - travelled * 1.25;
  layer.detail_y = hash(s->seed, index, 4) * 64 - seconds * 0.02;
  layer.threshold = 0.62 - s->cloud_cover * (0.8 + 0.2 * layer.depth) * 0.35;
  layer.soft = s->cloud_soft * (1.3 - 0.3 * layer.depth);
  layer.opacity = s->cloud_opacity * (0.5 + 0.5 * layer.depth);
  layer.haze = 0.5 * (1 - layer.depth);
  return layer;
}

PracticeSky practice_sky_at(const PracticeSkyScenery *s, double hour, double unix_time,
                            double seconds, PracticeBannerView window) {
  PracticeSky sky = {0};
  sky.night = s->night;
  sky.alpine = s->alpine;
  sky.seconds = seconds;
  sky.horizon_line = s->horizon_line;
  sky.star_field = s->star_field;
  double turn = (hour - 6) / 12;
  sky.arc = turn - floor(turn);
  int rising = sky.arc < 0.5;
  double from_horizon = rising ? sky.arc : 1 - sky.arc;
  sky.twilight = 1 - step(0, 0.2, from_horizon);
  double height = sin(sky.arc * SKY_PI);
  PracticeSkyColor zenith = rgb(s->zenith), horizon = rgb(s->horizon);
  PracticeSkyColor twilight = rgb(s->twilight);
  if (s->night) {
    PracticeSkyColor rim = rising ? twilight : mix(twilight, rgb(0x4f8fa6), 0.6);
    sky.zenith = mix(zenith, mix(zenith, horizon, 0.3), sky.twilight);
    sky.horizon = mix(horizon, mix(horizon, rim, 0.6), sky.twilight);
    sky.light = rgb(s->light);
    sky.glow = rgb(s->halo);
    sky.glow_strength = s->glow_strength;
    sky.stars = 1 - 0.55 * sky.twilight;
    sky.cloud_rim = mix(sky.glow, rim, 0.6 * sky.twilight);
  } else {
    PracticeSkyColor rim = rising ? twilight : mix(twilight, rgb(0xff7a3d), 0.5);
    PracticeSkyColor pale = mix(zenith, horizon, 0.22 * (1 - height));
    sky.zenith = mix(pale, mix(pale, rgb(0x6d6aa8), 0.45), sky.twilight);
    sky.horizon = mix(horizon, rim, 0.9 * sky.twilight);
    sky.light = mix(rgb(s->light), rgb(0xffc98a), sky.twilight);
    sky.glow = mix(rgb(s->halo), rim, 0.7 * sky.twilight);
    sky.glow_strength = s->glow_strength + 0.12 * sky.twilight;
    sky.cloud_rim = sky.glow;
  }
  sky.middle = mix(sky.zenith, sky.horizon, 0.42 + 0.2 * sky.twilight);
  // Frame a different part of the sky in each scene. Follow a shallow arc
  // so the portrait crop never puts the light directly behind a face.
  sky.light_x =
      window.left + window.width * (s->light_x + s->travel * (2 * sky.arc - 1));
  sky.light_y = window.top +
                window.height *
                    (s->light_y + (1 - height) * (s->horizon_line - s->light_y) * 0.52);
  if (sky.alpine) {
    sky.middle = mix(rgb(s->night ? 0x494489 : 0xffe2be), twilight, 0.24 * sky.twilight);
    sky.light_y = s->light_y + (1 - height) * 0.035;
  }
  sky.axis_x = cos(s->tilt);
  sky.axis_y = sin(s->tilt);
  sky.light_radius = s->disc;
  double months = (unix_time - 947182440.0) / 2551442.9;
  double moon = months - floor(months);
  sky.moon_shadow = cos(2 * SKY_PI * moon);
  sky.moon_waning = moon > 0.5;
  sky.cloud_light = mix(rgb(s->cloud_light), sky.glow, 0.35 * sky.twilight);
  sky.cloud_shade = mix(rgb(s->cloud_shade), sky.horizon, 0.25 * sky.twilight);
  for (int index = 0; index < 3; index++) {
    sky.layers[index] = cloud_layer(s, index, seconds);
  }
  return sky;
}

PracticeSky practice_breath_sky(int background) {
  int sunrise = background == 3, twilight = background == 2;
  PracticeSkyScenery scene = practice_banner_scenery[sunrise ? 0 : 1];
  // Fill the frame with sky. Keep the illuminated cloud bank below the face
  // and the brightest part of the horizon away from the playback controls.
  scene.horizon_line = 0.97;
  scene.cloud_top = 0.59;
  scene.cloud_bottom = 0.98;
  scene.cloud_opacity = sunrise ? 0.76 : twilight ? 0.45 : 0.23;
  scene.cloud_cover = 0.5;
  scene.light_x = 0.82;
  scene.light_y = 0.86;
  scene.travel = 0;
  scene.star_field = twilight ? 69 : 92;
  scene.glow_strength = sunrise ? 0.75 : twilight ? 0.38 : 0.14;
  scene.halo = sunrise ? 0xfff5cb : twilight ? 0xd47cab : 0x6493d8;
  PracticeSky sky = practice_sky_at(&scene, sunrise ? 6.5 : twilight ? 19 : 0, 0, 0,
                                    (PracticeBannerView){0, 0, 1, 1});
  sky.full_sky = 1;
  sky.stars = sunrise ? 0 : twilight ? 0.32 : 1;
  sky.zenith = rgb(sunrise ? 0x86cbea : twilight ? 0x24214e : 0x040923);
  sky.middle = rgb(sunrise ? 0xffe5cf : twilight ? 0x493d78 : 0x132852);
  sky.horizon = rgb(sunrise ? 0xffdc94 : twilight ? 0x834571 : 0x345b86);
  if (twilight) {
    sky.cloud_light = rgb(0xd47cab);
    sky.cloud_shade = rgb(0x493364);
    sky.glow = rgb(0xd47cab);
    sky.twilight = 0.28;
  }
  return sky;
}

static void paint_stars(const PracticeSky *s, PracticeBannerCanvas c) {
  double radians = 0.0174532925199433, centre = 3 * radians;
  double sin_centre = sin(centre), cos_centre = cos(centre),
         half_width = tan(46 * radians);
  double scale_x = c.width / c.view.width, scale_y = c.height / c.view.height;
  for (size_t index = 0;
       index < sizeof practice_banner_stars / sizeof *practice_banner_stars; index++) {
    const PracticeBannerStar *star = &practice_banner_stars[index];
    double declination = star->dec * radians,
           ascension = (star->ra - s->star_field) * radians;
    double depth =
        sin_centre * sin(declination) + cos_centre * cos(declination) * cos(ascension);
    if (depth <= 0.3) {
      continue;
    }
    double u = 0.5 - cos(declination) * sin(ascension) / (2 * half_width * depth);
    double elevation =
        cos_centre * sin(declination) - sin_centre * cos(declination) * cos(ascension);
    double v = s->horizon_line * 0.45 - elevation / (half_width * depth);
    if (s->full_sky) {
      v = 0.40 + (v - 0.45 * s->horizon_line) * 1.36;
    }
    double haze = step(s->horizon_line, s->horizon_line - 0.12, v);
    if (s->full_sky) {
      // Give the counter and phase label room in the star field itself.
      haze *= step(0.08, 0.24, hypot(u - 0.5, v - 0.46));
    }
    double px = (u - c.view.left) * scale_x - 0.5,
           py = (v - c.view.top) * scale_y - 0.5;
    if (haze <= 0 || px < -2 || py < -2 || px > c.width + 1 || py > c.height + 1) {
      continue;
    }
    double pace = 1.1 + 2.4 * hash(star->hip, 0, 7);
    double flicker =
        0.7 + 0.3 * sin(s->seconds * pace + hash(star->hip, 0, 8) * 2 * SKY_PI);
    double brightness =
        0.46 * pow(10, (530.0 - star->magnitude) / 640) * flicker * haze * s->stars;
    /* Store the subcell position and brightness in BA. Adjacent cells share
       the position so the shader can evaluate the halo with one fetch. */
    int x = (int)floor(px + .5), y = (int)floor(py + .5);
    for (int row = y - 1; row <= y + 1; row++) {
      for (int column = x - 1; column <= x + 1; column++) {
        if (row < 0 || row >= c.height || column < 0 || column >= c.width) {
          continue;
        }
        unsigned char *cell = c.pixels + ((size_t)row * c.width + column) * 4;
        double dx = px - column, dy = py - row;
        double distance = dx * dx + dy * dy;
        if (cell[2]) {
          double old_x = ((cell[3] & 15) - 7.5) / 5, old_y = ((cell[3] >> 4) - 7.5) / 5;
          if (old_x * old_x + old_y * old_y <= distance) {
            continue;
          }
        }
        cell[2] = (unsigned char)(255 * fmin(1, sqrt(brightness) * .6) + .5);
        cell[3] = (unsigned char)((int)(dx * 5 + 8) | ((int)(dy * 5 + 8) << 4));
      }
    }
  }
}

void practice_disc_paint(const PracticeSky *s, PracticeBannerCanvas c) {
  memset(c.pixels, 0, (size_t)c.width * c.height * 4);
  if (s->light_radius <= 0) {
    return;
  }
  double scale_x = c.width / (c.view.width * 2), scale_y = c.height / c.view.height;
  double radius_x = s->light_radius * scale_x, radius_y = s->light_radius * scale_y;
  double centre_x = (s->light_x - c.view.left) * 2 * scale_x;
  double centre_y = (s->light_y - c.view.top) * scale_y;
  int first_row = (int)floor(centre_y - radius_y) - 1,
      last_row = (int)floor(centre_y + radius_y) + 1;
  int first_column = (int)floor(centre_x - radius_x) - 1,
      last_column = (int)floor(centre_x + radius_x) + 1;
  for (int row = first_row; row <= last_row; row++) {
    if (row < 0 || row >= c.height) {
      continue;
    }
    double y = (row + 0.5 - centre_y) / radius_y;
    for (int column = first_column; column <= last_column; column++) {
      if (column < 0 || column >= c.width) {
        continue;
      }
      double x = (column + 0.5 - centre_x) / radius_x;
      double r2 = x * x + y * y;
      double cover = fmin((1 - sqrt(r2)) * radius_y + 0.5, 1);
      if (cover <= 0) {
        continue;
      }
      // Evaluate the rotated terminator only inside the tiny disc. Opaque
      // earthshine hides background stars on the unlit side of the moon.
      PracticeSkyColor light = s->light;
      if (s->night) {
        double u = x * s->axis_x + y * s->axis_y;
        double v = y * s->axis_x - x * s->axis_y;
        double edge = s->moon_shadow * sqrt(fmax(1 - v * v, 0));
        double lit = step(-0.62, 0.62, ((s->moon_waning ? -u : u) - edge) * radius_x);
        PracticeSkyColor shade = mix(s->zenith, s->glow, 0.23 + 0.13 * r2);
        // Soft pearl shading rather than a flat white cutout.
        double detail = 0.09 * step(0.03, 0.33, (u + 0.58) * (u + 0.58) + v * v);
        light = mix(shade, mix(light, s->glow, 0.14 * r2 + detail), lit);
      } else {
        light = mix(light, s->glow, 0.28 * r2 * r2);
      }
      unsigned char *pixel = c.pixels + ((size_t)row * c.width + column) * 4;
      pixel[0] = (unsigned char)(light.r + 0.5);
      pixel[1] = (unsigned char)(light.g + 0.5);
      pixel[2] = (unsigned char)(light.b + 0.5);
      pixel[3] = (unsigned char)(255 * cover + 0.5);
    }
  }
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

/* RG stores periodic noise, BA the projected Hipparcos star field.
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
    "  bool alpine=data[5].w>0.;\n"
    "  float down = min(p.y/data[1].w,1.);\n"
    "  vec3 air = mix(data[0].rgb,data[1].rgb,min(down/.55,1.));\n"
    "  air = mix(air,data[2].rgb,max((down-.55)/.45,0.));\n"
    "  vec2 light = data[7].xy*vec2(aspect,1.);\n"
    // Cropping around the terrace raises the ridge in landscape windows.
    // Keep the light above it, in the same height units as the disc radius.
    "  if (alpine) light.y=mix(light.y,.095,smoothstep(1.2,2.,aspect));\n"
    "  vec2 d = p-light;\n"
    "  float glow = 1./(1.+dot(d,d)*data[7].z);\n"
    "  float rim = data[2].w*.55;\n"
    "  float amount = data[3].w*glow*glow + "
    "smoothstep(.4,1.,down)*rim/(1.+5.*d.x*d.x);\n"
    "  air = mix(air,data[3].rgb,min(amount,1.));\n"
    "  if (data[7].w > 0.) {\n"
    // Two scales of the periodic sky noise break up the diagonal band of starlight.
    "    if (alpine) {\n"
    "      vec2 q=p-vec2(.5*aspect,.16);\n"
    "      vec2 dust=textureLod(image,q*.8,0.).rg;\n"
    "      float mist=textureLod(image,q*3.7,0.).g;\n"
    "      float band=q.y+.28*q.x+.12*(dust.x-.5);\n"
    "      float haze=smoothstep(.28,.76,dust.y*.7+mist*.3)/(1.+170.*band*band);\n"
    "      air+=vec3(.13,.15,.24)*haze;\n"
    "    }\n"
    // Keep angular distances isotropic when the banner changes shape. The
    // catalogue covers two height units across. Crop about its centre and
    // wrap extra-wide views before the integer texture lookup.
    "    float starX=data[4].w>0. ? uv.x : fract(.5+.5*(p.x-.5*aspect));\n"
    "    vec2 grid=vec2(starX,p.y*.5)*vec2(textureSize(image,0));\n"
    "    vec2 star=texelFetch(image,ivec2(grid),0).ba;\n"
    "    float code=floor(star.y*255.+.5);\n"
    "    vec2 offset=(vec2(mod(code,16.),floor(code/16.))-7.5)/5.;\n"
    "    vec2 dist=(fract(grid)-.5-offset)*vec2(data[4].w>0. ? aspect : 2.,2.)/128.;\n"
    "    float r2=dot(dist,dist)*90000.;\n"
    // Full-screen stars have a small pixel-sized core, even in portrait. Fade
    // the halo before the edge of its three-cell lookup neighbourhood.
    "    if (alpine || data[4].w>0.) {\n"
    "      float scale=alpine ? extent.y/height : clamp(extent.y,320.,1000.);\n"
    "      r2=dot(dist,dist)*scale*scale*2.;\n"
    "    }\n"
    "    float intensity=star.x*star.x*(2.5/(1.+r2)+.3/(1.+.12*r2));\n"
    "    if (alpine || data[4].w>0.) intensity*=1.-smoothstep(4.,32.,r2);\n"
    "    air=mix(air,vec3(.933,.953,1.),min(1.,intensity));\n"
    "  }\n"
    // Draw the light in height units. Its terminator and edge stay circular
    // across portrait, ultrawide and fractional display scales.
    "  if (alpine) {\n"
    "    bool moon=data[7].w>0.;\n"
    "    float radius=moon ? .032 : .044;\n"
    "    float edge=height/extent.y;\n"
    "    float r=length(d);\n"
    "    float disc=1.-smoothstep(radius-edge,radius+edge,r);\n"
    "    vec3 lightColor=data[11].yzw;\n"
    "    if (moon && disc>0.) {\n"
    "      vec2 axis=data[15].yz;\n"
    "      float side=dot(d,axis)*data[15].w;\n"
    "      float depth=sqrt(max(0.,radius*radius-r*r+side*side));\n"
    "      float lit=smoothstep(-edge,edge,side-depth*data[6].w);\n"
    "      lightColor=mix(mix(data[0].rgb,data[3].rgb,.26),lightColor,lit);\n"
    "    }\n"
    "    air=mix(air,lightColor,disc);\n"
    "  }\n"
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
  if (s->night) {
    paint_stars(s,
                (PracticeBannerCanvas){{0, 0, 1, 2}, SKY_LOOKUP, SKY_LOOKUP, pixels});
  }
  double reach = s->light_radius > 0 ? s->light_radius * (s->night ? 3.4 : 5) : 0.52;
  if (s->alpine) reach = s->night ? .12 : .18;
  float params[20][4] = {{COLOR(s->zenith), s->horizon_line + .03},
                         {COLOR(s->middle), s->horizon_line},
                         {COLOR(s->horizon), s->twilight},
                         {COLOR(s->glow), s->glow_strength},
                         {COLOR(s->cloud_shade), s->full_sky},
                         {COLOR(s->cloud_light), s->alpine},
                         {COLOR(s->cloud_rim), s->moon_shadow},
                         {s->light_x, s->light_y, 1 / (reach * reach), s->stars}};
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
  params[11][1] = s->light.r / 255;
  params[11][2] = s->light.g / 255;
  params[11][3] = s->light.b / 255;
  params[15][1] = s->axis_x;
  params[15][2] = s->axis_y;
  params[15][3] = s->moon_waning ? -1 : 1;
  unsigned char *extra = pixels + sizeof p->lookup;
  memcpy(extra, params, sizeof params);
  memcpy(extra + sizeof params, fragment, sizeof fragment);
}

#undef COLOR

void practice_steam_paint(int night, double seconds, PracticeBannerCanvas c) {
  PracticeSkyColor color = rgb(night ? 0xb6d6ed : 0xf4fbff);
  for (size_t pixel = 0; pixel < (size_t)c.width * c.height; pixel++) {
    c.pixels[pixel * 4] = (unsigned char)color.r;
    c.pixels[pixel * 4 + 1] = (unsigned char)color.g;
    c.pixels[pixel * 4 + 2] = (unsigned char)color.b;
    c.pixels[pixel * 4 + 3] = 0;
  }
  double scale_x = c.width / (c.view.width * 2), scale_y = c.height / c.view.height;
  for (int index = 0; index < 28; index++) {
    double life = 4.4 + 3.4 * hash(7, index, 1);
    double lives = seconds / life + hash(7, index, 2), born = floor(lives),
           age = lives - born;
    int generation = (int)(born - floor(born / 4096) * 4096),
        place = index * 4099 + generation;
    double climb = age * (1.7 - 0.7 * age);
    double sway =
        sin(age * (4 + 3 * hash(7, place, 4)) + hash(7, place, 5) * 2 * SKY_PI);
    double x = 0.39 + 0.22 * hash(7, place, 3) +
               0.022 * climb * (0.3 + 1.4 * hash(7, place, 6)) + 0.012 * sway * age;
    double y = 0.655 - 0.42 * climb * (0.55 + 0.45 * hash(7, place, 7));
    double radius = (0.022 + 0.075 * age) * (0.75 + 0.5 * hash(7, place, 8));
    double thin = 1 - age, density = step(0, 0.1, age) * thin * (0.4 + 0.6 * thin);
    double strength = density * (night ? 0.65 : 0.85);
    if (strength <= 0.004) {
      continue;
    }
    double cx = (x - c.view.left) * 2 * scale_x, cy = (y - c.view.top) * scale_y;
    double rx = radius * scale_x, ry = radius * scale_y;
    int first_row = (int)floor(cy - ry), last_row = (int)floor(cy + ry) + 1;
    int first_column = (int)floor(cx - rx), last_column = (int)floor(cx + rx) + 1;
    for (int row = first_row; row <= last_row; row++) {
      if (row < 0 || row >= c.height) {
        continue;
      }
      double py = (row + 0.5 - cy) / ry;
      for (int column = first_column; column <= last_column; column++) {
        if (column < 0 || column >= c.width) {
          continue;
        }
        double px = (column + 0.5 - cx) / rx, inside = 1 - px * px - py * py;
        if (inside > 0) {
          size_t at = ((size_t)row * c.width + column) * 4 + 3;
          double alpha = c.pixels[at];
          c.pixels[at] =
              (unsigned char)(alpha + (255 - alpha) * strength * inside * inside + 0.5);
        }
      }
    }
  }
}
