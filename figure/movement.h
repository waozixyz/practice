/* Articulated pose and inverse kinematics shared by Workout and Sun Salutation. */
#ifndef PRACTICE_MOVEMENT_H
#define PRACTICE_MOVEMENT_H
#include "solve.h"

enum { WORKOUT_AT_ARM, WORKOUT_AT_WORLD, WORKOUT_AT_PELVIS, WORKOUT_AT_HEAD };

typedef struct {
  int mode;
  TaiChiVec3 at;
  TaiChiVec3 pole;
  double flat;
  double upright;
} WorkoutHand;

typedef struct {
  TaiChiVec3 pelvis;
  double yaw, lean, bend, twist, curl, head;
  WorkoutHand hands[2];
  FootPose feet[2];
  TaiChiVec3 knees[2];
} WorkoutPose;

// The trunk of a pose: its frames and the points the limbs hang from.
typedef struct {
  TaiChiQuat pelvis_quat;
  TaiChiQuat chest_quat;
  TaiChiQuat head_quat;
  TaiChiVec3 spine1;
  TaiChiVec3 chest;
  TaiChiVec3 neck_base;
  TaiChiVec3 shoulder_center;
  TaiChiVec3 shoulders[2];
  TaiChiVec3 head_center;
  TaiChiVec3 head_top;
} WorkoutTrunk;

WorkoutPose workout_standing(void);
void workout_body(WorkoutPose *pose, double x, double y, double z, double yaw,
                  double lean, double bend, double twist, double curl, double head);
void workout_hands_at(WorkoutPose *pose, int mode, double x, double y, double z);
void workout_elbows(WorkoutPose *pose, double x, double y, double z);
void workout_flat_hands(WorkoutPose *pose, double flat);
void workout_foot(WorkoutPose *pose, int side, double x, double z, double yaw,
                  double pitch, double lift);
void workout_feet(WorkoutPose *pose, double x, double z, double yaw, double pitch,
                  double lift);
WorkoutPose workout_mirror(WorkoutPose pose);
double workout_lerp_angle(double a, double b, double u);
FootPose workout_lerp_foot(FootPose a, FootPose b, double u);
WorkoutTrunk workout_trunk_for(WorkoutPose *pose, TaiChiRig *rig);
TaiChiQuat workout_conjugate(TaiChiQuat q);
WorkoutPose workout_blend(WorkoutPose *a, WorkoutPose *b, double u, TaiChiRig *rig);
TaiChiRig workout_rig(void);
TaiChiSolved workout_solve(WorkoutPose *pose, TaiChiRig *rig);
TaiChiSolved salutation_solve(WorkoutPose *pose, TaiChiRig *rig);
FootPose workout_step_foot(FootPose from, FootPose to, double u, const TaiChiRig *rig);

#endif
