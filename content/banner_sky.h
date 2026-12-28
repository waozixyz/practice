#ifndef PRACTICE_BANNER_SKY_H
#define PRACTICE_BANNER_SKY_H

#include <stdint.h>
#include <stddef.h>

typedef struct {
  double r, g, b;
} PracticeSkyColor;

typedef struct {
  double depth, top, bottom, scale_x, scale_y, drift_x, drift_y;
  double detail_x, detail_y, threshold, soft, opacity, haze;
} PracticeSkyCloudLayer;

typedef struct {
  int night;
  double twilight;
  PracticeSkyColor zenith, middle, horizon;
  double horizon_line, light_x, light_y, light_radius;
  PracticeSkyColor glow;
  double glow_strength;
  PracticeSkyColor cloud_light, cloud_shade, cloud_rim;
  PracticeSkyCloudLayer layers[3];
} PracticeSky;

typedef struct {
  float noise[128 * 128 * 2];
  int noise_ready;
  unsigned char lookup[128 * 128 * 4];
} PracticeSkyPainter;

enum { SKY_LOOKUP = 128 };

PracticeSky practice_breath_sky(int background);
size_t practice_sky_extra(void);
void practice_sky_fragment(PracticeSkyPainter *, const PracticeSky *, unsigned char *);

#endif
