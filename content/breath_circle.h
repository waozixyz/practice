#ifndef PRACTICE_BREATH_CIRCLE_H
#define PRACTICE_BREATH_CIRCLE_H

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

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

// Classic stores two colour weights per texel. Geometry is independent of the
// palette, timer and breathing clock, so only a change of design or resolution
// rebuilds it.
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
static float breath_random(uint32_t *seed) {
  *seed = *seed * 1664525u + 1013904223u;
  return (*seed >> 8) / 16777216.f;
}
static void breath_layer(BreathInk *p, int n) {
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
#include "breath_skins.h"

static int breath_design(BreathArt *art, unsigned char *out, int n, float size,
                         float amount, int a, int b, int dark,
                         BreathLook look) {
  int skin = look.skin;
  int edge = look.thumbnail ? n : 320;
  if (art->edge != edge || art->skin != skin) {
    size_t count = (size_t)edge * edge;
    BreathInk *layers = calloc(count, sizeof *layers);
    if (!layers)
      return 0;
    free(art->layers);
    art->layers = layers;
    art->edge = edge;
    art->skin = skin;
    breath_layer(layers, edge);
  }
  float mid = n * .5f, origin = (edge - 1) * .5f;
  float front = .15f * amount, ratio = edge / size;
  float u = cosf(front) * ratio, v = sinf(front) * ratio;
  int half = (int)fminf(mid, ceilf(size * .34f));
  for (int j = n / 2 - half; j < n / 2 + half; j++) {
    float y = j + .5f - mid;
    for (int i = n / 2 - half; i < n / 2 + half; i++) {
      float x = i + .5f - mid;
      BreathInk f = breath_sample(art->layers, edge, origin + x * u + y * v,
                                  origin + y * u - x * v);
      float p = f.a, q = f.b;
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
      alpha *= .72f;
      pixel[3] = (unsigned char)alpha;
    }
  }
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
  if (!classic)
    breath_paint_skin(out, n, size, amount, a, b, look);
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
