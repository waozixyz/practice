#ifndef PRACTICE_WORKOUT_H
#define PRACTICE_WORKOUT_H

#include "taichi.h"
#include "movement.h"
#include <stdbool.h>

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
  WORKOUT_PHASE_REST,
  WORKOUT_PHASE_FINISH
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


/* World-space strand positions live with their player, including in PiP. */
typedef struct {
  TaiChiVec3 anchor, drift;
  TaiChiVec3 direction[4], velocity[4];
  double clock_ms;
  bool initialized;
} WorkoutHair;

/* Per playback, allocated once by the host. Rendering never allocates. */
typedef struct {
  WorkoutPose pose;
  TaiChiFraming framing;
  int prop;
  double prop_opacity;
} WorkoutPicture;

/* Active repetition keys are immutable for a block. Keep their bounded
   storage with the playback rather than rebuilding them every frame. */
#define WORKOUT_ACTIVE_KEY_CAPACITY 8
typedef struct {
  WorkoutPose pose;
  int hold_ms;
  int move_ms;
} WorkoutCachedKey;

typedef struct {
  WorkoutCachedKey keys[WORKOUT_ACTIVE_KEY_CAPACITY];
  WorkoutBlock block;
  int count, period_ms;
  bool initialized;
} WorkoutActiveCache;

/* The two authored access keys bracketing the current route parameter. */
typedef struct {
  WorkoutPose from, to;
  WorkoutBlock block;
  int index;
  bool initialized;
} WorkoutAccessCache;

/* Parameter of the support trajectory that produced the last picture. */
typedef struct {
  WorkoutBlock block;
  int kind;
  double time_ms;
} WorkoutCursor;

typedef struct {
  WorkoutHair hair;
  WorkoutPicture shown, origin;
  WorkoutActiveCache active;
  WorkoutAccessCache access;
  WorkoutCursor cursor;
  TaiChiFraming finish_framing, exchange_framing;
  WorkoutBlock block, goal;
  WorkoutBlock motion_block;
  int total_ms;
  int stage, exchange_prop;
  double clock_ms, seek_ms, goal_time_ms;
  double motion_ms, motion_end_ms;
  bool initialized, seeking, finishing, finishing_seek;
} WorkoutPlayback;

int workout_finish_ms(int exercise);
bool workout_playback_finished(const WorkoutPlayback *playback);

void workout_playback_scene(WorkoutPlayback *playback, WorkoutScene *scene,
                            WorkoutBlock next, WorkoutBlock prior, WorkoutPhase phase,
                            int elapsed_ms, int length_ms, int total_ms, int custom,
                            int dark, double aspect, double clock_ms, bool paused);

/* Bounds and exercise IDs are checked at the Practice native entry point. */
void workout_scene(WorkoutScene *scene, WorkoutBlock next, WorkoutBlock prior,
                   WorkoutPhase phase, int elapsed_ms, int length_ms, int total_ms,
                   int custom, int dark, double aspect);

#endif
