#include "banner.h"
#ifdef __ANDROID__
#include "ui/radial_gauge.h"
#endif
#include "breath_circle.h"
#include "banner_box.h"
#include "banner_sky.h"

#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  const char *mime;
  unsigned char *bytes;
  size_t length;
  int id;
} BannerImage;

enum {
  BOX_LAYER = PRACTICE_SKY_COUNT * 2,
  DISC_LAYER = BOX_LAYER + 2,
  SHADOW_LAYER = DISC_LAYER + PRACTICE_SKY_COUNT,
  IMAGE_COUNT = SHADOW_LAYER + 1,
  DISC_SIZE = 192
};

typedef struct {
  ZxRuntime *runtime;
  PracticeSkyPainter painter;
  BannerImage images[IMAGE_COUNT];
  BreathArt art[7]; // live face and one independent thumbnail per design
  double seconds[PRACTICE_SKY_COUNT], hours[PRACTICE_SKY_COUNT];
  PracticeBannerView discs[PRACTICE_SKY_COUNT];
  int widths[PRACTICE_SKY_COUNT], nights[PRACTICE_SKY_COUNT];
  int base, next;
  int box_width, box_night;
  double box_seconds, steam_seconds, cord_seconds;
} BannerPool;

static void dispose(void *data) {
  BannerPool *pool = data;
  zx_image_provider_close(pool->runtime, pool);
  for (int i = 0; i < IMAGE_COUNT; i++) {
    free(pool->images[i].bytes);
  }
  for (int i = 0; i < 7; i++) free(pool->art[i].layers);
  free(pool);
}

static const ZxClass banner_class = {.name = "Practice banner sky",
                                     .finalize = dispose};

static int image_load(void *data, int id, const unsigned char **bytes, size_t *length,
                      const char **mime, int *edge) {
  BannerPool *pool = data;
  for (int i = 0; i < IMAGE_COUNT; i++) {
    const BannerImage *image = &pool->images[i];
    if (image->id == id && image->bytes) {
      *bytes = image->bytes;
      *length = image->length;
      *mime = image->mime;
      *edge = 0;
      return 1;
    }
  }
  return 0;
}

static unsigned char *resize_surface(BannerPool *pool, BannerImage *image, int width,
                                     int height, size_t extra) {
  image->mime = extra ? "image/x-ziran-fragment" : "image/x-ziran-rgba";
  size_t size = 8 + (size_t)width * height * 4 + extra;
  if (size != image->length) {
    unsigned char *bytes = realloc(image->bytes, size);
    if (!bytes) {
      zx_error("cannot allocate Practice banner pixels");
    }
    image->bytes = bytes;
    image->length = size;
  }
  for (int byte = 0; byte < 4; byte++) {
    image->bytes[byte] = (unsigned char)((unsigned)width >> (byte * 8));
    image->bytes[byte + 4] = (unsigned char)((unsigned)height >> (byte * 8));
  }
  /* Changed pixels need a fresh identity on every host. Unused image handles
     expire through the existing bounded image caches; the pool owns the live surfaces.
   */
  pool->next = pool->next % (ZX_IMAGE_SPAN - 1) + 1;
  image->id = pool->base + pool->next;
  return image->bytes + 8;
}

static unsigned char *resize_image(BannerPool *pool, BannerImage *image, int width,
                                   int height) {
  return resize_surface(pool, image, width, height, 0);
}

static ZxValue image_value(ZxRuntime *r, const BannerImage *image) {
  ZxValue keys[] = {zx_utf8(r, "__ziranImage"), zx_utf8(r, "mime")};
  ZxValue values[] = {zx_number(image->id), zx_utf8(r, image->mime)};
  return zx_object(r, keys, values, 2);
}

static ZxValue paint(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  BannerPool *pool = zx_userdata_data(self.heap->items[0], &banner_class);
  if (!count) {
    BannerImage *shadow = &pool->images[SHADOW_LAYER];
    if (!shadow->bytes) {
      unsigned char *pixels = resize_image(pool, shadow, 128, 16);
      for (int y = 0; y < 16; ++y) {
        for (int x = 0; x < 128; ++x) {
          double radius = hypot((x - 63.5) / 64, (y - 7.5) / 8);
          *pixels++ = 3;
          *pixels++ = 14;
          *pixels++ = 31;
          *pixels++ = (unsigned char)(138 * fmax(0, 1 - radius));
        }
      }
    }
    return image_value(r, shadow);
  }
  double index = zx_check_number(args, count, 0, "practice.banner");
  double night = zx_check_number(args, count, 1, "practice.banner");
  double seconds = zx_check_number(args, count, 2, "practice.banner");
  double unix_time = zx_check_number(args, count, 3, "practice.banner");
  double hour = zx_check_number(args, count, 4, "practice.banner");
  double screen_width = zx_check_number(args, count, 5, "practice.banner");
  double sky_seconds = zx_check_number(args, count, 6, "practice.banner");
  if (index != floor(index) || index < 0 || index >= PRACTICE_SKY_COUNT ||
      (night != 0 && night != 1) || !isfinite(seconds) || seconds < 0 ||
      seconds > 1e12 || !isfinite(unix_time) || !isfinite(sky_seconds) ||
      sky_seconds < 0 || sky_seconds > 1e12 || !isfinite(hour) || hour < 0 ||
      hour >= 24 || !isfinite(screen_width) || screen_width < 1 ||
      screen_width > 16384) {
    zx_error("invalid Practice banner frame");
  }
#if defined(__ANDROID__)
  const int maximum_width = 256;
#else
  const int maximum_width = 448;
#endif
  int width = (int)fmin(fmax(ceil(screen_width * 0.5 / 16) * 16, 32), maximum_width);
  int slot = (int)index;
  const PracticeSkyScenery *scene =
      &practice_banner_scenery[(int)index * 2 + (int)night];
  PracticeBannerView view = {0, 0, 1, scene->horizon_line + 0.03};
  BannerImage *sky_image = &pool->images[(int)index * 2];
  int resized = pool->widths[slot] != width || pool->nights[slot] != (int)night;
  int changed =
      resized || pool->seconds[slot] != sky_seconds || pool->hours[slot] != hour;
  BannerImage *disc = &pool->images[DISC_LAYER + slot];
  PracticeBannerView *bounds = &pool->discs[slot];
  if (changed) {
    PracticeSky sky = practice_sky_at(scene, hour, unix_time, sky_seconds,
                                      (PracticeBannerView){0, 0, 1, 1});
    practice_sky_fragment(
        &pool->painter, &sky,
        resize_surface(pool, sky_image, SKY_LOOKUP, SKY_LOOKUP, practice_sky_extra()));
    if (scene->disc > 0 && (resized || pool->hours[slot] != hour)) {
      double span = sky.light_radius * 1.025;
      *bounds = (PracticeBannerView){sky.light_x - span / 2, sky.light_y - span,
                                    span, span * 2};
      PracticeBannerCanvas canvas = {
          *bounds, DISC_SIZE, DISC_SIZE, resize_image(pool, disc, DISC_SIZE, DISC_SIZE)};
      practice_disc_paint(&sky, canvas);
    }
    pool->widths[slot] = width;
    pool->nights[slot] = (int)night;
    pool->seconds[slot] = sky_seconds;
    pool->hours[slot] = hour;
  }
  ZxValue steam = zx_void();
  if (index == 0) {
    /* Original PracticeSteamView for the 28-puff ice-bath source. */
    PracticeBannerView steam_view = {0.238, 0.105, 0.524, 0.68};
    int steam_width = (int)fmax(ceil(width * steam_view.width / 16) * 16, 32);
    int steam_height = (int)fmax(
        floor(steam_width * steam_view.height / (2 * steam_view.width) + 0.5), 8);
    BannerImage *steam_image = &pool->images[1];
    if (resized || pool->steam_seconds != seconds) {
      PracticeBannerCanvas canvas = {
          steam_view, steam_width, steam_height,
          resize_image(pool, steam_image, steam_width, steam_height)};
      practice_steam_paint((int)night, seconds, canvas);
      pool->steam_seconds = seconds;
    }
    steam = image_value(r, steam_image);
  }
  ZxValue outline = zx_void(), marker = zx_void();
  if (index == 3) {
    // Crop only transparent margins. At these fractions every supported
    // canvas has an integral origin and retains its exact pixel spacing.
    PracticeBannerView box_view = {0.3125, 0.125, 0.375, 0.75};
    int box_width = width * 3 / 4, box_height = box_width;
    int layout_changed = pool->box_width != box_width || pool->box_night != (int)night;
    for (int foreground = 0; foreground < 2; foreground++) {
      BannerImage *image = &pool->images[BOX_LAYER + foreground];
      if (layout_changed || (foreground && pool->box_seconds != seconds)) {
        PracticeBannerCanvas canvas = {
            box_view, box_width, box_height,
            resize_image(pool, image, box_width, box_height)};
        if (!practice_box_paint((int)night, seconds, foreground, canvas)) {
          zx_error("cannot paint the Practice breathing box");
        }
      }
    }
    pool->box_width = box_width;
    pool->box_night = (int)night;
    pool->box_seconds = seconds;
    outline = image_value(r, &pool->images[BOX_LAYER]);
    marker = image_value(r, &pool->images[BOX_LAYER + 1]);
  }
  /* A narrow silver filament bends between the resting abdomen and the
     floating figure. Both endpoints and the sprite share one sampled phase. */
  ZxValue cord = zx_void();
  double lift = 0, drift = 0;
  if (slot == 5) {
    lift = 0.0075 * sin(seconds * 0.48);
    drift = 0.003 * sin(seconds * 0.36);
    BannerImage *thread = &pool->images[slot * 2 + 1];
    if (!thread->bytes || pool->cord_seconds != seconds) {
      unsigned char *pixels = resize_image(pool, thread, 64, 160);
      memset(pixels, 0, 64 * 160 * 4);
      for (int y = 0; y < 120; ++y) {
        double t = (y * 1.1 / 160.0 - 0.14 - lift) / (0.66 - lift);
        if (t < 0 || t > 1) continue;
        double x = 32 + 320 * drift * (1 - t) +
                   6 * sin(t * 6.283185 + seconds * 0.4) * sin(t * 3.141593);
        for (int col = (int)x - 8; col <= (int)x + 8; ++col) {
          double distance = fabs(col - x);
          unsigned char *pixel = pixels + 4 * (64 * y + col);
          pixel[0] = 255;
          pixel[1] = 248;
          pixel[2] = 192;
          pixel[3] = (unsigned char)(175 * fmax(0, 1 - distance / 2) +
                                      80 * fmax(0, 1 - distance / 8));
        }
      }
      pool->cord_seconds = seconds;
    }
    cord = image_value(r, thread);
  }
  ZxValue keys[] = {zx_utf8(r, "sky"), zx_utf8(r, "steam"), zx_utf8(r, "skyHeight"),
                    zx_utf8(r, "outline"), zx_utf8(r, "marker"), zx_utf8(r, "disc"),
                    zx_utf8(r, "discLeft"), zx_utf8(r, "discTop"), zx_utf8(r, "discSize"),
                    zx_utf8(r, "cord"), zx_utf8(r, "lift"), zx_utf8(r, "drift")};
  // Retained src bindings outlive individual paints. Each card owns a separate
  // handle so advancing one sky cannot replace a paused neighbour's texture.
  ZxValue sky_handle = self.heap->items[2 + slot];
  if (changed) zx_set(r, sky_handle, self.heap->items[1], zx_number(sky_image->id));
  ZxValue values[] = {sky_handle, steam, zx_number(view.height), outline,
                      marker, scene->disc > 0 ? image_value(r, disc) : zx_void(),
                      zx_number(bounds->left), zx_number(bounds->top), zx_number(bounds->width),
                      cord, zx_number(lift), zx_number(drift)};
  return zx_object(r, keys, values, sizeof(keys) / sizeof(keys[0]));
}

// An animated face has one live surface. Retained src bindings and onFrame
// must see the same handle, even when a hold skips the next paint. The scene
// snapshots its numeric ID, which still changes with every new frame.
static ZxValue publish_live(ZxRuntime *r, ZxValue self, const BannerImage *image) {
  ZxValue handle = self.heap->items[1];
  zx_set(r, handle, self.heap->items[2], zx_number(image->id));
  return handle;
}

#ifdef __ANDROID__
// The provider owns a single live gauge. The scene copies its numeric ID on
// publication, so keep the handle rooted on the closure across frames.
static ZxValue publish_gauge(ZxRuntime *r, ZxValue self, BannerPool *pool,
                             const RadialGauge *gauge) {
  BannerImage *image = &pool->images[0];
  if (!image->bytes) {
    image->length = sizeof *gauge;
    image->bytes = malloc(image->length);
    if (!image->bytes) {
      zx_error("cannot allocate radial gauge");
    }
    image->mime = RADIAL_GAUGE_MIME;
  }
  memcpy(image->bytes, gauge, sizeof *gauge);
  pool->next = pool->next % (ZX_IMAGE_SPAN - 1) + 1;
  image->id = pool->base + pool->next;
  return publish_live(r, self, image);
}
#endif

// The breathing patterns pacer: one plain accent disc, half size at empty
// lungs and full size at full lungs.
static ZxValue draw_pace(ZxRuntime *r, ZxValue self, const ZxValue *args,
                         size_t count) {
  BannerPool *pool = zx_userdata_data(self.heap->items[0], &banner_class);
  double amount = zx_check_number(args, count, 0, "practice.pace");
  double dark = zx_check_number(args, count, 1, "practice.pace");
  double edge = zx_check_number(args, count, 2, "practice.pace");
  if (!(edge >= 96 && edge <= 320 && fmod(edge, 2) == 0 && amount >= 0 && amount <= 1 &&
        (dark == 0 || dark == 1))) {
    zx_error("invalid breathing pacer");
  }
#ifdef __ANDROID__
  // Ink in the face colour leaves the gauge's bands and rims invisible.
  unsigned int face = dark ? 0xff80cbc4u : 0xff00796bu;
  RadialGauge gauge = {.radius = (150.f - 300.f / (float)edge) * (.5f + .5f * (float)amount),
                       .face = face,
                       .ink = face,
                       .value = -1};
  return publish_gauge(r, self, pool, &gauge);
#else
  int size = (int)edge;
  BannerImage *image = &pool->images[0];
  pace_disc(resize_image(pool, image, size, size), size, (float)amount, (int)dark);
  return image_value(r, image);
#endif
}

static ZxValue draw_breath(ZxRuntime *r, ZxValue self, const ZxValue *args,
                           size_t count) {
  BannerPool *pool = zx_userdata_data(self.heap->items[0], &banner_class);
  double amount = zx_check_number(args, count, 0, "practice.breath");
  double ticks = zx_check_number(args, count, 1, "practice.breath");
  double progress = zx_check_number(args, count, 2, "practice.breath");
  double dark = zx_check_number(args, count, 3, "practice.breath");
  double edge = zx_check_number(args, count, 4, "practice.breath");
  if (!(edge >= 96 && edge <= 320 && fmod(edge, 2) == 0 && amount >= 0 && amount <= 1 &&
        ticks >= 0 && ticks <= 999 && ticks == floor(ticks) && progress >= 0 &&
        progress <= 1 && (dark == 0 || dark == 1))) {
    zx_error("invalid breathing circle");
  }
  int options[9];
  const int low[] = {0, -1, -1, 0, 0, -1, 1, 60, 0};
  const int high[] = {5, 0xffffff, 0xffffff, 2, 3, 0xffffff, 9, 100, 1};
  for (int i = 0; i < 9; i++) {
    double v = zx_check_number(args, count, 5 + i, "practice.breath");
    if (!(v >= low[i] && v <= high[i] && v == floor(v))) {
      zx_error("invalid breathing design");
    }
    options[i] = (int)v;
  }
  BreathLook look = {options[0], options[1], options[2], options[3], options[4],
                     options[5], options[6], options[7], options[8]};
  int slot = look.thumbnail ? 1 + look.skin : 0;
  BannerImage *image = &pool->images[slot];
  int size = (int)edge;
  if (!breath_circle(&pool->art[slot], resize_image(pool, image, size, size), size,
                     (float)amount, (int)ticks, (float)progress, (int)dark, look)) {
    zx_error("cannot allocate breathing artwork");
  }
  return look.thumbnail ? image_value(r, image) : publish_live(r, self, image);
}

// Each background owns one immutable lookup. The sky shader uses the destination
// extent for the projection, independently of the breathing face's frame clock.
static ZxValue draw_breath_sky(ZxRuntime *r, ZxValue self, const ZxValue *args,
                               size_t count) {
  BannerPool *pool = zx_userdata_data(self.heap->items[0], &banner_class);
  double choice = zx_check_number(args, count, 0, "practice.breathSky");
  if (!(choice >= 1 && choice <= 3 && choice == floor(choice))) {
    zx_error("invalid breathing sky");
  }
  BannerImage *image = &pool->images[(int)choice - 1];
  if (!image->bytes) {
    PracticeSky sky = practice_breath_sky((int)choice);
    practice_sky_fragment(
        &pool->painter, &sky,
        resize_surface(pool, image, SKY_LOOKUP, SKY_LOOKUP, practice_sky_extra()));
  }
  return image_value(r, image);
}

static ZxValue painter_owner(ZxRuntime *r) {
  BannerPool *pool = calloc(1, sizeof *pool);
  if (!pool) {
    zx_error("cannot allocate the Practice banner painter");
  }
  pool->runtime = r;
  pool->base = zx_image_provider(r, image_load, NULL, pool);
  return zx_userdata(r, &banner_class, pool, zx_void());
}

static ZxValue gauge_painter(ZxRuntime *r, ZxNative draw) {
  ZxValue owner = painter_owner(r);
#ifdef __ANDROID__
  BannerImage image = {.mime = RADIAL_GAUGE_MIME};
  ZxValue captures[] = {owner, image_value(r, &image), zx_utf8(r, "__ziranImage")};
  return zx_native_closure(r, draw, captures, 3);
#else
  return zx_native_closure(r, draw, &owner, 1);
#endif
}

static ZxValue create_breath(ZxRuntime *r, ZxValue self, const ZxValue *args,
                             size_t count) {
  (void)self;
  (void)args;
  (void)count;
  ZxValue owner = painter_owner(r);
  BannerImage image = {.mime = "image/x-ziran-rgba"};
  ZxValue captures[] = {owner, image_value(r, &image), zx_utf8(r, "__ziranImage")};
  return zx_native_closure(r, draw_breath, captures, 3);
}

static ZxValue create_breath_sky(ZxRuntime *r, ZxValue self, const ZxValue *args,
                                 size_t count) {
  (void)self;
  (void)args;
  (void)count;
  ZxValue owner = painter_owner(r);
  return zx_native_closure(r, draw_breath_sky, &owner, 1);
}

static ZxValue create_pace(ZxRuntime *r, ZxValue self, const ZxValue *args,
                           size_t count) {
  (void)self;
  (void)args;
  (void)count;
  return gauge_painter(r, draw_pace);
}

static ZxValue create(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  (void)args;
  (void)count;
  ZxValue owner = painter_owner(r);
  BannerImage sky = {.mime = "image/x-ziran-fragment"};
  ZxValue captures[2 + PRACTICE_SKY_COUNT] = {owner, zx_utf8(r, "__ziranImage")};
  for (int i = 0; i < PRACTICE_SKY_COUNT; ++i) {
    captures[2 + i] = image_value(r, &sky);
  }
  return zx_native_closure(r, paint, captures, 2 + PRACTICE_SKY_COUNT);
}

void zx_practice_banner_register(ZxRuntime *r) {
  zx_register_native(r, "practice.banner", create);
  zx_register_native(r, "practice.breath", create_breath);
  zx_register_native(r, "practice.breathSky", create_breath_sky);
  zx_register_native(r, "practice.pace", create_pace);
}
