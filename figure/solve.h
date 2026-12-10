/* Shared inverse kinematics for the course and workout figures. */
#ifndef PRACTICE_SOLVE_H
#define PRACTICE_SOLVE_H

#include "taichi.h"

typedef struct {
  double x, z, yaw, pitch, lift;
} FootPose;

typedef struct {
  TaiChiVec3 ankle;
  TaiChiQuat quat;
  TaiChiVec3 heel;
  TaiChiVec3 ball;
  TaiChiVec3 toe_tip;
  TaiChiQuat toes_quat;
  TaiChiVec3 forward;
  double yaw;
  double pitch;
} PlacedFoot;

typedef struct {
  TaiChiVec3 middle;
  TaiChiVec3 end;
} TwoBone;

double taichi_side_sign(int side);
TaiChiVec3 taichi_forward_of(double yaw);
TaiChiQuat taichi_body_quat(double yaw, double lean, double bend);
TaiChiQuat taichi_frame_quat(TaiChiVec3 y_axis, TaiChiVec3 z_hint,
                             TaiChiVec3 fallback_z);
TwoBone taichi_solve_two_bone(TaiChiVec3 root, TaiChiVec3 target, double upper,
                              double lower, TaiChiVec3 pole, double soft_end);
PlacedFoot taichi_place_foot(FootPose foot, const TaiChiRig *rig);
TaiChiVec3 taichi_hip_offset(int side, TaiChiQuat pelvis_quat, const TaiChiRig *rig);

#endif
