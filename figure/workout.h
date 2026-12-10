#ifndef PRACTICE_WORKOUT_H
#define PRACTICE_WORKOUT_H

#include "stage.h"

#define WORKOUT_MOVE_COUNT 18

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

/* Uses the same group and flat mesh data as the Tai Chi course. Bounds and
   exercise IDs are checked at the Practice native entry point. */
void workout_meshes(TaiChiFlatFrame *frame, TaiChiMeshes *meshes, WorkoutBlock next,
                    WorkoutBlock prior, WorkoutPhase phase, int elapsed_ms,
                    int length_ms, int total_ms, int custom, int man, int dark,
                    double width, double height);

#endif
