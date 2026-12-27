// Included by breath_circle.h after the shared raster helpers.
static float breath_ease(float x) { return x * x * (3 - 2 * x); }
static float breath_sq(float v) { return v * v; }
typedef struct {
  unsigned char *pixels;
  int n, low, high, highlight;
  float unit;
} BreathPaint;
static inline unsigned char *breath_pixel(BreathPaint paint, int x, int y) {
  return paint.pixels + 4 * (y * paint.n + x);
}
static int breath_blend(int a, int b, float f) {
  f = breath_limit(f);
  int rgb = 0;
  for (int shift = 0; shift <= 16; shift += 8) {
    float u = (a >> shift) & 255, v = (b >> shift) & 255;
    rgb |= (int)(u + f * (v - u)) << shift;
  }
  return rgb;
}

// Light strokes accumulate in a transparent buffer. Keep each sample's centre
// between pixels so slow subpixel travel doesn't toggle between adjacent rows.
static void breath_light(unsigned char *p, int rgb, float power) {
  // Accumulate premultiplied light, then convert once per covered pixel.
  if (power < .002f)
    return;
  for (int c = 0; c < 3; c++)
    p[c] = breath_byte(p[c] + power * ((rgb >> (16 - 8 * c)) & 255) + .5f);
  p[3] = breath_byte(p[3] + 255 * power + .5f);
}
static void breath_thread(BreathPaint paint, float x, float y, int rgb,
                          float energy) {
  x += (paint.n * .5f) - .5f;
  y += (paint.n * .5f) - .5f;
  if (x < 0 || y < 0 || x >= paint.n - 1 || y >= paint.n - 1)
    return;
  int i = (int)x, j = (int)y;
  x -= i;
  y -= j;
  unsigned char *p = breath_pixel(paint, i, j);
  breath_light(p, rgb, energy * (1 - x) * (1 - y));
  breath_light(p + 4, rgb, energy * x * (1 - y));
  breath_light(p + paint.n * 4, rgb, energy * (1 - x) * y);
  breath_light(p + paint.n * 4 + 4, rgb, energy * x * y);
}
static void breath_glow(BreathPaint paint, float x, float y, float r, int color,
                        float power) {
  r *= paint.unit;
  x += (paint.n * .5f);
  y += (paint.n * .5f);
  for (int j = fmaxf(0, y - r); j < fminf(paint.n, y + r + 1); j++)
    for (int i = fmaxf(0, x - r); i < fminf(paint.n, x + r + 1); i++) {
      float d = (breath_sq(i + .5f - x) + breath_sq(j + .5f - y)) / (r * r);
      if (d < 1)
        breath_light(breath_pixel(paint, i, j), color,
                     power * breath_sq(1 - d) / (1 + 6 * d));
    }
}

// Project each petal along its own axis. Ribs, the crease and the curled
// margin all use surface coordinates so the texture travels with the petal.
static void breath_lotus(BreathPaint paint, float r, float open) {
  int shadow = breath_blend(0, paint.low, .34f);
  for (int tier = 0; tier < 3; tier++) {
    float lift = breath_ease(breath_limit(open * 1.28f - .14f * tier));
    float len = r * (1 - tier * (.205f - .035f * lift));
    float width = len * (.26f + .052f * lift + .023f * tier);
    for (int k = 0; k < 8; k++) {
      float angle =
          (k + .5f * tier) * BREATH_TAU / 8 + (tier - 1) * (.16f - .13f * lift);
      float u = sinf(angle), v = -cosf(angle);
      float cx = (paint.n * .5f) + .5f * len * u,
            cy = (paint.n * .5f) + .5f * len * v;
      float dx = fabsf(u) * len * .5f + fabsf(v) * width * 1.2f + 2;
      float dy = fabsf(v) * len * .5f + fabsf(u) * width * 1.2f + 2;
      for (int j = fmaxf(0, cy - dy); j < fminf(paint.n, cy + dy); j++)
        for (int i = fmaxf(0, cx - dx); i < fminf(paint.n, cx + dx); i++) {
          float x = i + .5f - (paint.n * .5f), y = j + .5f - (paint.n * .5f);
          float t = (x * u + y * v) / len;
          if (t <= 0 || t >= 1)
            continue;
          float arc = 4 * t * (1 - t), w = width * arc * (.69f + .55f * t);
          float off = y * u - x * v - width * arc * (.18f - .09f * lift);
          float edge = w - fabsf(off);
          if (edge < -1)
            continue;
          float s = off / (w + .4f), fold = fabsf(s);
          float rib = sinf(64 * s + 4 * t + 7 * s * t);
          float grain = sinf(153 * s + 13 * t + rib) * .022f + rib * .035f;
          float ridge = 1 / (1 + breath_sq((s + .26f - .12f * t) * 5));
          float curl = 1 / (1 + breath_sq((fold - .89f) * 9));
          float shine = .38f * ridge + .25f * curl + .46f / (1 + edge * edge);
          float diffuse =
              .52f + .33f * t + .21f * fold - .15f * s - .12f * (u + v) + grain;
          int hue = breath_blend(paint.low, paint.high,
                                 .80f * t + .15f * tier + .16f * s);
          hue = breath_blend(shadow, hue, diffuse * (.59f + .20f * tier));
          hue = breath_blend(hue, paint.highlight,
                             shine * (.22f + .78f * t) + .37f * t * t * t);
          breath_over(breath_pixel(paint, i, j), hue,
                      .93f * breath_limit(.5f + edge * .65f));
        }
    }
  }
}

static void breath_tidal(BreathPaint paint, float r, float open) {
  // Two counterflowing sheets with denser light at each turning edge.
  int steps = 3 * paint.n;
  int colors[44];
  for (int j = 0; j < 44; j++)
    colors[j] = breath_blend(paint.low, paint.high, j / 43.f);
  for (int layer = 0; layer < 2; layer++)
    for (int i = 0; i < steps; i++) {
      float a = BREATH_TAU * i / steps, x = cosf(a), y = sinf(a);
      float phase = 3 * a + 1.5f * layer + open * (layer ? 1 : -1);
      float base = .76f + .13f * sinf(phase) + .065f * cosf(5 * a - open);
      float spread = .11f * sinf(phase + 1.7f) + .054f * sinf(2 * a - open);
      for (int j = 0; j < 44; j++) {
        float t = j / 43.f,
              b = r * (base + spread * (2 * t - 1) + .05f * t * t);
        int color = colors[layer ? 43 - j : j];
        breath_thread(paint, x * b, y * b, color,
                      (j == 0 || j == 43 ? .75f : .235f) * r / 180 *
                          paint.unit * 1280 / steps);
      }
    }
}

static void breath_ember(BreathPaint paint, float r, float open) {
  uint32_t seed = 284;
  for (int j = 0; j < 1950; j++) {
    float a = BREATH_TAU * breath_random(&seed), depth = breath_random(&seed);
    float drift = breath_random(&seed), k = breath_sq(depth);
    float len =
        r * (.66f + .33f * k - .12f * drift + .05f * sinf(a * 7 + open * 2));
    a += (.15f + .48f * k) * open + k * .58f;
    float u = cosf(a), v = sinf(a);
    int color = breath_blend(paint.low, paint.high,
                             breath_sq(1 - depth) + .22f * drift);
    if (j % 5 == 0)
      breath_glow(paint, u * len, v * len, 8 + 19 * drift, color,
                  .36f * (1 - .65f * k));
    for (int i = 0; i < 7; i++) {
      float t = i / 7.f, b = len - t * paint.unit * (1 + 7 * drift);
      breath_thread(paint, b * u + t * v * 9 * drift * paint.unit,
                    b * v - t * u * 9 * drift * paint.unit, color,
                    (.45f - .34f * k) * breath_sq(1 - t) *
                        breath_sq(paint.unit) * 13 / 7);
    }
    if (j % 13 == 0)
      breath_glow(paint, u * len, v * len, 2.8f, paint.highlight, .95f);
  }
}

static void breath_orbit(BreathPaint paint, float r, float open) {
  int steps = 3 * paint.n;
  for (int k = 0; k < 3; k++) {
    float axis = k * BREATH_TAU / 6 + .23f * open;
    float u = cosf(axis), v = sinf(axis), tilt = .38f + .16f * open;
    for (int i = 0; i < steps; i++) {
      float t = i * BREATH_TAU / steps + k * 2.1f + .94f * open;
      float a = r * cosf(t), b = r * sinf(t) * tilt;
      float x = a * u - b * v, y = a * v + b * u, z = .5f + .5f * sinf(t);
      int hue = breath_blend(paint.low, paint.high, z);
      for (int j = -6; j <= 6; j++) {
        float s = 1 + j * .009f;
        breath_thread(paint, x * s, y * s, hue,
                      breath_sq(paint.unit) * 1440 / steps * (.22f + .58f * z) /
                          (1 + .17f * j * j));
      }
      if (i % (steps / 2) == 0) {
        breath_glow(paint, x, y, 28, hue, .72f);
        breath_glow(paint, x, y, 5 + z * 4, paint.highlight, 1.6f);
      }
    }
  }
}

static void breath_bloom(BreathPaint paint, float r, float open) {
  for (int j = 284; j > 0; j--) {
    float d = sqrtf(j / 284.f), a = j * 2.39996323f + .48f * open * d;
    float len = r * (.19f + .74f * d), size = r * (.028f + .053f * d);
    float x = len * cosf(a), y = len * sinf(a);
    a += .25f + .67f * (1 - open) * d;
    float u = cosf(a), v = sinf(a);
    int hue = breath_blend(paint.low, paint.high, d * d);
    for (int i = -6; i <= 6; i++) {
      float w = i / 6.f;
      int color = breath_blend(hue, paint.highlight, .55f * breath_sq(w));
      int samples = (paint.n + 31) / 32;
      for (int k = -samples; k <= samples; k++) {
        float t = (float)k / samples, along = t * size,
              across = size * (.42f * w + .11f * t) * (1 - t * t);
        breath_thread(paint, x + u * along - v * across,
                      y + v * along + u * across, color,
                      (.22f + .29f * d) * (.61f + .39f * w) *
                          breath_sq(r / 180) * 33 / (2 * samples + 1));
      }
    }
  }
}

// Keep the reviewed gradients for the stock palette. Custom colors supply
// the same two stops, including the shadows and highlights.
static void breath_paint_skin(unsigned char *out, int n, float size, float open,
                              int a, int b, BreathLook look) {
  BreathPaint paint = {out,      n, b, a, breath_blend(a, 0xffffff, .72f),
                       n / 512.f};
  float r = size * (look.thumbnail ? .425f : .352f / .78f);
  switch (look.skin) {
  case 0:
    if (a == 0x58efdb && b == 0x477de1) {
      paint.low = 0x25388d;
      paint.high = 0x27cfc6;
      paint.highlight = 0xbdfff0;
    }
    breath_lotus(paint, r, open);
    break;
  case 1:
    if (a == 0x63cfff && b == 0x6759ed) {
      paint.low = 0x5545e4;
      paint.high = 0x68eaff;
      paint.highlight = 0xffffff;
    }
    breath_tidal(paint, r, open);
    break;
  case 2:
    if (a == 0xffb451 && b == 0xff476c) {
      paint.low = 0xff3853;
      paint.high = 0xffad42;
      paint.highlight = 0xffedb5;
    }
    breath_ember(paint, r, open);
    break;
  case 3:
    if (a == 0xc584ff && b == 0x5baaff) {
      paint.low = 0x5476ff;
      paint.high = 0xe6acff;
      paint.highlight = 0xfbf0ff;
    }
    breath_orbit(paint, r, open);
    break;
  case 4:
    if (a == 0xff81b4 && b == 0xff8a57) {
      paint.low = 0xf0579f;
      paint.high = 0xffac69;
      paint.highlight = 0xffefcb;
    }
    breath_bloom(paint, r, open);
    break;
  }
  for (int j = 0; j < n; j++)
    for (int i = 0; i < n; i++) {
      unsigned char *p = breath_pixel(paint, i, j);
      if (!p[3])
        continue;
      if (look.skin && p[3] < 255) {
        float gain = 255.f / p[3];
        for (int c = 0; c < 3; c++)
          p[c] = breath_byte(p[c] * gain + .5f);
      }
      if (!look.thumbnail) {
        float d =
            (breath_sq(i + .5f - n * .5f) + breath_sq(j + .5f - n * .5f)) /
            breath_sq(paint.unit);
        if (d < 4900)
          p[3] *= .15f + .85f * breath_ease(breath_limit((d - 420) / 4480));
      }
    }
}
