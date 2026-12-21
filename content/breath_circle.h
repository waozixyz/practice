#ifndef PRACTICE_BREATH_CIRCLE_H
#define PRACTICE_BREATH_CIRCLE_H

#include <math.h>
#include <stdint.h>
#include <string.h>

static inline float breath_limit(float value) {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

// The patterns pacer: a plain antialiased disc in the accent colour.
static inline void pace_disc(unsigned char *pixels, int size, float amount, int dark) {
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

// RGBA, straight alpha. Measure the inset and width from the moving edge,
// keeping the count clear even at the smallest radius.
static void breath_circle(unsigned char *pixels, int size, float amount, int ticks,
                          float progress, int dark) {
  const float turn = 6.28318530718f;
  float center = size * .5f, scale = size / 300.f;
  float radius = (center - 1) * (.5f + .5f * amount);
  float outer = radius - 5 * scale, inner = outer - 10 * scale;
  float sine = sinf(progress * turn), cosine = cosf(progress * turn);
  unsigned char ink = dark ? 0 : 255;
  unsigned char accent[3] = {dark ? 128 : 0, dark ? 203 : 121, dark ? 196 : 107};
  uint32_t solid;
  unsigned char rgba[] = {accent[0], accent[1], accent[2], 255};
  memcpy(&solid, rgba, 4);
  memset(pixels, 0, (size_t)size * size * 4);
  // Only the narrow band and its antialiased outlines need per-pixel geometry.
  for (int y = 0; y < size; ++y) {
    float dy = y + .5f - center;
    float extent = (radius + .5f) * (radius + .5f) - dy * dy;
    if (extent <= 0) {
      continue;
    }
    int half = (int)(sqrtf(extent) + .5f);
    float flat = (inner - 1.5f) * (inner - 1.5f) - dy * dy;
    int core = flat > 0 ? (int)(sqrtf(flat) + .5f) : 0;
    uint32_t *row = (uint32_t *)(pixels + (size_t)y * size * 4) + size / 2;
    for (int x = -core; x < core; ++x) {
      row[x] = solid;
    }
    for (int x = size / 2 - half; x < size / 2 + half; ++x) {
      if (x == size / 2 - core) {
        x += 2 * core;
        if (x >= size / 2 + half) {
          break;
        }
      }
      unsigned char *p = pixels + ((size_t)y * size + x) * 4;
      float dx = x + .5f - center, d2 = dx * dx + dy * dy;
      memcpy(p, &solid, 4);
      float d = sqrtf(d2);
      if (d > radius - .5f) {
        p[3] = (unsigned char)(255 * fmaxf(0, radius + .5f - d));
        continue;
      }
      if (d > outer + 1.5f) {
        continue;
      }
      float edge = fminf(fabsf(d - inner), fabsf(d - outer));
      float line = breath_limit(.5f + .5f * scale - edge);
      float in = breath_limit(fminf(d - inner, outer - d) + .5f);
      float cross = -(dy * sine + dx * cosine);
      float filled = progress >= 1 ? 1
                     : progress <= 0
                         ? 0
                         : breath_limit(.5f + (progress > .5f ? fmaxf(dx, cross)
                                                              : fminf(dx, cross)));
      float mix = (.118f + .249f * filled) * in;
      mix += (1 - mix) * .686f * line;
      for (int c = 0; c < 3; c++) {
        p[c] += (ink - p[c]) * mix;
      }
    }
  }
  // One mark per breath (or second). Only visit each mark's bounding box.
  float width = (ticks <= 40 ? 1.5f : 1.f) * scale;
  for (int i = 0; i < ticks; i++) {
    float fraction = (float)i / ticks, angle = turn * fraction;
    float u = sinf(angle), v = -cosf(angle);
    float x0 = center + inner * u, x1 = center + outer * u;
    float y0 = center + inner * v, y1 = center + outer * v;
    int left = (int)fmaxf(0, fminf(x0, x1) - width - 1),
        right = (int)fminf(size, fmaxf(x0, x1) + width + 2);
    int top = (int)fmaxf(0, fminf(y0, y1) - width - 1),
        bottom = (int)fminf(size, fmaxf(y0, y1) + width + 2);
    for (int y = top; y < bottom; ++y) {
      for (int x = left; x < right; ++x) {
        float dx = x + .5f - center, dy = y + .5f - center;
        float along = dx * u + dy * v, across = fabsf(dx * v - dy * u);
        float coverage =
            fminf(width - across, fminf(along - inner, outer - along)) + .5f;
        if (coverage <= 0) {
          continue;
        }
        float mix = fminf(1, coverage) * (fraction <= progress + .0001f ? .92f : .376f);
        unsigned char *p = pixels + ((size_t)y * size + x) * 4;
        for (int c = 0; c < 3; c++) {
          p[c] += (ink - p[c]) * mix;
        }
      }
    }
  }
}
#endif
