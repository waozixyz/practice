/* The figure's stage: the camera that frames an item from one of the four
   views, and the axes it looks along. */

#ifndef PRACTICE_TAICHI_STAGE_H
#define PRACTICE_TAICHI_STAGE_H

#include "taichi.h"

/* A camera looking along a view yaw with a slight downward tilt. */
typedef struct {
  double yaw;
  double tilt;
  TaiChiVec3 center;
} TaiChiCamera;

/* The camera's axes: toward the viewer, right and up on the picture. */
typedef struct {
  TaiChiVec3 toward;
  TaiChiVec3 right;
  TaiChiVec3 up;
} TaiChiAxes;

typedef struct {
  TaiChiCamera camera;
  /* Metres of the picture's height, and the height its middle shows. */
  double view_height;
  double view_center;
} TaiChiFraming;

TaiChiAxes taichi_camera_axes(TaiChiCamera camera);
TaiChiFraming taichi_stage_framing(const TaiChiTimeline *timeline, const TaiChiRig *rig,
                                   int view, double aspect);
int taichi_view_mirrored(int view);

/* Whether the course character with this id is a man. */
int taichi_character_male(const char *id, int length);

#endif
