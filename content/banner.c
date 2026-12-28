#include "banner.h"
#include "zx/scene3d_values.h"
#ifdef __ANDROID__
#include "ui/radial_gauge.h"
#endif
#include "breath_circle.h"
#include "banner_sky.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  const char *mime;
  unsigned char *bytes;
  size_t length;
  int id;
} BannerImage;

enum { IMAGE_COUNT = 7 };

typedef struct {
  ZxRuntime *runtime;
  PracticeSkyPainter painter;
  BannerImage images[IMAGE_COUNT];
  BreathArt art[IMAGE_COUNT]; // live face and one independent thumbnail per design
  int base, next;
} BannerPool;

static void dispose(void *data) {
  BannerPool *pool = data;
  zx_image_provider_close(pool->runtime, pool);
  for (int i = 0; i < IMAGE_COUNT; i++) {
    free(pool->images[i].bytes);
  }
  for (int i = 0; i < IMAGE_COUNT; i++) free(pool->art[i].layers);
  free(pool);
}

static const ZxClass banner_class = {.name = "Practice breathing",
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
      zx_error("cannot allocate breathing pixels");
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
    zx_error("cannot allocate the breathing painter");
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

/* The terrain is fixed after sculpting. Share one immutable indexed mesh
 * across animation frames, theme changes and remounts. */
static ZxValue landscape(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  if (count != 3 || args[0].type != ZX_ARRAY || args[1].type != ZX_ARRAY ||
      args[2].type != ZX_ARRAY) {
    zx_error("Practice landscape needs positions, colors and triangle indices");
  }
  ZxHeap *positions = args[0].heap, *colors = args[1].heap, *indices = args[2].heap;
  size_t vertices = positions->length / 3;
  if (!vertices || positions->length % 3 || colors->length != 2 * vertices ||
      !indices->length || indices->length % 3) {
    zx_error("Invalid Practice landscape geometry");
  }
  Scene3dGeometry *mesh;
  ZxValue buffer = zx_scene3d_buffer(r, &mesh);
  mesh->vertex_count = vertices;
  mesh->index_count = indices->length;
  mesh->positions = calloc(positions->length, sizeof *mesh->positions);
  mesh->uvs = calloc(colors->length, sizeof *mesh->uvs);
  mesh->indices = calloc(indices->length, sizeof *mesh->indices);
  if (!mesh->positions || !mesh->uvs || !mesh->indices) {
    zx_error("Cannot allocate Practice landscape");
  }
  for (size_t channel = 0; channel < 2; channel++) {
    const ZxHeap *array = args[channel].heap;
    float *out = channel ? mesh->uvs : mesh->positions;
    for (size_t i = 0; i < array->length; i++) {
      ZxValue item = array->items[i];
      if (item.type != ZX_NUMBER || !isfinite((float)item.number)) {
        zx_error("Invalid Practice landscape vertex");
      }
      out[i] = (float)item.number;
    }
  }
  for (size_t i = 0; i < indices->length; i++) {
    ZxValue item = indices->items[i];
    if (item.type != ZX_NUMBER || !(item.number >= 0 && item.number < vertices) ||
        item.number != floor(item.number)) {
      zx_error("Invalid Practice landscape index");
    }
    mesh->indices[i] = (uint32_t)item.number;
  }
  return buffer;
}

void zx_practice_banner_register(ZxRuntime *r) {
  zx_register_native(r, "practice.landscape", landscape);
  zx_register_native(r, "practice.breath", create_breath);
  zx_register_native(r, "practice.breathSky", create_breath_sky);
  zx_register_native(r, "practice.pace", create_pace);
}
