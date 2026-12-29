#ifndef PRACTICE_TAICHI_VRM_H
#define PRACTICE_TAICHI_VRM_H

#include "workout.h"

#define TAI_CHI_VRM_BONES 26

typedef struct {
  TaiChiQuat rotation[TAI_CHI_VRM_BONES];
  TaiChiVec3 position;
  double scale;
} TaiChiVrmPose;

extern const char *const taichi_vrm_bone_names[TAI_CHI_VRM_BONES];
TaiChiQuat banner_abdomen(int card, double time);
TaiChiVrmPose banner_vrm_pose(int card, double time);
TaiChiVrmPose taichi_vrm_pose(const TaiChiSolved *, const TaiChiRig *, int male);

TaiChiVrmPose workout_vrm_pose(WorkoutPlayback *, const WorkoutScene *, int male, bool paused);

#endif
