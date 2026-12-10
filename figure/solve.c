/* Turns a sampled Tai Chi pose into joint positions and segment rotations,
   as the course studio's solver does. */

#include "taichi.h"

#define KNEE_GIVE 0.03
/* How far a loaded front knee may pass the toes, in metres. */
#define KNEE_PAST_TOES 0.025
/* How high the ankle rests above the floor with the foot on its top. */
#define FOOT_TOP_REST 0.05
/* The share of a limb's length over which it straightens softly. */
#define SOFT_REACH 0.012

/* A foot's placement in the pose: floor point under the ankle, yaw, pitch
   (positive raises the toes about the heel, negative the heel about the
   ball) and lift, for the reference figure. */
typedef struct {
  double x, z, yaw, pitch, lift;
} FootPose;

/* A foot set on the floor (or lifted): its ankle, frame and contact
   points. */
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

TaiChiRig taichi_rig_for(const TaiChiCourse *course, int character) {
  const double *values = course->characters[character].rig;
  TaiChiRig rig;
  rig.scale = values[0];
  rig.height = values[1];
  rig.ankle_height = values[2];
  rig.heel_back = values[3];
  rig.ball = values[4];
  rig.toe_tip = values[5];
  rig.foot_half_width = values[6];
  rig.shin = values[7];
  rig.thigh = values[8];
  rig.hip_half_width = values[9];
  rig.hip_drop = values[10];
  rig.spine[0] = values[11];
  rig.spine[1] = values[12];
  rig.spine[2] = values[13];
  rig.neck = values[14];
  rig.head_height = values[15];
  rig.shoulder_half_width = values[16];
  rig.shoulder_drop = values[17];
  rig.upper_arm = values[18];
  rig.fore_arm = values[19];
  rig.palm_offset = values[20];
  rig.hand_length = values[21];
  rig.leg_length = values[22];
  rig.arm_length = values[23];
  rig.hip_height = values[24];
  rig.pelvis_height = values[25];
  return rig;
}

static int foot_base(int side) {
  return side == 0 ? TAICHI_FOOT_LEFT : TAICHI_FOOT_RIGHT;
}

static int hand_base(int side) {
  return side == 0 ? TAICHI_HAND_LEFT : TAICHI_HAND_RIGHT;
}

static double side_sign(int side) {
  return side == 0 ? 1.0 : -1.0;
}

static TaiChiVec3 forward_of(double yaw) {
  return taichi_v3(sin(yaw), 0.0, cos(yaw));
}

static TaiChiVec3 left_of(double yaw) {
  return taichi_v3(cos(yaw), 0.0, -sin(yaw));
}

static TaiChiQuat yaw_quat(double yaw) {
  return taichi_axis_angle(taichi_v3(0.0, 1.0, 0.0), yaw);
}

/* Yaw, then forward lean about the local left axis, then side bend about
   the local forward axis (positive bends toward the left). */
static TaiChiQuat body_quat(double yaw, double lean, double bend) {
  TaiChiQuat q = yaw_quat(yaw);
  q = taichi_multiply(q, taichi_axis_angle(taichi_v3(1.0, 0.0, 0.0), lean));
  return taichi_multiply(q, taichi_axis_angle(taichi_v3(0.0, 0.0, 1.0), -bend));
}

/* A frame whose +Y is `y_axis` and whose +Z is as close to `z_hint` as
   possible, then `fallback_z`. */
static TaiChiQuat frame_quat(TaiChiVec3 y_axis, TaiChiVec3 z_hint,
                             TaiChiVec3 fallback_z) {
  TaiChiVec3 y = taichi_normalize3(y_axis);
  TaiChiVec3 z = taichi_add_scaled3(z_hint, y, -taichi_dot3(z_hint, y));
  if (taichi_length_squared3(z) < 0.00000001) {
    z = taichi_add_scaled3(fallback_z, y, -taichi_dot3(fallback_z, y));
  }
  if (taichi_length_squared3(z) < 0.00000001) {
    z = fabs(y.x) < 0.9 ? taichi_v3(1.0, 0.0, 0.0) : taichi_v3(0.0, 0.0, 1.0);
    z = taichi_add_scaled3(z, y, -taichi_dot3(z, y));
  }
  z = taichi_normalize3(z);
  TaiChiVec3 x = taichi_normalize3(taichi_cross3(y, z));
  return taichi_from_basis(x, y, z);
}

typedef struct {
  TaiChiVec3 middle;
  TaiChiVec3 end;
} TwoBone;

/* Two-bone inverse kinematics: the middle joint and the clamped end. */
static TwoBone solve_two_bone(TaiChiVec3 root, TaiChiVec3 target, double upper,
                              double lower, TaiChiVec3 pole, double soft_end) {
  TaiChiVec3 to_target = taichi_sub3(target, root);
  double distance = taichi_length3(to_target);
  TaiChiVec3 direction = taichi_v3(0.0, -1.0, 0.0);
  if (distance > 0.000001) {
    direction = taichi_scale3(to_target, 1.0 / distance);
  }
  double reach = upper + lower;
  /* Near full stretch the middle joint would snap straight, its bend
     changing ever faster as the limb nears its length; over the last
     stretch the limb straightens smoothly instead, falling a few
     millimetres short of a target it cannot reach. */
  double soft = reach * SOFT_REACH * soft_end;
  if (soft > 0.000001 && distance > reach - soft) {
    distance = reach - soft * exp((reach - soft - distance) / soft);
  }
  distance =
      taichi_min(taichi_max(distance, fabs(upper - lower) + 0.0001), reach * 0.99999);
  double cosine =
      (upper * upper + distance * distance - lower * lower) / (2.0 * upper * distance);
  double along = upper * cosine;
  double across = upper * sqrt(taichi_max(0.0, 1.0 - cosine * cosine));
  TaiChiVec3 bend = taichi_add_scaled3(pole, direction, -taichi_dot3(pole, direction));
  if (taichi_length_squared3(bend) < 0.00000001) {
    bend = taichi_add_scaled3(taichi_v3(0.0, 0.0, 1.0), direction, -direction.z);
  }
  bend = taichi_normalize3(bend);
  TwoBone result;
  result.middle =
      taichi_add_scaled3(taichi_add_scaled3(root, direction, along), bend, across);
  result.end = taichi_add_scaled3(root, direction, distance);
  return result;
}

static FootPose foot_pose_of(const TaiChiPose *pose, int side) {
  int base = foot_base(side);
  FootPose foot;
  foot.x = pose->channels[base + TAICHI_FOOT_X];
  foot.z = pose->channels[base + TAICHI_FOOT_Z];
  foot.yaw = pose->channels[base + TAICHI_FOOT_YAW];
  foot.pitch = pose->channels[base + TAICHI_FOOT_PITCH];
  foot.lift = pose->channels[base + TAICHI_FOOT_LIFT];
  return foot;
}

static PlacedFoot place_foot(FootPose foot, const TaiChiRig *rig) {
  TaiChiVec3 up = taichi_v3(0.0, 1.0, 0.0);
  TaiChiVec3 forward = forward_of(foot.yaw);
  TaiChiVec3 left = left_of(foot.yaw);
  TaiChiVec3 ground = taichi_v3(foot.x * rig->scale, 0.0, foot.z * rig->scale);
  double lift = foot.lift * rig->scale;
  TaiChiQuat tilt = taichi_axis_angle(left, -foot.pitch);
  TaiChiVec3 contact;
  TaiChiVec3 from_contact;
  if (foot.pitch >= 0.0) {
    contact = taichi_add_scaled3(ground, forward, -rig->heel_back);
    from_contact = taichi_add_scaled3(taichi_scale3(forward, rig->heel_back), up,
                                      rig->ankle_height);
  } else {
    contact = taichi_add_scaled3(ground, forward, rig->ball);
    from_contact =
        taichi_add_scaled3(taichi_scale3(forward, -rig->ball), up, rig->ankle_height);
  }
  PlacedFoot placed;
  placed.ankle = taichi_add_scaled3(
      taichi_add3(contact, taichi_rotate(from_contact, tilt)), up, lift);
  /* Turned past standing on its toes, the foot rolls about the ankle onto
     its top, toes pointing back: the ankle keeps its place over the floor
     and comes down to rest just above it. */
  double over =
      taichi_clamp((-foot.pitch - TAICHI_PI / 2.0) / (TAICHI_PI / 2.0), 0.0, 1.0);
  if (over > 0.0) {
    TaiChiVec3 on_toes = taichi_add3(
        contact, taichi_rotate(from_contact, taichi_axis_angle(left, TAICHI_PI / 2.0)));
    double rest = FOOT_TOP_REST * rig->scale;
    double down = taichi_smoothstep(over);
    TaiChiVec3 laid = taichi_add_scaled3(
        taichi_v3(on_toes.x, on_toes.y + (rest - on_toes.y) * down, on_toes.z), up,
        lift);
    /* Just past upright it still turns about the ball, then settles. */
    placed.ankle = taichi_lerp3(placed.ankle, laid,
                                taichi_smoothstep(taichi_clamp(over * 3.0, 0.0, 1.0)));
  }
  placed.quat = taichi_multiply(tilt, yaw_quat(foot.yaw));
  placed.heel = taichi_add3(
      placed.ankle,
      taichi_rotate(taichi_v3(0.0, -rig->ankle_height, -rig->heel_back), placed.quat));
  placed.ball = taichi_add3(
      placed.ankle,
      taichi_rotate(taichi_v3(0.0, -rig->ankle_height, rig->ball), placed.quat));
  /* Toes stay on the floor while the heel is up, and follow the foot once
     it lifts. */
  placed.toes_quat = placed.quat;
  TaiChiVec3 toes = taichi_v3(0.0, 0.0, rig->toe_tip - rig->ball);
  if (foot.pitch < 0.0) {
    double follow = taichi_max(taichi_min(1.0, lift / (0.04 * rig->scale)),
                               taichi_smoothstep(over));
    TaiChiQuat flat = yaw_quat(foot.yaw);
    placed.toes_quat = taichi_slerp(flat, placed.quat, follow);
    /* Hanging from a foot lifted on tiptoe, the toes bend up as far as
       they must to stay above the floor. */
    if (taichi_add3(placed.ball, taichi_rotate(toes, placed.toes_quat)).y < 0.0) {
      double low = 0.0;
      double high = follow;
      for (int step = 0; step <= 11; step++) {
        double middle = (low + high) * 0.5;
        if (taichi_add3(placed.ball,
                        taichi_rotate(toes, taichi_slerp(flat, placed.quat, middle)))
                .y < 0.0) {
          high = middle;
        } else {
          low = middle;
        }
      }
      placed.toes_quat = taichi_slerp(flat, placed.quat, low);
    }
  }
  placed.toe_tip = taichi_add3(placed.ball, taichi_rotate(toes, placed.toes_quat));
  placed.forward = forward;
  placed.yaw = foot.yaw;
  placed.pitch = foot.pitch;
  return placed;
}

/* Let a lifting foot release its influence over the first 12 cm of a
   step. */
static double groundedness(FootPose foot) {
  return 1.0 - taichi_smooth_ramp(foot.lift, 0.0, 0.12);
}

static TaiChiVec3 hip_offset(int side, TaiChiQuat pelvis_quat, const TaiChiRig *rig) {
  return taichi_rotate(
      taichi_v3(side_sign(side) * rig->hip_half_width, -rig->hip_drop, 0.0),
      pelvis_quat);
}

static TaiChiVec3 hip_joint(int side, TaiChiVec3 pelvis_xz, double height,
                            TaiChiQuat pelvis_quat, const TaiChiRig *rig) {
  return taichi_add3(taichi_v3(pelvis_xz.x, height, pelvis_xz.z),
                     hip_offset(side, pelvis_quat, rig));
}

static double reach_with(FootPose foot, double extra, TaiChiVec3 hip,
                         const TaiChiRig *rig) {
  FootPose raised = foot;
  raised.pitch = foot.pitch - extra;
  return taichi_distance3(place_foot(raised, rig).ankle, hip);
}

/* A lightly loaded foot that cannot reach the floor from the hip rolls up
   onto its ball, as a back foot does when the weight moves forward.
   Returns 1 with *placed set when the heel rises. */
static int raise_heel_to_reach(int side, FootPose foot, double share,
                               TaiChiVec3 pelvis_xz, double height,
                               TaiChiQuat pelvis_quat, double facing,
                               const TaiChiRig *rig, PlacedFoot *placed) {
  /* Let the authored lift or heel-first landing take over smoothly. */
  double room = taichi_clamp((0.45 - share) / 0.3, 0.0, 1.0) * groundedness(foot) *
                (1.0 - taichi_smooth_ramp(foot.pitch, 0.0, 0.01));
  if (room <= 0.0) {
    return 0;
  }
  /* Small shortfalls are taken up by bending the knees a little lower; the
     heel rises only for the rest, and only on a foot that trails behind
     the hip, fading in so it never pops up. */
  TaiChiVec3 hip =
      hip_joint(side, pelvis_xz, height - KNEE_GIVE * rig->scale, pelvis_quat, rig);
  double ahead = (foot.x * rig->scale - hip.x) * sin(facing) +
                 (foot.z * rig->scale - hip.z) * cos(facing);
  double trailing =
      1.0 - taichi_smooth_ramp(ahead, -0.02 * rig->scale, 0.06 * rig->scale);
  if (trailing <= 0.0) {
    return 0;
  }
  double leg_reach = rig->leg_length * 0.995;
  if (reach_with(foot, 0.0, hip, rig) <= leg_reach) {
    return 0;
  }
  double most = 60.0 * TAICHI_DEGREE * room * trailing;
  double raise = most;
  if (reach_with(foot, most, hip, rig) <= leg_reach) {
    double low = 0.0;
    double high = most;
    for (int step = 0; step <= 17; step++) {
      double middle = (low + high) / 2.0;
      if (reach_with(foot, middle, hip, rig) > leg_reach) {
        low = middle;
      } else {
        high = middle;
      }
    }
    raise = high;
  }
  FootPose raised = foot;
  raised.pitch = foot.pitch - raise;
  *placed = place_foot(raised, rig);
  return 1;
}

/* The pelvis height that keeps every foot on the floor reachable; a foot
   that is lifting constrains it less the higher it is. */
static double reachable_pelvis_height(double target, TaiChiVec3 pelvis_xz,
                                      TaiChiQuat pelvis_quat, const PlacedFoot *feet,
                                      const FootPose *foot_poses,
                                      const TaiChiRig *rig) {
  double height = target;
  double leg_reach = rig->leg_length * 0.995;
  for (int side = 0; side < 2; side++) {
    double weight = groundedness(foot_poses[side]);
    if (weight <= 0.0) {
      continue;
    }
    TaiChiVec3 offset = hip_offset(side, pelvis_quat, rig);
    double dx = pelvis_xz.x + offset.x - feet[side].ankle.x;
    double dz = pelvis_xz.z + offset.z - feet[side].ankle.z;
    double horizontal = taichi_hypot(dx, dz);
    double vertical =
        sqrt(taichi_max(leg_reach * leg_reach - horizontal * horizontal, 0.0));
    double allowed = feet[side].ankle.y + vertical - offset.y;
    /* Smoothly yield the pelvis instead of snapping at the reach cap. */
    double bound = target + (allowed - target) * weight;
    double delta = height - bound;
    double softness = 0.015 * weight;
    height = (height + bound - sqrt(delta * delta + softness * softness)) * 0.5;
  }
  return height;
}

static TaiChiVec3 leg_pole(const PlacedFoot *foot, int side) {
  TaiChiVec3 foot_side = taichi_scale3(left_of(foot->yaw), side_sign(side));
  return taichi_add3(taichi_add_scaled3(foot->forward, foot_side, 0.1),
                     taichi_v3(0.0, 0.05, 0.0));
}

static double knee_past_toes(int side, const PlacedFoot *foot, TaiChiVec3 toward,
                             TaiChiVec3 pelvis_xz, double height,
                             TaiChiQuat pelvis_quat, const TaiChiRig *rig) {
  TaiChiVec3 hip = hip_joint(side, pelvis_xz, height, pelvis_quat, rig);
  TaiChiVec3 knee =
      solve_two_bone(hip, foot->ankle, rig->thigh, rig->shin, leg_pole(foot, side), 1.0)
          .middle;
  return taichi_dot3(taichi_flat3(taichi_sub3(knee, foot->ankle)), toward) -
         rig->toe_tip;
}

/* A loaded front knee stays over the foot, not past the toes: where it
   would pass them the pelvis rises just enough to keep it there. The
   correction fades in with the weight and with how far the foot is in
   front, so it never jumps. */
static double knee_safe_pelvis_height(double height, TaiChiVec3 pelvis_xz,
                                      TaiChiQuat pelvis_quat, const PlacedFoot *feet,
                                      const FootPose *foot_poses, double load,
                                      double facing_yaw, const TaiChiRig *rig) {
  double raise = 0.0;
  TaiChiVec3 facing = forward_of(facing_yaw);
  for (int side = 0; side < 2; side++) {
    const PlacedFoot *foot = &feet[side];
    double share = side == 0 ? load : 1.0 - load;
    double ahead = taichi_dot3(taichi_sub3(foot->heel, feet[1 - side].heel), facing);
    double weight = taichi_smooth_ramp(share, 0.4, 0.6) *
                    taichi_smooth_ramp(ahead, 0.18 * rig->scale, 0.28 * rig->scale) *
                    (1.0 - taichi_smooth_ramp(foot_poses[side].lift, 0.0015, 0.02));
    if (weight <= 0.0) {
      continue;
    }
    TaiChiVec3 toward = taichi_flat3(taichi_sub3(foot->toe_tip, foot->heel));
    if (taichi_length_squared3(toward) < 0.00000001) {
      continue;
    }
    toward = taichi_normalize3(toward);
    double allowed = KNEE_PAST_TOES * rig->scale;
    if (knee_past_toes(side, foot, toward, pelvis_xz, height, pelvis_quat, rig) <=
        allowed) {
      continue;
    }
    double low = 0.0;
    double high = 0.12 * rig->scale;
    if (knee_past_toes(side, foot, toward, pelvis_xz, height + high, pelvis_quat, rig) >
        allowed) {
      raise = taichi_max(raise, high * weight);
      continue;
    }
    for (int step = 0; step <= 13; step++) {
      double middle = (low + high) / 2.0;
      if (knee_past_toes(side, foot, toward, pelvis_xz, height + middle, pelvis_quat,
                         rig) > allowed) {
        low = middle;
      } else {
        high = middle;
      }
    }
    raise = taichi_max(raise, high * weight);
  }
  return height + raise;
}

/* Where a foot bears weight: its middle when flat, its heel or ball when
   it stands on one, reached over `ramp` of pitch. */
static TaiChiVec3 support(const PlacedFoot *foot, double ramp, double scale) {
  TaiChiVec3 middle =
      taichi_add_scaled3(taichi_flat3(foot->ankle), foot->forward, 0.03 * scale);
  TaiChiVec3 contact =
      foot->pitch >= 0.0 ? taichi_flat3(foot->heel) : taichi_flat3(foot->ball);
  return taichi_lerp3(middle, contact,
                      taichi_smooth_ramp(fabs(foot->pitch), 0.0, ramp));
}

typedef struct {
  double yaw;
  double pitch;
} Gaze;

/* Yaw and pitch of a gaze, given the solved body so far. */
static Gaze gaze_angles(TaiChiLook look, double chest_yaw, TaiChiVec3 head_base,
                        const TaiChiVec3 *palms) {
  Gaze result = {0.0, 0.0};
  if (look.kind == TAICHI_LOOK_AHEAD) {
    result.yaw = chest_yaw;
    return result;
  }
  if (look.kind == TAICHI_LOOK_LEFT_HAND || look.kind == TAICHI_LOOK_RIGHT_HAND) {
    int hand = look.kind == TAICHI_LOOK_LEFT_HAND ? 0 : 1;
    TaiChiVec3 to_hand = taichi_sub3(palms[hand], head_base);
    double horizontal = taichi_hypot(to_hand.x, to_hand.z);
    double yaw = atan2(to_hand.x, to_hand.z);
    while (yaw - chest_yaw > TAICHI_PI) {
      yaw -= 2.0 * TAICHI_PI;
    }
    while (yaw - chest_yaw < -TAICHI_PI) {
      yaw += 2.0 * TAICHI_PI;
    }
    /* Eyes follow the hand; the head turns most of the way and does not
       drop all the way to a low hand. */
    double relative = taichi_clamp((yaw - chest_yaw) * 0.85, -65.0 * TAICHI_DEGREE,
                                   65.0 * TAICHI_DEGREE);
    double pitch = atan2(-to_hand.y, taichi_max(horizontal, 0.05)) * 0.6 +
                   look.pitch * TAICHI_DEGREE;
    result.yaw = chest_yaw + relative + look.yaw * TAICHI_DEGREE;
    result.pitch = taichi_clamp(pitch, -25.0 * TAICHI_DEGREE, 45.0 * TAICHI_DEGREE);
    return result;
  }
  result.yaw = chest_yaw + look.yaw * TAICHI_DEGREE;
  result.pitch = look.pitch * TAICHI_DEGREE;
  return result;
}

static TaiChiVec3 chest_local(int side, double x, double y, double z,
                              TaiChiQuat chest_quat) {
  return taichi_rotate(taichi_v3(x * side_sign(side), y, z), chest_quat);
}

static TaiChiSolved solve_body(const TaiChiPose *pose, const TaiChiRig *rig,
                               TaiChiVec3 correction) {
  TaiChiSolved solved;
  double scale = rig->scale;
  FootPose foot_poses[2];
  PlacedFoot feet[2];
  for (int side = 0; side < 2; side++) {
    foot_poses[side] = foot_pose_of(pose, side);
    feet[side] = place_foot(foot_poses[side], rig);
  }

  /* Pelvis: over the weighted support point of the feet. */
  double load = taichi_clamp(pose->channels[TAICHI_LOAD], 0.0, 1.0);
  double light_share = load < 0.5 ? load : 1.0 - load;
  double flat_ramp =
      (3.5 + 4.5 * taichi_smooth_ramp(light_share, 0.015, 0.11)) * TAICHI_DEGREE;
  double facing = pose->channels[TAICHI_FACING];
  TaiChiVec3 pelvis_xz =
      taichi_add3(taichi_scale3(support(&feet[0], flat_ramp, scale), load),
                  taichi_scale3(support(&feet[1], flat_ramp, scale), 1.0 - load));
  pelvis_xz = taichi_add_scaled3(pelvis_xz, forward_of(facing),
                                 pose->channels[TAICHI_SHIFT_FORWARD] * scale);
  pelvis_xz = taichi_add_scaled3(pelvis_xz, left_of(facing),
                                 pose->channels[TAICHI_SHIFT_SIDE] * scale);
  TaiChiVec3 balance_target = pelvis_xz;
  pelvis_xz = taichi_add3(pelvis_xz, correction);
  double hip_yaw = facing + pose->channels[TAICHI_HIPS];
  double chest_yaw = facing + pose->channels[TAICHI_CHEST];
  double lean = pose->channels[TAICHI_LEAN];
  double bend = pose->channels[TAICHI_BEND];
  TaiChiQuat pelvis_quat = body_quat(hip_yaw, lean * 0.4, bend * 0.3);
  double target_height = rig->pelvis_height - pose->channels[TAICHI_SINK] * scale;
  int raised[2] = {0, 0};
  for (int side = 0; side < 2; side++) {
    double share = side == 0 ? load : 1.0 - load;
    PlacedFoot heel;
    if (raise_heel_to_reach(side, foot_poses[side], share, pelvis_xz, target_height,
                            pelvis_quat, facing, rig, &heel)) {
      feet[side] = heel;
      raised[side] = 1;
    }
  }
  if (raised[0] || raised[1]) {
    /* A raised heel hands its weight to the ball over a wider pitch, so the
       pelvis follows it smoothly. */
    TaiChiVec3 moved = taichi_v3(0.0, 0.0, 0.0);
    TaiChiVec3 before = taichi_v3(0.0, 0.0, 0.0);
    for (int side = 0; side < 2; side++) {
      double share = side == 0 ? load : 1.0 - load;
      double ramp = raised[side] ? 14.0 * TAICHI_DEGREE : flat_ramp;
      PlacedFoot unraised = place_foot(foot_poses[side], rig);
      moved = taichi_add_scaled3(moved, support(&feet[side], ramp, scale), share);
      before = taichi_add_scaled3(before, support(&unraised, flat_ramp, scale), share);
    }
    TaiChiVec3 offset = taichi_sub3(moved, before);
    pelvis_xz = taichi_add3(pelvis_xz, offset);
    balance_target = taichi_add3(balance_target, offset);
  }
  double knee_safe = knee_safe_pelvis_height(target_height, pelvis_xz, pelvis_quat,
                                             feet, foot_poses, load, facing, rig);
  double pelvis_height =
      reachable_pelvis_height(knee_safe, pelvis_xz, pelvis_quat, feet, foot_poses, rig);
  TaiChiVec3 pelvis = taichi_v3(pelvis_xz.x, pelvis_height, pelvis_xz.z);
  solved.pelvis = pelvis;
  solved.pelvis_quat = pelvis_quat;
  solved.balance_target = balance_target;
  solved.load = load;

  /* Spine: twist, lean and bend spread over three pieces. */
  static const double twist_share[3] = {0.3, 0.65, 1.0};
  static const double lean_share[3] = {0.6, 0.85, 1.0};
  static const double bend_share[3] = {0.5, 0.8, 1.0};
  TaiChiVec3 origin = pelvis;
  TaiChiQuat chest_quat = taichi_identity();
  for (int index = 0; index < 3; index++) {
    double yaw = hip_yaw + (chest_yaw - hip_yaw) * twist_share[index];
    TaiChiQuat quat =
        body_quat(yaw, lean * lean_share[index], bend * bend_share[index]);
    if (index == 1) {
      solved.spine1 = origin;
    }
    if (index == 2) {
      solved.chest = origin;
      chest_quat = quat;
    }
    origin = taichi_add3(origin,
                         taichi_rotate(taichi_v3(0.0, rig->spine[index], 0.0), quat));
  }
  solved.chest_quat = chest_quat;
  TaiChiVec3 neck_base = origin;
  solved.neck_base = neck_base;
  TaiChiVec3 shoulder_center = taichi_add3(
      neck_base, taichi_rotate(taichi_v3(0.0, -rig->shoulder_drop, 0.0), chest_quat));
  solved.shoulder_center = shoulder_center;

  /* Arms. */
  for (int side = 0; side < 2; side++) {
    int hand = hand_base(side);
    int shape = foot_base(side) + TAICHI_FOOT_SHAPE;
    int at = hand + TAICHI_HAND_AT;
    int palm_at = hand + TAICHI_HAND_PALM;
    int fingers_at = hand + TAICHI_HAND_FINGERS;
    int elbow_at = hand + TAICHI_HAND_ELBOW;
    const double *channels = pose->channels;
    TaiChiVec3 palm = taichi_add_scaled3(
        shoulder_center,
        chest_local(side, channels[at], channels[at + 1], channels[at + 2], chest_quat),
        scale);
    TaiChiVec3 fingers = taichi_normalize3(
        chest_local(side, channels[fingers_at], channels[fingers_at + 1],
                    channels[fingers_at + 2], chest_quat));
    TaiChiVec3 palm_normal =
        taichi_normalize3(chest_local(side, channels[palm_at], channels[palm_at + 1],
                                      channels[palm_at + 2], chest_quat));
    TaiChiQuat hand_quat = frame_quat(taichi_scale3(fingers, -1.0), palm_normal,
                                      chest_local(side, 0.0, 0.0, 1.0, chest_quat));
    TaiChiVec3 hand_y = taichi_axis(hand_quat, 0.0, 1.0, 0.0);
    TaiChiVec3 hand_z = taichi_axis(hand_quat, 0.0, 0.0, 1.0);
    double hook_share = channels[shape + 2];
    double palm_offset = rig->palm_offset * (1.0 - 0.45 * hook_share);
    TaiChiVec3 wrist_target = taichi_add_scaled3(
        taichi_add_scaled3(palm, hand_y, palm_offset), hand_z, -0.008 * rig->height);
    double sign = side_sign(side);
    TaiChiVec3 shoulder_rest = taichi_add3(
        shoulder_center, taichi_rotate(taichi_v3(sign * rig->shoulder_half_width, 0.0,
                                                 -0.004 * rig->height),
                                       chest_quat));
    /* Long reaches draw the shoulder a little toward the hand. */
    double reach = taichi_distance3(wrist_target, shoulder_rest);
    double excess = taichi_max(0.0, reach - rig->arm_length * 0.92);
    TaiChiVec3 shoulder = taichi_add_scaled3(
        shoulder_rest, taichi_normalize3(taichi_sub3(wrist_target, shoulder_rest)),
        taichi_min(excess * 0.4, 0.03 * rig->height));
    TaiChiVec3 pole = chest_local(side, channels[elbow_at], channels[elbow_at + 1],
                                  channels[elbow_at + 2], chest_quat);
    TwoBone arm = solve_two_bone(shoulder, wrist_target, rig->upper_arm, rig->fore_arm,
                                 pole, 1.0);
    solved.shoulders[side] = shoulder;
    solved.elbows[side] = arm.middle;
    solved.wrists[side] = arm.end;
    solved.hand_quats[side] = hand_quat;
    solved.palms[side] = taichi_add_scaled3(
        taichi_add_scaled3(arm.end, hand_y, -palm_offset), hand_z, 0.008 * rig->height);
    for (int part = 0; part < 3; part++) {
      solved.hand_shapes[side][part] = channels[shape + part];
    }
  }

  /* Neck and head. */
  TaiChiVec3 head_base = taichi_add3(
      neck_base,
      taichi_rotate(taichi_v3(0.0, rig->neck + 0.06 * rig->height, 0.03 * rig->height),
                    chest_quat));
  Gaze look_from = gaze_angles(pose->look_from, chest_yaw, head_base, solved.palms);
  Gaze look_to = gaze_angles(pose->look_to, chest_yaw, head_base, solved.palms);
  double blend = pose->look_blend;
  double head_yaw = look_from.yaw + (look_to.yaw - look_from.yaw) * blend;
  /* The head stays near level when the torso leans: it keeps a third of
     the lean. */
  double head_pitch =
      look_from.pitch + (look_to.pitch - look_from.pitch) * blend + lean * 0.35;
  TaiChiQuat head_quat = body_quat(head_yaw, head_pitch, bend * 0.5);
  TaiChiQuat neck_quat = taichi_slerp(chest_quat, head_quat, 0.5);
  TaiChiVec3 head_pivot =
      taichi_add3(neck_base, taichi_rotate(taichi_v3(0.0, rig->neck, 0.0), neck_quat));
  solved.head_quat = head_quat;
  solved.head_center = taichi_add3(
      head_pivot,
      taichi_rotate(taichi_v3(0.0, 0.065 * rig->height, 0.012 * rig->height),
                    head_quat));
  solved.head_top = taichi_add3(
      head_pivot, taichi_rotate(taichi_v3(0.0, rig->head_height, 0.0), head_quat));

  /* Legs: knees track over the toes. */
  double min_ankle_distance =
      sqrt(rig->thigh * rig->thigh + rig->shin * rig->shin +
           2.0 * rig->thigh * rig->shin * cos(126.0 * TAICHI_DEGREE));
  for (int side = 0; side < 2; side++) {
    const PlacedFoot *foot = &feet[side];
    TaiChiVec3 hip = taichi_add3(pelvis, hip_offset(side, pelvis_quat, rig));
    /* Ease an airborne ankle away from its hip when the knee folds too
       far. Grounded contacts stay anchored while the pelvis handles their
       reach. */
    double lift = foot_poses[side].lift;
    TaiChiVec3 outward = taichi_sub3(foot->ankle, hip);
    double distance = taichi_length3(outward);
    double shortfall = min_ankle_distance - distance;
    double push = shortfall * taichi_smooth_ramp(shortfall, 0.0, 0.008 * scale) *
                  taichi_smooth_ramp(lift, 0.02, 0.12);
    TaiChiVec3 direction = distance > 0.00000001
                               ? taichi_scale3(outward, 1.0 / distance)
                               : taichi_v3(0.0, -1.0, 0.0);
    TaiChiVec3 target = taichi_add_scaled3(foot->ankle, direction, push);
    TwoBone leg =
        solve_two_bone(hip, target, rig->thigh, rig->shin, leg_pole(foot, side),
                       taichi_smooth_ramp(lift, 0.0, 0.03));
    /* If the leg could not reach, the foot hangs from the real ankle. */
    TaiChiVec3 offset = taichi_sub3(leg.end, foot->ankle);
    solved.hips[side] = hip;
    solved.knees[side] = leg.middle;
    solved.ankles[side] = leg.end;
    solved.heels[side] = taichi_add3(foot->heel, offset);
    solved.balls[side] = taichi_add3(foot->ball, offset);
    solved.toes[side] = taichi_add3(foot->toe_tip, offset);
    solved.foot_quats[side] = foot->quat;
    solved.toes_quats[side] = foot->toes_quat;
  }

  /* A rough centre of mass: pelvis weighted with the trunk and head. */
  TaiChiVec3 com = taichi_scale3(pelvis, 0.55);
  com = taichi_add_scaled3(com, shoulder_center, 0.3);
  com = taichi_add_scaled3(com, solved.head_center, 0.08);
  com = taichi_add_scaled3(com, taichi_add3(solved.knees[0], solved.knees[1]), 0.035);
  solved.com = com;
  return solved;
}

/* Solves a sampled pose. The pelvis is placed so that the centre of mass,
   not just the pelvis, sits over the weighted point between the feet. */
TaiChiSolved taichi_solve_pose(const TaiChiPose *pose, const TaiChiRig *rig) {
  TaiChiSolved first = solve_body(pose, rig, taichi_v3(0.0, 0.0, 0.0));
  TaiChiVec3 correction = taichi_flat3(taichi_sub3(first.balance_target, first.com));
  if (taichi_length3(correction) < 0.0001) {
    return first;
  }
  return solve_body(pose, rig, correction);
}
