#ifndef PRACTICE_BANNER_SKY_H
#define PRACTICE_BANNER_SKY_H

#include <stdint.h>
#include <stddef.h>

typedef struct {
  int seed, night;
  uint32_t zenith, horizon, twilight, cloud_light, cloud_shade;
  double horizon_line, cloud_top, cloud_bottom, cloud_cover, cloud_scale;
  double cloud_stretch, cloud_soft, cloud_opacity, wind, disc;
  int westward;
  double star_field;
} PracticeSkyScenery;

typedef struct {
  double left, top, width, height;
} PracticeBannerView;

typedef struct {
  double r, g, b;
} PracticeSkyColor;

typedef struct {
  double depth, top, bottom, scale_x, scale_y, drift_x, drift_y;
  double detail_x, detail_y, threshold, soft, opacity, haze;
} PracticeSkyCloudLayer;

typedef struct {
  int night;
  double arc, twilight;
  PracticeSkyColor zenith, middle, horizon;
  double horizon_line, light_x, light_y, light_radius;
  PracticeSkyColor light, glow;
  double glow_strength, moon_shadow;
  int moon_waning;
  double stars, star_field, seconds;
  PracticeSkyColor cloud_light, cloud_shade, cloud_rim;
  PracticeSkyCloudLayer layers[3];
} PracticeSky;

typedef struct {
  PracticeBannerView view;
  int width, height;
  unsigned char *pixels;
} PracticeBannerCanvas;

typedef struct {
  float noise[128 * 128 * 2];
  int noise_ready;
  float *density;
  size_t density_capacity;
} PracticeSkyPainter;

extern const PracticeSkyScenery practice_banner_scenery[16];

PracticeSky practice_sky_at(const PracticeSkyScenery *, double hour, double unix_time,
                            double seconds, PracticeBannerView);
int practice_sky_paint(PracticeSkyPainter *, const PracticeSky *, PracticeBannerCanvas);
void practice_steam_paint(int night, double seconds, PracticeBannerCanvas);

#endif
