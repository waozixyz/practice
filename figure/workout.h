#ifndef PRACTICE_WORKOUT_H
#define PRACTICE_WORKOUT_H

#include "taichi.h"

#define WORKOUT_MOVE_COUNT 18
#define WORKOUT_BOX_CAPACITY 5

typedef struct {
  int exercise;
  int variant;
  int seconds;
} WorkoutBlock;

typedef enum {
  WORKOUT_PHASE_PREPARE,
  WORKOUT_PHASE_WORK,
  WORKOUT_PHASE_REST
} WorkoutPhase;

/* A box of the wall or bench in world metres, coloured 0xRRGGBB. */
typedef struct {
  TaiChiVec3 low;
  TaiChiVec3 high;
  uint32_t color;
} WorkoutBox;

/* The moment of a Workout: the solved figure on its rig, the camera that
   frames the exercise and the equipment it uses. */
typedef struct {
  TaiChiSolved solved;
  TaiChiRig rig;
  TaiChiFraming framing;
  WorkoutBox boxes[WORKOUT_BOX_CAPACITY];
  int box_count;
  double box_opacity;
} WorkoutScene;

/* Bounds and exercise IDs are checked at the Practice native entry point. */
void workout_scene(WorkoutScene *scene, WorkoutBlock next, WorkoutBlock prior,
                   WorkoutPhase phase, int elapsed_ms, int length_ms, int total_ms,
                   int custom, int dark, double aspect);

#endif
