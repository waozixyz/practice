#ifndef PRACTICE_BANNER_SKY_H
#define PRACTICE_BANNER_SKY_H

#include <stdint.h>
#include <stddef.h>

typedef struct {
  int seed, night, alpine;
  uint32_t zenith, horizon, twilight, cloud_light, cloud_shade;
  double horizon_line, cloud_top, cloud_bottom, cloud_cover, cloud_scale;
  double cloud_stretch, cloud_soft, cloud_opacity, wind, disc;
  // Position at the top of the local arc, in the original 2:1 painting.
  double light_x, light_y, travel;
  uint32_t light, halo;
  double glow_strength, tilt;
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
  double glow_strength, moon_shadow, axis_x, axis_y;
  int moon_waning;
  double stars, star_field, seconds;
  int full_sky, alpine;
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
  unsigned char lookup[128 * 128 * 4];
} PracticeSkyPainter;

#define PRACTICE_SKY_COUNT 9
extern const PracticeSkyScenery practice_banner_scenery[PRACTICE_SKY_COUNT * 2];

PracticeSky practice_sky_at(const PracticeSkyScenery *, double hour, double unix_time,
                            double seconds, PracticeBannerView);

enum { SKY_LOOKUP = 128 };

PracticeSky practice_breath_sky(int background);
size_t practice_sky_extra(void);
void practice_sky_fragment(PracticeSkyPainter *, const PracticeSky *, unsigned char *);
void practice_disc_paint(const PracticeSky *, PracticeBannerCanvas);
void practice_steam_paint(int night, double seconds, PracticeBannerCanvas);

#endif
