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

typedef struct {
  double rise, radius;
  unsigned color;
} Contour;

typedef struct {
  Scene3dGeometry *mesh;
  uint32_t seed;
  unsigned colors[6];
} Terrain;

static double terrain_random(Terrain *t) {
  t->seed = (t->seed * 16807ULL) % 2147483647;
  return t->seed / 2147483647.0;
}

/* Count first, then write directly into the immutable buffer. Only the
 * profiles and segment counts determine topology, never the random draws. */
static void mass(Terrain *t, double x, double y, double z, double w, double h, double d,
                 const Contour *profile, int rows, int count, double lean) {
  Scene3dGeometry *m = t->mesh;
  if (!m->positions) {
    m->vertex_count += rows * count;
    for (int j = 1; j < rows; j++)
      m->index_count += 3 * count * ((profile[j].radius > 0) + (profile[j - 1].radius > 0));
    return;
  }
  double phase = terrain_random(t) * 6.28;
  // Reuse angular terms across all layers of the same rock face.
  double cs[count], sn[count], ripple[count], offset[count];
  for (int i = 0; i < count; i++) {
    double a = i * 6.283185 / count + phase;
    cs[i] = cos(a);
    sn[i] = sin(a);
    ripple[i] = .94 + .11 * sin(3 * a + phase);
    offset[i] = .048 * cos(5 * a);
  }
  for (int j = 0; j < rows; j++) {
    double rise = profile[j].rise, radius = profile[j].radius;
    unsigned color = profile[j].color;
    uint32_t base = m->vertex_count;
    for (int i = 0; i < count; i++) {
      double r = radius * (ripple[i] + .12 * terrain_random(t));
      double fault = radius * (offset[i] + .05 * (terrain_random(t) - .5));
      uint32_t b = base + i, c = base + (i + 1) % count;
      m->positions[3 * b] = x + w * (r * cs[i] + lean * rise);
      m->positions[3 * b + 1] = y + h * (rise + fault);
      m->positions[3 * b + 2] = z + d * r * sn[i];
      m->uvs[2 * b] = color >> 8;
      m->uvs[2 * b + 1] = color & 255;
      if (j && radius > 0) {
        m->indices[m->index_count++] = b - count;
        m->indices[m->index_count++] = b;
        m->indices[m->index_count++] = c;
      }
      if (j && profile[j - 1].radius > 0) {
        m->indices[m->index_count++] = b - count;
        m->indices[m->index_count++] = c;
        m->indices[m->index_count++] = c - count;
      }
    }
    m->vertex_count += count;
  }
}

#define CONTOURS(a) (a), (sizeof(a) / sizeof((a)[0]))

static void tree(Terrain *t, int round, double x, double y, double z, double h) {
  unsigned stone = t->colors[2], leaf = t->colors[4], bud = t->colors[5];
  const Contour crown[] = {{0, 0, leaf}, {.32, 1, leaf}, {.74, .82, bud}, {1, 0, bud}};
  const Contour pine[] = {{0, 1, leaf}, {.48, .48, leaf}, {.43, .78, bud}, {1, 0, leaf}};
  const Contour trunk[] = {{0, 1, stone}, {1, .63, stone}};
  mass(t, x, y, z, h * .055, h * .56, h * .055, CONTOURS(trunk), 4, 0);
  if (round) {
    mass(t, x, y + h * .28, z, h * .43, h * .74, h * .37, CONTOURS(crown), 7, 0);
    mass(t, x + h * .26, y + h * .3, z + .04, h * .3, h * .51, h * .27, CONTOURS(crown), 5, 0);
  } else {
    mass(t, x, y + h * .15, z, h * .24, h * .85, h * .24, CONTOURS(pine), 6, 0);
  }
}

static void sculpt(Terrain *t, int id) {
  t->seed = 157 + id * 31;
  unsigned ridge = t->colors[1], stone = t->colors[2], cap = t->colors[3], leaf = t->colors[4],
           bud = t->colors[5];
  int round = id == 3 || id == 7 || id == 5 || id == 1;
  int snow = id == 0 || id == 2, floating = id == 5;
  int cliff = id == 6 || id == 8;
  int dome = id == 1 || id == 4 || id == 7;
  const Contour distant[] = {{0, 1, ridge}, {.55, dome ? .8 : .48, ridge}, {1, 0, ridge}};
  const int summit_rows = cliff ? 7 : 4;
  const Contour *summit =
      snow ? (const Contour[]){{0, 1, stone}, {.47, .55, stone}, {.62, .42, cap}, {1, 0, cap}}
      : cliff
          ? (const Contour[]){{0, 1, stone},     {.34, .76, stone}, {.4, .74, cap},
                              {.46, .65, stone}, {.89, .59, stone}, {.94, .58, cap},
                              {1, 0, cap}}
          : (const Contour[]){
                {0, 1, stone}, {.48, id == 1 ? .88 : .72, stone}, {.81, .53, leaf}, {1, 0, cap}};
  const Contour boulder[] = {{0, 1, stone}, {.62, .79, stone}, {1, 0, cap}};
  // Positions are spaced by x / camera distance to hold the valley open
  // across aspect ratios. The lower slopes continue beneath the lake.
  for (int side = -1; side <= 1; side += 2) {
    for (int i = 0; i < 10; i++) {
      double z = -15 - terrain_random(t) * 3;
      double height = 1.1 + (i < 3 ? i : 3) * .22 + terrain_random(t) * .66;
      mass(t, side * (2 + i * 1.75), -.54, z, 3.2, height, 1.65, CONTOURS(distant), 10,
           terrain_random(t) * .46 - .23);
    }
    if (floating) {
      const Contour shard[] = {
          {0, 0, stone}, {.54, .76, stone}, {.78, 1, ridge}, {.87, .96, cap}, {1, 0, cap}};
      for (int i = 0; i < 4; i++) {
        double x = side * (const double[]){4.5, 2.65, 7.6, 6.6}[i],
               z = (const double[]){-6.7, -8, -8.4, -5.4}[i];
        double w = (const double[]){1.24, .46, 1.5, .37}[i],
               y = (const double[]){.61, .27, .46, .82}[i] + side * .09;
        mass(t, x, y - w * .54, z, w, w * .54, w * .58, CONTOURS(shard), 10, side * .14);
        for (int k = 0; k < 3; k++)
          tree(t, round, x + side * w * (k * .32 - .2), y - .09 * w, z,
               w * (.22 + terrain_random(t) * .25));
      }
      continue;
    }
    for (int i = 0; i < 7; i++) {
      double z = -9.6 - terrain_random(t) * 2.7;
      double x = side * (2.31 + i * 1.53 + terrain_random(t) * .53);
      double w = id == 1   ? .46 + terrain_random(t) * .48
                 : id == 8 ? .76 + terrain_random(t) * .72
                 : snow    ? 1.08 + terrain_random(t) * 1.05
                           : 1.8 + terrain_random(t) * 1.4;
      double h = .62 + terrain_random(t) * .36 + (i == (side < 0 ? 2 : 4) ? .46 : 0);
      double height = h * (snow ? 2.35 : id == 1 ? 2.16 : cliff ? 1.65 : 1.85);
      mass(t, x, -.5, z, w, height, 1.35, summit, summit_rows, 12, terrain_random(t) * .52 - .26);
      if (id == 0 || id == 1) {
        mass(t, x + side * .64, -.5, z + .62, w * .58, height * .83, .76, summit, summit_rows, 9,
             -side * .21);
      }
    }
    for (int i = 0; i < 3; i++) {
      double z = (const double[]){-7.8, -5.75, -6.45}[i];
      double x = side * ((const double[]){2.96, 6.46, 8.85}[i] + terrain_random(t) * .61);
      double w = i == 0 ? 1.43 : 2.26;
      double h = (i == 0 ? .46 : id == 6 ? .97 : .7) + terrain_random(t) * .22;
      unsigned turf = id == 2 ? ridge : snow || cliff ? cap : bud;
      const Contour bank[] = {{0, 1, stone}, {.46, .87, stone}, {.6, .8, turf}, {1, 0, turf}};
      mass(t, x, -.49, z, w, h, 1.12, CONTOURS(bank), 13, 0);
      if (id != 8) {
        for (int k = 0; k < 9; k++) {
          double lateral = terrain_random(t) * 1.34 - .67;
          double height = (.25 + terrain_random(t) * (cliff ? .34 : .6)) * (i == 0 ? .9 : 1) *
                          (id == 4 ? 1.25 : 1);
          tree(t, round, x + lateral * w, -.55 + h * (.96 - .52 * fabs(lateral)),
               z + terrain_random(t) * .26, height);
        }
      } else {
        for (int k = 0; k < 3; k++)
          mass(t, x + side * k * .46, -.25, z, .38 + terrain_random(t) * .26, 1.33 - .34 * k, .55,
               summit, summit_rows, 8, 0);
      }
      for (int k = 0; k < 6; k++) {
        double r = .12 + terrain_random(t) * .32;
        double bx = x + w * (terrain_random(t) * 2 - 1);
        mass(t, bx, -.36, z + 1 + terrain_random(t) * .16, r, r * .92, r * .45, CONTOURS(boulder),
             6, 0);
      }
    }
  }
}

#undef CONTOURS

static ZxValue landscape(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  if (count != 2 || args[0].type != ZX_NUMBER || !(args[0].number >= 0 && args[0].number <= 8) ||
      args[0].number != floor(args[0].number) || args[1].type != ZX_ARRAY ||
      args[1].heap->length != 6)
    zx_error("Invalid Practice landscape scene or palette");
  Terrain terrain = {0};
  for (int i = 0; i < 6; i++) {
    ZxValue color = args[1].heap->items[i];
    if (color.type != ZX_NUMBER || !(color.number >= 0 && color.number <= 0xffffff))
      zx_error("Invalid Practice landscape color");
    terrain.colors[i] = (unsigned)color.number;
  }
  int id = (int)args[0].number;
  ZxValue buffer = zx_scene3d_buffer(r, &terrain.mesh);
  Scene3dGeometry *mesh = terrain.mesh;
  sculpt(&terrain, id);
  mesh->positions = malloc(3 * mesh->vertex_count * sizeof *mesh->positions);
  mesh->uvs = malloc(2 * mesh->vertex_count * sizeof *mesh->uvs);
  mesh->indices = malloc(mesh->index_count * sizeof *mesh->indices);
  if (!mesh->positions || !mesh->uvs || !mesh->indices)
    zx_error("Cannot allocate Practice landscape");
  mesh->vertex_count = mesh->index_count = 0;
  sculpt(&terrain, id);
  return buffer;
}

void zx_practice_banner_register(ZxRuntime *r) {
  zx_register_native(r, "practice.landscape", landscape);
  zx_register_native(r, "practice.breath", create_breath);
  zx_register_native(r, "practice.breathSky", create_breath_sky);
  zx_register_native(r, "practice.pace", create_pace);
}
