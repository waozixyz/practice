/* Frames the Tai Chi figure for one item and view, as the course studio's
   camera views do, and turns the painter's operations into the picture's
   meshes: each filled shape a fan from its middle out past its edge, each
   line a strip across it, both sampling the soft-edge texture so every
   edge gets an even, smooth border. */

#include "stage.h"

/* Half the soft border of a filled shape, in pixels. */
#define FEATHER 0.75
/* The thinnest line drawn, in pixels. */
#define THINNEST 1.2

typedef struct {
  double yaw;
  int fixed;
  double distance;
  double height;
  double target;
} ViewSpec;

/* The studio's camera views. The front stays with the audience; the
   others travel with the figure's facing. */
static ViewSpec view_spec(int view) {
  ViewSpec spec;
  if (view == TAICHI_VIEW_FRONT) {
    spec.yaw = 0.0;
    spec.fixed = 1;
    spec.distance = 5.2;
    spec.height = 1.35;
    spec.target = 0.88;
    return spec;
  }
  if (view == TAICHI_VIEW_SIDE) {
    spec.yaw = -TAICHI_PI / 2.0;
    spec.fixed = 0;
    spec.distance = 4.6;
    spec.height = 1.2;
    spec.target = 0.85;
    return spec;
  }
  if (view == TAICHI_VIEW_THREE_QUARTER) {
    spec.yaw = TAICHI_PI / 4.0;
    spec.fixed = 0;
    spec.distance = 4.8;
    spec.height = 1.6;
    spec.target = 0.85;
    return spec;
  }
  spec.yaw = TAICHI_PI;
  spec.fixed = 0;
  spec.distance = 4.4;
  spec.height = 1.75;
  spec.target = 0.95;
  return spec;
}

/* The frame is fixed for the piece. Foot keys are world-space positions,
   so the original steps determine the room needed on either side. The
   painted figure is seen flat along the camera's direction, framed a
   little closer than the camera would show it. */
TaiChiFraming taichi_stage_framing(const TaiChiTimeline *timeline, const TaiChiRig *rig,
                                   int view, double aspect) {
  ViewSpec spec = view_spec(view);
  TaiChiFraming framing;
  framing.camera.yaw = spec.yaw;
  if (!spec.fixed) {
    framing.camera.yaw += timeline->keys[0].channels[TAICHI_FACING];
  }
  TaiChiVec3 low = taichi_v3(1000.0, 0.0, 1000.0);
  TaiChiVec3 high = taichi_v3(-1000.0, 0.0, -1000.0);
  for (int index = 0; index < timeline->count; index++) {
    for (int side = 0; side < 2; side++) {
      int base = side == 0 ? TAICHI_FOOT_LEFT : TAICHI_FOOT_RIGHT;
      double x = timeline->keys[index].channels[base + TAICHI_FOOT_X] * rig->scale;
      double z = timeline->keys[index].channels[base + TAICHI_FOOT_Z] * rig->scale;
      low.x = taichi_min(low.x, x);
      high.x = taichi_max(high.x, x);
      low.z = taichi_min(low.z, z);
      high.z = taichi_max(high.z, z);
    }
  }
  framing.camera.center = taichi_lerp3(low, high, 0.5);
  framing.camera.tilt =
      taichi_min(14.0 * TAICHI_DEGREE,
                 taichi_max(0.0, atan2(spec.height - spec.target, spec.distance)));
  double distance =
      taichi_max(2.5, taichi_hypot(spec.distance, spec.height - spec.target));
  /* tan(17°), half of the camera's 34° field of view. */
  framing.view_height = 2.0 * distance * 0.30573068145866034 * 0.8;
  framing.view_center = taichi_max(0.85, spec.target);
  TaiChiFlatView flat;
  taichi_flat_view_set(&flat, framing.camera);
  double width = 1.66 + (high.x - low.x) * fabs(flat.right.x) +
                 (high.z - low.z) * fabs(flat.right.z);
  double pitch_span =
      (high.x - low.x) * fabs(flat.up.x) + (high.z - low.z) * fabs(flat.up.z);
  framing.view_height = taichi_max(framing.view_height + pitch_span, width / aspect);
  return framing;
}

/* Seen from the front the figure is mirrored, so her left is on your
   left, as in a mirror. */
int taichi_view_mirrored(int view) {
  return view == TAICHI_VIEW_FRONT;
}

static TaiChiVec2 unit2(TaiChiVec2 a, TaiChiVec2 fallback) {
  double size = sqrt(a.x * a.x + a.y * a.y);
  if (size > 0.000001) {
    return taichi_v2(a.x / size, a.y / size);
  }
  return fallback;
}

static void put(TaiChiMeshes *meshes, double x, double y, double u) {
  int index = meshes->vertex_count++;
  meshes->positions[index * 3] = (float)x;
  meshes->positions[index * 3 + 1] = (float)y;
  meshes->positions[index * 3 + 2] = 0.0f;
  meshes->uvs[index * 2] = (float)u;
  meshes->uvs[index * 2 + 1] = 0.5f;
}

static void colour(TaiChiMeshes *meshes, int first, int count, uint32_t color) {
  for (int index = first; index < first + count; index++) {
    meshes->colors[index * 3] = (float)((color >> 16) & 255u) / 255.0f;
    meshes->colors[index * 3 + 1] = (float)((color >> 8) & 255u) / 255.0f;
    meshes->colors[index * 3 + 2] = (float)(color & 255u) / 255.0f;
  }
}

/* Two triangles between neighbouring columns of neighbouring rows of a
   grid with `columns` vertices per row, numbered within the current
   run. */
static void grid(TaiChiMeshes *meshes, int first, int rows, int columns) {
  int base = first - meshes->runs[meshes->run_count - 1].vertex_first;
  for (int row = 0; row < rows - 1; row++) {
    for (int column = 0; column < columns - 1; column++) {
      uint32_t a = (uint32_t)(base + row * columns + column);
      uint32_t b = a + 1;
      uint32_t c = a + (uint32_t)columns;
      uint32_t d = c + 1;
      uint32_t *out = &meshes->indices[meshes->index_count];
      out[0] = a;
      out[1] = c;
      out[2] = b;
      out[3] = b;
      out[4] = c;
      out[5] = d;
      meshes->index_count += 6;
    }
  }
}

static int room(const TaiChiMeshes *meshes, int vertices, int rows, int columns) {
  return meshes->vertex_count + vertices <= TAICHI_MESH_VERTEX_CAPACITY &&
         meshes->index_count + (rows - 1) * (columns - 1) * 6 <=
             TAICHI_MESH_INDEX_CAPACITY;
}

/* A filled convex shape as a fan of 4 columns (its middle twice, just
   inside the edge, just outside it) by one row per point and the first
   again; `feather` is half the soft border. Texture columns run 0, 1/3,
   2/3, 1 across the edge texture. */
static int fan(TaiChiMeshes *meshes, const TaiChiVec2 *points, int count,
               double feather) {
  if (count < 3 || !room(meshes, (count + 1) * 4, count + 1, 4)) {
    return -1;
  }
  TaiChiVec2 middle = taichi_v2(0.0, 0.0);
  for (int index = 0; index < count; index++) {
    middle.x += points[index].x;
    middle.y += points[index].y;
  }
  middle.x /= (double)count;
  middle.y /= (double)count;
  int first = meshes->vertex_count;
  for (int row = 0; row <= count; row++) {
    TaiChiVec2 point = points[row % count];
    TaiChiVec2 out =
        unit2(taichi_v2(point.x - middle.x, point.y - middle.y), taichi_v2(0.0, 1.0));
    put(meshes, middle.x, middle.y, 0.0);
    put(meshes, middle.x, middle.y, 1.0 / 3.0);
    put(meshes, point.x - out.x * feather, point.y - out.y * feather, 2.0 / 3.0);
    put(meshes, point.x + out.x * feather, point.y + out.y * feather, 1.0);
  }
  grid(meshes, first, count + 1, 4);
  return first;
}

/* A line as a strip two points wide along it, `half` to each side. */
static int strip(TaiChiMeshes *meshes, const TaiChiVec2 *points, int count,
                 double half) {
  if (count < 2 || !room(meshes, count * 2, count, 2)) {
    return -1;
  }
  int first = meshes->vertex_count;
  for (int row = 0; row < count; row++) {
    TaiChiVec2 previous = points[row > 0 ? row - 1 : row];
    TaiChiVec2 next = points[row < count - 1 ? row + 1 : row];
    TaiChiVec2 along =
        unit2(taichi_v2(next.x - previous.x, next.y - previous.y), taichi_v2(1.0, 0.0));
    TaiChiVec2 side = taichi_v2(-along.y, along.x);
    put(meshes, points[row].x + side.x * half, points[row].y + side.y * half, 0.0);
    put(meshes, points[row].x - side.x * half, points[row].y - side.y * half, 1.0);
  }
  grid(meshes, first, count, 2);
  return first;
}

/* The frame's operations as meshes in picture coordinates (pixels from
   the picture's middle, y up), in painting order. Neighbouring operations
   of the same opacity share one run. */
void taichi_stage_meshes(const TaiChiFlatFrame *frame, TaiChiFraming framing,
                         int mirrored, double height, TaiChiMeshes *meshes) {
  double pixels = height / framing.view_height;
  double mirror = mirrored ? -1.0 : 1.0;
  static TaiChiVec2 screen[TAICHI_FLAT_POINT_CAPACITY];
  meshes->run_count = 0;
  meshes->vertex_count = 0;
  meshes->index_count = 0;
  for (int index = 0; index < frame->op_count; index++) {
    const TaiChiFlatOp *op = &frame->ops[index];
    int level = (int)(taichi_clamp(op->alpha, 0.0, 1.0) * 255.0 + 0.5);
    if (level == 0) {
      continue;
    }
    if (meshes->run_count == 0 ||
        meshes->runs[meshes->run_count - 1].alpha_level != level) {
      if (meshes->run_count == TAICHI_MESH_RUN_CAPACITY) {
        break;
      }
      TaiChiMeshRun *run = &meshes->runs[meshes->run_count++];
      run->alpha_level = level;
      run->vertex_first = meshes->vertex_count;
      run->index_first = meshes->index_count;
    }
    for (int point = 0; point < op->count; point++) {
      TaiChiVec2 source = frame->points[op->first + point];
      screen[point] = taichi_v2(source.x * pixels * mirror,
                                (source.y - framing.view_center) * pixels);
    }
    int first;
    int vertices;
    if (op->kind == TAICHI_FLAT_FILL) {
      first = fan(meshes, screen, op->count, FEATHER);
      vertices = (op->count + 1) * 4;
    } else {
      double line_width = taichi_max(op->width * pixels, THINNEST);
      first = strip(meshes, screen, op->count, line_width * 0.75);
      vertices = op->count * 2;
    }
    if (first >= 0) {
      colour(meshes, first, vertices, op->color);
    }
  }
  for (int index = 0; index < meshes->run_count; index++) {
    TaiChiMeshRun *run = &meshes->runs[index];
    int vertex_end = index + 1 < meshes->run_count
                         ? meshes->runs[index + 1].vertex_first
                         : meshes->vertex_count;
    int index_end = index + 1 < meshes->run_count ? meshes->runs[index + 1].index_first
                                                  : meshes->index_count;
    run->vertex_count = vertex_end - run->vertex_first;
    run->index_count = index_end - run->index_first;
  }
}
