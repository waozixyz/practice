// Offline design study. The left side calls the unmodified Practice renderer.
#include "../../content/breath_circle.h"

#define N 512
#define MID (N / 2)
static unsigned char frame[N * N * 4];
static BreathArt current;
static const int colors[][2] = {{0x58efdb, 0x477de1}, {0x63cfff, 0x6759ed},
                                {0xffb451, 0xff476c}, {0xc584ff, 0x5baaff},
                                {0xff81b4, 0xff8a57}, {0x66efdc, 0x739fff}};
static float ease(float x) { return x * x * (3 - 2 * x); }
static float sq(float v) { return v * v; }
static unsigned char *pixel(int x, int y) { return frame + 4 * (y * N + x); }
static int blend(int a, int b, float f) {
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
static void light(unsigned char *p, int rgb, float power) {
  float a = p[3] / 255.f, alpha = fminf(1, a + power);
  if (alpha < .004f)
    return;
  for (int c = 0; c < 3; c++) {
    float source = (rgb >> (16 - 8 * c)) & 255;
    p[c] = breath_byte((p[c] * a + power * source) / alpha + .5f);
  }
  p[3] = (unsigned char)(alpha * 255 + .5f);
}
static void thread(float x, float y, int rgb, float energy) {
  x += MID - .5f;
  y += MID - .5f;
  if (x < 0 || y < 0 || x >= N - 1 || y >= N - 1)
    return;
  int i = (int)x, j = (int)y;
  x -= i;
  y -= j;
  unsigned char *p = pixel(i, j);
  light(p, rgb, energy * (1 - x) * (1 - y));
  light(p + 4, rgb, energy * x * (1 - y));
  light(p + N * 4, rgb, energy * (1 - x) * y);
  light(p + N * 4 + 4, rgb, energy * x * y);
}
static void glow(float x, float y, float r, int color, float power) {
  x += MID;
  y += MID;
  for (int j = fmaxf(0, y - r); j < fminf(N, y + r + 1); j++)
    for (int i = fmaxf(0, x - r); i < fminf(N, x + r + 1); i++) {
      float d = (sq(i + .5f - x) + sq(j + .5f - y)) / (r * r);
      if (d < 1)
        light(pixel(i, j), color, power * sq(1 - d) / (1 + 6 * d));
    }
}

// Project each petal along its own axis. Ribs, the crease and the curled
// margin all use surface coordinates so the texture travels with the petal.
static void lotus(float r, float open) {
  for (int tier = 0; tier < 3; tier++) {
    float lift = ease(breath_limit(open * 1.28f - .14f * tier));
    float len = r * (1 - tier * (.205f - .035f * lift));
    float width = len * (.26f + .052f * lift + .023f * tier);
    for (int k = 0; k < 8; k++) {
      float angle =
          (k + .5f * tier) * BREATH_TAU / 8 + (tier - 1) * (.16f - .13f * lift);
      float u = sinf(angle), v = -cosf(angle);
      float cx = MID + .5f * len * u, cy = MID + .5f * len * v;
      float dx = fabsf(u) * len * .5f + fabsf(v) * width * 1.2f + 2;
      float dy = fabsf(v) * len * .5f + fabsf(u) * width * 1.2f + 2;
      for (int j = fmaxf(0, cy - dy); j < fminf(N, cy + dy); j++)
        for (int i = fmaxf(0, cx - dx); i < fminf(N, cx + dx); i++) {
          float x = i + .5f - MID, y = j + .5f - MID;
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
          float ridge = 1 / (1 + sq((s + .26f - .12f * t) * 5));
          float curl = 1 / (1 + sq((fold - .89f) * 9));
          float shine = .38f * ridge + .25f * curl + .46f / (1 + edge * edge);
          float diffuse =
              .52f + .33f * t + .21f * fold - .15f * s - .12f * (u + v) + grain;
          int hue =
              blend(0x25388d, 0x27cfc6, .80f * t + .15f * tier + .16f * s);
          hue = blend(0x051d42, hue, diffuse * (.59f + .20f * tier));
          hue = blend(hue, 0xbdfff0,
                      shine * (.22f + .78f * t) + .37f * t * t * t);
          breath_over(pixel(i, j), hue, .93f * breath_limit(.5f + edge * .65f));
        }
    }
  }
}

static void tidal(float r, float open) {
  // Two counterflowing sheets with denser light at each turning edge.
  for (int layer = 0; layer < 2; layer++)
    for (int i = 0; i <= 1280; i++) {
      float a = BREATH_TAU * i / 1280, x = cosf(a), y = sinf(a);
      float phase = 3 * a + 1.5f * layer + open * (layer ? 1 : -1);
      float base = .76f + .13f * sinf(phase) + .065f * cosf(5 * a - open);
      float spread = .11f * sinf(phase + 1.7f) + .054f * sinf(2 * a - open);
      for (int j = 0; j < 44; j++) {
        float t = j / 43.f,
              b = r * (base + spread * (2 * t - 1) + .05f * t * t);
        int color = blend(0x5545e4, 0x68eaff, layer ? 1 - t : t);
        thread(x * b, y * b, color,
               (j == 0 || j == 43 ? .75f : .235f) * r / 180);
      }
    }
}

static void ember(float r, float open) {
  uint32_t seed = 284;
  for (int j = 0; j < 1950; j++) {
    float a = BREATH_TAU * breath_random(&seed), depth = breath_random(&seed);
    float drift = breath_random(&seed), k = sq(depth);
    float len =
        r * (.66f + .33f * k - .12f * drift + .05f * sinf(a * 7 + open * 2));
    a += (.15f + .48f * k) * open + k * .58f;
    float u = cosf(a), v = sinf(a);
    int color = blend(0xff3853, 0xffad42, sq(1 - depth) + .22f * drift);
    if (j % 5 == 0)
      glow(u * len, v * len, 8 + 19 * drift, color, .36f * (1 - .65f * k));
    for (int i = 0; i < 13; i++) {
      float t = i / 13.f, b = len - t * (1 + 7 * drift);
      thread(b * u + t * v * 9 * drift, b * v - t * u * 9 * drift, color,
             (.45f - .34f * k) * sq(1 - t));
    }
    if (j % 13 == 0)
      glow(u * len, v * len, 2.8f, 0xffedb5, .95f);
  }
}

static void orbit(float r, float open) {
  for (int k = 0; k < 3; k++) {
    float axis = k * BREATH_TAU / 6 + .23f * open;
    float u = cosf(axis), v = sinf(axis), tilt = .38f + .16f * open;
    for (int i = 0; i < 1440; i++) {
      float t = i * BREATH_TAU / 1440 + k * 2.1f + .94f * open;
      float a = r * cosf(t), b = r * sinf(t) * tilt;
      float x = a * u - b * v, y = a * v + b * u, z = .5f + .5f * sinf(t);
      int hue = blend(0x5476ff, 0xe6acff, z);
      for (int j = -6; j <= 6; j++) {
        float s = 1 + j * .009f;
        thread(x * s, y * s, hue, (.22f + .58f * z) / (1 + .17f * j * j));
      }
      if (i % 720 == 0) {
        glow(x, y, 28, hue, .72f);
        glow(x, y, 5 + z * 4, 0xfbf0ff, 1.6f);
      }
    }
  }
}

static void bloom(float r, float open) {
  for (int j = 284; j > 0; j--) {
    float d = sqrtf(j / 284.f), a = j * 2.39996323f + .48f * open * d;
    float len = r * (.19f + .74f * d), size = r * (.028f + .053f * d);
    float x = len * cosf(a), y = len * sinf(a);
    a += .25f + .67f * (1 - open) * d;
    float u = cosf(a), v = sinf(a);
    int hue = blend(0xf0579f, 0xffac69, d * d);
    for (int i = -6; i <= 6; i++) {
      float w = i / 6.f;
      int color = blend(hue, 0xffefcb, .55f * sq(w));
      for (int k = -16; k <= 16; k++) {
        float t = k / 16.f, along = t * size,
              across = size * (.42f * w + .11f * t) * (1 - t * t);
        thread(x + u * along - v * across, y + v * along + u * across, color,
               (.22f + .29f * d) * (.61f + .39f * w) * sq(r / 180));
      }
    }
  }
}

static void glass(float r) {
  for (int j = 0; j < N; j++)
    for (int i = 0; i < N; i++) {
      float x = (i + .5f - MID) / r, y = (j + .5f - MID) / r, d = x * x + y * y;
      if (d >= 1)
        continue;
      float z = sqrtf(1 - d), l = .62f * y - .4f * x + .41f * z;
      float rim = sq(1 - z), caustic = 1 / (1 + 90 * sq(l - .74f));
      float reflection =
          1 / (1 + 160 * sq(z - .38f) + 7 * sq(x + .47f) + 6 * sq(y + .72f));
      int tint = blend(0x142d55, 0x46d7d5,
                       .20f + .4f * l + .64f * rim + .21f * caustic);
      tint = blend(tint, 0xb6fff1, .87f * reflection + .44f * rim);
      breath_over(pixel(i, j), tint, breath_limit((1 - d) * r * .5f));
    }
}

unsigned char *render(int proposed, int skin, float amount, int ticks,
                      float progress) {
  int a = colors[skin][0], b = colors[skin][1];
  if (!proposed) {
    BreathLook look = {skin, a, b, 0, 0, -1, 5, 100, 0};
    return breath_circle(&current, frame, 320, amount, ticks, progress, 1, look)
               ? frame
               : NULL;
  }
  memset(frame, 0, sizeof frame);
  float open = ease(amount), scale = .5f + .5f * open;
  float r = .352f * N * scale;
  switch (skin) {
  case 0:
    lotus(r, open);
    break;
  case 1:
    tidal(r, open);
    break;
  case 2:
    ember(r, open);
    break;
  case 3:
    orbit(r, open);
    break;
  case 4:
    bloom(r, open);
    break;
  case 5:
    glass(.4422f * N * scale);
    break;
  }
  if (skin != 5) {
    for (int j = 0; j < N; j++)
      for (int i = 0; i < N; i++) {
        float d = sq(i + .5f - MID) + sq(j + .5f - MID);
        if (d < 4900)
          pixel(i, j)[3] *= .15f + .85f * ease(breath_limit((d - 420) / 4480));
      }
  }
  if (ticks) {
    float width = N * 5.f / 300;
    float radius =
        skin == 5 ? N * 1.34f * .315f * scale - width * .5f : N * .459f;
    breath_ring(frame, N, radius, width, ticks, progress, 0, a, 1, skin == 5);
  }
  return frame;
}
