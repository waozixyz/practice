/* The flat Tai Chi figures, as the course studio draws them. Arms and legs
   are hulls of circles and cuff rings; the jacket is the hull of each pair
   of neighbouring rings along the spine; the head is a few ellipsoids, its
   outline in the hair colour, then the face cut along the hairline, jaw,
   nose and ears by depth, the fringe, the bun and its tie, and the closed
   eyes, brows, blush and mouth. The steps follow the studio's, so the app
   draws the studio's figure. */

#include "flat.h"

#include <string.h>

#define RING_POINTS 24
#define OUTLINE_POINTS 32
#define CIRCLE_POINTS 20
#define TORSO_STATIONS 20
#define CLIP_STATIONS 8
#define HIP_SHARE 0.524
#define JACKET_ROWS 15
/* The most points gathered for one hull or produced by one clip. */
#define SCRATCH 192
#define SASH_CAPACITY 6

enum { HAIR_BUN, HAIR_CROP, HAIR_SHAVED, HAIR_CROWN };

/* A range of points in the frame's pool. */
typedef struct {
  int first;
  int count;
} Shape;

typedef struct {
  TaiChiVec2 points[SCRATCH];
  int count;
} Scratch;

/* A look as the studio's makeLook: the optional colours count only with
   their has_ flag; sizes are × height. */
typedef struct {
  int male;
  uint32_t skin, hair, top, pants, cuff, accent, features, mouth, blush;
  uint32_t sleeve;
  int has_sleeve;
  uint32_t wrap;
  int has_wrap;
  /* A plain top, such as a sweater, has no wrap line across the chest. */
  int plain_top;
  uint32_t collar;
  int has_collar;
  uint32_t band;
  int has_band;
  uint32_t shoes;
  int has_shoes;
  uint32_t scalp;
  int has_scalp;
  /* Rows of height share at rest, half width, half depth, forward
     offset. */
  double jacket[JACKET_ROWS][4];
  /* Where the top ends below, as a height share. */
  double jacket_from;
  double collar_width;
  int bare_sleeves;
  /* Thigh radii at hip, middle and knee; shin radii at knee and calf;
     where the trousers end (height above the ankle, radius); their band
     (top height above the ankle, top and bottom radii). */
  double leg_thigh[3];
  double leg_shin[2];
  double leg_end[2];
  double leg_band[3];
  int sash_count;
  double sash_from[SASH_CAPACITY];
  double sash_to[SASH_CAPACITY];
  uint32_t sash_color[SASH_CAPACITY];
  double limbs;
  /* The trousers' seat as one ellipsoid on the pelvis: half width, height
     and depth, then its drop and forward offset from the pelvis, as height
     shares. Zero width keeps the round seat of spheres. */
  double seat[5];
  /* Hand size, foot length and foot thickness as shares of the usual. */
  double hand_size;
  double foot_length;
  double foot_depth;
  double neck;
  double head_scale;
  double blush_alpha;
  int lashes;
  double brow;
  int ears;
  int hair_style;
  TaiChiVec3 hair_axis;
  double hair_edge;
  int fringe;
  TaiChiVec3 fringe_axis;
  double fringe_edge;
  TaiChiVec3 crown_axis;
  double crown_edge;
  double crown_width;
  uint32_t crown_yarn;
  uint32_t crown_beads[2];
} Look;

typedef struct {
  uint32_t skin, hair, top, pants, cuff, accent, features, mouth, blush;
  uint32_t sleeve, sleeve_far, top_shade, wrap, collar, pants_far, band;
  uint32_t cuff_far, cuff_inside, skin_far, feet, feet_far, scalp, shadow;
} Palette;

typedef struct {
  TaiChiFlatView view;
  Look look;
  Palette palette;
  double height;
  double hip_drop;
  double hand_length;
  double head_scale;
  TaiChiFlatFrame *frame;
} Painter;

/* --- View --------------------------------------------------------------- */

void taichi_flat_view_set(TaiChiFlatView *view, TaiChiCamera camera) {
  view->yaw = camera.yaw;
  view->tilt = camera.tilt;
  view->center = taichi_flat3(camera.center);
  view->toward = taichi_v3(sin(camera.yaw) * cos(camera.tilt), sin(camera.tilt),
                           cos(camera.yaw) * cos(camera.tilt));
  view->flat_toward = taichi_v3(sin(camera.yaw), 0.0, cos(camera.yaw));
  view->right = taichi_v3(cos(camera.yaw), 0.0, -sin(camera.yaw));
  view->up = taichi_cross3(view->toward, view->right);
}

static TaiChiVec2 project_vector(const TaiChiFlatView *view, TaiChiVec3 vector) {
  return taichi_v2(taichi_dot3(vector, view->right), taichi_dot3(vector, view->up));
}

static TaiChiVec2 project(const Painter *painter, TaiChiVec3 point) {
  return project_vector(&painter->view, taichi_sub3(point, painter->view.center));
}

static double depth_of(const Painter *painter, TaiChiVec3 point) {
  return taichi_dot3(taichi_sub3(point, painter->view.center), painter->view.toward);
}

/* --- Looks ---------------------------------------------------------------- */

static void jacket_row(Look *look, int row, double share, double half, double depth,
                       double forward) {
  look->jacket[row][0] = share;
  look->jacket[row][1] = half;
  look->jacket[row][2] = depth;
  look->jacket[row][3] = forward;
}

/* The jacket rows of the 3D characters. */
static void jacket(Look *look, double hem, double hip, double waist, double chest,
                   double shoulder, double hem_depth, double waist_depth,
                   double chest_depth, double bust) {
  jacket_row(look, 0, 0.478, hem, hem_depth, -0.006);
  jacket_row(look, 1, 0.495, hem - 0.004, hem_depth - 0.003, -0.005);
  jacket_row(look, 2, 0.52, hip, hem_depth - 0.01, -0.004);
  jacket_row(look, 3, 0.56, hip - 0.005, waist_depth + 0.004, -0.002);
  jacket_row(look, 4, 0.6, waist, waist_depth, 0.0);
  jacket_row(look, 5, 0.64, waist, waist_depth, 0.002);
  jacket_row(look, 6, 0.68, (waist + chest) / 2.0, chest_depth - 0.004,
             0.005 + bust * 0.5);
  jacket_row(look, 7, 0.715, chest, chest_depth, 0.007 + bust);
  jacket_row(look, 8, 0.75, chest + 0.005, chest_depth - 0.003, 0.006 + bust * 0.6);
  jacket_row(look, 9, 0.775, shoulder - 0.003, chest_depth - 0.01, 0.002);
  jacket_row(look, 10, 0.795, shoulder, chest_depth - 0.017, 0.0);
  jacket_row(look, 11, 0.807, shoulder - 0.012, chest_depth - 0.022, -0.001);
  jacket_row(look, 12, 0.817, shoulder - 0.032, chest_depth - 0.026, -0.002);
  jacket_row(look, 13, 0.826, shoulder * 0.55, 0.05, -0.002);
  jacket_row(look, 14, 0.834, 0.05, 0.044, 0.0);
}

static void sash(Look *look, double from, double to, uint32_t color) {
  if (look->sash_count >= SASH_CAPACITY) {
    return;
  }
  look->sash_from[look->sash_count] = from;
  look->sash_to[look->sash_count] = to;
  look->sash_color[look->sash_count] = color;
  look->sash_count++;
}

static void legs(Look *look, int gathered) {
  if (gathered) {
    /* Baggy trousers gathered at the ankle. */
    look->leg_thigh[0] = 0.057;
    look->leg_thigh[1] = 0.056;
    look->leg_thigh[2] = 0.048;
    look->leg_shin[0] = 0.047;
    look->leg_shin[1] = 0.05;
    look->leg_end[0] = 0.03;
    look->leg_end[1] = 0.028;
    look->leg_band[0] = 0.066;
    look->leg_band[1] = 0.031;
    look->leg_band[2] = 0.029;
    return;
  }
  look->leg_thigh[0] = 0.052;
  look->leg_thigh[1] = 0.049;
  look->leg_thigh[2] = 0.04;
  look->leg_shin[0] = 0.039;
  look->leg_shin[1] = 0.0375;
  look->leg_end[0] = 0.035;
  look->leg_end[1] = 0.034;
  look->leg_band[0] = 0.075;
  look->leg_band[1] = 0.0335;
  look->leg_band[2] = 0.0345;
}

static int id_is(const char *id, int length, const char *name) {
  return (size_t)length == strlen(name) && memcmp(id, name, (size_t)length) == 0;
}

/* The looks of the studio's flat figures: Jade woman, Indigo man, the
   Tibetan woman and the Tibetan monk. Any other id is the Jade woman. */
static Look look_named(const char *id, int length) {
  Look look;
  memset(&look, 0, sizeof look);
  look.collar_width = 0.006;
  look.limbs = 1.0;
  look.hand_size = 1.0;
  look.foot_length = 1.0;
  look.foot_depth = 1.0;
  legs(&look, 0);
  look.accent = 0xf2a65e;
  if (id_is(id, length, "indigoMan")) {
    look.male = 1;
    look.skin = 0xe6aa7c;
    look.hair = 0x7a4a2e;
    look.top = 0x4f5c94;
    look.pants = 0xc4ab78;
    look.cuff = 0x424e80;
    look.features = 0x3a2a26;
    look.mouth = 0xa8705c;
    look.blush = 0xd98f7a;
    jacket(&look, 0.126, 0.116, 0.105, 0.111, 0.114, 0.09, 0.073, 0.08, 0.0);
    look.jacket_from = look.jacket[0][0];
    look.limbs = 1.06;
    look.neck = 0.029;
    look.head_scale = 1.06;
    look.brow = 0.0024;
    look.ears = 1;
    look.hair_style = HAIR_CROP;
    look.hair_axis = taichi_normalize3(taichi_v3(0.0, 0.9, -0.435));
    look.hair_edge = 0.0;
    return look;
  }
  if (id_is(id, length, "tibetanWoman")) {
    look.skin = 0xc98d64;
    look.hair = 0x2a2025;
    look.top = 0x2f6f7a;
    look.sleeve = 0xefe6d6;
    look.has_sleeve = 1;
    look.cuff = 0xddd2bf;
    look.pants = 0x2c3558;
    look.band = 0x222a46;
    look.has_band = 1;
    look.wrap = 0x235a63;
    look.has_wrap = 1;
    look.collar = 0xefe6d6;
    look.has_collar = 1;
    look.shoes = 0x8a2a2a;
    look.has_shoes = 1;
    look.accent = 0xb03a2e;
    look.features = 0x2a2025;
    look.mouth = 0xa8604f;
    look.blush = 0xd98a78;
    jacket(&look, 0.122, 0.116, 0.1, 0.103, 0.098, 0.088, 0.07, 0.078, 0.004);
    look.jacket_from = 0.5;
    look.collar_width = 0.01;
    legs(&look, 1);
    sash(&look, 0.59, 0.6025, 0xb8433a);
    sash(&look, 0.6025, 0.615, 0xe0913a);
    sash(&look, 0.615, 0.6275, 0xe8c547);
    sash(&look, 0.6275, 0.64, 0x4f9a6a);
    sash(&look, 0.64, 0.6525, 0x3b6fa6);
    sash(&look, 0.6525, 0.665, 0x6e4c8a);
    look.neck = 0.025;
    look.head_scale = 1.08;
    look.blush_alpha = 0.45;
    look.lashes = 1;
    look.brow = 0.0017;
    look.ears = 1;
    look.hair_style = HAIR_CROWN;
    look.hair_axis = taichi_normalize3(taichi_v3(0.0, 0.814, -0.581));
    look.hair_edge = -0.094;
    look.crown_axis = taichi_normalize3(taichi_v3(0.0, 0.92, -0.39));
    look.crown_edge = 0.38;
    look.crown_width = 0.017;
    look.crown_yarn = 0xb03a2e;
    look.crown_beads[0] = 0x3aa6a0;
    look.crown_beads[1] = 0xe07a5f;
    return look;
  }
  if (id_is(id, length, "monk")) {
    look.male = 1;
    look.bare_sleeves = 1;
    look.skin = 0xc98a5e;
    look.hair = 0x3a2a26;
    look.scalp = 0xb97a50;
    look.has_scalp = 1;
    look.top = 0xe9a92e;
    look.cuff = 0xe9a92e;
    look.pants = 0x7a2629;
    look.band = 0x5e1c1f;
    look.has_band = 1;
    look.wrap = 0x2f4f9e;
    look.has_wrap = 1;
    look.collar = 0x2f4f9e;
    look.has_collar = 1;
    look.shoes = 0x26262b;
    look.has_shoes = 1;
    look.features = 0x3a2a26;
    look.mouth = 0x9a5a48;
    look.blush = 0xc47a5c;
    jacket(&look, 0.122, 0.115, 0.104, 0.112, 0.112, 0.088, 0.074, 0.082, 0.0);
    look.jacket_from = 0.5;
    legs(&look, 1);
    sash(&look, 0.585, 0.655, 0x6b1c22);
    look.limbs = 1.04;
    look.neck = 0.029;
    look.head_scale = 1.06;
    look.brow = 0.0022;
    look.ears = 1;
    look.hair_style = HAIR_SHAVED;
    look.hair_axis = taichi_normalize3(taichi_v3(0.0, 0.9, -0.435));
    look.hair_edge = 0.08;
    return look;
  }
  look.skin = 0xf1c7a6;
  look.hair = 0x2a2238;
  look.top = 0x3f8f7a;
  look.pants = 0x2e3d63;
  look.cuff = 0x2e3d63;
  look.features = 0x2a2238;
  look.mouth = 0xc9806f;
  look.blush = 0xec9f8f;
  jacket(&look, 0.134, 0.12, 0.104, 0.105, 0.103, 0.095, 0.073, 0.079, 0.004);
  look.jacket_from = look.jacket[0][0];
  look.neck = 0.025;
  look.head_scale = 1.08;
  look.blush_alpha = 0.5;
  look.lashes = 1;
  look.brow = 0.0016;
  look.hair_style = HAIR_BUN;
  look.hair_axis = taichi_normalize3(taichi_v3(0.0, 0.814, -0.581));
  look.hair_edge = -0.094;
  look.fringe = 1;
  look.fringe_axis = taichi_normalize3(taichi_v3(0.3, 0.62, 0.72));
  look.fringe_edge = 0.866;
  return look;
}

int taichi_flat_male(const char *id, int length) {
  return look_named(id, length).male;
}

/* --- Colours ---------------------------------------------------------------- */

static double channel(uint32_t color, unsigned shift) {
  return (double)((color >> shift) & 255u);
}

/* A channel rounded as JavaScript's Math.round and kept in 0…255. */
static uint32_t round_channel(double value) {
  if (value <= 0.0) {
    return 0;
  }
  int64_t rounded = (int64_t)(value + 0.5);
  if (rounded > 255) {
    return 255;
  }
  return (uint32_t)rounded;
}

static uint32_t shade_channel(double value, double amount) {
  if (amount >= 0.0) {
    return round_channel(value * (1.0 - amount));
  }
  return round_channel(value + (255.0 - value) * -amount);
}

/* Darkened by `amount`, or lightened by a negative amount. */
static uint32_t shade(uint32_t color, double amount) {
  uint32_t red = shade_channel(channel(color, 16), amount);
  uint32_t green = shade_channel(channel(color, 8), amount);
  uint32_t blue = shade_channel(channel(color, 0), amount);
  return red << 16 | green << 8 | blue;
}

static uint32_t mix_channel(uint32_t a, uint32_t b, unsigned shift, double share) {
  double from = channel(a, shift);
  double to = channel(b, shift);
  return round_channel(from + (to - from) * share);
}

static uint32_t mix(uint32_t a, uint32_t b, double share) {
  return mix_channel(a, b, 16, share) << 16 | mix_channel(a, b, 8, share) << 8 |
         mix_channel(a, b, 0, share);
}

static Palette palette_for(const Look *look) {
  Palette palette;
  palette.skin = look->skin;
  palette.hair = look->hair;
  palette.top = look->top;
  palette.pants = look->pants;
  palette.cuff = look->cuff;
  palette.accent = look->accent;
  palette.features = look->features;
  palette.mouth = look->mouth;
  palette.blush = look->blush;
  palette.sleeve = look->has_sleeve ? look->sleeve : look->top;
  palette.sleeve_far = shade(palette.sleeve, 0.2);
  palette.top_shade = shade(look->top, 0.14);
  palette.wrap = look->has_wrap ? look->wrap : palette.top_shade;
  palette.collar = look->has_collar ? look->collar : palette.top_shade;
  palette.pants_far = shade(look->pants, 0.22);
  palette.band = look->has_band ? look->band : shade(look->pants, 0.16);
  palette.cuff_far = shade(look->cuff, 0.2);
  palette.cuff_inside = shade(look->cuff, 0.35);
  palette.skin_far = shade(look->skin, 0.1);
  palette.feet = look->has_shoes ? look->shoes : look->skin;
  palette.feet_far = look->has_shoes ? shade(look->shoes, 0.2) : shade(look->skin, 0.1);
  palette.scalp = look->has_scalp ? look->scalp : look->skin;
  palette.shadow = 0x3c2d1e;
  return palette;
}

/* --- Points and hulls --------------------------------------------------------- */

static void push(Scratch *scratch, TaiChiVec2 point) {
  if (scratch->count < SCRATCH) {
    scratch->points[scratch->count] = point;
    scratch->count++;
  }
}

static void circle(Scratch *scratch, TaiChiVec2 center, double radius) {
  for (int index = 0; index < CIRCLE_POINTS; index++) {
    double angle = (double)index / (double)CIRCLE_POINTS * TAICHI_PI * 2.0;
    push(scratch,
         taichi_v2(center.x + cos(angle) * radius, center.y + sin(angle) * radius));
  }
}

static int before(TaiChiVec2 a, TaiChiVec2 b) {
  if (a.x != b.x) {
    return a.x < b.x;
  }
  return a.y < b.y;
}

static double cross2(TaiChiVec2 o, TaiChiVec2 a, TaiChiVec2 b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/* The convex hull of the scratch points, counter-clockwise with y up,
   written to the frame's pool. */
static Shape hull(TaiChiFlatFrame *frame, Scratch *scratch) {
  Shape shape = {0, 0};
  int count = scratch->count;
  /* Points in order of x, then y. */
  for (int index = 1; index < count; index++) {
    TaiChiVec2 point = scratch->points[index];
    int at = index - 1;
    while (at >= 0 && before(point, scratch->points[at])) {
      scratch->points[at + 1] = scratch->points[at];
      at--;
    }
    scratch->points[at + 1] = point;
  }
  if (count < 3 || frame->point_count + count * 2 > TAICHI_FLAT_POINT_CAPACITY) {
    return shape;
  }
  TaiChiVec2 chain[SCRATCH * 2];
  int size = 0;
  for (int index = 0; index < count; index++) {
    TaiChiVec2 point = scratch->points[index];
    while (size >= 2 &&
           cross2(chain[size - 2], chain[size - 1], point) <= 0.000000000001) {
      size--;
    }
    chain[size++] = point;
  }
  int lower = size;
  for (int at = count - 1; at >= 0; at--) {
    TaiChiVec2 point = scratch->points[at];
    while (size >= lower + 2 &&
           cross2(chain[size - 2], chain[size - 1], point) <= 0.000000000001) {
      size--;
    }
    chain[size++] = point;
  }
  /* The lower chain without its last point, then the upper without its
     last, as the studio's monotone chain. */
  shape.first = frame->point_count;
  for (int index = 0; index <= lower - 2; index++) {
    frame->points[frame->point_count++] = chain[index];
  }
  for (int index = lower; index <= size - 2; index++) {
    frame->points[frame->point_count++] = chain[index];
  }
  shape.count = frame->point_count - shape.first;
  return shape;
}

static TaiChiVec2 cut(TaiChiVec2 p, TaiChiVec2 q, TaiChiVec2 a, TaiChiVec2 b) {
  double dx = q.x - p.x;
  double dy = q.y - p.y;
  double ex = b.x - a.x;
  double ey = b.y - a.y;
  double denominator = dx * ey - dy * ex;
  double t = 0.0;
  if (denominator != 0.0) {
    t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / denominator;
  }
  return taichi_v2(p.x + dx * t, p.y + dy * t);
}

/* The part of the convex `subject` inside the convex `clip`, both
   counter-clockwise, written to the frame's pool. */
static Shape clip_shape(TaiChiFlatFrame *frame, const Scratch *subject, Shape clip) {
  Shape shape = {0, 0};
  static Scratch input;
  static Scratch output;
  output = *subject;
  for (int edge = 0; edge < clip.count; edge++) {
    if (output.count == 0) {
      break;
    }
    TaiChiVec2 a = frame->points[clip.first + edge];
    TaiChiVec2 b = frame->points[clip.first + (edge + 1) % clip.count];
    input = output;
    output.count = 0;
    for (int at = 0; at < input.count; at++) {
      TaiChiVec2 current = input.points[at];
      TaiChiVec2 previous = input.points[(at + input.count - 1) % input.count];
      int current_inside =
          (b.x - a.x) * (current.y - a.y) - (b.y - a.y) * (current.x - a.x) >= 0.0;
      int previous_inside =
          (b.x - a.x) * (previous.y - a.y) - (b.y - a.y) * (previous.x - a.x) >= 0.0;
      if (current_inside) {
        if (!previous_inside) {
          push(&output, cut(previous, current, a, b));
        }
        push(&output, current);
      } else if (previous_inside) {
        push(&output, cut(previous, current, a, b));
      }
    }
  }
  if (output.count < 3 ||
      frame->point_count + output.count > TAICHI_FLAT_POINT_CAPACITY) {
    return shape;
  }
  shape.first = frame->point_count;
  for (int index = 0; index < output.count; index++) {
    frame->points[frame->point_count++] = output.points[index];
  }
  shape.count = output.count;
  return shape;
}

/* Two unit vectors square to the unit vector `direction`. */
static void perpendiculars(TaiChiVec3 direction, TaiChiVec3 axes[2]) {
  TaiChiVec3 helper =
      fabs(direction.y) < 0.9 ? taichi_v3(0.0, 1.0, 0.0) : taichi_v3(1.0, 0.0, 0.0);
  axes[0] = taichi_normalize3(taichi_cross3(direction, helper));
  axes[1] = taichi_normalize3(taichi_cross3(direction, axes[0]));
}

/* --- Painting ------------------------------------------------------------------ */

static void fill(Painter *painter, Shape shape, uint32_t color, double alpha) {
  TaiChiFlatFrame *frame = painter->frame;
  if (shape.count < 3 || frame->op_count >= TAICHI_FLAT_OP_CAPACITY) {
    return;
  }
  TaiChiFlatOp *op = &frame->ops[frame->op_count++];
  op->kind = TAICHI_FLAT_FILL;
  op->color = color;
  op->alpha = alpha;
  op->width = 0.0;
  op->first = shape.first;
  op->count = shape.count;
}

static void line(Painter *painter, const Scratch *scratch, uint32_t color, double width,
                 double alpha) {
  TaiChiFlatFrame *frame = painter->frame;
  if (scratch->count < 2 || frame->op_count >= TAICHI_FLAT_OP_CAPACITY ||
      frame->point_count + scratch->count > TAICHI_FLAT_POINT_CAPACITY) {
    return;
  }
  TaiChiFlatOp *op = &frame->ops[frame->op_count++];
  op->kind = TAICHI_FLAT_LINE;
  op->color = color;
  op->alpha = alpha;
  op->width = width;
  op->first = frame->point_count;
  op->count = scratch->count;
  for (int index = 0; index < scratch->count; index++) {
    frame->points[frame->point_count++] = scratch->points[index];
  }
}

/* Adds the projected sphere (center, radius) to the scratch points. */
static void sphere(const Painter *painter, Scratch *scratch, TaiChiVec3 center,
                   double radius) {
  circle(scratch, project(painter, center), radius);
}

/* Adds a projected ring of `radius` round `direction` at `center`. */
static void ring(const Painter *painter, Scratch *scratch, TaiChiVec3 center,
                 TaiChiVec3 direction, double radius) {
  TaiChiVec3 axes[2];
  perpendiculars(direction, axes);
  for (int index = 0; index < RING_POINTS; index++) {
    double angle = (double)index / (double)RING_POINTS * TAICHI_PI * 2.0;
    TaiChiVec3 point =
        taichi_add_scaled3(taichi_add_scaled3(center, axes[0], cos(angle) * radius),
                           axes[1], sin(angle) * radius);
    push(scratch, project(painter, point));
  }
}

/* --- Torso ------------------------------------------------------------------------ */

typedef struct {
  TaiChiVec3 hip_center;
  TaiChiVec3 points[5];
  double starts[5];
  TaiChiQuat pelvis_quat;
  TaiChiQuat chest_quat;
  double turn_from;
  double turn_to;
} Spine;

static Spine spine_for(const TaiChiSolved *solved, const TaiChiRig *rig) {
  Spine spine;
  spine.pelvis_quat = solved->pelvis_quat;
  spine.chest_quat = solved->chest_quat;
  spine.hip_center = taichi_add3(
      solved->pelvis, taichi_axis(solved->pelvis_quat, 0.0, -rig->hip_drop, 0.0));
  spine.points[0] = spine.hip_center;
  spine.points[1] = solved->pelvis;
  spine.points[2] = solved->spine1;
  spine.points[3] = solved->chest;
  spine.points[4] = solved->neck_base;
  spine.starts[0] = 0.0;
  for (int index = 1; index <= 4; index++) {
    spine.starts[index] =
        spine.starts[index - 1] +
        taichi_distance3(spine.points[index], spine.points[index - 1]);
  }
  spine.turn_from = (spine.starts[1] + spine.starts[2]) / 2.0;
  spine.turn_to = (spine.starts[3] + spine.starts[4]) / 2.0;
  return spine;
}

static TaiChiVec3 spine_point(const Spine *spine, double s) {
  if (s <= 0.0) {
    return taichi_add_scaled3(spine->hip_center,
                              taichi_axis(spine->pelvis_quat, 0.0, 1.0, 0.0), s);
  }
  double total = spine->starts[4];
  if (s >= total) {
    return taichi_add_scaled3(spine->points[4],
                              taichi_axis(spine->chest_quat, 0.0, 1.0, 0.0), s - total);
  }
  int index = 0;
  while (s > spine->starts[index + 1]) {
    index++;
  }
  double share =
      (s - spine->starts[index]) / (spine->starts[index + 1] - spine->starts[index]);
  return taichi_lerp3(spine->points[index], spine->points[index + 1], share);
}

typedef struct {
  TaiChiVec3 center;
  TaiChiVec3 x;
  TaiChiVec3 z;
  double a;
  double b;
} RingFrame;

/* The jacket's ring at a height share. */
static RingFrame jacket_ring(const Painter *painter, const Spine *spine, double share) {
  const double(*rows)[4] = painter->look.jacket;
  double values[3] = {rows[0][1], rows[0][2], rows[0][3]};
  if (share > rows[0][0]) {
    values[0] = rows[JACKET_ROWS - 1][1];
    values[1] = rows[JACKET_ROWS - 1][2];
    values[2] = rows[JACKET_ROWS - 1][3];
    for (int index = 1; index < JACKET_ROWS; index++) {
      if (share <= rows[index][0]) {
        double u = (share - rows[index - 1][0]) / (rows[index][0] - rows[index - 1][0]);
        for (int column = 0; column < 3; column++) {
          values[column] = rows[index - 1][column + 1] +
                           (rows[index][column + 1] - rows[index - 1][column + 1]) * u;
        }
        break;
      }
    }
  }
  double height = painter->height;
  double s = (share - HIP_SHARE) * height;
  TaiChiQuat quat =
      taichi_slerp(spine->pelvis_quat, spine->chest_quat,
                   taichi_smooth_ramp(s, spine->turn_from, spine->turn_to));
  RingFrame frame;
  frame.x = taichi_axis(quat, 1.0, 0.0, 0.0);
  frame.z = taichi_axis(quat, 0.0, 0.0, 1.0);
  frame.center = taichi_add_scaled3(spine_point(spine, s), frame.z, values[2] * height);
  frame.a = values[0] * height;
  frame.b = values[1] * height;
  return frame;
}

static TaiChiVec3 ring_point(RingFrame frame, double angle) {
  return taichi_add_scaled3(
      taichi_add_scaled3(frame.center, frame.x, cos(angle) * frame.a), frame.z,
      sin(angle) * frame.b);
}

static void project_ring(const Painter *painter, RingFrame frame, Scratch *scratch) {
  for (int index = 0; index < RING_POINTS; index++) {
    double angle = (double)index / (double)RING_POINTS * TAICHI_PI * 2.0;
    push(scratch, project(painter, ring_point(frame, angle)));
  }
}

/* The hulls of neighbouring rings between two height shares, filled in
   `color`, or only kept in `kept` when it is given. */
static void loft(Painter *painter, const Spine *spine, double from, double to,
                 int stations, uint32_t color, Shape *kept) {
  Scratch previous;
  Scratch current;
  Scratch both;
  previous.count = 0;
  for (int station = 0; station <= stations; station++) {
    current.count = 0;
    double share = from + (to - from) * (double)station / (double)stations;
    project_ring(painter, jacket_ring(painter, spine, share), &current);
    if (station > 0) {
      both.count = 0;
      for (int index = 0; index < previous.count; index++) {
        push(&both, previous.points[index]);
      }
      for (int index = 0; index < current.count; index++) {
        push(&both, current.points[index]);
      }
      Shape shape = hull(painter->frame, &both);
      if (kept) {
        kept[station - 1] = shape;
      } else {
        fill(painter, shape, color, 1.0);
      }
    }
    previous = current;
  }
}

/* A plain top in one piece: the hull of its rings from hem to shoulders. */
static void plain_top(Painter *painter, const Spine *spine, double from, double to,
                      uint32_t color) {
  int rings = SCRATCH / RING_POINTS;
  Scratch points;
  points.count = 0;
  for (int station = 0; station < rings; station++) {
    double share = from + (to - from) * (double)station / (double)(rings - 1);
    project_ring(painter, jacket_ring(painter, spine, share), &points);
  }
  fill(painter, hull(painter->frame, &points), color, 1.0);
}

/* A point on the jacket's front, `across` from -1 (her right) to 1 (her
   left) at a height share, with how much it faces the viewer. */
static TaiChiVec2 jacket_surface(const Painter *painter, const Spine *spine,
                                 double share, double across, double *facing) {
  RingFrame frame = jacket_ring(painter, spine, share);
  double x = across * frame.a;
  double z = frame.b * sqrt(taichi_max(0.0, 1.0 - across * across));
  TaiChiVec3 point =
      taichi_add_scaled3(taichi_add_scaled3(frame.center, frame.x, x), frame.z, z);
  TaiChiVec3 normal =
      taichi_normalize3(taichi_add3(taichi_scale3(frame.x, x / (frame.a * frame.a)),
                                    taichi_scale3(frame.z, z / (frame.b * frame.b))));
  *facing = taichi_dot3(normal, painter->view.toward);
  return project(painter, point);
}

/* Strokes the runs of points that face the viewer. */
static void facing_run(Painter *painter, Scratch *run, TaiChiVec2 point, double facing,
                       uint32_t color, double width) {
  if (facing > 0.05) {
    push(run, point);
    return;
  }
  if (run->count > 1) {
    line(painter, run, color, width, 1.0);
  }
  run->count = 0;
}

static void torso_lines(Painter *painter, const Spine *spine) {
  double height = painter->height;
  Scratch run;
  run.count = 0;
  /* The wrap line from the collar across her chest to her right side. */
  if (!painter->look.plain_top) {
    for (int step = 0; step <= 16; step++) {
      double u = (double)step / 16.0;
      double share = 0.826 + (0.6 - 0.826) * u;
      double facing;
      TaiChiVec2 point = jacket_surface(
          painter, spine, share,
          0.22 + (-0.78 - 0.22) * taichi_smooth_ramp(u, 0.0, 1.0), &facing);
      facing_run(painter, &run, point, facing, painter->palette.wrap, 0.0045 * height);
    }
    if (run.count > 1) {
      line(painter, &run, painter->palette.wrap, 0.0045 * height, 1.0);
    }
    run.count = 0;
  }
  /* The collar: the top ring all round. */
  RingFrame frame =
      jacket_ring(painter, spine, painter->look.jacket[JACKET_ROWS - 1][0]);
  for (int index = 0; index <= RING_POINTS; index++) {
    double angle = (double)index / (double)RING_POINTS * TAICHI_PI * 2.0;
    TaiChiVec3 normal =
        taichi_normalize3(taichi_add3(taichi_scale3(frame.x, cos(angle) / frame.a),
                                      taichi_scale3(frame.z, sin(angle) / frame.b)));
    facing_run(painter, &run, project(painter, ring_point(frame, angle)),
               taichi_dot3(normal, painter->view.toward), painter->palette.collar,
               painter->look.collar_width * height);
  }
  if (run.count > 1) {
    line(painter, &run, painter->palette.collar, painter->look.collar_width * height,
         1.0);
  }
}

/* --- Head parts ---------------------------------------------------------------- */

typedef struct {
  TaiChiVec3 center;
  TaiChiVec3 radii;
} Part;

typedef struct {
  TaiChiQuat quat;
  TaiChiQuat inverse;
  TaiChiVec3 pivot;
} Head;

static TaiChiQuat conjugate(TaiChiQuat q) {
  TaiChiQuat result = {-q.x, -q.y, -q.z, q.w};
  return result;
}

static Part part_of(const Painter *painter, double cx, double cy, double cz, double rx,
                    double ry, double rz) {
  double k = painter->head_scale;
  Part part;
  part.center = taichi_v3(cx * k, cy * k, cz * k);
  part.radii = taichi_v3(rx * k, ry * k, rz * k);
  return part;
}

static Part skull_of(const Painter *painter) {
  return part_of(painter, 0.0, 0.068, 0.012, 0.058, 0.071, 0.063);
}

static Head head_for(const Painter *painter, const TaiChiSolved *solved) {
  Head head;
  head.quat = solved->head_quat;
  head.inverse = conjugate(solved->head_quat);
  /* The solver places the head centre 0.065 up and 0.012 forward of the
     pivot. */
  TaiChiVec3 offset = taichi_rotate(
      taichi_v3(0.0, 0.065 * painter->height, 0.012 * painter->height), head.quat);
  head.pivot = taichi_sub3(solved->head_center, offset);
  return head;
}

static TaiChiVec3 part_point(const Head *head, Part part, TaiChiVec3 u) {
  TaiChiVec3 local =
      taichi_v3(part.center.x + part.radii.x * u.x, part.center.y + part.radii.y * u.y,
                part.center.z + part.radii.z * u.z);
  return taichi_add3(taichi_rotate(local, head->quat), head->pivot);
}

static double part_facing(const Painter *painter, const Head *head, Part part,
                          TaiChiVec3 u) {
  TaiChiVec3 normal =
      taichi_v3(u.x / part.radii.x, u.y / part.radii.y, u.z / part.radii.z);
  return taichi_dot3(taichi_normalize3(taichi_rotate(normal, head->quat)),
                     painter->view.toward);
}

/* The unit-sphere directions of an ellipsoid's outline as seen: the great
   circle whose surface normals are square to the view. */
static void outline_axes(const Painter *painter, const Head *head, Part part,
                         TaiChiVec3 axes[2]) {
  TaiChiVec3 toward = taichi_rotate(painter->view.toward, head->inverse);
  TaiChiVec3 w = taichi_normalize3(taichi_v3(
      toward.x / part.radii.x, toward.y / part.radii.y, toward.z / part.radii.z));
  perpendiculars(w, axes);
}

static TaiChiVec3 circle_direction(const TaiChiVec3 axes[2], int index) {
  double angle = (double)index / (double)OUTLINE_POINTS * TAICHI_PI * 2.0;
  return taichi_add3(taichi_scale3(axes[0], cos(angle)),
                     taichi_scale3(axes[1], sin(angle)));
}

static Shape outline(const Painter *painter, const Head *head, Part part) {
  TaiChiVec3 axes[2];
  outline_axes(painter, head, part, axes);
  Scratch scratch;
  scratch.count = 0;
  for (int index = 0; index < OUTLINE_POINTS; index++) {
    push(&scratch,
         project(painter, part_point(head, part, circle_direction(axes, index))));
  }
  return hull(painter->frame, &scratch);
}

/* A point of the circle u · ring_axis = edge on the unit sphere. */
static TaiChiVec3 rim_direction(TaiChiVec3 ring_axis, const TaiChiVec3 axes[2],
                                double edge, int index) {
  double across = sqrt(taichi_max(0.0, 1.0 - edge * edge));
  double angle = (double)index / (double)OUTLINE_POINTS * TAICHI_PI * 2.0;
  return taichi_add3(taichi_add3(taichi_scale3(ring_axis, edge),
                                 taichi_scale3(axes[0], cos(angle) * across)),
                     taichi_scale3(axes[1], sin(angle) * across));
}

/* The part of the cap u · cap_axis > edge of an ellipsoid that the viewer
   sees: its outline inside the cap and the visible part of the cap's
   rim. */
static Shape cap(const Painter *painter, const Head *head, Part part,
                 TaiChiVec3 cap_axis, double edge) {
  Shape empty = {0, 0};
  Scratch scratch;
  scratch.count = 0;
  TaiChiVec3 axes[2];
  outline_axes(painter, head, part, axes);
  for (int index = 0; index < OUTLINE_POINTS; index++) {
    TaiChiVec3 u = circle_direction(axes, index);
    if (taichi_dot3(u, cap_axis) > edge) {
      push(&scratch, project(painter, part_point(head, part, u)));
    }
  }
  TaiChiVec3 rim[2];
  perpendiculars(cap_axis, rim);
  for (int index = 0; index < OUTLINE_POINTS; index++) {
    TaiChiVec3 u = rim_direction(cap_axis, rim, edge, index);
    if (part_facing(painter, head, part, u) >= 0.0) {
      push(&scratch, project(painter, part_point(head, part, u)));
    }
  }
  if (scratch.count < 3) {
    return empty;
  }
  return hull(painter->frame, &scratch);
}

/* Strokes the visible runs of the circle u · ring_axis = edge on a
   part. */
static void rim_line(Painter *painter, const Head *head, Part part,
                     TaiChiVec3 ring_axis, double edge, uint32_t color, double width) {
  TaiChiVec3 rim[2];
  perpendiculars(ring_axis, rim);
  Scratch run;
  run.count = 0;
  for (int index = 0; index <= OUTLINE_POINTS; index++) {
    TaiChiVec3 u = rim_direction(ring_axis, rim, edge, index);
    if (part_facing(painter, head, part, u) > 0.05) {
      push(&run, project(painter, part_point(head, part, u)));
    } else {
      if (run.count > 1) {
        line(painter, &run, color, width, 1.0);
      }
      run.count = 0;
    }
  }
  if (run.count > 1) {
    line(painter, &run, color, width, 1.0);
  }
}

static double part_depth(const Painter *painter, const Head *head, Part part) {
  return depth_of(painter,
                  taichi_add3(taichi_rotate(part.center, head->quat), head->pivot));
}

/* The trousers' seat: one ellipsoid on the pelvis under the top's hem. */
static void seat_ellipsoid(Painter *painter, const TaiChiSolved *solved,
                           uint32_t color) {
  double height = painter->height;
  const double *seat = painter->look.seat;
  Head pelvis;
  pelvis.quat = solved->pelvis_quat;
  pelvis.inverse = conjugate(solved->pelvis_quat);
  pelvis.pivot = solved->pelvis;
  Part part;
  part.center = taichi_v3(0.0, seat[3] * height, seat[4] * height);
  part.radii = taichi_v3(seat[0] * height, seat[1] * height, seat[2] * height);
  fill(painter, outline(painter, &pelvis, part), color, 1.0);
}

/* --- Limbs ------------------------------------------------------------------------ */

typedef struct {
  double depth;
  double far;
  Shape thigh;
  Shape shin;
  Shape band;
  Shape foot;
  Shape ankle;
} Leg;

static Leg leg_for(Painter *painter, const TaiChiSolved *solved, int side) {
  Leg leg;
  memset(&leg, 0, sizeof leg);
  double height = painter->height;
  const Look *look = &painter->look;
  double k = look->limbs * height;
  TaiChiVec3 hip = solved->hips[side];
  TaiChiVec3 knee = solved->knees[side];
  TaiChiVec3 ankle = solved->ankles[side];
  TaiChiVec3 up = taichi_normalize3(taichi_sub3(knee, ankle));
  Scratch scratch;
  scratch.count = 0;
  sphere(painter, &scratch, hip, look->leg_thigh[0] * k);
  sphere(painter, &scratch, taichi_lerp3(hip, knee, 0.45), look->leg_thigh[1] * k);
  sphere(painter, &scratch, knee, look->leg_thigh[2] * k);
  leg.thigh = hull(painter->frame, &scratch);
  TaiChiVec3 end = taichi_add_scaled3(ankle, up, look->leg_end[0] * height);
  scratch.count = 0;
  sphere(painter, &scratch, knee, look->leg_shin[0] * k);
  sphere(painter, &scratch, taichi_lerp3(knee, ankle, 0.35), look->leg_shin[1] * k);
  ring(painter, &scratch, end, up, look->leg_end[1] * k);
  leg.shin = hull(painter->frame, &scratch);
  scratch.count = 0;
  ring(painter, &scratch, taichi_add_scaled3(ankle, up, look->leg_band[0] * height), up,
       look->leg_band[1] * k);
  ring(painter, &scratch, end, up, look->leg_band[2] * k);
  leg.band = hull(painter->frame, &scratch);
  scratch.count = 0;
  sphere(painter, &scratch, ankle, 0.0185 * height);
  sphere(painter, &scratch, taichi_add_scaled3(ankle, up, 0.045 * height),
         0.0175 * height);
  leg.ankle = hull(painter->frame, &scratch);
  /* The bare foot: heel, ball and toes sit on the sole. A shorter foot
     shrinks toward the sole under the ankle, which stays where it
     stands. */
  TaiChiVec3 foot_up = taichi_axis(solved->foot_quats[side], 0.0, 1.0, 0.0);
  TaiChiVec3 toes_up = taichi_axis(solved->toes_quats[side], 0.0, 1.0, 0.0);
  TaiChiVec3 under = taichi_lerp3(solved->heels[side], solved->balls[side], 0.26);
  TaiChiVec3 heel = taichi_lerp3(under, solved->heels[side], look->foot_length);
  TaiChiVec3 ball = taichi_lerp3(under, solved->balls[side], look->foot_length);
  TaiChiVec3 toes = taichi_add_scaled3(
      ball, taichi_sub3(solved->toes[side], solved->balls[side]), look->foot_length);
  double depth = look->foot_depth * height;
  scratch.count = 0;
  sphere(painter, &scratch, ankle, 0.02 * depth);
  sphere(painter, &scratch, taichi_add_scaled3(heel, foot_up, 0.019 * depth),
         0.019 * depth);
  sphere(painter, &scratch, taichi_add_scaled3(ball, foot_up, 0.021 * depth),
         0.021 * depth);
  sphere(painter, &scratch, taichi_add_scaled3(toes, toes_up, 0.013 * depth),
         0.013 * depth);
  leg.foot = hull(painter->frame, &scratch);
  leg.depth =
      (depth_of(painter, hip) + depth_of(painter, knee) + depth_of(painter, ankle)) /
      3.0;
  return leg;
}

typedef struct {
  double depth;
  double shoulder_depth;
  double elbow_depth;
  double far;
  int bare;
  Shape upper;
  Shape forearm;
  Shape cuff;
  Shape opening;
  int has_opening;
  int hand_first;
  Shape hand;
  Shape thumb;
} Arm;

static double side_sign(int side) {
  return side == 0 ? 1.0 : -1.0;
}

static void hand(Painter *painter, const TaiChiSolved *solved, int side, Arm *arm) {
  double height = painter->height;
  TaiChiQuat quat = solved->hand_quats[side];
  TaiChiVec3 fingers = taichi_axis(quat, 0.0, -1.0, 0.0);
  TaiChiVec3 palm_normal = taichi_axis(quat, 0.0, 0.0, 1.0);
  TaiChiVec2 thumb = project_vector(
      &painter->view, taichi_scale3(taichi_axis(quat, 1.0, 0.0, 0.0), side_sign(side)));
  double fist = solved->hand_shapes[side][1];
  double hook = solved->hand_shapes[side][2];
  TaiChiVec3 wrist_point = solved->wrists[side];
  TaiChiVec2 wrist = project(painter, wrist_point);
  TaiChiVec2 tip = project(
      painter, taichi_add_scaled3(wrist_point, fingers,
                                  painter->hand_length * painter->look.hand_size));
  double reach = 1.0 - 0.42 * fist - 0.25 * hook;
  TaiChiVec2 along = taichi_v2((tip.x - wrist.x) * reach, (tip.y - wrist.y) * reach);
  double open = fabs(taichi_dot3(palm_normal, painter->view.toward));
  double half = (0.0125 + (0.023 - 0.0125) * open) * height * painter->look.limbs *
                painter->look.hand_size;
  Scratch scratch;
  scratch.count = 0;
  circle(&scratch, wrist, half * 0.8);
  circle(&scratch, taichi_v2(wrist.x + along.x * 0.38, wrist.y + along.y * 0.38), half);
  circle(&scratch, taichi_v2(wrist.x + along.x * 0.66, wrist.y + along.y * 0.66),
         half * 0.95);
  circle(&scratch, taichi_v2(wrist.x + along.x * 0.94, wrist.y + along.y * 0.94),
         half * (0.68 + 0.25 * fist));
  arm->hand = hull(painter->frame, &scratch);
  double thumb_size = taichi_hypot(thumb.x, thumb.y);
  if (thumb_size > 0.25 && fist < 0.6) {
    TaiChiVec2 out = taichi_v2(thumb.x / thumb_size, thumb.y / thumb_size);
    TaiChiVec2 base = taichi_v2(wrist.x + along.x * 0.32, wrist.y + along.y * 0.32);
    TaiChiVec2 thumb_tip = taichi_v2(base.x + out.x * half * 1.15 + along.x * 0.18,
                                     base.y + out.y * half * 1.15 + along.y * 0.18);
    scratch.count = 0;
    circle(&scratch, base, half * 0.5);
    circle(&scratch, thumb_tip, half * 0.38);
    arm->thumb = hull(painter->frame, &scratch);
  }
}

static Arm arm_for(Painter *painter, const TaiChiSolved *solved, int side) {
  Arm arm;
  memset(&arm, 0, sizeof arm);
  double height = painter->height;
  double k = painter->look.limbs * height;
  TaiChiVec3 shoulder = solved->shoulders[side];
  TaiChiVec3 elbow = solved->elbows[side];
  TaiChiVec3 wrist = solved->wrists[side];
  TaiChiVec3 toward = taichi_normalize3(taichi_sub3(wrist, elbow));
  /* The hand points at the viewer when the sleeve opening faces them. */
  double out = taichi_dot3(toward, painter->view.toward);
  hand(painter, solved, side, &arm);
  arm.depth = (depth_of(painter, shoulder) + depth_of(painter, elbow) +
               depth_of(painter, wrist)) /
              3.0;
  arm.shoulder_depth = depth_of(painter, shoulder);
  arm.elbow_depth = depth_of(painter, elbow);
  Scratch scratch;
  scratch.count = 0;
  if (painter->look.bare_sleeves) {
    arm.bare = 1;
    sphere(painter, &scratch, taichi_lerp3(shoulder, elbow, 0.12), 0.024 * k);
    sphere(painter, &scratch, taichi_lerp3(shoulder, elbow, 0.45), 0.022 * k);
    sphere(painter, &scratch, elbow, 0.019 * k);
    arm.upper = hull(painter->frame, &scratch);
    scratch.count = 0;
    sphere(painter, &scratch, elbow, 0.0185 * k);
    sphere(painter, &scratch, taichi_lerp3(elbow, wrist, 0.4), 0.019 * k);
    sphere(painter, &scratch, wrist, 0.0165 * k);
    arm.forearm = hull(painter->frame, &scratch);
    arm.hand_first = 0;
    return arm;
  }
  sphere(painter, &scratch, taichi_lerp3(shoulder, elbow, 0.12), 0.029 * k);
  sphere(painter, &scratch, taichi_lerp3(shoulder, elbow, 0.45), 0.029 * k);
  sphere(painter, &scratch, elbow, 0.027 * k);
  arm.upper = hull(painter->frame, &scratch);
  TaiChiVec3 end = taichi_add_scaled3(wrist, toward, -0.014 * height);
  Scratch opening;
  opening.count = 0;
  ring(painter, &opening, end, toward, 0.03 * k);
  scratch.count = 0;
  sphere(painter, &scratch, elbow, 0.0265 * k);
  for (int index = 0; index < opening.count; index++) {
    push(&scratch, opening.points[index]);
  }
  arm.forearm = hull(painter->frame, &scratch);
  scratch.count = 0;
  ring(painter, &scratch, taichi_add_scaled3(wrist, toward, -0.03 * height), toward,
       0.0295 * k);
  for (int index = 0; index < opening.count; index++) {
    push(&scratch, opening.points[index]);
  }
  arm.cuff = hull(painter->frame, &scratch);
  if (out > 0.3) {
    arm.opening = hull(painter->frame, &opening);
    arm.has_opening = 1;
  }
  arm.hand_first = out <= 0.0;
  return arm;
}

static void leg_paint(Painter *painter, const Leg *leg) {
  const Palette *palette = &painter->palette;
  fill(painter, leg->foot, mix(palette->feet, palette->feet_far, leg->far), 1.0);
  fill(painter, leg->ankle, mix(palette->skin, palette->skin_far, leg->far), 1.0);
  uint32_t pants = mix(palette->pants, palette->pants_far, leg->far);
  fill(painter, leg->thigh, pants, 1.0);
  fill(painter, leg->shin, pants, 1.0);
  fill(painter, leg->band, mix(palette->band, palette->pants_far, leg->far), 1.0);
}

static void arm_paint(Painter *painter, const Arm *arm, const Shape *clips,
                      int clip_count) {
  const Palette *palette = &painter->palette;
  uint32_t skin = mix(palette->skin, palette->skin_far, arm->far);
  if (arm->hand_first) {
    fill(painter, arm->hand, skin, 1.0);
    fill(painter, arm->thumb, skin, 1.0);
  }
  if (clip_count > 0) {
    /* The arm casts a crisp shade on the jacket where it crosses it. */
    Shape sleeves[2] = {arm->upper, arm->forearm};
    for (int which = 0; which < 2; which++) {
      Scratch moved;
      moved.count = 0;
      for (int index = 0; index < sleeves[which].count; index++) {
        TaiChiVec2 point = painter->frame->points[sleeves[which].first + index];
        push(&moved, taichi_v2(point.x - 0.0075 * painter->height,
                               point.y - 0.01 * painter->height));
      }
      for (int index = 0; index < clip_count; index++) {
        fill(painter, clip_shape(painter->frame, &moved, clips[index]),
             palette->top_shade, 1.0);
      }
    }
  }
  uint32_t sleeve =
      arm->bare ? skin : mix(palette->sleeve, palette->sleeve_far, arm->far);
  fill(painter, arm->upper, sleeve, 1.0);
  fill(painter, arm->forearm, sleeve, 1.0);
  if (!arm->bare) {
    fill(painter, arm->cuff, mix(palette->cuff, palette->cuff_far, arm->far), 1.0);
  }
  if (arm->has_opening) {
    fill(painter, arm->opening, palette->cuff_inside, 1.0);
  }
  if (!arm->hand_first) {
    fill(painter, arm->hand, skin, 1.0);
    fill(painter, arm->thumb, skin, 1.0);
  }
}

/* --- Face --------------------------------------------------------------------------
 */

typedef struct {
  TaiChiVec3 world;
  double facing;
} SurfacePoint;

/* A point on the front of a part at head-frame x, y (× height) and how
   much it faces the viewer. */
static SurfacePoint on_face(const Painter *painter, const Head *head, double x,
                            double y, Part part) {
  double k = painter->head_scale;
  double dx = (x * k - part.center.x) / part.radii.x;
  double dy = (y * k - part.center.y) / part.radii.y;
  double dz = sqrt(taichi_max(0.0, 1.0 - dx * dx - dy * dy));
  TaiChiVec3 u = taichi_v3(dx, dy, dz);
  SurfacePoint result;
  result.world = part_point(head, part, u);
  result.facing = part_facing(painter, head, part, u);
  return result;
}

/* An arc on the face, `width` across, bowing by `bow` (down for closed
   eyes and the mouth, up for brows). */
static void arc(const Painter *painter, const Head *head, SurfacePoint anchor,
                double width, double bow, Scratch *scratch) {
  double k = painter->head_scale;
  TaiChiVec3 x_axis = taichi_axis(head->quat, 1.0, 0.0, 0.0);
  TaiChiVec3 y_axis = taichi_axis(head->quat, 0.0, 1.0, 0.0);
  scratch->count = 0;
  for (int step = 0; step <= 10; step++) {
    double t = (double)step / 5.0 - 1.0;
    TaiChiVec3 point =
        taichi_add_scaled3(taichi_add_scaled3(anchor.world, x_axis, t * width * k),
                           y_axis, bow * k * (1.0 - t * t));
    push(scratch, project(painter, point));
  }
}

static void features(Painter *painter, const Head *head) {
  double k = painter->head_scale;
  const Look *look = &painter->look;
  const Palette *palette = &painter->palette;
  Part skull = skull_of(painter);
  Part jaw = part_of(painter, 0.0, 0.043, 0.022, 0.041, 0.034, 0.043);
  TaiChiVec3 x_axis = taichi_axis(head->quat, 1.0, 0.0, 0.0);
  TaiChiVec3 y_axis = taichi_axis(head->quat, 0.0, 1.0, 0.0);
  Scratch scratch;
  scratch.count = 0;
  static const double signs[2] = {1.0, -1.0};
  for (int which = 0; which < 2; which++) {
    double sign = signs[which];
    SurfacePoint eye = on_face(painter, head, sign * 0.021, 0.064, skull);
    double alpha = taichi_smooth_ramp(eye.facing, 0.12, 0.35);
    if (alpha <= 0.0) {
      continue;
    }
    if (look->blush_alpha > 0.0) {
      SurfacePoint cheek = on_face(painter, head, sign * 0.03, 0.049, skull);
      scratch.count = 0;
      for (int step = 0; step <= 19; step++) {
        double angle = (double)step / 20.0 * TAICHI_PI * 2.0;
        TaiChiVec3 point = taichi_add_scaled3(
            taichi_add_scaled3(cheek.world, x_axis, cos(angle) * 0.0095 * k), y_axis,
            sin(angle) * 0.0065 * k);
        push(&scratch, project(painter, point));
      }
      fill(painter, hull(painter->frame, &scratch), palette->blush,
           look->blush_alpha * taichi_smooth_ramp(cheek.facing, 0.15, 0.4));
    }
    arc(painter, head, eye, 0.0095, -0.0034, &scratch);
    line(painter, &scratch, palette->features, 0.0026 * k, alpha);
    if (look->lashes) {
      scratch.count = 0;
      push(&scratch,
           project(painter, taichi_add_scaled3(eye.world, x_axis, sign * 0.0098 * k)));
      push(&scratch,
           project(painter, taichi_add_scaled3(taichi_add_scaled3(eye.world, x_axis,
                                                                  sign * 0.0135 * k),
                                               y_axis, -0.0028 * k)));
      line(painter, &scratch, palette->features, 0.002 * k, alpha);
    }
    SurfacePoint brow = on_face(painter, head, sign * 0.022, 0.085, skull);
    arc(painter, head, brow, 0.0105, 0.0022, &scratch);
    line(painter, &scratch, palette->hair, look->brow * k, alpha);
  }
  SurfacePoint mouth = on_face(painter, head, 0.0, 0.0385, jaw);
  double mouth_alpha = taichi_smooth_ramp(mouth.facing, 0.2, 0.45);
  if (mouth_alpha > 0.0) {
    arc(painter, head, mouth, 0.0068, -0.0018, &scratch);
    line(painter, &scratch, palette->mouth, 0.0022 * k, mouth_alpha);
  }
  SurfacePoint nose = on_face(painter, head, 0.0, 0.0455, skull);
  double nose_alpha = taichi_smooth_ramp(nose.facing, 0.3, 0.6) * 0.7;
  if (nose_alpha > 0.0) {
    arc(painter, head, nose, 0.0042, -0.0012, &scratch);
    line(painter, &scratch, palette->mouth, 0.0019 * k, nose_alpha);
  }
}

static void bun_paint(Painter *painter, const Head *head, Part bun, Part skull) {
  fill(painter, outline(painter, head, bun), painter->palette.hair, 1.0);
  /* The tie round the bun where it meets the head. */
  TaiChiVec3 base = taichi_v3((skull.center.x - bun.center.x) / bun.radii.x,
                              (skull.center.y - bun.center.y) / bun.radii.y,
                              (skull.center.z - bun.center.z) / bun.radii.z);
  rim_line(painter, head, bun, taichi_normalize3(base), 0.58, painter->palette.accent,
           0.0095 * painter->head_scale);
}

/* One visible run of the braids: the braid, then the yarn along it. */
static void braid(Painter *painter, const Scratch *run) {
  if (run->count < 2) {
    return;
  }
  double width = painter->look.crown_width * painter->head_scale;
  line(painter, run, painter->palette.hair, width, 1.0);
  line(painter, run, painter->look.crown_yarn, width * 0.3, 1.0);
}

/* Braids wound round the head, red yarn through them, and beads. */
static void crown(Painter *painter, const Head *head, Part shell) {
  const Look *look = &painter->look;
  double k = painter->head_scale;
  TaiChiVec3 rim[2];
  perpendiculars(look->crown_axis, rim);
  Scratch run;
  run.count = 0;
  for (int index = 0; index <= OUTLINE_POINTS; index++) {
    TaiChiVec3 u = rim_direction(look->crown_axis, rim, look->crown_edge, index);
    if (part_facing(painter, head, shell, u) > 0.05) {
      push(&run, project(painter, part_point(head, shell, u)));
    } else {
      braid(painter, &run);
      run.count = 0;
    }
  }
  braid(painter, &run);
  double across = sqrt(taichi_max(0.0, 1.0 - look->crown_edge * look->crown_edge));
  for (int index = 0; index <= 9; index++) {
    double angle = (double)index / 10.0 * TAICHI_PI * 2.0;
    TaiChiVec3 u =
        taichi_add3(taichi_add3(taichi_scale3(look->crown_axis, look->crown_edge),
                                taichi_scale3(rim[0], cos(angle) * across)),
                    taichi_scale3(rim[1], sin(angle) * across));
    if (part_facing(painter, head, shell, u) > 0.2) {
      TaiChiVec2 center = project(painter, part_point(head, shell, u));
      Scratch bead;
      bead.count = 0;
      for (int step = 0; step <= 11; step++) {
        double turn = (double)step / 12.0 * TAICHI_PI * 2.0;
        push(&bead, taichi_v2(center.x + cos(turn) * 0.0042 * k,
                              center.y + sin(turn) * 0.0042 * k));
      }
      fill(painter, hull(painter->frame, &bead), look->crown_beads[index % 2], 1.0);
    }
  }
}

static void head_paint(Painter *painter, const TaiChiSolved *solved) {
  Head head = head_for(painter, solved);
  const Look *look = &painter->look;
  const Palette *palette = &painter->palette;
  Part skull = skull_of(painter);
  Part shell = part_of(painter, 0.0, 0.068, 0.012, 0.0625, 0.0765, 0.0675);
  Part bun = part_of(painter, 0.0, 0.135, -0.044, 0.031, 0.028, 0.03);
  Part parts[4];
  int part_count = 2;
  parts[0] = part_of(painter, 0.0, 0.043, 0.022, 0.041, 0.034, 0.043);
  parts[1] = part_of(painter, 0.0, 0.051, 0.0715, 0.0068, 0.009, 0.0068);
  if (look->ears) {
    parts[2] = part_of(painter, 0.056, 0.06, 0.0, 0.0085, 0.014, 0.01);
    parts[3] = part_of(painter, -0.056, 0.06, 0.0, 0.0085, 0.014, 0.01);
    part_count = 4;
  }
  double skull_depth = part_depth(painter, &head, skull);
  int in_front[4];
  for (int index = 0; index < part_count; index++) {
    in_front[index] = part_depth(painter, &head, parts[index]) - skull_depth >
                      0.004 * painter->head_scale;
  }
  int has_bun = look->hair_style == HAIR_BUN;
  int bun_behind = has_bun && part_depth(painter, &head, bun) - skull_depth <=
                                  0.004 * painter->head_scale;
  if (bun_behind) {
    bun_paint(painter, &head, bun, skull);
  }
  for (int index = 0; index < part_count; index++) {
    if (!in_front[index]) {
      fill(painter, outline(painter, &head, parts[index]), palette->skin, 1.0);
    }
  }
  if (look->hair_style == HAIR_SHAVED) {
    /* The bare head, its shaved crown a shade darker. */
    fill(painter, outline(painter, &head, skull), palette->skin, 1.0);
    fill(painter, cap(painter, &head, skull, look->hair_axis, look->hair_edge),
         palette->scalp, 1.0);
  } else {
    fill(painter, outline(painter, &head, shell), palette->hair, 1.0);
    fill(painter,
         cap(painter, &head, shell, taichi_scale3(look->hair_axis, -1.0),
             -look->hair_edge),
         palette->skin, 1.0);
  }
  for (int index = 0; index < part_count; index++) {
    if (in_front[index]) {
      fill(painter, outline(painter, &head, parts[index]), palette->skin, 1.0);
    }
  }
  if (look->fringe) {
    fill(painter, cap(painter, &head, shell, look->fringe_axis, look->fringe_edge),
         palette->hair, 1.0);
  }
  if (look->hair_style == HAIR_CROP) {
    Part crop[4];
    crop[0] = part_of(painter, 0.004, 0.123, 0.012, 0.054, 0.026, 0.06);
    crop[1] = part_of(painter, 0.012, 0.121, 0.054, 0.034, 0.014, 0.022);
    crop[2] = part_of(painter, 0.056, 0.074, 0.012, 0.006, 0.016, 0.012);
    crop[3] = part_of(painter, -0.056, 0.074, 0.012, 0.006, 0.016, 0.012);
    for (int index = 0; index < 4; index++) {
      fill(painter, outline(painter, &head, crop[index]), palette->hair, 1.0);
    }
  }
  if (look->hair_style == HAIR_CROWN) {
    crown(painter, &head, shell);
  }
  if (has_bun && !bun_behind) {
    bun_paint(painter, &head, bun, skull);
  }
  features(painter, &head);
}

/* --- Frame ---------------------------------------------------------------------------
 */

static Shape shadow(Painter *painter, const TaiChiSolved *solved) {
  double min_x = taichi_min(taichi_min(solved->ankles[0].x, solved->ankles[1].x),
                            solved->pelvis.x);
  double max_x = taichi_max(taichi_max(solved->ankles[0].x, solved->ankles[1].x),
                            solved->pelvis.x);
  double min_z = taichi_min(taichi_min(solved->ankles[0].z, solved->ankles[1].z),
                            solved->pelvis.z);
  double max_z = taichi_max(taichi_max(solved->ankles[0].z, solved->ankles[1].z),
                            solved->pelvis.z);
  /* Hands and head near the floor, as in a plank, stretch the shadow
     under them too, more the lower they come. */
  TaiChiVec3 low[3] = {solved->wrists[0], solved->wrists[1], solved->head_center};
  for (int index = 0; index < 3; index++) {
    TaiChiVec3 point = low[index];
    double near = 1.0 - taichi_smooth_ramp(point.y, 0.3, 0.6);
    min_x = taichi_min(min_x, min_x + (point.x - min_x) * near);
    max_x = taichi_max(max_x, max_x + (point.x - max_x) * near);
    min_z = taichi_min(min_z, min_z + (point.z - min_z) * near);
    max_z = taichi_max(max_z, max_z + (point.z - max_z) * near);
  }
  double rx = (max_x - min_x) / 2.0 + 0.24;
  double rz = (max_z - min_z) / 2.0 + 0.2;
  Scratch scratch;
  scratch.count = 0;
  for (int step = 0; step < OUTLINE_POINTS; step++) {
    double angle = (double)step / (double)OUTLINE_POINTS * TAICHI_PI * 2.0;
    TaiChiVec3 point = taichi_v3((min_x + max_x) / 2.0 + cos(angle) * rx, 0.0,
                                 (min_z + max_z) / 2.0 + sin(angle) * rz);
    push(&scratch, project(painter, point));
  }
  return hull(painter->frame, &scratch);
}

/* The farther of two parts takes the darker tone, blended as they pass. */
static double far_share(double depth, double other) {
  return taichi_smooth_ramp(other - depth, 0.0, 0.07);
}

void taichi_flat_append(TaiChiFlatFrame *frame, const TaiChiSolved *solved,
                        const TaiChiRig *rig, const char *id, int id_length,
                        TaiChiCamera camera) {
  static Painter painter;
  taichi_flat_view_set(&painter.view, camera);
  painter.look = look_named(id, id_length);
  painter.palette = palette_for(&painter.look);
  painter.height = rig->height;
  painter.hip_drop = rig->hip_drop;
  painter.hand_length = rig->hand_length;
  painter.head_scale = rig->height * painter.look.head_scale;
  painter.frame = frame;
  const Palette *palette = &painter.palette;
  double height = rig->height;
  double chest_depth = depth_of(&painter, solved->shoulder_center);

  Shape shadow_shape = shadow(&painter, solved);
  Arm arms[2];
  Leg legs_of[2];
  for (int side = 0; side < 2; side++) {
    arms[side] = arm_for(&painter, solved, side);
  }
  for (int side = 0; side < 2; side++) {
    legs_of[side] = leg_for(&painter, solved, side);
  }
  arms[0].far = far_share(arms[0].shoulder_depth, arms[1].shoulder_depth);
  arms[1].far = far_share(arms[1].shoulder_depth, arms[0].shoulder_depth);
  legs_of[0].far = far_share(legs_of[0].depth, legs_of[1].depth);
  legs_of[1].far = far_share(legs_of[1].depth, legs_of[0].depth);
  Spine spine = spine_for(solved, rig);
  double bottom = painter.look.jacket_from;
  double top = painter.look.jacket[JACKET_ROWS - 1][0];
  Shape clips[CLIP_STATIONS];
  loft(&painter, &spine, bottom, top, CLIP_STATIONS, 0, clips);
  Scratch scratch;
  scratch.count = 0;
  TaiChiVec3 pelvis_up = taichi_axis(solved->pelvis_quat, 0.0, 1.0, 0.0);
  sphere(&painter, &scratch, solved->hips[0], 0.05 * height * painter.look.limbs);
  sphere(&painter, &scratch, solved->hips[1], 0.05 * height * painter.look.limbs);
  sphere(&painter, &scratch,
         taichi_add_scaled3(spine.hip_center, pelvis_up, -0.03 * height),
         0.04 * height * painter.look.limbs);
  Shape seat = hull(frame, &scratch);
  Head head = head_for(&painter, solved);
  scratch.count = 0;
  sphere(&painter, &scratch, solved->neck_base, painter.look.neck * height);
  sphere(&painter, &scratch,
         taichi_add_scaled3(head.pivot, taichi_axis(head.quat, 0.0, 1.0, 0.0),
                            0.02 * height),
         painter.look.neck * height * 0.96);
  Shape neck = hull(frame, &scratch);

  fill(&painter, shadow_shape, palette->shadow, 0.13);
  for (int side = 0; side < 2; side++) {
    if (arms[side].depth <= chest_depth - 0.05) {
      arm_paint(&painter, &arms[side], NULL, 0);
    }
  }
  /* The farther leg first. An ellipsoid seat lies over the farther leg, so
     its darker tone never shows across it. */
  int far_first = legs_of[0].depth <= legs_of[1].depth ? 0 : 1;
  if (painter.look.seat[0] > 0.0) {
    leg_paint(&painter, &legs_of[far_first]);
    seat_ellipsoid(&painter, solved, palette->pants);
  } else {
    fill(&painter, seat, palette->pants, 1.0);
    leg_paint(&painter, &legs_of[far_first]);
  }
  leg_paint(&painter, &legs_of[1 - far_first]);
  fill(&painter, neck, palette->skin, 1.0);
  if (painter.look.plain_top) {
    plain_top(&painter, &spine, bottom, top, palette->top);
  } else {
    loft(&painter, &spine, bottom, top, TORSO_STATIONS, palette->top, NULL);
  }
  loft(&painter, &spine, bottom, bottom + 0.022, 2, palette->top_shade, NULL);
  for (int band = 0; band < painter.look.sash_count; band++) {
    loft(&painter, &spine, painter.look.sash_from[band], painter.look.sash_to[band], 2,
         painter.look.sash_color[band], NULL);
  }
  torso_lines(&painter, &spine);
  head_paint(&painter, solved);
  int front[2];
  int front_count = 0;
  for (int side = 0; side < 2; side++) {
    if (arms[side].depth > chest_depth - 0.05) {
      front[front_count++] = side;
    }
  }
  if (front_count == 2 && arms[front[1]].elbow_depth < arms[front[0]].elbow_depth) {
    int swap = front[0];
    front[0] = front[1];
    front[1] = swap;
  }
  /* A plain top is drawn clean, without the arms' crisp shade on it. */
  for (int index = 0; index < front_count; index++) {
    if (painter.look.plain_top) {
      arm_paint(&painter, &arms[front[index]], NULL, 0);
    } else {
      arm_paint(&painter, &arms[front[index]], clips, CLIP_STATIONS);
    }
  }
}

void taichi_flat_paint(TaiChiFlatFrame *frame, const TaiChiSolved *solved,
                       const TaiChiRig *rig, const char *id, int id_length,
                       TaiChiCamera camera) {
  frame->op_count = 0;
  frame->point_count = 0;
  taichi_flat_append(frame, solved, rig, id, id_length, camera);
}
