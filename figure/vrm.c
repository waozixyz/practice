#include "vrm.h"
#include "solve.h"

enum Bone {
  HIPS,
  SPINE,
  CHEST,
  UPPER_CHEST,
  NECK,
  HEAD,
  LEFT_SHOULDER,
  LEFT_UPPER_ARM,
  LEFT_LOWER_ARM,
  LEFT_HAND,
  RIGHT_SHOULDER,
  RIGHT_UPPER_ARM,
  RIGHT_LOWER_ARM,
  RIGHT_HAND,
  LEFT_UPPER_LEG,
  LEFT_LOWER_LEG,
  LEFT_FOOT,
  LEFT_TOES,
  RIGHT_UPPER_LEG,
  RIGHT_LOWER_LEG,
  RIGHT_FOOT,
  RIGHT_TOES,
  TIE,
  LOCK_UPPER,
  LOCK_MIDDLE,
  LOCK_END,
};

const char *const taichi_vrm_bone_names[TAI_CHI_VRM_BONES] = {
    "hips",          "spine",         "chest",         "upperChest",    "neck",
    "head",          "leftShoulder",  "leftUpperArm",  "leftLowerArm",  "leftHand",
    "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand",     "leftUpperLeg",
    "leftLowerLeg",  "leftFoot",      "leftToes",      "rightUpperLeg", "rightLowerLeg",
    "rightFoot",     "rightToes",     "Ponytail0",     "Ponytail1",     "Ponytail2",
    "Ponytail3",
};

/* Bind offsets of the two VRoid practice figures in assets/figure, woman
   and man. Their humanoid nodes have identity bind rotations and unit
   scale. */
static const TaiChiVec3 bind[2][TAI_CHI_VRM_BONES] = {
    {
        [HIPS] = {0.0003379, 0.9440497, -0.0058414},
        [SPINE] = {0, 0.0529138, -0.0098246},
        [CHEST] = {0, 0.1139877, -0.0141693},
        [UPPER_CHEST] = {0, 0.1241030, 0.0136430},
        [NECK] = {0, 0.1146152, 0.0333957},
        [HEAD] = {0, 0.0722095, -0.0093069},
        [LEFT_SHOULDER] = {-0.0223856, 0.0872639, 0.0274429},
        [LEFT_UPPER_ARM] = {-0.0862947, -0.0148692, -0.0053638},
        [LEFT_LOWER_ARM] = {-0.2190066, -0.0101975, -0.0018373},
        [LEFT_HAND] = {-0.2135740, -0.0004656, -0.0176297},
        [RIGHT_SHOULDER] = {0.0223856, 0.0872639, 0.0274428},
        [RIGHT_UPPER_ARM] = {0.0862947, -0.0148692, -0.0053637},
        [RIGHT_LOWER_ARM] = {0.2190067, -0.0101974, -0.0018371},
        [RIGHT_HAND] = {0.2135740, -0.0004652, -0.0176292},
        [LEFT_UPPER_LEG] = {-0.0771224, -0.0399539, 0.0035013},
        [LEFT_LOWER_LEG] = {0.0202662, -0.3521900, 0.0063255},
        [LEFT_FOOT] = {0.0103511, -0.4146434, 0.0211745},
        [LEFT_TOES] = {-0.0014663, -0.0633649, -0.1105975},
        [RIGHT_UPPER_LEG] = {0.0771224, -0.0399541, 0.0035013},
        [RIGHT_LOWER_LEG] = {-0.0202666, -0.3521895, 0.0063254},
        [RIGHT_FOOT] = {-0.0103520, -0.4146433, 0.0211749},
        [RIGHT_TOES] = {0.0014657, -0.0633647, -0.1105976},
    },
    {
        [HIPS] = {0.0005088, 1.0082561, -0.0101615},
        [SPINE] = {0, 0.1405294, -0.0007389},
        [CHEST] = {0, 0.0789833, 0.0044197},
        [UPPER_CHEST] = {0, 0.0773610, 0.0039948},
        [NECK] = {0, 0.1512067, 0.0106685},
        [HEAD] = {0, 0.0890635, -0.0144505},
        [LEFT_SHOULDER] = {-0.0246242, 0.1209102, 0.0051744},
        [LEFT_UPPER_ARM] = {-0.1231510, -0.0214740, -0.0069094},
        [LEFT_LOWER_ARM] = {-0.2195406, -0.0101634, -0.0015501},
        [LEFT_HAND] = {-0.2480876, -0.0006225, -0.0205830},
        [RIGHT_SHOULDER] = {0.0246242, 0.1209102, 0.0051744},
        [RIGHT_UPPER_ARM] = {0.1231510, -0.0214740, -0.0069094},
        [RIGHT_LOWER_ARM] = {0.2195406, -0.0101633, -0.0015499},
        [RIGHT_HAND] = {0.2480877, -0.0006219, -0.0205823},
        [LEFT_UPPER_LEG] = {-0.0848346, -0.0439492, 0.0038514},
        [LEFT_LOWER_LEG] = {0.0222928, -0.3874090, 0.0069580},
        [LEFT_FOOT] = {0.0129726, -0.4555764, 0.0314375},
        [LEFT_TOES] = {-0.0013974, -0.0768486, -0.1363138},
        [RIGHT_UPPER_LEG] = {0.0848346, -0.0439492, 0.0038514},
        [RIGHT_LOWER_LEG] = {-0.0222933, -0.3874090, 0.0069578},
        [RIGHT_FOOT] = {-0.0129738, -0.4555762, 0.0314378},
        [RIGHT_TOES] = {0.0013966, -0.0768483, -0.1363138},
    },
};

static TaiChiQuat inverse(TaiChiQuat q) {
  return (TaiChiQuat){-q.x, -q.y, -q.z, q.w};
}

/* The VRM 0.x figures face -Z; the course faces +Z and its left is +X. */
static TaiChiVec3 model_axes(TaiChiVec3 v) {
  return taichi_v3(-v.x, v.y, -v.z);
}

static TaiChiQuat model_turn(TaiChiQuat q) {
  return (TaiChiQuat){-q.x, q.y, -q.z, q.w};
}

static void rotate_bone(TaiChiVrmPose *pose, int bone, TaiChiQuat parent,
                        TaiChiQuat world) {
  pose->rotation[bone] = taichi_multiply(inverse(parent), world);
}

static TaiChiQuat aim(TaiChiVec3 offset, TaiChiVec3 direction, TaiChiQuat parent) {
  if (taichi_length_squared3(direction) < 1e-10) {
    return parent;
  }
  // Swing from the parent's rest direction along the shortest arc. Projecting
  // a fixed forward hint onto the thigh flipped its twist at 90° hip flexion.
  TaiChiVec3 from = taichi_normalize3(taichi_rotate(offset, parent));
  TaiChiVec3 to = taichi_normalize3(direction);
  TaiChiVec3 axis = taichi_cross3(from, to);
  double w = 1 + taichi_dot3(from, to);
  if (w < 1e-9) {
    TaiChiVec3 across = fabs(from.x) < 0.9 ? taichi_v3(1, 0, 0) : taichi_v3(0, 1, 0);
    axis = taichi_normalize3(taichi_cross3(from, across));
    w = 0;
  }
  TaiChiQuat swing = taichi_normalize_quat((TaiChiQuat){axis.x, axis.y, axis.z, w});
  return taichi_multiply(swing, parent);
}

// A quasi-static gravity solve for slow guided movement. Work in head space
// so seeking, pausing and switching figures all settle to the same shape.
static void ponytail(TaiChiVrmPose *pose, TaiChiQuat head) {
  TaiChiVec3 down = taichi_axis(inverse(head), 0, -1, 0);
  double pitch = atan2(-down.z, -down.y);
  double bend = taichi_smoothstep(taichi_clamp((pitch - 0.15) / 1.15, 0, 1));
  // Keep the tie fixed. Guide the upper lock along the back of the head
  // and over the shoulder before letting the free end point down.
  TaiChiQuat lateral = taichi_axis_angle(taichi_v3(0, 0, 1), 0.95 * bend);
  TaiChiVec3 x = taichi_v3(1, 0, 0);
  double inverted = taichi_smoothstep(taichi_clamp((pitch - 1.1) / 0.9, 0, 1));
  TaiChiQuat top =
      taichi_multiply(taichi_axis_angle(x, (0.38 + 0.51 * inverted) * pitch), lateral);
  TaiChiQuat middle =
      taichi_multiply(taichi_axis_angle(x, (0.84 + 0.24 * inverted) * pitch), lateral);
  TaiChiQuat tip = taichi_axis_angle(x, pitch);
  rotate_bone(pose, TIE, taichi_identity(), top);
  rotate_bone(pose, LOCK_UPPER, top, middle);
  rotate_bone(pose, LOCK_MIDDLE, middle, taichi_slerp(middle, tip, 0.75));
  rotate_bone(pose, LOCK_END, taichi_slerp(middle, tip, 0.75), tip);
}

static TaiChiVec3 joint_at(TaiChiVec3 position, TaiChiVec3 offset, TaiChiQuat turn,
                           double scale) {
  return taichi_add_scaled3(position, taichi_rotate(offset, turn), scale);
}

/* Preserve each VRoid's limb lengths. The solved elbow/knee chooses the
   bend plane while the solved wrist/ankle sets the reach target. */
static void limb(TaiChiVrmPose *pose, const TaiChiVec3 *rest, int first,
                 TaiChiVec3 joint, TaiChiVec3 middle, TaiChiVec3 end, TaiChiQuat parent,
                 TaiChiQuat last) {
  TwoBone bend = taichi_solve_two_bone(
      joint, end, taichi_length3(rest[first + 1]) * pose->scale,
      taichi_length3(rest[first + 2]) * pose->scale, taichi_sub3(middle, joint), 0);
  TaiChiQuat upper, lower;
  if (first == LEFT_UPPER_LEG || first == RIGHT_UPPER_LEG) {
    // The hip and ankle can pass almost directly above one another in
    // a lunge. A lateral reference keeps knee flexion in its bend plane
    // even when the thigh points opposite its rest direction.
    TaiChiVec3 across = taichi_axis(parent, 1, 0, 0);
    TaiChiVec3 right = taichi_v3(1, 0, 0), up = taichi_v3(0, 1, 0);
    upper =
        taichi_multiply(taichi_frame_quat(taichi_sub3(bend.middle, joint), across, up),
                        inverse(taichi_frame_quat(rest[first + 1], right, up)));
    lower = taichi_multiply(
        taichi_frame_quat(taichi_sub3(bend.end, bend.middle), across, up),
        inverse(taichi_frame_quat(rest[first + 2], right, up)));
  } else {
    upper = aim(rest[first + 1], taichi_sub3(bend.middle, joint), parent);
    lower = aim(rest[first + 2], taichi_sub3(bend.end, bend.middle), upper);
  }
  rotate_bone(pose, first, parent, upper);
  rotate_bone(pose, first + 1, upper, lower);
  rotate_bone(pose, first + 2, lower, last);
}

TaiChiVrmPose taichi_vrm_pose(const TaiChiSolved *solved, const TaiChiRig *rig,
                              int male) {
  const TaiChiVec3 *rest = bind[male != 0];
  TaiChiVrmPose pose;
  for (int bone = 0; bone < TAI_CHI_VRM_BONES; bone++) {
    pose.rotation[bone] = taichi_identity();
  }
  pose.scale = rig->leg_length /
               (taichi_length3(rest[LEFT_LOWER_LEG]) + taichi_length3(rest[LEFT_FOOT]));
  TaiChiQuat hips = model_turn(solved->pelvis_quat);
  TaiChiQuat chest = model_turn(solved->chest_quat);
  TaiChiQuat head = model_turn(solved->head_quat);
  TaiChiVec3 pelvis = model_axes(solved->pelvis);
  pose.position = model_axes(taichi_add_scaled3(pelvis, rest[HIPS], -pose.scale));
  rotate_bone(&pose, HIPS, taichi_identity(), hips);
  TaiChiQuat lower = taichi_slerp(hips, chest, 0.35);
  TaiChiQuat upper = taichi_slerp(hips, chest, 0.70);
  TaiChiQuat neck = taichi_slerp(chest, head, 0.5);
  rotate_bone(&pose, SPINE, hips, lower);
  rotate_bone(&pose, CHEST, lower, upper);
  rotate_bone(&pose, UPPER_CHEST, upper, chest);
  rotate_bone(&pose, NECK, chest, neck);
  rotate_bone(&pose, HEAD, neck, head);
  if (!male) {
    ponytail(&pose, head);
  }
  TaiChiVec3 spine = joint_at(pelvis, rest[SPINE], hips, pose.scale);
  TaiChiVec3 rib = joint_at(spine, rest[CHEST], lower, pose.scale);
  TaiChiVec3 upper_chest = joint_at(rib, rest[UPPER_CHEST], upper, pose.scale);
  for (int side = 0; side < 2; side++) {
    int shoulder = side ? RIGHT_SHOULDER : LEFT_SHOULDER;
    int leg = side ? RIGHT_UPPER_LEG : LEFT_UPPER_LEG;
    TaiChiVec3 collar = joint_at(upper_chest, rest[shoulder], chest, pose.scale);
    TaiChiQuat collar_turn =
        aim(rest[shoulder + 1],
            taichi_sub3(model_axes(solved->shoulders[side]), collar), chest);
    rotate_bone(&pose, shoulder, chest, collar_turn);
    TaiChiVec3 arm = joint_at(collar, rest[shoulder + 1], collar_turn, pose.scale);
    TaiChiVec3 fingers = model_axes(taichi_axis(solved->hand_quats[side], 0, -1, 0));
    TaiChiVec3 palm_normal = model_axes(taichi_axis(solved->hand_quats[side], 0, 0, 1));
    TaiChiVec3 rest_fingers = taichi_v3(side ? 1 : -1, 0, 0);
    TaiChiQuat hand =
        taichi_multiply(taichi_frame_quat(fingers, palm_normal, taichi_v3(0, -1, 0)),
                        inverse(taichi_frame_quat(rest_fingers, taichi_v3(0, -1, 0),
                                                  taichi_v3(0, 0, -1))));
    limb(&pose, rest, shoulder + 1, arm, model_axes(solved->elbows[side]),
         model_axes(solved->wrists[side]), collar_turn, hand);
    TaiChiVec3 hip = joint_at(pelvis, rest[leg], hips, pose.scale);
    TaiChiQuat foot = model_turn(solved->foot_quats[side]);
    limb(&pose, rest, leg, hip, model_axes(solved->knees[side]),
         model_axes(solved->ankles[side]), hips, foot);
    rotate_bone(&pose, leg + 3, foot, model_turn(solved->toes_quats[side]));
  }
  return pose;
}
