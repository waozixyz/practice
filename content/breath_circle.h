#ifndef PRACTICE_BREATH_CIRCLE_H
#define PRACTICE_BREATH_CIRCLE_H

#include <math.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>

static inline float breath_limit(float value) {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

// The patterns pacer: a plain antialiased disc in the accent colour.
static inline void pace_disc(unsigned char *pixels, int size, float amount,
                             int dark) {
  float center = size * .5f, radius = (center - 1) * (.5f + .5f * amount);
  unsigned char rgb[3] = {dark ? 128 : 0, dark ? 203 : 121, dark ? 196 : 107};
  memset(pixels, 0, (size_t)size * size * 4);
  for (int y = 0; y < size; ++y) {
    float dy = y + .5f - center;
    for (int x = 0; x < size; ++x) {
      float dx = x + .5f - center;
      float cover = radius + .5f - sqrtf(dx * dx + dy * dy);
      if (cover <= 0) {
        continue;
      }
      unsigned char *p = pixels + ((size_t)y * size + x) * 4;
      memcpy(p, rgb, 3);
      p[3] = (unsigned char)(255 * breath_limit(cover));
    }
  }
}

// Two colour weights per texel. Geometry is independent of the palette, timer
// and breathing clock, so only a change of design or resolution rebuilds it.
#define BREATH_TAU 6.28318530718f
typedef struct {
  unsigned char a, b;
} BreathInk;
typedef struct {
  BreathInk *layers;
  int edge, skin;
} BreathArt;
typedef struct {
  int skin, color, accent, placement, style, ring_color, width, size, thumbnail;
} BreathLook;

static inline unsigned char breath_byte(float x) {
  return (unsigned char)(x > 255 ? 255 : x);
}
static inline void breath_add(BreathInk *p, float mix, float strength) {
  p->a = breath_byte(p->a + strength * (1 - mix) + .5f);
  p->b = breath_byte(p->b + strength * mix + .5f);
}
// Sample a continuous filament with bilinear coverage, in a 1000-unit square.
static void breath_point(BreathInk *p, int n, float x, float y, float mix,
                         float power) {
  x = (x + 500) * n * .001f - .5f;
  y = (y + 500) * n * .001f - .5f;
  if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1)
    return;
  int i = (int)x, j = (int)y;
  x -= i;
  y -= j;
  p += j * n + i;
  breath_add(p, mix, power * (1 - x) * (1 - y));
  breath_add(p + 1, mix, power * x * (1 - y));
  breath_add(p + n, mix, power * (1 - x) * y);
  breath_add(p + n + 1, mix, power * x * y);
}
static void breath_seed(BreathInk *p, int n, float x, float y, float angle,
                        float rx, float ry, float mix, float power, int glow) {
  float scale = n * .001f, u = cosf(angle), v = sinf(angle);
  x = (x + 500) * scale - .5f;
  y = (y + 500) * scale - .5f;
  rx = fmaxf(.68f, rx * scale);
  ry = fmaxf(.68f, ry * scale);
  int left = (int)fmaxf(0, x - rx - 1), right = (int)fminf(n, x + rx + 2);
  int top = (int)fmaxf(0, y - rx - 1), bottom = (int)fminf(n, y + rx + 2);
  for (int j = top; j < bottom; j++)
    for (int i = left; i < right; i++) {
      float a = ((i - x) * u + (j - y) * v) / rx,
            b = ((j - y) * u - (i - x) * v) / ry, d = a * a + b * b;
      float cover = glow ? breath_limit((1 - d) / (1 + 20 * d))
                         : breath_limit(.5f + (1 - d) * ry * .5f);
      breath_add(p + j * n + i, mix, power * cover);
    }
}
static float breath_random(uint32_t *seed) {
  *seed = *seed * 1664525u + 1013904223u;
  return (*seed >> 8) / 16777216.f;
}
static void breath_layer(BreathInk *p, int n, int skin, int rear) {
  int steps = 3 * n;
  if (skin == 1) {
    for (int i = 0; i < steps; i++) {
      float a = BREATH_TAU * i / steps, u = cosf(a), v = sinf(a);
      for (int j = 0; j < 88; j++) {
        float t = j / 87.f, r = 287 + 62 * sinf(3 * a + 3.8f * t) +
                                38 * sinf(5 * a - 4 * t) +
                                31 * cosf(2 * a + 4 * t) + 46 * t;
        breath_point(p, n, r * u, r * v, t, 39.f * n / 320);
      }
    }
  } else if (skin == 2) {
    uint32_t seed = 59;
    for (int i = 0; i < 1700; i++) {
      float a = BREATH_TAU * breath_random(&seed), k = breath_random(&seed);
      k = k * k * k;
      float r =
          273 + 150 * k + 10 * sinf(5 * a) + 38 * (breath_random(&seed) - .5f);
      if (rear)
        r = 252 - 124 * k + 12 * sinf(7 * a);
      float x = r * cosf(a), y = r * sinf(a), s = 1 + 3 * breath_random(&seed);
      breath_seed(p, n, x, y, 0, s, s, k, 100 + 150 * breath_random(&seed), 0);
      if (i % 5 == 0)
        breath_seed(p, n, x, y, 0, 24, 24, k, 110, 1);
    }
    for (int i = 0; i < steps; i++) {
      float a = BREATH_TAU * i / steps;
      breath_point(p, n, 265 * cosf(a), 265 * sinf(a), 0, 85);
    }
  } else if (skin == 3) {
    for (int j = 0; j < 3; j++) {
      float a = j * BREATH_TAU / 6 + .32f * rear, u = cosf(a), v = sinf(a);
      for (int i = 0; i < steps; i++) {
        float f = BREATH_TAU * i / steps, c = cosf(f), s = sinf(f);
        for (int k = 0; k < 17; k++) {
          float x = (398 - 2 * k) * c, y = (157 + 2 * k) * s;
          breath_point(p, n, x * u - y * v, x * v + y * u, k / 17.f,
                       43.f * n / 320);
        }
      }
      for (int k = -1; k <= 1; k += 2) {
        breath_seed(p, n, 397 * k * u, 397 * k * v, 0, 68, 68, 0, 255, 1);
        breath_seed(p, n, 397 * k * u, 397 * k * v, 0, 7, 7, .5f, 510, 0);
      }
    }
  } else if (skin == 4) {
    for (int j = 4; j < 390; j++) {
      float d = sqrtf(j / 390.f), a = j * 2.39996323f, r = d * 408;
      breath_seed(p, n, r * cosf(a), r * sinf(a), a + .45f, 5 + d * 14,
                  3 + d * 4, d, 255 - 58 * d, 0);
    }
  } else {
    for (int j = 0; j < n; j++)
      for (int i = 0; i < n; i++) {
        float x = (i + .5f) / n - .5f, y = (j + .5f) / n - .5f,
              d = sqrtf(x * x + y * y);
        float light = breath_limit(1 - 2.6f * hypotf(x + .08f, y + .09f));
        breath_add(
            p + j * n + i, breath_limit(d * 3),
            breath_limit(.5f + (.33f - d) * n) *
                (52 + 70 * light + 98 * breath_limit(1 - fabsf(.33f - d) * n)));
      }
  }
}

static inline BreathInk breath_sample(const BreathInk *p, int n, float x,
                                      float y) {
  if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1)
    return (BreathInk){0, 0};
  int i = (int)x, j = (int)y;
  p += j * n + i;
  int u = (int)((x - i) * 256), v = (int)((y - j) * 256);
  int a = (256 - u) * (256 - v), b = u * (256 - v), c = (256 - u) * v,
      d = u * v;
  return (BreathInk){
      (p->a * a + p[1].a * b + p[n].a * c + p[n + 1].a * d) >> 16,
      (p->b * a + p[1].b * b + p[n].b * c + p[n + 1].b * d) >> 16};
}
static inline void breath_over(unsigned char *p, int color, float coverage) {
  float alpha = 255 * coverage, under = p[3] * (1 - coverage),
        total = alpha + under;
  if (total < 1)
    return;
  for (int c = 0; c < 3; c++)
    p[c] = (unsigned char)((under * p[c] +
                            alpha * ((color >> (16 - 8 * c)) & 255)) /
                               total +
                           .5f);
  p[3] = (unsigned char)(total + .5f);
}
static void breath_dot(unsigned char *out, int n, float x, float y,
                       float radius, int color, float alpha) {
  int left = (int)fmaxf(0, x - radius - 1),
      right = (int)fminf(n, x + radius + 2);
  int top = (int)fmaxf(0, y - radius - 1),
      bottom = (int)fminf(n, y + radius + 2);
  for (int j = top; j < bottom; j++)
    for (int i = left; i < right; i++) {
      float dx = i + .5f - x, dy = j + .5f - y;
      breath_over(out + 4 * (j * n + i), color,
                  alpha *
                      breath_limit(radius + .5f - sqrtf(dx * dx + dy * dy)));
    }
}
static void breath_ring(unsigned char *out, int n, float r, float width,
                        int marks, float progress, int style, int color,
                        int dark, int follow) {
  float mid = n * .5f, unit = BREATH_TAU / marks, angle = BREATH_TAU * progress,
        u = sinf(angle), v = cosf(angle);
  int track = dark ? 0xffffff : 0x182538;
  if (style == 1) {
    float radius = fmaxf(.55f, fminf(width * .82f, r * unit * .35f));
    for (int i = 0; i < marks; i++) {
      int on = i < marks * progress;
      breath_dot(out, n, mid + r * sinf(i * unit), mid - r * cosf(i * unit),
                 radius, on ? color : track, on ? 1 : .26f);
    }
  } else {
    float outer = r + width * .5f + .5f,
          inner = fmaxf(0, r - width * .5f - .5f);
    float gap = fminf(r * unit * .14f, n / 150.f);
    for (int j = 0; j < n; j++) {
      float y = j + .5f - mid;
      if (fabsf(y) >= outer)
        continue;
      int end = (int)fminf(mid, sqrtf(outer * outer - y * y) + .5f);
      int start = (int)sqrtf(fmaxf(0, inner * inner - y * y));
      for (int k = start; k < end; k++)
        for (int side = -1; side <= 1; side += 2) {
          float x = side * (k + .5f), d = sqrtf(x * x + y * y);
          float coverage = breath_limit(.5f + width * .5f - fabsf(d - r));
          if (style == 0 && marks > 1) {
            float a = atan2f(x, -y) / unit;
            coverage *=
                breath_limit(.5f + r * unit * fabsf(a - roundf(a)) - gap);
          }
          float cross = -(y * u + x * v);
          float on =
              progress >= 1 ? 1
              : progress <= 0
                  ? 0
                  : breath_limit(.5f + (progress > .5f ? fmaxf(x, cross)
                                                       : fminf(x, cross)));
          unsigned char *pixel = out + 4 * (j * n + (int)(mid + x));
          breath_over(pixel, track, .2f * coverage * (1 - on));
          breath_over(pixel, color, coverage * on);
        }
    }
    if (style == 2 && progress > 0) {
      breath_dot(out, n, mid, mid - r, width * .5f, color, 1);
      breath_dot(out, n, mid + r * u, mid - r * v, width * .5f, color, 1);
    }
  }
  if (!follow) {
    float radius = fmaxf(.75f * width, n * .01f);
    breath_dot(out, n, mid + r * u, mid - r * v, radius + 1, color, .65f);
    breath_dot(out, n, mid + r * u, mid - r * v, radius, track, 1);
  }
}
// Draw the projected petals back to front. Each tier opens at a different
// angle. A curled lip catches the light above the recessed central fold.
static void breath_lotus(unsigned char *out, int n, float size, float amount,
                         int a, int b, int thumbnail) {
  float mid = n * .5f, phase = amount * amount * (3 - 2 * amount);
  for (int tier = 0; tier < 3; tier++) {
    float angle = tier == 1 ? BREATH_TAU / 16 - .15f * phase
                            : (.06f + .09f * tier) * phase;
    float length = size * (.432f - tier * (.107f - .026f * phase));
    float breadth = size * (.133f - .018f * tier) * (.84f + .16f * phase);
    for (int k = 0; k < 8; k++) {
      float direction = angle + k * BREATH_TAU / 8;
      float u = sinf(direction), v = -cosf(direction);
      float cx = mid + .5f * length * u, cy = mid + .5f * length * v;
      float dx = fabsf(u) * length * .5f + fabsf(v) * breadth + 1;
      float dy = fabsf(v) * length * .5f + fabsf(u) * breadth + 1;
      int left = (int)fmaxf(0, cx - dx), right = (int)fminf(n, cx + dx + 1);
      int top = (int)fmaxf(0, cy - dy), bottom = (int)fminf(n, cy + dy + 1);
      for (int j = top; j < bottom; j++) {
        float y = j + .5f - mid;
        for (int i = left; i < right; i++) {
          float x = i + .5f - mid, t = (x * u + y * v) / length;
          if (t <= 0 || t >= 1)
            continue;
          float w = breadth * 4 * t * (1 - t) * (.78f + .4f * t);
          float offset = y * u - x * v, edge = w - fabsf(offset);
          if (edge <= -.65f)
            continue;
          float side = offset / fmaxf(w, 1), fold = fabsf(side);
          float rim = breath_limit(1 - edge / (1 + .06f * w));
          float light = .56f + .38f * t + .27f * fold - .18f * side -
                        .12f * (u + v) + .08f * tier;
          float tint = breath_limit(.66f * t + .26f * fold + .1f * tier);
          float shine = .42f * rim + .38f * breath_limit(light - 1);
          int color = 0;
          for (int shift = 16; shift >= 0; shift -= 8) {
            float channel =
                ((a >> shift) & 255) * tint + ((b >> shift) & 255) * (1 - tint);
            channel *= breath_limit(light) * (.68f + .15f * tier);
            color =
                (color << 8) | breath_byte(channel + (255 - channel) * shine);
          }
          breath_over(out + 4 * (j * n + i), color,
                      .94f * breath_limit(.5f + .8f * edge));
        }
      }
    }
  }
  // Fade once after compositing so overlapping petals don't obscure the label.
  if (!thumbnail)
    for (int j = 0; j < n; j++)
      for (int i = 0; i < n; i++) {
        float x = i + .5f - mid, y = j + .5f - mid;
        float fade = breath_limit(((x * x + y * y) / (n * n) - .004f) * 50);
        out[4 * (j * n + i) + 3] *= .16f + .84f * fade;
      }
}

// Inverse-map the cached layers of the other designs.
static int breath_design(BreathArt *art, unsigned char *out, int n, float size,
                         float amount, int a, int b, int dark,
                         BreathLook look) {
  int skin = look.skin, classic = skin == 5;
  int edge = look.thumbnail ? n : 320;
  if (art->edge != edge || art->skin != skin) {
    size_t count = (size_t)edge * edge * (classic ? 1 : 2);
    BreathInk *layers = calloc(count, sizeof *layers);
    if (!layers)
      return 0;
    free(art->layers);
    art->layers = layers;
    art->edge = edge;
    art->skin = skin;
    breath_layer(layers, edge, skin, 0);
    if (!classic)
      breath_layer(layers + edge * edge, edge, skin, 1);
  }
  float mid = n * .5f, origin = (edge - 1) * .5f;
  float front = .15f * amount, rear = -.14f * amount - (skin == 1 ? .28f : 0),
        ratio = edge / size;
  float u = cosf(front) * ratio, v = sinf(front) * ratio;
  ratio /= .94f;
  float s = cosf(rear) * ratio, t = sinf(rear) * ratio,
        opacity = skin == 4 ? .33f : .74f;
  int half = (int)fminf(mid, ceilf(size * (classic ? .34f : .49f)));
  for (int j = n / 2 - half; j < n / 2 + half; j++) {
    float y = j + .5f - mid;
    for (int i = n / 2 - half; i < n / 2 + half; i++) {
      float x = i + .5f - mid;
      BreathInk f = breath_sample(art->layers, edge, origin + x * u + y * v,
                                  origin + y * u - x * v);
      float p = f.a, q = f.b;
      if (!classic) {
        BreathInk h =
            breath_sample(art->layers + edge * edge, edge,
                          origin + x * s + y * t, origin + y * s - x * t);
        p += h.b * opacity;
        q += h.a * opacity;
      }
      float sum = p + q;
      if (sum < 1)
        continue;
      unsigned char *pixel = out + 4 * (j * n + i);
      float highlight = breath_limit((sum - 200) / 300) * (dark ? .8f : .25f);
      for (int c = 0; c < 3; c++) {
        int shift = 16 - 8 * c;
        float tint =
            (p * ((a >> shift) & 255) + q * ((b >> shift) & 255)) / sum;
        pixel[c] = (unsigned char)(tint + (255 - tint) * highlight);
      }
      float alpha = breath_byte(sum * 1.24f);
      if (classic) {
        alpha *= .72f;
      } else if (!look.thumbnail) {
        float distance = (x * x + y * y) / (n * n);
        alpha *= .23f + .77f * breath_limit((distance - .004f) * 55);
      }
      pixel[3] = (unsigned char)alpha;
    }
  }
  if (look.thumbnail && !classic)
    breath_dot(out, n, mid, mid, size * .014f, dark ? 0xffffff : a, 1);
  return 1;
}

static int breath_circle(BreathArt *art, unsigned char *out, int n,
                         float amount, int ticks, float progress, int dark,
                         BreathLook look) {
  int skin = look.skin, classic = skin == 5,
      follow = look.placement == 1 || (!look.placement && classic);
  int a = look.color < 0 ? (dark ? 0x66efdc : 0x00796b) : look.color;
  int b = look.accent < 0 ? (dark ? 0x739fff : 0x355ab4) : look.accent;
  float size = n *
               (look.thumbnail ? 1.f
                               : (classic ? (follow ? 1.34f : 1.13f) : .78f) *
                                     look.size * .01f) *
               (.5f + .5f * amount);
  memset(out, 0, (size_t)n * n * 4);
  if (skin == 0)
    breath_lotus(out, n, size, amount, a, b, look.thumbnail);
  else if (!breath_design(art, out, n, size, amount, a, b, dark, look))
    return 0;
  if (!look.thumbnail && ticks > 0 && look.style != 3) {
    // The selected stroke is independent of the animated artwork scale.
    float line = fmaxf(.9f, look.width * n / 300.f);
    float radius = follow ? (classic ? size * .315f - line * .5f : size * .477f)
                          : n * .459f;
    // Leave room for a three-digit counter at minimum size and empty lungs.
    radius = fmaxf(radius, n * .15f);
    breath_ring(out, n, radius, line, ticks, progress, look.style,
                look.ring_color < 0 ? a : look.ring_color, dark, follow);
  }
  return 1;
}
#endif
