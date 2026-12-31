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
#if defined(__ANDROID__) && defined(__arm__) && (__ARM_FP & 8)
  // inverse(parent) * world. Interleave the four independent accumulators
  // and fold the conjugate signs into the VFP operations. ARMv7 NEON lacks
  // doubles, so use non-fused VFP multiply-adds in the original C order.
  TaiChiQuat q;
  __asm__(
      "vnmul.f64 %P0, %P4, %P11\n\t"
      "vnmul.f64 %P1, %P5, %P11\n\t"
      "vnmul.f64 %P2, %P6, %P11\n\t"
      "vmul.f64  %P3, %P7, %P11\n\t"
      "vmla.f64  %P0, %P7, %P8\n\t"
      "vmla.f64  %P1, %P7, %P9\n\t"
      "vmla.f64  %P2, %P7, %P10\n\t"
      "vmla.f64  %P3, %P4, %P8\n\t"
      "vmls.f64  %P0, %P5, %P10\n\t"
      "vmls.f64  %P1, %P6, %P8\n\t"
      "vmls.f64  %P2, %P4, %P9\n\t"
      "vmla.f64  %P3, %P5, %P9\n\t"
      "vmla.f64  %P0, %P6, %P9\n\t"
      "vmla.f64  %P1, %P4, %P10\n\t"
      "vmla.f64  %P2, %P5, %P8\n\t"
      "vmla.f64  %P3, %P6, %P10"
      : "=&w"(q.x), "=&w"(q.y), "=&w"(q.z), "=&w"(q.w)
      : "w"(parent.x), "w"(parent.y), "w"(parent.z), "w"(parent.w),
        "w"(world.x), "w"(world.y), "w"(world.z), "w"(world.w));
  pose->rotation[bone] = q;
#else
  pose->rotation[bone] = taichi_multiply(inverse(parent), world);
#endif
}

static inline TaiChiQuat compose_frame(TaiChiQuat a, TaiChiQuat b) {
#if defined(__ANDROID__) && defined(__arm__) && (__ARM_FP & 8)
  // Compose two moving frames. Schedule the four independent products
  // together, preserving the C evaluation order and double precision.
  TaiChiQuat q;
  __asm__(
      "vmul.f64  %P0, %P4, %P11\n\t"
      "vmul.f64  %P1, %P5, %P11\n\t"
      "vmul.f64  %P2, %P6, %P11\n\t"
      "vmul.f64  %P3, %P7, %P11\n\t"
      "vmla.f64  %P0, %P7, %P8\n\t"
      "vmla.f64  %P1, %P7, %P9\n\t"
      "vmla.f64  %P2, %P7, %P10\n\t"
      "vmls.f64  %P3, %P4, %P8\n\t"
      "vmla.f64  %P0, %P5, %P10\n\t"
      "vmla.f64  %P1, %P6, %P8\n\t"
      "vmla.f64  %P2, %P4, %P9\n\t"
      "vmls.f64  %P3, %P5, %P9\n\t"
      "vmls.f64  %P0, %P6, %P9\n\t"
      "vmls.f64  %P1, %P4, %P10\n\t"
      "vmls.f64  %P2, %P5, %P8\n\t"
      "vmls.f64  %P3, %P6, %P10"
      : "=&w"(q.x), "=&w"(q.y), "=&w"(q.z), "=&w"(q.w)
      : "w"(a.x), "w"(a.y), "w"(a.z), "w"(a.w),
        "w"(b.x), "w"(b.y), "w"(b.z), "w"(b.w));
  return q;
#else
  return taichi_multiply(a, b);
#endif
}

// Moving joint offsets use all three components. Keep constant unit axes
// in C so the compiler can eliminate their zero products.
static inline TaiChiVec3 rotate_offset(TaiChiVec3 v, TaiChiQuat q) {
#if defined(__ANDROID__) && defined(__arm__) && (__ARM_FP & 8)
  double x, y, z;
  __asm__(
      "vmul.f64  %P3, %P7, %P2\n\t"
      "vmul.f64  %P4, %P8, %P0\n\t"
      "vmul.f64  %P5, %P6, %P1\n\t"
      "vmls.f64  %P3, %P8, %P1\n\t"
      "vmls.f64  %P4, %P6, %P2\n\t"
      "vmls.f64  %P5, %P7, %P0\n\t"
      "vadd.f64  %P3, %P3, %P3\n\t"
      "vadd.f64  %P4, %P4, %P4\n\t"
      "vadd.f64  %P5, %P5, %P5\n\t"
      "vmla.f64  %P0, %P9, %P3\n\t"
      "vmla.f64  %P1, %P9, %P4\n\t"
      "vmla.f64  %P2, %P9, %P5\n\t"
      "vmla.f64  %P0, %P7, %P5\n\t"
      "vmla.f64  %P1, %P8, %P3\n\t"
      "vmla.f64  %P2, %P6, %P4\n\t"
      "vmls.f64  %P0, %P8, %P4\n\t"
      "vmls.f64  %P1, %P6, %P5\n\t"
      "vmls.f64  %P2, %P7, %P3"
      : "+&w"(v.x), "+&w"(v.y), "+&w"(v.z), "=&w"(x), "=&w"(y), "=&w"(z)
      : "w"(q.x), "w"(q.y), "w"(q.z), "w"(q.w));
  return v;
#else
  return taichi_rotate(v, q);
#endif
}

static TaiChiQuat aim(TaiChiVec3 offset, TaiChiVec3 direction, TaiChiQuat parent) {
  if (taichi_length_squared3(direction) < 1e-10) {
    return parent;
  }
  // Swing from the parent's rest direction along the shortest arc. Projecting
  // a fixed forward hint onto the thigh flipped its twist at 90° hip flexion.
  TaiChiVec3 from = taichi_normalize3(rotate_offset(offset, parent));
  TaiChiVec3 to = taichi_normalize3(direction);
  TaiChiVec3 axis = taichi_cross3(from, to);
  double w = 1 + taichi_dot3(from, to);
  if (w < 1e-9) {
    TaiChiVec3 across = fabs(from.x) < 0.9 ? taichi_v3(1, 0, 0) : taichi_v3(0, 1, 0);
    axis = taichi_normalize3(taichi_cross3(from, across));
    w = 0;
  }
  TaiChiQuat swing = taichi_normalize_quat((TaiChiQuat){axis.x, axis.y, axis.z, w});
  return compose_frame(swing, parent);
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
  TaiChiQuat lower = taichi_slerp(middle, tip, 0.75);
  rotate_bone(pose, LOCK_MIDDLE, middle, lower);
  rotate_bone(pose, LOCK_END, lower, tip);
}

static TaiChiVec3 joint_at(TaiChiVec3 position, TaiChiVec3 offset, TaiChiQuat turn,
                           double scale) {
  return taichi_add_scaled3(position, rotate_offset(offset, turn), scale);
}

/* Inverse bind frames depend only on the two built-in skeletons. Keep
   them local to the solving thread so preview and playback may start
   simultaneously without publishing a partially initialized rig. */
typedef struct {
  TaiChiQuat hand, thigh, shin;
} BindFrames;

static void bind_frames(BindFrames frames[2], const TaiChiVec3 *rest) {
  TaiChiVec3 right = taichi_v3(1, 0, 0), up = taichi_v3(0, 1, 0);
  for (int side = 0; side < 2; side++) {
    int leg = side ? RIGHT_UPPER_LEG : LEFT_UPPER_LEG;
    frames[side].thigh = inverse(taichi_frame_quat(rest[leg + 1], right, up));
    frames[side].shin = inverse(taichi_frame_quat(rest[leg + 2], right, up));
    frames[side].hand = inverse(taichi_frame_quat(taichi_v3(side ? 1 : -1, 0, 0),
                                                  taichi_v3(0, -1, 0), taichi_v3(0, 0, -1)));
  }
}

/* Preserve each VRoid's limb lengths. The solved elbow/knee chooses the
   bend plane while the solved wrist/ankle sets the reach target. */
static void limb(TaiChiVrmPose *pose, const TaiChiVec3 *rest, int first,
                 TaiChiVec3 joint, TaiChiVec3 middle, TaiChiVec3 end, TaiChiQuat parent,
                 TaiChiQuat last, const BindFrames *frames) {
  TwoBone bend = taichi_solve_two_bone(
      joint, end, taichi_length3(rest[first + 1]) * pose->scale,
      taichi_length3(rest[first + 2]) * pose->scale, taichi_sub3(middle, joint), 0);
  TaiChiQuat upper, lower;
  if (first == LEFT_UPPER_LEG || first == RIGHT_UPPER_LEG) {
    // The hip and ankle can pass almost directly above one another in
    // a lunge. A lateral reference keeps knee flexion in its bend plane
    // even when the thigh points opposite its rest direction.
    TaiChiVec3 across = taichi_axis(parent, 1, 0, 0);
    TaiChiVec3 up = taichi_v3(0, 1, 0);
    upper =
        compose_frame(taichi_frame_quat(taichi_sub3(bend.middle, joint), across, up),
                      frames->thigh);
    lower = compose_frame(
        taichi_frame_quat(taichi_sub3(bend.end, bend.middle), across, up),
        frames->shin);
  } else {
    upper = aim(rest[first + 1], taichi_sub3(bend.middle, joint), parent);
    lower = aim(rest[first + 2], taichi_sub3(bend.end, bend.middle), upper);
  }
  rotate_bone(pose, first, parent, upper);
  rotate_bone(pose, first + 1, upper, lower);
  rotate_bone(pose, first + 2, lower, last);
}

static TaiChiVrmPose body_pose(const TaiChiSolved *solved, const TaiChiRig *rig, int male) {
  const TaiChiVec3 *rest = bind[male != 0];
#if defined(__GNUC__) || defined(__clang__)
  static __thread BindFrames cache[2][2];
  static __thread bool ready[2];
  BindFrames *frames = cache[male != 0];
  if (!ready[male != 0]) {
    bind_frames(frames, rest);
    ready[male != 0] = true;
  }
#else
  BindFrames frames[2];
  bind_frames(frames, rest);
#endif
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
    TaiChiQuat hand =
        compose_frame(taichi_frame_quat(fingers, palm_normal, taichi_v3(0, -1, 0)),
                      frames[side].hand);
    limb(&pose, rest, shoulder + 1, arm, model_axes(solved->elbows[side]),
         model_axes(solved->wrists[side]), collar_turn, hand, &frames[side]);
    TaiChiVec3 hip = joint_at(pelvis, rest[leg], hips, pose.scale);
    TaiChiQuat foot = model_turn(solved->foot_quats[side]);
    limb(&pose, rest, leg, hip, model_axes(solved->knees[side]),
         model_axes(solved->ankles[side]), hips, foot, &frames[side]);
    rotate_bone(&pose, leg + 3, foot, model_turn(solved->toes_quats[side]));
  }
  return pose;
}

TaiChiVrmPose taichi_vrm_pose(const TaiChiSolved *solved, const TaiChiRig *rig, int male) {
  TaiChiVrmPose pose = body_pose(solved, rig, male);
  if (!male) ponytail(&pose, model_turn(solved->head_quat));
  return pose;
}

// Work in unscaled model axes (+Z behind the guide). The ponytail base is
// fixed to the skull. Leave room for the tie before solving the free locks.
static const TaiChiVec3 hair_bind[] = {
    {-0.000338, 0.204121, 0.163104}, {0, -0.066, 0.025},
    {0, -0.085, 0.008}, {0, -0.082, 0.017}, {0, -0.098, 0}};

static TaiChiVec3 hair_anchor(const TaiChiVrmPose *pose, TaiChiQuat *head) {
  TaiChiVec3 p = {0};
  *head = taichi_identity();
  for (int i = HIPS; i <= HEAD; i++) {
    p = joint_at(p, bind[0][i], *head, 1);
    *head = taichi_multiply(*head, pose->rotation[i]);
  }
  return joint_at(p, hair_bind[0], *head, 1);
}

// Constrain each lock to its bind length. Project the bend onto the support
// plane, preserving length instead of stretching or clipping the hair.
static TaiChiVec3 hair_direction(TaiChiVec3 direction, TaiChiVec3 normal, double limit) {
  double d = taichi_dot3(direction, normal);
  if (d >= limit) return direction;
  TaiChiVec3 tangent = taichi_add_scaled3(direction, normal, -d);
  if (taichi_length_squared3(tangent) < 1e-9) tangent = taichi_v3(1, 0, 0);
  limit = taichi_min(1, limit);
  return taichi_add_scaled3(taichi_scale3(normal, limit), taichi_normalize3(tangent),
                            sqrt(1 - limit * limit));
}

static void workout_hair(TaiChiVrmPose *pose, WorkoutHair *hair, double dt,
                         TaiChiVec3 anchor, TaiChiQuat head, double floor, double wall) {
  TaiChiVec3 gravity = taichi_v3(0, -1, 0);
  TaiChiVec3 back = taichi_axis(head, 0, 0, 1);
  TaiChiVec3 across = taichi_axis(head, 1, 0, 0);
  TaiChiVec3 nape = taichi_axis(head, 0, -1, 0);
  double prone = taichi_smooth_ramp(back.y, 0.12, 0.85);
  double resting = taichi_smooth_ramp(-back.y, 0.35, 0.9);
  double near_wall = taichi_smooth_ramp(wall - anchor.z, 0.18, 0.065);
  // A lateral sweep routes the lock around the skull under gravity. Against
  // the mat it fans out beside the crown rather than folding into the neck.
  double sweep = taichi_max(prone, taichi_max(resting, near_wall));
  TaiChiQuat parent = head;
  TaiChiVec3 point = anchor;
  bool reset = !hair->initialized || dt > 0.15 || dt < 0;
  TaiChiVec3 world = taichi_add_scaled3(anchor, model_axes(pose->position), 1 / pose->scale);
  if (reset) hair->drift = taichi_v3(0, 0, 0);
  else if (dt > 0) {
    // Filter the tie's velocity before applying drag. A fast reversal
    // should reach the tip after the base, without a discontinuity.
    TaiChiVec3 motion = taichi_scale3(taichi_sub3(hair->anchor, world), 1 / dt);
    hair->drift = taichi_lerp3(hair->drift, motion, 1 - exp(-12 * dt));
  }
  hair->anchor = world;
  for (int i = 0; i < 4; i++) {
    double length = taichi_length3(hair_bind[i + 1]);
    double radius = i < 2 ? 0.058 : 0.045;
    double guide = (4 - i) * 0.25;
    TaiChiVec3 target = taichi_add_scaled3(gravity, across, 1.6 * sweep * guide);
    target = taichi_add_scaled3(target, back, (0.25 + 0.85 * prone) * guide * guide);
    target = taichi_add_scaled3(target, nape, 1.45 * prone * guide);
    double drag = (0.12 + 0.04 * i) / taichi_max(1, taichi_length3(hair->drift));
    // The curved tie deflects vertical motion out from the back on landing.
    double swing = drag * hair->drift.y * (1 - sweep);
    target = taichi_add_scaled3(target, back, swing);
    target = taichi_normalize3(taichi_add_scaled3(target, hair->drift, drag));
    TaiChiVec3 old = hair->direction[i];
    TaiChiVec3 direction = target;
    if (!reset) {
      // Implicit damped spring with a softer tip. A forced pause retains
      // both the shape and velocity, even if the host clock keeps ticking.
      double omega = 28 - 4 * i;
      double a = 1 + 1.6 * omega * dt;
      double k = omega * omega * dt * dt;
      TaiChiVec3 delta = taichi_add_scaled3(taichi_scale3(old, a),
                                           hair->velocity[i], dt);
      direction = taichi_normalize3(taichi_add_scaled3(delta, target, k));
    }
    direction = hair_direction(direction, taichi_v3(0, 1, 0), (floor + radius - point.y) / length);
    direction = hair_direction(direction, taichi_v3(0, 0, -1), (point.z + radius - wall) / length);
    point = taichi_add_scaled3(point, direction, length);
    if (reset) hair->velocity[i] = taichi_v3(0, 0, 0);
    else if (dt > 0) hair->velocity[i] = taichi_scale3(taichi_sub3(direction, old), 1 / dt);
    hair->direction[i] = direction;
    TaiChiQuat turn = aim(hair_bind[i + 1], direction, head);
    rotate_bone(pose, TIE + i, parent, turn);
    parent = turn;
  }
  hair->initialized = true;
}

TaiChiVrmPose workout_vrm_pose(WorkoutPlayback *player, const WorkoutScene *scene,
                              int male, bool paused) {
  TaiChiVrmPose pose = body_pose(&scene->solved, &scene->rig, male);
  WorkoutHair *hair = &player->hair;
  if (male) {
    hair->initialized = false;
    return pose;
  }
  double floor = -pose.position.y / pose.scale;
  double wall = INFINITY;
  for (int i = 0; i < scene->box_count; i++) {
    const WorkoutBox *box = &scene->boxes[i];
    if (box->high.y > scene->rig.height)
      wall = (pose.position.z - box->high.z) / pose.scale;
  }
  TaiChiQuat head;
  TaiChiVec3 anchor = hair_anchor(&pose, &head);
  // Distribute a small tuck between upper back and neck, leaving the
  // pelvis and hand targets alone. Only needed with the back on a support.
  double gap = taichi_min(wall - anchor.z, anchor.y - floor);
  if (gap < 0.075 && taichi_axis(head, 0, 0, 1).y < 0.5) {
    TaiChiSolved adjusted = scene->solved;
    double tuck = taichi_min(0.48, (0.075 - gap) / 0.39);
    TaiChiVec3 right = taichi_v3(1, 0, 0);
    adjusted.chest_quat = taichi_multiply(adjusted.chest_quat, taichi_axis_angle(right, 0.45 * tuck));
    adjusted.head_quat = taichi_multiply(adjusted.head_quat, taichi_axis_angle(right, tuck));
    pose = body_pose(&adjusted, &scene->rig, male);
    anchor = hair_anchor(&pose, &head);
  }
  double dt = paused ? 0 : (player->clock_ms - hair->clock_ms) * 0.001;
  hair->clock_ms = player->clock_ms;
  workout_hair(&pose, hair, dt, anchor, head, floor, wall);
  return pose;
}

/* Banner directions are YXZ rotations in the upright VRM frame. Use the same
 * joint solver helpers as the workouts, keeping all intermediate turns local. */
static TaiChiQuat direction(double yaw, double pitch, double roll) {
  double x = pitch * TAICHI_DEGREE / 2, y = yaw * TAICHI_DEGREE / 2;
  double z = roll * TAICHI_DEGREE / 2;
  double sx = sin(x), cx = cos(x), sy = sin(y), cy = cos(y), sz = sin(z), cz = cos(z);
  return (TaiChiQuat){cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz,
                      cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz};
}

static void banner_arm(TaiChiVrmPose *pose, int side, TaiChiQuat shoulder,
                       double out, double down, double reach, double drop) {
  int arm = side == 1 ? LEFT_UPPER_ARM : RIGHT_UPPER_ARM;
  TaiChiQuat upper = direction(-side * out, 0, side * down);
  rotate_bone(pose, arm, shoulder, upper);
  rotate_bone(pose, arm + 1, upper, direction(-side * reach, 0, side * drop));
}

static void banner_leg(TaiChiVrmPose *pose, int side, double thigh, double shin,
                       double turn, double spread) {
  int leg = side == 1 ? LEFT_UPPER_LEG : RIGHT_UPPER_LEG;
  TaiChiQuat upper = direction(side * turn, thigh, -side * spread);
  TaiChiQuat lower = direction(side * turn, shin, -side * spread);
  pose->rotation[leg] = upper;
  rotate_bone(pose, leg + 1, upper, lower);
  rotate_bone(pose, leg + 2, lower, direction(side * turn, 0, 0));
}

// Only the front of the abdomen is weighted to this secondary joint. The
// raised end of the curve is a full inhale, including the entire box hold.
TaiChiQuat banner_abdomen(int card, double time) {
  double phase;
  if (card == 3) {
    double t = fmod(time, 16);
    phase = TAICHI_PI * (t < 4 ? t / 4 : t < 8 ? 1 : t < 12 ? (12 - t) / 4 : 0);
  } else if (card == 0 || card == 1) {
    phase = time * (card == 0 ? TAICHI_PI / 2 : 1.18);
  } else {
    return taichi_identity();
  }
  return direction(0, -4 * (1 - cos(phase)), 0);
}

TaiChiVrmPose banner_vrm_pose(int card, double time) {
  TaiChiVrmPose pose = {.scale = 1};
  TaiChiQuat *q = pose.rotation;
  for (int i = 0; i < TAI_CHI_VRM_BONES; i++) q[i] = taichi_identity();
  double breath = sin(time * 1.18);
  double flow = sin(time * .82), pulse = sin(time * 2.1);
  double twist = card == 4 ? 15 * flow : card == 7 ? 5 * pulse : 0;
  double bend = card == 2 ? 8 * flow : 0;
  double lean = card == 6 || card == 8 ? -5 + 3 * pulse : 0;
  TaiChiQuat shoulder = taichi_identity();
  if (card == 0) {
    q[SPINE] = direction(0, 15, 0);
    q[HEAD] = direction(0, -9, 0);
    shoulder = q[SPINE];
  } else if (card == 1 || card == 3) {
    q[HEAD] = direction(0, -4, 0);
  } else if (card == 5 || card == 9) {
    q[HEAD] = direction(-24, -4, 0);
  } else {
    q[SPINE] = direction(twist, lean + 1.8 * breath, bend);
    q[HEAD] = direction(twist * .35, -4 - breath, -bend * .4);
  }
  for (int side = 1; side >= -1; side -= 2) {
    int hand = side == 1 ? LEFT_HAND : RIGHT_HAND;
    int leg = side == 1 ? LEFT_UPPER_LEG : RIGHT_UPPER_LEG;
    if (card == 0) {
      banner_leg(&pose, side, 92, -6, 14, 0);
      banner_arm(&pose, side, shoulder, 44, 64, 102, 25);
      q[hand] = direction(0, side * 24, side * 12);
    } else if (card == 1 || card == 3) {
      q[leg] = direction(side * 53, 96, 0);
      rotate_bone(&pose, leg + 1, q[leg], direction(side == 1 ? -64 : 82, 90, 0));
      q[leg + 2] = direction(0, card == 3 && side == -1 ? -61 : -45, 0);
      banner_arm(&pose, side, shoulder, 34, 65, 52, 26);
      q[hand] = direction(0, 0, -side * 20);
    } else if (card == 2) {
      banner_arm(&pose, side, shoulder, 12, -64 + 7 * breath, 12, -82 + 5 * breath);
    } else if (card == 4) {
      double sweep = side * flow;
      banner_leg(&pose, side, 24, -18, 16, 19);
      banner_arm(&pose, side, shoulder, 38 - 8 * sweep, 31 - 9 * sweep, 85 - 13 * sweep,
                 -6 - 25 * sweep);
      q[hand] = direction(0, side * 32, -side * 14);
    } else if (card == 5 || card == 9) {
      int floating = card == 9;
      banner_arm(&pose, side, shoulder, 0, floating ? 68 : 77, 0, floating ? 84 : 92);
      q[leg] = direction(0, 0, -side * 3);
      q[leg + 2] = direction(side * 12, floating ? -22 : -9, 0);
    } else if (card == 6) {
      if (side == 1) {
        banner_leg(&pose, side, 68, -10, 28, 0);
        banner_arm(&pose, side, shoulder, -46, 53 + 9 * pulse, 58, 40 - 12 * pulse);
      } else {
        banner_leg(&pose, side, -22, -55.3, -28, 0);
        rotate_bone(&pose, RIGHT_FOOT, direction(28, -55.3, 0), direction(-8, 0, 0));
        banner_arm(&pose, side, shoulder, 71, 54 - 9 * pulse, 107, -39 + 12 * pulse);
      }
    } else if (card == 7) {
      if (side == 1) {
        banner_leg(&pose, side, 97 + 10 * pulse, -18 + 8 * pulse, 22, 0);
        banner_arm(&pose, side, shoulder, -44, 50 - 10 * pulse, 54, 53 + 9 * pulse);
      } else {
        banner_arm(&pose, side, shoulder, 65, 56 - 12 * pulse, 103, -48 - 10 * pulse);
      }
    } else if (card == 8) {
      banner_leg(&pose, side, 66, -29, 28, 8);
      banner_arm(&pose, side, shoulder, 75, 12 + 9 * pulse, 100, -9 + 10 * pulse);
    }
  }
  return pose;
}
