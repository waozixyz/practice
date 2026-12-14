/* Original Breeze banner sky, ported from practice_banner_sky.zi,
   practice_banner_sky_paint.zi and practice_banner_steam.zi. The painted
   landscape and character remain separate, unchanged artist resources. */
#include "banner_sky.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#define SKY_PI 3.141592653589793
#define NOISE_SIDE 128
#define MAX_SKY_SIDE 448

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

static void blend(unsigned char *pixels, size_t at, PracticeSkyColor color,
                  double amount) {
  pixels[at] = (unsigned char)(pixels[at] + (color.r - pixels[at]) * amount + 0.5);
  pixels[at + 1] =
      (unsigned char)(pixels[at + 1] + (color.g - pixels[at + 1]) * amount + 0.5);
  pixels[at + 2] =
      (unsigned char)(pixels[at + 2] + (color.b - pixels[at + 2]) * amount + 0.5);
}

static void paint_air(const PracticeSky *s, PracticeBannerCanvas c) {
  double step_x = c.view.width / c.width, step_y = c.view.height / c.height;
  double reach = s->light_radius > 0 ? s->light_radius * (s->night ? 3.4 : 5) : 0.52;
  double inverse_reach = 1 / (reach * reach);
  for (int row = 0; row < c.height; row++) {
    double v = c.view.top + (row + 0.5) * step_y;
    double down = fmin(v / s->horizon_line, 1);
    PracticeSkyColor air = down > 0.55
                               ? mix(s->middle, s->horizon, (down - 0.55) / 0.45)
                               : mix(s->zenith, s->middle, down / 0.55);
    double rim = step(0.4, 1, down) * s->twilight * 0.55;
    double dy = v - s->light_y;
    for (int column = 0; column < c.width; column++) {
      double u = c.view.left + (column + 0.5) * step_x;
      double dx = (u - s->light_x) * 2;
      double near = 1 / (1 + (dx * dx + dy * dy) * inverse_reach);
      double amount = s->glow_strength * near * near;
      if (rim > 0) {
        amount += rim / (1 + dx * dx * 5);
        if (amount > 1) {
          amount = 1;
        }
      }
      size_t at = ((size_t)row * c.width + column) * 4;
      PracticeSkyColor color = mix(air, s->glow, amount);
      c.pixels[at] = (unsigned char)(color.r + 0.5);
      c.pixels[at + 1] = (unsigned char)(color.g + 0.5);
      c.pixels[at + 2] = (unsigned char)(color.b + 0.5);
      c.pixels[at + 3] = 255;
    }
  }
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
    double haze = step(s->horizon_line, s->horizon_line - 0.12, v);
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
    int first_row = (int)floor(py) - 1, first_column = (int)floor(px) - 1;
    for (int row = first_row; row <= first_row + 3; row++) {
      for (int column = first_column; column <= first_column + 3; column++) {
        if (row < 0 || row >= c.height || column < 0 || column >= c.width) {
          continue;
        }
        double dx = column - px, dy = row - py,
               spread = 1 / (1 + 2.6 * (dx * dx + dy * dy));
        double level = brightness * spread * spread;
        if (level > 0.01) {
          blend(c.pixels, ((size_t)row * c.width + column) * 4, rgb(0xeef3ff),
                fmin(level, 1));
        }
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
  p->noise_ready = 1;
}

typedef struct {
  int first, next;
  double fraction;
} NoiseAxis;

static NoiseAxis noise_axis(double x) {
  double px = (x - floor(x)) * NOISE_SIDE;
  int first = (int)px;
  return (NoiseAxis){first % NOISE_SIDE, (first + 1) % NOISE_SIDE, px - first};
}

static double noise_at(const float *field, NoiseAxis x, NoiseAxis y) {
  const float *upper = field + y.first * NOISE_SIDE;
  const float *lower = field + y.next * NOISE_SIDE;
  double a = upper[x.first], b = upper[x.next];
  double c = lower[x.first], d = lower[x.next];
  double top = a + (b - a) * x.fraction, bottom = c + (d - c) * x.fraction;
  return top + (bottom - top) * y.fraction;
}

static void paint_clouds(PracticeSkyPainter *p, const PracticeSky *s,
                         PracticeSkyCloudLayer layer, PracticeBannerCanvas c) {
  double step_u = c.view.width / c.width, step_v = c.view.height / c.height;
  int first_row = (int)fmax(floor((layer.top - c.view.top) / step_v), 0);
  int last_row = (int)fmin(floor((layer.bottom - c.view.top) / step_v), c.height - 1);
  if (last_row < first_row || layer.bottom <= layer.top) {
    return;
  }
  /* Drift and scale are separable. Wrap each coordinate once per layer,
     not once for every pixel in the cloud band. */
  NoiseAxis broad_x[MAX_SKY_SIDE], fine_x[MAX_SKY_SIDE];
  for (int column = 0; column < c.width; column++) {
    double x = (c.view.left + (column + 0.5) * step_u) * 2;
    broad_x[column] = noise_axis(x * layer.scale_x + layer.drift_x);
    fine_x[column] = noise_axis(x * layer.scale_x * 2.3 + layer.detail_x);
  }
  double band = layer.bottom - layer.top;
  for (int row = first_row; row <= last_row; row++) {
    double v = c.view.top + (row + 0.5) * step_v, rise = (layer.bottom - v) / band;
    double high = rise * rise,
           threshold = layer.threshold + rise * 0.26 + high * high * 0.5;
    NoiseAxis broad_y = noise_axis(v * layer.scale_y * 0.3 + layer.drift_y);
    NoiseAxis fine_y = noise_axis(v * layer.scale_y * 2.3 + layer.detail_y);
    for (int column = 0; column < c.width; column++) {
      double broad = noise_at(p->noise, broad_x[column], broad_y);
      double density = 0;
      if (0.72 * broad + 0.28 > threshold) {
        double fine =
            noise_at(p->noise + NOISE_SIDE * NOISE_SIDE, fine_x[column], fine_y);
        double base = step(0, 0.12, rise + (fine - 0.5) * 0.1);
        density =
            step(threshold, threshold + layer.soft, 0.72 * broad + 0.28 * fine) * base;
      }
      p->density[(size_t)(row - first_row) * c.width + column] = (float)density;
    }
  }
  double towards_x = (s->light_x - (c.view.left + c.view.width * 0.5)) * 2;
  double towards_y = s->light_y - (layer.top + layer.bottom) * 0.5;
  double length = sqrt(towards_x * towards_x + towards_y * towards_y);
  double reach = c.height * 0.03 + 1.5;
  int dx = 0, dy = (int)-reach;
  if (length > 0.001) {
    dx = (int)floor(towards_x / length * reach + 0.5);
    dy = (int)floor(towards_y / length * reach + 0.5);
  }
  PracticeSkyColor lit_color = mix(s->cloud_light, s->horizon, layer.haze);
  PracticeSkyColor shade_color = mix(s->cloud_shade, s->horizon, layer.haze);
  for (int row = first_row; row <= last_row; row++) {
    double v = c.view.top + (row + 0.5) * step_v, rise = (layer.bottom - v) / band;
    int lit_row = row + dy;
    for (int column = 0; column < c.width; column++) {
      double density = p->density[(size_t)(row - first_row) * c.width + column];
      if (density <= 0.004) {
        continue;
      }
      int lit_column = column + dx;
      double towards = 0;
      if (lit_row >= first_row && lit_row <= last_row && lit_column >= 0 &&
          lit_column < c.width) {
        towards = p->density[(size_t)(lit_row - first_row) * c.width + lit_column];
      }
      double lit = fmax(0, fmin(0.42 + (density - towards) * 0.9 + rise * 0.3, 1));
      PracticeSkyColor color = mix(shade_color, lit_color, lit);
      color = mix(color, s->cloud_rim, (1 - density) * s->twilight * 0.55);
      blend(c.pixels, ((size_t)row * c.width + column) * 4, color,
            density * layer.opacity);
    }
  }
}

int practice_sky_paint(PracticeSkyPainter *p, const PracticeSky *s,
                       PracticeBannerCanvas c) {
  if (!c.pixels || c.width <= 0 || c.height <= 0 || c.width > MAX_SKY_SIDE ||
      c.height > MAX_SKY_SIDE || c.view.width <= 0 || c.view.height <= 0) {
    return 0;
  }
  size_t needed = (size_t)c.width * c.height;
  if (needed > p->density_capacity) {
    float *density = realloc(p->density, needed * sizeof *density);
    if (!density) {
      return 0;
    }
    p->density = density;
    p->density_capacity = needed;
  }
  if (!p->noise_ready) {
    noise_fill(p);
  }
  paint_air(s, c);
  if (s->night) {
    paint_stars(s, c);
  }
  for (int index = 0; index < 3; index++) {
    paint_clouds(p, s, s->layers[index], c);
  }
  return 1;
}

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
