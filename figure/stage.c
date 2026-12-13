/* Frames the Tai Chi figure for one item and view, as the course studio's
   camera views do. */

#include "stage.h"

#include <string.h>

TaiChiAxes taichi_camera_axes(TaiChiCamera camera) {
  TaiChiAxes axes;
  axes.toward = taichi_v3(sin(camera.yaw) * cos(camera.tilt), sin(camera.tilt),
                          cos(camera.yaw) * cos(camera.tilt));
  axes.right = taichi_v3(cos(camera.yaw), 0.0, -sin(camera.yaw));
  axes.up = taichi_cross3(axes.toward, axes.right);
  return axes;
}

static int id_is(const char *id, int length, const char *name) {
  return (size_t)length == strlen(name) && memcmp(id, name, (size_t)length) == 0;
}

int taichi_character_male(const char *id, int length) {
  return id_is(id, length, "indigoMan") || id_is(id, length, "monk");
}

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
   figure is seen in parallel projection along the camera's direction,
   framed a little closer than the camera would show it. */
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
  TaiChiAxes axes = taichi_camera_axes(framing.camera);
  double width = 1.66 + (high.x - low.x) * fabs(axes.right.x) +
                 (high.z - low.z) * fabs(axes.right.z);
  double pitch_span =
      (high.x - low.x) * fabs(axes.up.x) + (high.z - low.z) * fabs(axes.up.z);
  framing.view_height = taichi_max(framing.view_height + pitch_span, width / aspect);
  return framing;
}

/* Seen from the front the figure is mirrored, so her left is on your
   left, as in a mirror. */
int taichi_view_mirrored(int view) {
  return view == TAICHI_VIEW_FRONT;
}
