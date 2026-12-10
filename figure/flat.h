/* The flat Tai Chi figures, as the course studio draws them: the solved
   skeleton seen flat along a view becomes paint operations, back to
   front, filled convex polygons and stroked lines in metres with screen y
   up. */

#ifndef PRACTICE_TAICHI_FLAT_H
#define PRACTICE_TAICHI_FLAT_H

#include "taichi.h"

#define TAICHI_FLAT_OP_CAPACITY 512
#define TAICHI_FLAT_POINT_CAPACITY 16384
#define TAICHI_FLAT_FILL 0
#define TAICHI_FLAT_LINE 1

typedef struct {
  int kind;
  /* 0xRRGGBB. */
  uint32_t color;
  double alpha;
  double width;
  int first;
  int count;
} TaiChiFlatOp;

typedef struct {
  TaiChiFlatOp ops[TAICHI_FLAT_OP_CAPACITY];
  int op_count;
  TaiChiVec2 points[TAICHI_FLAT_POINT_CAPACITY];
  int point_count;
} TaiChiFlatFrame;

/* A camera looking along a view yaw with a slight downward tilt. */
typedef struct {
  double yaw;
  double tilt;
  TaiChiVec3 center;
} TaiChiCamera;

/* The picture plane: joints project onto the camera's plane. Units are
   metres; screen y points up. */
typedef struct {
  double yaw;
  double tilt;
  TaiChiVec3 center;
  TaiChiVec3 toward;
  TaiChiVec3 flat_toward;
  TaiChiVec3 right;
  TaiChiVec3 up;
} TaiChiFlatView;

void taichi_flat_view_set(TaiChiFlatView *view, TaiChiCamera camera);

/* Whether the character with this course id is drawn as a man. */
int taichi_flat_male(const char *id, int length);

/* The frame's paint operations, back to front, for the character with
   this course id (any other id draws the Jade woman). */
void taichi_flat_paint(TaiChiFlatFrame *frame, const TaiChiSolved *solved,
                       const TaiChiRig *rig, const char *id, int id_length,
                       TaiChiCamera camera);

/* Append the figure to a frame that already contains its equipment. */
void taichi_flat_append(TaiChiFlatFrame *frame, const TaiChiSolved *solved,
                        const TaiChiRig *rig, const char *id, int id_length,
                        TaiChiCamera camera);

#endif
