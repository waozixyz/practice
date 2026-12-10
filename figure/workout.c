#include "workout.h"
#include "solve.h"

#include <stdbool.h>

#define WORKOUT_HEIGHT 1.65
#define WORKOUT_WALL_OFFSET (-0.29)
#define WORKOUT_BENCH_TOP 0.42
#define WORKOUT_WORK_MS 30000
#define WORKOUT_REST_MS 10000
#define WORKOUT_SIDE_SWITCH_MS (WORKOUT_WORK_MS / 2)

enum {
  WORKOUT_JUMPING_JACKS,
  WORKOUT_WALL_SIT,
  WORKOUT_PUSH_UPS,
  WORKOUT_CRUNCHES,
  WORKOUT_STEP_UPS,
  WORKOUT_SQUATS,
  WORKOUT_TRICEPS_DIPS,
  WORKOUT_PLANK,
  WORKOUT_HIGH_KNEES,
  WORKOUT_LUNGES,
  WORKOUT_PUSH_UP_ROTATION,
  WORKOUT_SIDE_PLANK,
  WORKOUT_STEP_JACKS,
  WORKOUT_MINI_SQUATS,
  WORKOUT_HEEL_RAISES,
  WORKOUT_EASY_MARCH,
  WORKOUT_SIDE_REACHES,
  WORKOUT_BACK_TAPS
};

enum { WORKOUT_AT_ARM, WORKOUT_AT_WORLD, WORKOUT_AT_PELVIS, WORKOUT_AT_HEAD };

enum {
  WORKOUT_CUSTOM_ORDINARY,
  WORKOUT_CUSTOM_LEFT,
  WORKOUT_CUSTOM_RIGHT,
  WORKOUT_CUSTOM_SHALLOW
};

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

static bool workout_gentle_exercise(int exercise) {
  return exercise >= WORKOUT_STEP_JACKS && exercise < WORKOUT_MOVE_COUNT;
}

static FootPose workout_step_foot(FootPose from, FootPose to, double u,
                                  const TaiChiRig *rig);

typedef struct {
  WorkoutPose pose;
  int hold_ms;
  int move_ms;
} WorkoutKey;

// --- Building poses --------------------------------------------------------------

static void workout_feet(WorkoutPose *pose, double x, double z, double yaw,
                         double pitch, double lift);

static WorkoutPose workout_standing(void) {
  WorkoutPose pose = {0};
  pose.pelvis = taichi_v3(0.0, 0.893, 0.0);
  for (int side = 0; side < 2; side++) {
    pose.hands[side].mode = WORKOUT_AT_ARM;
    pose.hands[side].at = taichi_v3(5.0, 60.0, 0.985);
    pose.hands[side].pole = taichi_v3(0.2, 0.0, -1.0);
    pose.knees[side] = taichi_v3(0.1, 0.0, 1.0);
  }
  workout_feet(&pose, 0.09, 0.0, 5.0, 0.0, 0.0);
  return pose;
}

static void workout_body(WorkoutPose *pose, double x, double y, double z, double yaw,
                         double lean, double bend, double twist, double curl,
                         double head) {
  pose->pelvis = taichi_v3(x, y, z);
  pose->yaw = yaw;
  pose->lean = lean;
  pose->bend = bend;
  pose->twist = twist;
  pose->curl = curl;
  pose->head = head;
}

static void workout_hand_at(WorkoutPose *pose, int side, int mode, double x, double y,
                            double z) {
  pose->hands[side].mode = mode;
  pose->hands[side].at = taichi_v3(x, y, z);
}

// Both hands alike: an arm aim for each, or points mirrored across her
// middle.
static void workout_hands_at(WorkoutPose *pose, int mode, double x, double y,
                             double z) {
  workout_hand_at(pose, 0, mode, x, y, z);
  workout_hand_at(pose, 1, mode, (mode == WORKOUT_AT_ARM ? x : -x), y, z);
}

static void workout_elbows(WorkoutPose *pose, double x, double y, double z) {
  pose->hands[0].pole = taichi_v3(x, y, z);
  pose->hands[1].pole = taichi_v3(x, y, z);
}

static void workout_flat_hands(WorkoutPose *pose, double flat) {
  pose->hands[0].flat = flat;
  pose->hands[1].flat = flat;
}

static void workout_foot(WorkoutPose *pose, int side, double x, double z, double yaw,
                         double pitch, double lift) {
  pose->feet[side] =
      (FootPose){.x = x, .z = z, .yaw = yaw, .pitch = pitch, .lift = lift};
}

// Both feet mirrored across her middle.
static void workout_feet(WorkoutPose *pose, double x, double z, double yaw,
                         double pitch, double lift) {
  workout_foot(pose, 0, x, z, yaw, pitch, lift);
  workout_foot(pose, 1, -x, z, -yaw, pitch, lift);
}

static void workout_knees(WorkoutPose *pose, double x, double y, double z) {
  pose->knees[0] = taichi_v3(x, y, z);
  pose->knees[1] = taichi_v3(x, y, z);
}

// The same pose on her other side.
static WorkoutPose workout_mirror(WorkoutPose pose) {
  WorkoutPose mirrored = pose;
  mirrored.pelvis.x = -pose.pelvis.x;
  mirrored.yaw = -pose.yaw;
  mirrored.bend = -pose.bend;
  mirrored.twist = -pose.twist;
  for (int side = 0; side < 2; side++) {
    int other = 1 - side;
    mirrored.hands[side] = pose.hands[other];
    if (pose.hands[other].mode != WORKOUT_AT_ARM) {
      mirrored.hands[side].at.x = -pose.hands[other].at.x;
    }
    mirrored.feet[side] = pose.feet[other];
    mirrored.feet[side].x = -pose.feet[other].x;
    mirrored.feet[side].yaw = -pose.feet[other].yaw;
    mirrored.knees[side] = pose.knees[other];
  }
  return mirrored;
}

static WorkoutKey workout_key_of(WorkoutPose pose, int hold_ms, int move_ms) {
  return (WorkoutKey){.pose = pose, .hold_ms = hold_ms, .move_ms = move_ms};
}

// --- The exercises ---------------------------------------------------------------

static int workout_key_count(int exercise) {
  if (workout_gentle_exercise(exercise)) {
    return (exercise == WORKOUT_MINI_SQUATS || exercise == WORKOUT_HEEL_RAISES ? 2 : 4);
  }
  if (exercise == WORKOUT_WALL_SIT || exercise == WORKOUT_PLANK) {
    return 1;
  }
  if (exercise == WORKOUT_STEP_UPS || exercise == WORKOUT_LUNGES) {
    return 4;
  }
  if (exercise == WORKOUT_PUSH_UP_ROTATION) {
    return 8;
  }
  return 2;
}

// Push-ups: hands under the shoulders, the body straight from heels to head.
static WorkoutPose workout_push_up(bool down) {
  WorkoutPose pose = workout_standing();
  // The VRM's arms are shorter than the motion rig's. Keep both keyed
  // shoulder heights within the avatar's reach of the planted wrists.
  if (down) {
    workout_body(&pose, 0.0, 0.215, 0.0, 0.0, 85.0, 0.0, 0.0, 0.0, -8.0);
  } else {
    workout_body(&pose, 0.0, 0.345, 0.0, 0.0, 74.0, 0.0, 0.0, 0.0, -12.0);
  }
  workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.2, 0.035, 0.43);
  workout_elbows(&pose, 0.55, -0.7, -0.35);
  workout_flat_hands(&pose, 1.0);
  // Keep the toes behind the hips so the knees stay clear of the floor.
  workout_feet(&pose, 0.09, -0.985, 0.0, -75.0, 0.0);
  return pose;
}

// Turned from the top of a push-up onto one hand, the other arm raised to
// the ceiling: `side` is the hand she stays on.
static WorkoutPose workout_rotation(int side) {
  WorkoutPose pose = workout_push_up(false);
  // Stack the supporting shoulder above the same palm as the body rolls.
  workout_body(&pose, 0.08, 0.464, -0.02, 0.0, 74.0, 0.0, -90.0, 0.0, -6.0);
  workout_hand_at(&pose, 1, WORKOUT_AT_ARM, 180.0, 90.0, 0.99);
  pose.hands[1].flat = 0.0;
  workout_foot(&pose, 0, 0.0, -0.98, 0.0, -20.0, 0.0);
  workout_foot(&pose, 1, -0.02, -0.96, 0.0, -20.0, 0.1);
  if (side == 0) {
    return pose;
  }
  return workout_mirror(pose);
}

// The side plank on her right hand, raised, or with her hips let down.
static WorkoutPose workout_side_plank(bool raised) {
  WorkoutPose pose = workout_standing();
  if (raised) {
    workout_body(&pose, -0.13, 0.5, 0.0, 0.0, 0.0, -66.0, 0.0, 0.0, 0.0);
    workout_hand_at(&pose, 0, WORKOUT_AT_WORLD, -0.47, 1.35, 0.0);
  } else {
    workout_body(&pose, -0.16, 0.33, 0.0, 0.0, 0.0, -76.0, 0.0, 0.0, 6.0);
    workout_hand_at(&pose, 0, WORKOUT_AT_PELVIS, 0.17, 0.05, 0.0);
  }
  workout_hand_at(&pose, 1, WORKOUT_AT_WORLD, -0.6, 0.035, 0.0);
  pose.hands[1].flat = 1.0;
  workout_foot(&pose, 1, 0.59, 0.0, 0.0, 0.0, 0.0);
  workout_foot(&pose, 0, 0.66, 0.0, 0.0, 0.0, 0.16);
  return pose;
}

// Rolling over to the other side plank carries her this far toward the
// way she first faced: the foot she rolls over turns on its ball, so the
// balls of her feet stay where they touch down.
#define WORKOUT_SIDE_ROLL_SHIFT 0.436

// Halfway through rolling from one side plank to the other: a straight
// plank face down on her hands and toes, head still toward the same end,
// her right ball where it was on her side and her left beside it.
static WorkoutPose workout_side_plank_roll(TaiChiRig *rig) {
  WorkoutPose pose = workout_standing();
  workout_body(&pose, -0.16, 0.38, 0.218, -90.0, 69.0, 0.0, 0.0, 0.0, -10.0);
  workout_hand_at(&pose, 0, WORKOUT_AT_WORLD, -0.6, 0.035, 0.388);
  workout_hand_at(&pose, 1, WORKOUT_AT_WORLD, -0.6, 0.035, 0.048);
  workout_flat_hands(&pose, 1.0);
  workout_foot(&pose, 0, 0.59 + rig->ball, WORKOUT_SIDE_ROLL_SHIFT - rig->ball, 0.0,
               -75.0, 0.0);
  workout_foot(&pose, 1, 0.59 + rig->ball, rig->ball, 0.0, -75.0, 0.0);
  return pose;
}

// The same pose on her other side, reached by rolling over face down: her
// head stays toward the same end, she faces the other way and she has
// moved by the roll.
static WorkoutPose workout_rolled(WorkoutPose pose) {
  WorkoutPose rolled = workout_mirror(pose);
  rolled.pelvis.x = pose.pelvis.x;
  rolled.pelvis.z = WORKOUT_SIDE_ROLL_SHIFT - pose.pelvis.z;
  rolled.yaw = 180.0 - pose.yaw;
  for (int side = 0; side < 2; side++) {
    int other = 1 - side;
    if (pose.hands[other].mode == WORKOUT_AT_WORLD) {
      rolled.hands[side].at.x = pose.hands[other].at.x;
      rolled.hands[side].at.z = WORKOUT_SIDE_ROLL_SHIFT - pose.hands[other].at.z;
    }
    rolled.feet[side].x = pose.feet[other].x;
    rolled.feet[side].z = WORKOUT_SIDE_ROLL_SHIFT - pose.feet[other].z;
  }
  return rolled;
}

// The beginner circuit keeps the torso upright. Alternating moves pass
// through a two-foot stance before transferring weight to the other foot.
static WorkoutKey workout_gentle_keyframe(int exercise, int index) {
  WorkoutPose pose = workout_standing();
  if (exercise == WORKOUT_MINI_SQUATS) {
    workout_feet(&pose, 0.13, 0.0, 10.0, 0.0, 0.0);
    if (index == 1) {
      workout_body(&pose, 0.0, 0.772, -0.061, 0.0, 14.0, 0.0, 0.0, 0.0, -9.0);
      workout_hands_at(&pose, WORKOUT_AT_ARM, 75.0, 8.0, 0.97);
      workout_knees(&pose, 0.2, 0.0, 1.0);
    }
    return workout_key_of(pose, 200, 1200);
  }
  if (exercise == WORKOUT_HEEL_RAISES) {
    if (index == 1) {
      pose.pelvis.y = 0.927;
      pose.pelvis.z = 0.035;
      workout_feet(&pose, 0.09, 0.0, 5.0, -18.0, 0.0);
    }
    return workout_key_of(pose, 250, 1050);
  }
  if (exercise == WORKOUT_SIDE_REACHES) {
    workout_feet(&pose, 0.15, 0.0, 6.0, 0.0, 0.0);
  }
  if (index % 2 == 0) {
    return workout_key_of(pose, 60, 780);
  }
  if (exercise == WORKOUT_STEP_JACKS) {
    pose.pelvis.x = 0.063;
    workout_foot(&pose, 0, 0.285, 0.0, 9.0, 0.0, 0.0);
    workout_hands_at(&pose, WORKOUT_AT_ARM, 72.0, 85.0, 0.97);
  } else if (exercise == WORKOUT_EASY_MARCH) {
    pose.pelvis.x = -0.057;
    workout_foot(&pose, 0, 0.09, 0.092, 5.0, 2.0, 0.103);
    workout_hand_at(&pose, 0, WORKOUT_AT_ARM, -14.0, 23.0, 0.94);
    workout_hand_at(&pose, 1, WORKOUT_AT_ARM, 30.0, 16.0, 0.88);
  } else if (exercise == WORKOUT_SIDE_REACHES) {
    pose.bend = 8.0;
    workout_hand_at(&pose, 0, WORKOUT_AT_ARM, 83.0, 88.0, 0.99);
  } else {
    pose.pelvis.x = -0.058;
    pose.lean = 5.0;
    workout_foot(&pose, 0, 0.1, -0.18, 5.0, -14.0, 0.0);
    workout_hands_at(&pose, WORKOUT_AT_ARM, 22.0, 22.0, 0.89);
  }
  return workout_key_of((index == 1 ? pose : workout_mirror(pose)), 120, 780);
}

static WorkoutKey workout_keyframe(int exercise, int index) {
  if (workout_gentle_exercise(exercise)) {
    return workout_gentle_keyframe(exercise, index);
  }
  WorkoutPose pose = workout_standing();
  if (exercise == WORKOUT_JUMPING_JACKS) {
    if (index == 0) {
      workout_hands_at(&pose, WORKOUT_AT_ARM, 10.0, 88.0, 0.985);
      workout_feet(&pose, 0.075, 0.0, 5.0, 0.0, 0.0);
      return workout_key_of(pose, 100, 600);
    }
    pose.pelvis.y = 0.872;
    workout_hands_at(&pose, WORKOUT_AT_ARM, 168.0, 92.0, 0.99);
    workout_feet(&pose, 0.3, 0.0, 16.0, 0.0, 0.0);
    // A jack every 1.4 seconds, a pace one can keep for half a minute.
    return workout_key_of(pose, 100, 600);
  }
  if (exercise == WORKOUT_WALL_SIT) {
    workout_body(&pose, 0.0, 0.52, WORKOUT_WALL_OFFSET - 0.1, 0.0, 0.0, 0.0, 0.0, 0.0,
                 -4.0);
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.15, 0.565, WORKOUT_WALL_OFFSET + 0.2);
    workout_flat_hands(&pose, 1.0);
    workout_feet(&pose, 0.12, WORKOUT_WALL_OFFSET + 0.29, 6.0, 0.0, 0.0);
    return workout_key_of(pose, 4000, 0);
  }
  if (exercise == WORKOUT_PUSH_UPS) {
    return workout_key_of(workout_push_up(index == 1), (index == 0 ? 250 : 120), 850);
  }
  if (exercise == WORKOUT_CRUNCHES) {
    workout_body(&pose, 0.0, 0.1, 0.0, 0.0, -90.0, 0.0, 0.0, (index == 0 ? 0.0 : 38.0),
                 (index == 0 ? 10.0 : 16.0));
    workout_hands_at(&pose, WORKOUT_AT_ARM, (index == 0 ? 22.0 : 38.0), 6.0, 0.98);
    workout_feet(&pose, 0.1, 0.47, 4.0, 0.0, 0.0);
    workout_knees(&pose, 0.08, 0.0, 1.0);
    return workout_key_of(pose, (index == 0 ? 300 : 250), 850);
  }
  if (exercise == WORKOUT_STEP_UPS) {
    // Up with the right foot, then the left, and down the same way.
    if (index == 0) {
      pose.pelvis.z = -0.05;
      workout_feet(&pose, 0.09, -0.05, 4.0, 0.0, 0.0);
    } else if (index == 1) {
      workout_body(&pose, 0.0, 0.93, 0.1, 0.0, 12.0, 0.0, 0.0, 0.0, -10.0);
      workout_foot(&pose, 0, 0.09, -0.05, 4.0, -28.0, 0.0);
      workout_foot(&pose, 1, -0.09, 0.42, -4.0, 0.0, WORKOUT_BENCH_TOP);
      workout_hand_at(&pose, 0, WORKOUT_AT_ARM, 22.0, 10.0, 0.9);
      workout_hand_at(&pose, 1, WORKOUT_AT_ARM, -18.0, 20.0, 0.92);
    } else if (index == 2) {
      workout_body(&pose, 0.0, 0.893 + WORKOUT_BENCH_TOP, 0.44, 0.0, 0.0, 0.0, 0.0, 0.0,
                   0.0);
      workout_feet(&pose, 0.09, 0.45, 4.0, 0.0, WORKOUT_BENCH_TOP);
    } else {
      workout_body(&pose, 0.0, 0.93, 0.12, 0.0, 6.0, 0.0, 0.0, 0.0, -10.0);
      workout_foot(&pose, 0, 0.09, 0.45, 4.0, 0.0, WORKOUT_BENCH_TOP);
      workout_foot(&pose, 1, -0.09, -0.05, -4.0, -10.0, 0.0);
      workout_hand_at(&pose, 0, WORKOUT_AT_ARM, -15.0, 20.0, 0.92);
      workout_hand_at(&pose, 1, WORKOUT_AT_ARM, 18.0, 10.0, 0.9);
    }
    return workout_key_of(pose, 120, 520);
  }
  if (exercise == WORKOUT_SQUATS) {
    // Straight arms reach ahead at shoulder height for balance, standing
    // and at the bottom. Aims are in the chest's frame, so the bottom's
    // raise adds her lean and curl (38 + 6 degrees) to stay level. The
    // solver draws the shoulder toward a long reach, so aiming past the
    // arm's length keeps the elbows straight.
    workout_hands_at(&pose, WORKOUT_AT_ARM, 90.0, 2.0, 1.12);
    workout_elbows(&pose, 0.3, -1.0, 0.0);
    if (index == 1) {
      workout_body(&pose, 0.0, 0.5, -0.22, 0.0, 38.0, 0.0, 0.0, 6.0, -26.0);
      workout_hands_at(&pose, WORKOUT_AT_ARM, 134.0, 2.0, 1.12);
      workout_knees(&pose, 0.25, 0.0, 1.0);
    }
    workout_feet(&pose, 0.13, 0.0, 10.0, 0.0, 0.0);
    return workout_key_of(pose, 150, 950);
  }
  if (exercise == WORKOUT_TRICEPS_DIPS) {
    if (index == 0) {
      workout_body(&pose, 0.0, 0.535, -0.21, 0.0, -5.0, 0.0, 0.0, 0.0, 0.0);
    } else {
      workout_body(&pose, 0.0, 0.34, -0.19, 0.0, -5.0, 0.0, 0.0, 0.0, 4.0);
    }
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.17, WORKOUT_BENCH_TOP + 0.035, -0.27);
    workout_elbows(&pose, 0.1, 0.0, -1.0);
    workout_flat_hands(&pose, 1.0);
    workout_feet(&pose, 0.12, 0.3, 4.0, 0.0, 0.0);
    return workout_key_of(pose, 200, 850);
  }
  if (exercise == WORKOUT_PLANK) {
    workout_body(&pose, 0.0, 0.256, 0.0, 0.0, 83.0, 0.0, 0.0, 0.0, -14.0);
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.11, 0.045, 0.66);
    workout_elbows(&pose, 0.1, -0.3, 1.0);
    workout_flat_hands(&pose, 1.0);
    workout_feet(&pose, 0.09, -0.995, 0.0, -75.0, 0.0);
    return workout_key_of(pose, 4000, 0);
  }
  if (exercise == WORKOUT_HIGH_KNEES) {
    workout_body(&pose, 0.0, 0.915, 0.0, 0.0, -3.0, 0.0, 0.0, 0.0, 0.0);
    workout_elbows(&pose, 0.1, -0.4, -1.0);
    workout_foot(&pose, 0, 0.09, -0.02, 5.0, -18.0, 0.0);
    workout_foot(&pose, 1, -0.09, 0.24, -5.0, -25.0, 0.3);
    workout_hand_at(&pose, 0, WORKOUT_AT_ARM, 55.0, 5.0, 0.62);
    workout_hand_at(&pose, 1, WORKOUT_AT_ARM, -35.0, 10.0, 0.7);
    if (index == 1) {
      pose = workout_mirror(pose);
    }
    return workout_key_of(pose, 0, 300);
  }
  if (exercise == WORKOUT_LUNGES) {
    workout_hands_at(&pose, WORKOUT_AT_PELVIS, 0.165, 0.07, 0.0);
    workout_elbows(&pose, 0.6, 0.0, -0.8);
    if (index == 1 || index == 3) {
      workout_body(&pose, 0.0, 0.52, -0.03, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
      workout_foot(&pose, 1, -0.1, 0.42, -4.0, 0.0, 0.0);
      workout_foot(&pose, 0, 0.1, -0.48, 4.0, -45.0, 0.0);
      if (index == 3) {
        pose = workout_mirror(pose);
      }
    } else {
      workout_feet(&pose, 0.09, 0.0, 4.0, 0.0, 0.0);
    }
    return workout_key_of(pose, 150, 650);
  }
  if (exercise == WORKOUT_PUSH_UP_ROTATION) {
    // Down and up, turn onto the left hand, back, down and up, turn onto
    // the right hand.
    if (index == 3) {
      return workout_key_of(workout_rotation(0), 450, 850);
    }
    if (index == 7) {
      return workout_key_of(workout_rotation(1), 450, 850);
    }
    int down = index == 1 || index == 5;
    return workout_key_of(workout_push_up(down), (down ? 100 : 150), 800);
  }
  return workout_key_of(workout_side_plank(index == 1), 0, 900);
}

// --- Props -------------------------------------------------------------------------
typedef struct {
  bool bench;
  double bench_near;
  double bench_far;
  bool wall;
  double wall_at;
} WorkoutProp;

static WorkoutProp workout_prop_for(int exercise) {
  WorkoutProp prop = {0};
  if (exercise == WORKOUT_STEP_UPS) {
    prop.bench = true;
    prop.bench_near = 0.22;
    prop.bench_far = 0.72;
  } else if (exercise == WORKOUT_TRICEPS_DIPS) {
    prop.bench = true;
    prop.bench_near = -0.24;
    prop.bench_far = -0.74;
  } else if (exercise == WORKOUT_WALL_SIT) {
    prop.wall = true;
    prop.wall_at = WORKOUT_WALL_OFFSET - 0.225;
  }
  return prop;
}

// --- Playing a loop --------------------------------------------------------------

static double workout_lerp_angle(double a, double b, double u) {
  return a + (b - a) * u;
}

static FootPose workout_lerp_foot(FootPose a, FootPose b, double u) {
  FootPose foot = {0};
  foot.x = a.x + (b.x - a.x) * u;
  foot.z = a.z + (b.z - a.z) * u;
  foot.yaw = a.yaw + (b.yaw - a.yaw) * u;
  foot.pitch = a.pitch + (b.pitch - a.pitch) * u;
  foot.lift = a.lift + (b.lift - a.lift) * u;
  return foot;
}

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

static WorkoutTrunk workout_trunk_for(WorkoutPose *pose, TaiChiRig *rig) {
  WorkoutTrunk trunk = {0};
  TaiChiQuat pelvis_quat =
      taichi_body_quat(pose->yaw * TAICHI_DEGREE, pose->lean * TAICHI_DEGREE,
                       pose->bend * TAICHI_DEGREE);
  pelvis_quat = taichi_multiply(
      pelvis_quat,
      taichi_axis_angle(taichi_v3(0.0, 1.0, 0.0), pose->twist * TAICHI_DEGREE * 0.35));
  trunk.pelvis_quat = pelvis_quat;
  double curl_share[3] = {0.3, 0.65, 1.0};
  double twist_share[3] = {0.55, 0.85, 1.0};
  TaiChiVec3 origin = pose->pelvis;
  TaiChiQuat quat = pelvis_quat;
  for (int index = 0; index < 3; index++) {
    quat = taichi_body_quat(pose->yaw * TAICHI_DEGREE, pose->lean * TAICHI_DEGREE,
                            pose->bend * TAICHI_DEGREE);
    quat = taichi_multiply(
        quat, taichi_axis_angle(taichi_v3(0.0, 1.0, 0.0),
                                pose->twist * TAICHI_DEGREE * twist_share[index]));
    quat = taichi_multiply(
        quat, taichi_axis_angle(taichi_v3(1.0, 0.0, 0.0),
                                pose->curl * TAICHI_DEGREE * curl_share[index]));
    if (index == 1) {
      trunk.spine1 = origin;
    }
    if (index == 2) {
      trunk.chest = origin;
    }
    origin = taichi_add3(origin,
                         taichi_rotate(taichi_v3(0.0, rig->spine[index], 0.0), quat));
  }
  trunk.chest_quat = quat;
  trunk.neck_base = origin;
  trunk.shoulder_center = taichi_add3(
      origin, taichi_rotate(taichi_v3(0.0, -rig->shoulder_drop, 0.0), quat));
  for (int side = 0; side < 2; side++) {
    trunk.shoulders[side] = taichi_add3(
        trunk.shoulder_center,
        taichi_rotate(taichi_v3(taichi_side_sign(side) * rig->shoulder_half_width, 0.0,
                                -0.004 * rig->height),
                      quat));
  }
  trunk.head_quat = taichi_multiply(
      quat, taichi_axis_angle(taichi_v3(1.0, 0.0, 0.0), pose->head * TAICHI_DEGREE));
  TaiChiQuat neck_quat = taichi_slerp(quat, trunk.head_quat, 0.5);
  TaiChiVec3 pivot =
      taichi_add3(origin, taichi_rotate(taichi_v3(0.0, rig->neck, 0.0), neck_quat));
  trunk.head_center = taichi_add3(
      pivot, taichi_rotate(taichi_v3(0.0, 0.065 * rig->height, 0.012 * rig->height),
                           trunk.head_quat));
  trunk.head_top = taichi_add3(
      pivot, taichi_rotate(taichi_v3(0.0, rig->head_height, 0.0), trunk.head_quat));
  return trunk;
}

// The arm's direction from its shoulder, in the chest's frame.
static TaiChiVec3 workout_arm_direction(int side, double raise, double turn) {
  double r = raise * TAICHI_DEGREE;
  double t = turn * TAICHI_DEGREE;
  return taichi_v3(taichi_side_sign(side) * sin(r) * sin(t), -cos(r), sin(r) * cos(t));
}

static TaiChiQuat workout_conjugate(TaiChiQuat q) {
  return (TaiChiQuat){.x = -q.x, .y = -q.y, .z = -q.z, .w = q.w};
}

// Where a hand reaches in the world.
static TaiChiVec3 workout_hand_target(WorkoutPose *pose, WorkoutTrunk *trunk, int side,
                                      TaiChiRig *rig) {
  WorkoutHand hand = pose->hands[side];
  if (hand.mode == WORKOUT_AT_WORLD) {
    return hand.at;
  }
  if (hand.mode == WORKOUT_AT_PELVIS) {
    return taichi_add3(pose->pelvis, taichi_rotate(hand.at, trunk->pelvis_quat));
  }
  if (hand.mode == WORKOUT_AT_HEAD) {
    return taichi_add3(trunk->head_center, taichi_rotate(hand.at, trunk->head_quat));
  }
  TaiChiVec3 direction = taichi_rotate(
      workout_arm_direction(side, hand.at.x, hand.at.y), trunk->chest_quat);
  return taichi_add_scaled3(trunk->shoulders[side], direction,
                            hand.at.z * rig->arm_length);
}

// A hand target as an arm aim, for blending hands placed different ways.
static TaiChiVec3 workout_aim_of(WorkoutPose *pose, int side, TaiChiRig *rig) {
  if (pose->hands[side].mode == WORKOUT_AT_ARM) {
    return pose->hands[side].at;
  }
  WorkoutTrunk trunk = workout_trunk_for(pose, rig);
  TaiChiVec3 local = taichi_rotate(
      taichi_sub3(workout_hand_target(pose, &trunk, side, rig), trunk.shoulders[side]),
      workout_conjugate(trunk.chest_quat));
  double reach = taichi_length3(local);
  if (reach < 0.0001) {
    return taichi_v3(0.0, 0.0, 0.0);
  }
  TaiChiVec3 direction = taichi_scale3(local, 1.0 / reach);
  double raise = acos(taichi_clamp(-direction.y, -1.0, 1.0)) / TAICHI_DEGREE;
  double turn =
      atan2(taichi_side_sign(side) * direction.x, direction.z) / TAICHI_DEGREE;
  return taichi_v3(raise, turn, reach / rig->arm_length);
}

static WorkoutPose workout_blend(WorkoutPose *a, WorkoutPose *b, double u,
                                 TaiChiRig *rig) {
  WorkoutPose pose = *a;
  pose.pelvis = taichi_lerp3(a->pelvis, b->pelvis, u);
  pose.yaw = workout_lerp_angle(a->yaw, b->yaw, u);
  pose.lean = workout_lerp_angle(a->lean, b->lean, u);
  pose.bend = workout_lerp_angle(a->bend, b->bend, u);
  pose.twist = workout_lerp_angle(a->twist, b->twist, u);
  pose.curl = workout_lerp_angle(a->curl, b->curl, u);
  pose.head = workout_lerp_angle(a->head, b->head, u);
  for (int side = 0; side < 2; side++) {
    WorkoutHand from = a->hands[side];
    WorkoutHand to = b->hands[side];
    pose.hands[side].pole = taichi_lerp3(from.pole, to.pole, u);
    pose.hands[side].flat = from.flat + (to.flat - from.flat) * u;
    pose.hands[side].upright = from.upright + (to.upright - from.upright) * u;
    if (from.mode == to.mode) {
      pose.hands[side].at = taichi_lerp3(from.at, to.at, u);
    } else {
      // Placed different ways, the hand swings along an arc from the
      // shoulder instead of cutting through the body.
      TaiChiVec3 aim_from = workout_aim_of(a, side, rig);
      TaiChiVec3 aim_to = workout_aim_of(b, side, rig);
      double turn = aim_to.y - aim_from.y;
      while (turn > 180.0) {
        turn -= 360.0;
      }
      while (turn < -180.0) {
        turn += 360.0;
      }
      pose.hands[side].mode = WORKOUT_AT_ARM;
      pose.hands[side].at =
          taichi_v3(aim_from.x + (aim_to.x - aim_from.x) * u, aim_from.y + turn * u,
                    aim_from.z + (aim_to.z - aim_from.z) * u);
    }
    pose.feet[side] = workout_lerp_foot(a->feet[side], b->feet[side], u);
    pose.knees[side] = taichi_lerp3(a->knees[side], b->knees[side], u);
  }
  return pose;
}

// A little jump while the feet move, for jumping jacks and high knees.
static double workout_hop(int exercise) {
  if (exercise == WORKOUT_JUMPING_JACKS) {
    return 0.07;
  }
  if (exercise == WORKOUT_HIGH_KNEES) {
    return 0.035;
  }
  return 0.0;
}

static void workout_lift(WorkoutPose *pose, double height) {
  pose->pelvis.y += height;
  for (int side = 0; side < 2; side++) {
    pose->feet[side].lift += height;
    if (pose->hands[side].mode == WORKOUT_AT_WORLD) {
      pose->hands[side].at.y += height;
    }
  }
}

// A held pose breathes: the chest rises a little every four seconds.
static void workout_breathe(WorkoutPose *pose, int64_t time_ms) {
  double phase = (double)(time_ms % 4000) / 4000.0 * TAICHI_PI * 2.0;
  pose->curl -= sin(phase) * 1.2;
  pose->pelvis.y += sin(phase) * 0.003;
}

// The side plank holds her right side, then her left; she lifts at each
// start and lowers before the switch and the end.
// How long rolling over to the second side plank takes.
#define WORKOUT_SIDE_ROLL_MS 2400

static WorkoutPose workout_side_plank_at(int64_t time_ms, TaiChiRig *rig) {
  int64_t half = (int64_t)WORKOUT_SIDE_SWITCH_MS;
  int side = (time_ms >= half ? 1 : 0);
  int64_t local = time_ms % half;
  WorkoutPose lowered = workout_side_plank(false);
  WorkoutPose raised = workout_side_plank(true);
  // The second side starts by rolling over, face down, from the first.
  int64_t roll = (side == 1 ? WORKOUT_SIDE_ROLL_MS : 0);
  if (side == 1 && local < roll) {
    WorkoutPose middle = workout_side_plank_roll(rig);
    WorkoutPose rolled = workout_rolled(lowered);
    int first = local < roll / 2;
    WorkoutPose start = (first ? lowered : middle);
    WorkoutPose end = (first ? middle : rolled);
    double u = (double)((first ? local : local - roll / 2)) / (double)(roll / 2);
    WorkoutPose pose = workout_blend(&start, &end, taichi_smoothstep(u), rig);
    // The foot underneath (her right, then her left) turns on its ball
    // as she rolls over it.
    int under = (first ? 1 : 0);
    double turned = (start.yaw + start.feet[under].yaw) * TAICHI_DEGREE;
    TaiChiVec2 ball = taichi_v2(start.feet[under].x + sin(turned) * rig->ball,
                                start.feet[under].z + cos(turned) * rig->ball);
    double turning = (pose.yaw + pose.feet[under].yaw) * TAICHI_DEGREE;
    pose.feet[under].x = ball.x - sin(turning) * rig->ball;
    pose.feet[under].z = ball.y - cos(turning) * rig->ball;
    // Its heel lifts as it turns, rather than sweeping the floor.
    pose.feet[under].pitch -= TAICHI_PIVOT_RAISE * taichi_step_raise(u) / TAICHI_DEGREE;
    return pose;
  }
  double u = 1.0;
  if (local < roll + 900) {
    u = (double)(local - roll) / 900.0;
  } else if (local > half - 900) {
    u = (double)(half - local) / 900.0;
  }
  WorkoutPose pose = workout_blend(&lowered, &raised,
                                   taichi_smoothstep(taichi_clamp(u, 0.0, 1.0)), rig);
  if (u >= 1.0) {
    workout_breathe(&pose, local);
  }
  if (side == 1) {
    pose = workout_rolled(pose);
  }
  return pose;
}

// The exercise's pose `time_ms` into its loop.
static WorkoutPose workout_pose_at(int exercise, int64_t time_ms, TaiChiRig *rig) {
  if (exercise == WORKOUT_SIDE_PLANK) {
    return workout_side_plank_at(time_ms, rig);
  }
  int count = workout_key_count(exercise);
  if (count == 1) {
    WorkoutPose pose = workout_keyframe(exercise, 0).pose;
    workout_breathe(&pose, time_ms);
    return pose;
  }
  int64_t period = 0;
  for (int index = 0; index < count; index++) {
    WorkoutKey key = workout_keyframe(exercise, index);
    period += (int64_t)(key.hold_ms + key.move_ms);
  }
  int64_t t = (period > 0 ? time_ms % period : 0);
  for (int index = 0; index < count; index++) {
    WorkoutKey key = workout_keyframe(exercise, index);
    if (t < (int64_t)key.hold_ms) {
      return key.pose;
    }
    t -= (int64_t)key.hold_ms;
    if (t < (int64_t)key.move_ms) {
      WorkoutKey next = workout_keyframe(exercise, (index + 1) % count);
      double u = (double)t / (double)key.move_ms;
      WorkoutPose pose =
          workout_blend(&key.pose, &next.pose, taichi_smoothstep(u), rig);
      // Feet step or pivot rather than slide, except in a jump.
      if (workout_hop(exercise) == 0.0) {
        for (int side = 0; side < 2; side++) {
          pose.feet[side] =
              workout_step_foot(key.pose.feet[side], next.pose.feet[side], u, rig);
        }
      }
      workout_lift(&pose, workout_hop(exercise) * sin(u * TAICHI_PI));
      return pose;
    }
    t -= (int64_t)key.move_ms;
  }
  return workout_keyframe(exercise, 0).pose;
}

#define WORKOUT_WALL_SHIFT_MS 450
#define WORKOUT_WALL_STEP_MS 600
#define WORKOUT_WALL_CONTACT_MS 2900
#define WORKOUT_WALL_SIT_MS 4700
#define WORKOUT_JACK_SETTLE_MS 250

static int64_t workout_jack_landing_ms(void) {
  WorkoutKey narrow = workout_keyframe(WORKOUT_JUMPING_JACKS, 0);
  WorkoutKey wide = workout_keyframe(WORKOUT_JUMPING_JACKS, 1);
  int64_t period =
      (int64_t)(narrow.hold_ms + narrow.move_ms + wide.hold_ms + wide.move_ms);
  return (period - WORKOUT_WORK_MS % period) % period;
}

// Set the feet hip-width apart, shift weight onto the wall and slide down.
static WorkoutPose workout_wall_setup_key(WorkoutPose *stood, WorkoutPose *seated,
                                          int index) {
  if (index >= 5) {
    return *seated;
  }
  WorkoutPose pose = *stood;
  if (index == 0) {
    return pose;
  }
  pose.pelvis.x = -0.035;
  pose.pelvis.y = 0.86;
  if (index == 1) {
    return pose;
  }
  pose.pelvis.x = 0.045;
  pose.feet[0] = seated->feet[0];
  if (index == 2) {
    return pose;
  }
  pose.pelvis = taichi_v3(0.0, 0.845, -0.045);
  pose.feet[1] = seated->feet[1];
  if (index == 4) {
    pose.pelvis.y = 0.70;
    pose.pelvis.z = seated->pelvis.z;
  }
  return pose;
}

static WorkoutPose workout_wall_settle(WorkoutPose *stood, WorkoutPose *seated,
                                       int64_t time_ms, TaiChiRig *rig) {
  if (time_ms < WORKOUT_WALL_SHIFT_MS) {
    WorkoutPose shift = workout_wall_setup_key(stood, seated, 1);
    double u = (double)time_ms / (double)WORKOUT_WALL_SHIFT_MS;
    return workout_blend(stood, &shift, taichi_smoothstep(u), rig);
  }
  int steps_end = WORKOUT_WALL_SHIFT_MS + 2 * WORKOUT_WALL_STEP_MS;
  if (time_ms < steps_end) {
    int64_t elapsed = time_ms - WORKOUT_WALL_SHIFT_MS;
    int side = (int)(elapsed / WORKOUT_WALL_STEP_MS);
    double u = (double)(elapsed % WORKOUT_WALL_STEP_MS) / (double)WORKOUT_WALL_STEP_MS;
    WorkoutPose from = workout_wall_setup_key(stood, seated, side + 1);
    WorkoutPose to = workout_wall_setup_key(stood, seated, side + 2);
    WorkoutPose pose = workout_blend(&from, &to, taichi_smoothstep(u), rig);
    pose.feet[side].lift = 0.038 * sin(u * TAICHI_PI) * sin(u * TAICHI_PI);
    return pose;
  }
  WorkoutPose supported = workout_wall_setup_key(stood, seated, 4);
  if (time_ms < WORKOUT_WALL_CONTACT_MS) {
    WorkoutPose ready = workout_wall_setup_key(stood, seated, 3);
    double u =
        (double)(time_ms - steps_end) / (double)(WORKOUT_WALL_CONTACT_MS - steps_end);
    return workout_blend(&ready, &supported, taichi_smoothstep(u), rig);
  }
  if (time_ms < WORKOUT_WALL_SIT_MS) {
    double u = (double)(time_ms - WORKOUT_WALL_CONTACT_MS) /
               (double)(WORKOUT_WALL_SIT_MS - WORKOUT_WALL_CONTACT_MS);
    return workout_blend(&supported, seated, taichi_smoothstep(u), rig);
  }
  return *seated;
}

static WorkoutPose workout_wall_approach(int64_t time_ms, TaiChiRig *rig) {
  int64_t landing = workout_jack_landing_ms();
  if (time_ms < landing) {
    // Ease the final landing into the weight shift without changing the
    // jack animation before the rest or the moment both feet touch down.
    int64_t settle_start =
        (landing > WORKOUT_JACK_SETTLE_MS ? landing - WORKOUT_JACK_SETTLE_MS : 0);
    if (time_ms >= settle_start) {
      WorkoutKey closing = workout_keyframe(WORKOUT_JUMPING_JACKS, 1);
      WorkoutKey landed = workout_keyframe(WORKOUT_JUMPING_JACKS, 0);
      double settle_duration = (double)(landing - settle_start);
      double u = (double)(time_ms - settle_start) / settle_duration;
      double remaining = settle_duration * (1.0 - u - u * u * (1.0 - u));
      double progress = 1.0 - remaining / (double)closing.move_ms;
      WorkoutPose pose =
          workout_blend(&closing.pose, &landed.pose, taichi_smoothstep(progress), rig);
      workout_lift(&pose,
                   workout_hop(WORKOUT_JUMPING_JACKS) * sin(progress * TAICHI_PI));
      return pose;
    }
    return workout_pose_at(WORKOUT_JUMPING_JACKS, (int64_t)WORKOUT_WORK_MS + time_ms,
                           rig);
  }
  WorkoutPose stood = workout_keyframe(WORKOUT_JUMPING_JACKS, 0).pose;
  WorkoutPose seated = workout_keyframe(WORKOUT_WALL_SIT, 0).pose;
  int64_t elapsed = time_ms - landing;
  WorkoutPose settled = workout_wall_settle(&stood, &seated, elapsed, rig);
  if (elapsed < WORKOUT_WALL_SIT_MS) {
    return settled;
  }
  // Share the breathing phase across the rest/work seam.
  WorkoutPose breathing = seated;
  workout_breathe(&breathing, time_ms - WORKOUT_REST_MS);
  double u = taichi_smooth_ramp((double)elapsed, (double)WORKOUT_WALL_SIT_MS,
                                (double)(WORKOUT_WALL_SIT_MS + 500));
  return workout_blend(&seated, &breathing, u, rig);
}

static WorkoutPose workout_rest_pose(int exercise, WorkoutPhase phase, int elapsed_ms,
                                     int64_t time_ms, TaiChiRig *rig) {
  if (phase == WORKOUT_PHASE_REST && exercise == WORKOUT_WALL_SIT) {
    return workout_wall_approach(elapsed_ms, rig);
  }
  if (exercise == WORKOUT_SIDE_PLANK) {
    WorkoutPose pose = workout_side_plank(false);
    workout_breathe(&pose, time_ms);
    return pose;
  }
  WorkoutPose pose = workout_keyframe(exercise, 0).pose;
  workout_breathe(&pose, time_ms);
  return pose;
}

// --- Solving ---------------------------------------------------------------------

static TaiChiRig workout_rig(void) {
  TaiChiRig rig = {0};
  const double height = WORKOUT_HEIGHT;
  rig.height = height;
  rig.scale = height / 1.7;
  rig.ankle_height = 0.046 * height;
  rig.heel_back = 0.03 * height;
  rig.ball = 0.085 * height;
  rig.toe_tip = 0.12 * height;
  rig.foot_half_width = 0.026 * height;
  rig.shin = 0.243 * height;
  rig.thigh = 0.235 * height;
  rig.hip_half_width = 0.054 * height;
  rig.hip_drop = 0.025 * height;
  rig.spine[0] = 0.07 * height;
  rig.spine[1] = 0.1 * height;
  rig.spine[2] = 0.11 * height;
  rig.neck = 0.035 * height;
  rig.head_height = 0.136 * height;
  rig.shoulder_half_width = 0.102 * height;
  rig.shoulder_drop = 0.014 * height;
  rig.upper_arm = 0.172 * height;
  rig.fore_arm = 0.15 * height;
  rig.palm_offset = 0.035 * height;
  rig.hand_length = 0.108 * height;
  rig.leg_length = rig.thigh + rig.shin;
  rig.arm_length = rig.upper_arm + rig.fore_arm;
  rig.hip_height = rig.ankle_height + rig.leg_length;
  rig.pelvis_height = rig.hip_height + rig.hip_drop;
  return rig;
}

static TaiChiSolved workout_solve(WorkoutPose *pose, TaiChiRig *rig) {
  TaiChiSolved solved = {0};
  WorkoutTrunk trunk = workout_trunk_for(pose, rig);
  solved.pelvis = pose->pelvis;
  solved.pelvis_quat = trunk.pelvis_quat;
  solved.spine1 = trunk.spine1;
  solved.chest = trunk.chest;
  solved.chest_quat = trunk.chest_quat;
  solved.neck_base = trunk.neck_base;
  solved.shoulder_center = trunk.shoulder_center;
  solved.head_quat = trunk.head_quat;
  solved.head_center = trunk.head_center;
  solved.head_top = trunk.head_top;
  solved.load = 0.5;
  for (int side = 0; side < 2; side++) {
    WorkoutHand hand = pose->hands[side];
    TaiChiVec3 target = workout_hand_target(pose, &trunk, side, rig);
    TaiChiVec3 shoulder = trunk.shoulders[side];
    // Long reaches draw the shoulder a little toward the hand.
    double reach = taichi_distance3(target, shoulder);
    double excess = taichi_max(0.0, reach - rig->arm_length * 0.92);
    shoulder =
        taichi_add_scaled3(shoulder, taichi_normalize3(taichi_sub3(target, shoulder)),
                           taichi_min(excess * 0.4, 0.03 * rig->height));
    double sign = taichi_side_sign(side);
    TaiChiVec3 pole = taichi_rotate(
        taichi_v3(sign * hand.pole.x, hand.pole.y, hand.pole.z), trunk.chest_quat);
    TwoBone arm = taichi_solve_two_bone(shoulder, target, rig->upper_arm, rig->fore_arm,
                                        pole, 1.0);
    solved.shoulders[side] = shoulder;
    solved.elbows[side] = arm.middle;
    solved.wrists[side] = arm.end;
    // A hanging hand carries on from the forearm with its palm turned in;
    // a resting one lies flat, fingers ahead.
    TaiChiVec3 along = taichi_normalize3(taichi_sub3(arm.end, arm.middle));
    TaiChiVec3 inward = taichi_rotate(taichi_v3(-sign, 0.0, 0.25), trunk.chest_quat);
    TaiChiVec3 ahead = taichi_forward_of(pose->yaw * TAICHI_DEGREE);
    TaiChiVec3 fingers = taichi_normalize3(taichi_lerp3(along, ahead, hand.flat));
    TaiChiVec3 palm =
        taichi_normalize3(taichi_lerp3(inward, taichi_v3(0.0, -1.0, 0.0), hand.flat));
    if (hand.upright > 0.0) {
      TaiChiVec3 up = taichi_axis(trunk.chest_quat, 0.0, 1.0, 0.0);
      TaiChiVec3 middle = taichi_rotate(taichi_v3(-sign, 0.0, 0.0), trunk.chest_quat);
      fingers = taichi_normalize3(taichi_lerp3(fingers, up, hand.upright));
      palm = taichi_normalize3(taichi_lerp3(palm, middle, hand.upright));
    }
    TaiChiQuat hand_quat =
        taichi_frame_quat(taichi_scale3(fingers, -1.0), palm, inward);
    solved.hand_quats[side] = hand_quat;
    solved.palms[side] =
        taichi_add_scaled3(taichi_add_scaled3(arm.end, fingers, rig->palm_offset), palm,
                           0.008 * rig->height);
  }
  for (int side = 0; side < 2; side++) {
    FootPose foot_pose = pose->feet[side];
    foot_pose.x = foot_pose.x / rig->scale;
    foot_pose.z = foot_pose.z / rig->scale;
    foot_pose.lift = foot_pose.lift / rig->scale;
    foot_pose.yaw = (foot_pose.yaw + pose->yaw) * TAICHI_DEGREE;
    foot_pose.pitch = foot_pose.pitch * TAICHI_DEGREE;
    PlacedFoot foot = taichi_place_foot(foot_pose, rig);
    TaiChiVec3 hip =
        taichi_add3(pose->pelvis, taichi_hip_offset(side, trunk.pelvis_quat, rig));
    TaiChiVec3 knee = pose->knees[side];
    TaiChiVec3 pole = taichi_rotate(
        taichi_v3(taichi_side_sign(side) * knee.x, knee.y, knee.z), trunk.pelvis_quat);
    TwoBone leg = taichi_solve_two_bone(hip, foot.ankle, rig->thigh, rig->shin, pole,
                                        taichi_smooth_ramp(foot_pose.lift, 0.0, 0.03));
    // If the leg could not reach, the foot hangs from the real ankle.
    TaiChiVec3 offset = taichi_sub3(leg.end, foot.ankle);
    solved.hips[side] = hip;
    solved.knees[side] = leg.middle;
    solved.ankles[side] = leg.end;
    solved.heels[side] = taichi_add3(foot.heel, offset);
    solved.balls[side] = taichi_add3(foot.ball, offset);
    solved.toes[side] = taichi_add3(foot.toe_tip, offset);
    solved.foot_quats[side] = foot.quat;
    solved.toes_quats[side] = foot.toes_quat;
  }
  solved.com = taichi_lerp3(pose->pelvis, trunk.shoulder_center, 0.35);
  solved.balance_target = solved.com;
  return solved;
}

// --- Looking at her ----------------------------------------------------------------

// The view is chosen to show each exercise clearly.
static TaiChiFraming workout_framing_for(int exercise) {
  static const double yaws[WORKOUT_STEP_JACKS] = {
      -22.0, -78.0, -83.0, -83.0, -90.0, -48.0, -90.0, -83.0, -45.0, -80.0, -38.0, 0.0};
  TaiChiFraming framing = {0};
  int index = exercise;
  if (index < 0 || index >= WORKOUT_STEP_JACKS) {
    index = 0;
  }
  double yaw = yaws[index];
  if (workout_gentle_exercise(exercise)) {
    yaw = (exercise == WORKOUT_SIDE_REACHES || exercise == WORKOUT_STEP_JACKS ? -15.0
                                                                              : -44.0);
  }
  framing.camera.yaw = yaw * TAICHI_DEGREE;
  framing.camera.tilt = 7.0 * TAICHI_DEGREE;
  framing.camera.center = taichi_v3(0.0, 0.0, 0.0);
  framing.view_height = 2.35;
  framing.view_center = 1.0;
  if (exercise == WORKOUT_STEP_UPS) {
    framing.camera.center = taichi_v3(0.0, 0.0, 0.2);
    framing.view_height = 2.55;
    framing.view_center = 1.12;
  }
  if (exercise == WORKOUT_PUSH_UPS || exercise == WORKOUT_CRUNCHES ||
      exercise == WORKOUT_PLANK || exercise == WORKOUT_PUSH_UP_ROTATION) {
    framing.view_height = 2.1;
    framing.view_center = 0.72;
  }
  if (exercise == WORKOUT_SIDE_PLANK) {
    framing.view_center = 0.85;
  }
  return framing;
}

// --- Custom repetitions and transitions -------------------------------------
#define WORKOUT_SUPPORT_UPRIGHT 0
#define WORKOUT_SUPPORT_WALL 1
#define WORKOUT_SUPPORT_HANDS 2
#define WORKOUT_SUPPORT_BACK 3
#define WORKOUT_SUPPORT_BENCH 4
#define WORKOUT_SUPPORT_SIDE 5

static int workout_block_support(int exercise) {
  if (exercise == WORKOUT_WALL_SIT) {
    return WORKOUT_SUPPORT_WALL;
  }
  if (exercise == WORKOUT_PUSH_UPS || exercise == WORKOUT_PLANK ||
      exercise == WORKOUT_PUSH_UP_ROTATION) {
    return WORKOUT_SUPPORT_HANDS;
  }
  if (exercise == WORKOUT_CRUNCHES) {
    return WORKOUT_SUPPORT_BACK;
  }
  if (exercise == WORKOUT_TRICEPS_DIPS) {
    return WORKOUT_SUPPORT_BENCH;
  }
  if (exercise == WORKOUT_SIDE_PLANK) {
    return WORKOUT_SUPPORT_SIDE;
  }
  return WORKOUT_SUPPORT_UPRIGHT;
}

static int workout_access_seconds(int exercise) {
  int support = workout_block_support(exercise);
  if (support == WORKOUT_SUPPORT_WALL || support == WORKOUT_SUPPORT_BACK) {
    return 8;
  }
  if (support == WORKOUT_SUPPORT_HANDS) {
    return 7;
  }
  if (support == WORKOUT_SUPPORT_SIDE) {
    return 10;
  }
  if (support == WORKOUT_SUPPORT_BENCH) {
    return 6;
  }
  return 2;
}

static double workout_ease(double u) {
  double t = taichi_clamp(u, 0.0, 1.0);
  return t * t * t * (10.0 + t * (-15.0 + 6.0 * t));
}

static double workout_ease_range(double time, double start, double end) {
  return workout_ease((time - start) / (end - start));
}

static bool workout_custom_mirror_lead(WorkoutBlock block) {
  if (block.exercise == WORKOUT_STEP_UPS || block.exercise == WORKOUT_LUNGES ||
      block.exercise == WORKOUT_HIGH_KNEES) {
    return block.variant == WORKOUT_CUSTOM_LEFT;
  }
  return block.exercise == WORKOUT_PUSH_UP_ROTATION &&
         block.variant == WORKOUT_CUSTOM_RIGHT;
}

static int workout_custom_cycle_count(WorkoutBlock block) {
  if (block.exercise == WORKOUT_HIGH_KNEES) {
    return (block.variant == WORKOUT_CUSTOM_ORDINARY ? 4 : 2);
  }
  if (block.variant != WORKOUT_CUSTOM_LEFT && block.variant != WORKOUT_CUSTOM_RIGHT) {
    return workout_key_count(block.exercise);
  }
  if (block.exercise == WORKOUT_PUSH_UP_ROTATION ||
      block.exercise == WORKOUT_STEP_UPS) {
    return 4;
  }
  return 2;
}

static WorkoutKey workout_custom_key(WorkoutBlock block, int index) {
  int exercise = block.exercise;
  if (exercise == WORKOUT_HIGH_KNEES) {
    if (index % 2 == 0) {
      return workout_key_of(workout_standing(), 30, 330);
    }
    WorkoutKey key = workout_keyframe(
        exercise, (index == 3 || workout_custom_mirror_lead(block) ? 1 : 0));
    return workout_key_of(key.pose, 40, 330);
  }
  if (exercise == WORKOUT_SIDE_PLANK) {
    WorkoutPose pose = workout_side_plank(index == 1);
    if (block.variant == WORKOUT_CUSTOM_LEFT) {
      pose = workout_mirror(pose);
    }
    return workout_key_of(pose, (index == 0 ? 0 : 2400), 1300);
  }
  int frame = index;
  if (block.variant == WORKOUT_CUSTOM_RIGHT && workout_gentle_exercise(exercise) &&
      index == 1) {
    frame = 3;
  }
  WorkoutKey key = workout_keyframe(exercise, frame);
  if (workout_custom_mirror_lead(block)) {
    key.pose = workout_mirror(key.pose);
  }
  if (exercise == WORKOUT_PLANK) {
    workout_hands_at(&key.pose, WORKOUT_AT_WORLD, 0.11, 0.045, 0.595);
    workout_feet(&key.pose, 0.09, -0.935, 0.0, -75.0, 0.0);
  }
  if (block.variant == WORKOUT_CUSTOM_SHALLOW && index == 1) {
    WorkoutKey upright = workout_keyframe(exercise, 0);
    TaiChiRig rig = workout_rig();
    key.pose = workout_blend(&upright.pose, &key.pose, 0.46, &rig);
  }
  return key;
}

// Preserves stationary foot contact in world space even while the pelvis
// turns. A foot first lifts, then travels, then lands. Feet already elevated
// on a bench use the same swing when moving between support surfaces.
static FootPose workout_path_foot(FootPose from, FootPose to, double from_yaw,
                                  double to_yaw, double body_yaw, double u,
                                  bool clearance, double max_clearance) {
  FootPose a = from;
  FootPose b = to;
  a.yaw += from_yaw;
  b.yaw += to_yaw;
  FootPose pose = workout_lerp_foot(a, b, workout_ease(u));
  double distance = taichi_hypot(b.x - a.x, b.z - a.z);
  if (clearance &&
      (distance > 0.002 || fabs(workout_lerp_angle(0.0, b.yaw - a.yaw, 1.0)) > 0.25 ||
       fabs(b.lift - a.lift) > 0.002)) {
    double travel = workout_ease_range(u, 0.20, 0.78);
    double peak =
        taichi_max(a.lift, b.lift) + taichi_min(max_clearance, 0.035 + distance * 0.15);
    pose.x = a.x + (b.x - a.x) * travel;
    pose.z = a.z + (b.z - a.z) * travel;
    pose.yaw = workout_lerp_angle(a.yaw, b.yaw, travel);
    if (u < 0.35) {
      pose.lift = a.lift + (peak - a.lift) * workout_ease_range(u, 0.0, 0.35);
    } else if (u > 0.60) {
      pose.lift = peak + (b.lift - peak) * workout_ease_range(u, 0.60, 1.0);
    } else {
      pose.lift = peak;
    }
  }
  pose.yaw -= body_yaw;
  return pose;
}

// Transport the keyed knee and elbow planes with their limbs. Blending a
// pole in trunk space can make it cross the limb axis; the IK solver then
// chooses the opposite bend even though the joint targets are continuous.
static TaiChiVec3 workout_project_pole(TaiChiVec3 pole, TaiChiVec3 axis) {
  TaiChiVec3 tangent = taichi_add_scaled3(pole, axis, -taichi_dot3(pole, axis));
  if (taichi_length_squared3(tangent) < 0.00000001) {
    tangent = taichi_add_scaled3(taichi_v3(0.0, 0.0, 1.0), axis, -axis.z);
  }
  return taichi_normalize3(tangent);
}

static TaiChiVec3 workout_transport_pole(TaiChiVec3 direction, TaiChiVec3 from_axis,
                                         TaiChiVec3 to_axis) {
  TaiChiVec3 cross = taichi_cross3(from_axis, to_axis);
  double span = 1.0 + taichi_dot3(from_axis, to_axis);
  if (span <= 0.00001) {
    return workout_project_pole(direction, to_axis);
  }
  TaiChiVec3 first = taichi_cross3(cross, direction);
  return taichi_add_scaled3(taichi_add3(direction, first), taichi_cross3(cross, first),
                            1.0 / span);
}

static TaiChiVec3 workout_bend_between(TaiChiVec3 a, TaiChiVec3 b, TaiChiVec3 a_pole,
                                       TaiChiVec3 b_pole, TaiChiVec3 axis, double u) {
  TaiChiVec3 first = workout_project_pole(a_pole, a);
  TaiChiVec3 last = workout_transport_pole(workout_project_pole(b_pole, b), b, a);
  double angle =
      atan2(taichi_dot3(a, taichi_cross3(first, last)), taichi_dot3(first, last));
  TaiChiVec3 swing = taichi_rotate(first, taichi_axis_angle(a, angle * u));
  return workout_transport_pole(swing, a, axis);
}

static PlacedFoot workout_placed_foot(WorkoutPose *pose, int side, TaiChiRig *rig) {
  FootPose foot = pose->feet[side];
  foot.x /= rig->scale;
  foot.z /= rig->scale;
  foot.lift /= rig->scale;
  foot.yaw = (foot.yaw + pose->yaw) * TAICHI_DEGREE;
  foot.pitch *= TAICHI_DEGREE;
  return taichi_place_foot(foot, rig);
}

static TaiChiVec3 workout_leg_axis(WorkoutPose *pose, WorkoutTrunk *trunk, int side,
                                   TaiChiRig *rig) {
  PlacedFoot placed = workout_placed_foot(pose, side, rig);
  TaiChiVec3 hip =
      taichi_add3(pose->pelvis, taichi_hip_offset(side, trunk->pelvis_quat, rig));
  return taichi_normalize3(taichi_sub3(placed.ankle, hip));
}

static TaiChiVec3 workout_bone_pole(TaiChiVec3 pole, TaiChiQuat orientation, int side) {
  return taichi_rotate(taichi_v3(pole.x * taichi_side_sign(side), pole.y, pole.z),
                       orientation);
}

static void workout_path_bend(WorkoutPose *pose, WorkoutPose *start, WorkoutPose *end,
                              double u, TaiChiRig *rig) {
  WorkoutTrunk a = workout_trunk_for(start, rig);
  WorkoutTrunk b = workout_trunk_for(end, rig);
  WorkoutTrunk basis = workout_trunk_for(pose, rig);
  for (int side = 0; side < 2; side++) {
    TaiChiVec3 leg = workout_bend_between(
        workout_leg_axis(start, &a, side, rig), workout_leg_axis(end, &b, side, rig),
        workout_bone_pole(start->knees[side], a.pelvis_quat, side),
        workout_bone_pole(end->knees[side], b.pelvis_quat, side),
        workout_leg_axis(pose, &basis, side, rig), u);
    pose->knees[side] = workout_bone_pole(leg, workout_conjugate(basis.pelvis_quat), 0);
    pose->knees[side].x *= taichi_side_sign(side);
    TaiChiVec3 initial_hand = workout_hand_target(start, &a, side, rig);
    TaiChiVec3 final_hand = workout_hand_target(end, &b, side, rig);
    TaiChiVec3 hand = workout_hand_target(pose, &basis, side, rig);
    TaiChiVec3 arm = workout_bend_between(
        taichi_normalize3(taichi_sub3(initial_hand, a.shoulders[side])),
        taichi_normalize3(taichi_sub3(final_hand, b.shoulders[side])),
        workout_bone_pole(start->hands[side].pole, a.chest_quat, side),
        workout_bone_pole(end->hands[side].pole, b.chest_quat, side),
        taichi_normalize3(taichi_sub3(hand, basis.shoulders[side])), u);
    pose->hands[side].pole =
        workout_bone_pole(arm, workout_conjugate(basis.chest_quat), 0);
    pose->hands[side].pole.x *= taichi_side_sign(side);
  }
}

static WorkoutPose workout_path_pose(WorkoutPose *from, WorkoutPose *to, double u,
                                     TaiChiRig *rig, bool foot_clearance) {
  if (u <= 0.0) {
    return *from;
  }
  if (u >= 1.0) {
    return *to;
  }
  double eased = workout_ease(u);
  WorkoutPose pose = workout_blend(from, to, eased, rig);
  double maximum_clearance =
      (taichi_max(from->pelvis.y, to->pelvis.y) < 0.43 ? 0.065 : 0.13);
  for (int side = 0; side < 2; side++) {
    pose.feet[side] =
        workout_path_foot(from->feet[side], to->feet[side], from->yaw, to->yaw,
                          pose.yaw, u, foot_clearance, maximum_clearance);
    if (from->hands[side].mode != to->hands[side].mode) {
      WorkoutTrunk a = workout_trunk_for(from, rig);
      WorkoutTrunk b = workout_trunk_for(to, rig);
      TaiChiVec3 first = workout_hand_target(from, &a, side, rig);
      TaiChiVec3 last = workout_hand_target(to, &b, side, rig);
      pose.hands[side].mode = WORKOUT_AT_WORLD;
      pose.hands[side].at = taichi_lerp3(first, last, eased);
    }
  }
  workout_path_bend(&pose, from, to, eased, rig);
  return pose;
}

static WorkoutPose workout_custom_active_pose(WorkoutBlock block, int64_t time_ms,
                                              TaiChiRig *rig) {
  int64_t length = (int64_t)block.seconds * 1000;
  int count = workout_custom_cycle_count(block);
  WorkoutPose first = workout_custom_key(block, 0).pose;
  if (time_ms <= 0 || time_ms >= length) {
    return first;
  }
  if (count == 1) {
    // Breathe while holding the contact points. The envelope brings the
    // pose back to the same position and velocity at the end of the hold.
    WorkoutPose breathing = first;
    workout_breathe(&breathing, time_ms);
    double amount = workout_ease_range((double)time_ms, 0.0, 700.0) *
                    workout_ease_range((double)(length - time_ms), 0.0, 700.0);
    return workout_blend(&first, &breathing, amount, rig);
  }
  int period = 0;
  for (int index = 0; index < count; index++) {
    WorkoutKey key = workout_custom_key(block, index);
    period += key.hold_ms + key.move_ms;
  }
  int64_t cycles = (length + period / 2) / period;
  if (cycles < 1) {
    cycles = 1;
  }
  double t = (double)((time_ms * cycles * period) % length) / (double)length;
  // Fractional phase is retained when fitting whole repetitions into a
  // block. This keeps both active endpoints in a settled support pose.
  t += (double)((time_ms * cycles * period / length) % period);
  for (int index = 0; index < count; index++) {
    WorkoutKey key = workout_custom_key(block, index);
    if (t < (double)key.hold_ms) {
      return key.pose;
    }
    t -= (double)key.hold_ms;
    if (t < (double)key.move_ms) {
      WorkoutKey next = workout_custom_key(block, (index + 1) % count);
      double u = t / (double)key.move_ms;
      int jump = block.exercise == WORKOUT_JUMPING_JACKS;
      WorkoutPose pose = workout_path_pose(&key.pose, &next.pose, u, rig, !jump);
      if (jump) {
        double clearance = sin(u * TAICHI_PI);
        workout_lift(&pose, workout_hop(block.exercise) * clearance * clearance);
      }
      return pose;
    }
    t -= (double)key.move_ms;
  }
  return first;
}

static void workout_access_feet(WorkoutPose *pose, WorkoutPose *feet, int side) {
  pose->feet[side] = feet->feet[side];
  pose->feet[side].yaw += feet->yaw - pose->yaw;
}

// Access routes all begin at the same standing position. Numbered keys are
// named by their support action below; reversing a route gives the supported
// way out. The same anchors serve as active entry and exit poses.
static WorkoutPose workout_access_key(WorkoutBlock block, WorkoutPose *anchor,
                                      int index) {
  WorkoutPose pose = workout_standing();
  if (index <= 0) {
    return pose;
  }
  int support = workout_block_support(block.exercise);
  if (support == WORKOUT_SUPPORT_UPRIGHT) {
    if (index >= 2) {
      return *anchor;
    }
    workout_access_feet(&pose, anchor, 0);
    pose.pelvis.x = 0.045;
    pose.pelvis.z = anchor->pelvis.z * 0.5;
    pose.pelvis.y = 0.85;
    return pose;
  }
  if (support == WORKOUT_SUPPORT_WALL) {
    return workout_wall_setup_key(&pose, anchor, index);
  }
  if (support == WORKOUT_SUPPORT_HANDS) {
    if (index >= 7) {
      return *anchor;
    }
    // Step forward, squat, place both hands, then step each foot back.
    double crouch_z = anchor->hands[0].at.z - 0.27;
    pose.pelvis.z = crouch_z * 0.5;
    workout_foot(&pose, 0, 0.10, crouch_z, 7.0, 0.0, 0.0);
    if (index == 1) {
      return pose;
    }
    workout_foot(&pose, 1, -0.10, crouch_z - 0.08, -7.0, 0.0, 0.0);
    pose.pelvis = taichi_v3(0.0, 0.6, crouch_z - 0.04);
    pose.lean = 27.0;
    workout_knees(&pose, 0.52, 0.0, 0.85);
    if (index == 2) {
      return pose;
    }
    pose.pelvis = taichi_v3(0.0, 0.28, crouch_z - 0.19);
    pose.lean = 54.0;
    workout_knees(&pose, 0.55, 0.0, 0.80);
    pose.hands[0] = anchor->hands[0];
    pose.hands[1] = anchor->hands[1];
    if (index == 3) {
      return pose;
    }
    workout_access_feet(&pose, anchor, 1);
    pose.pelvis.z = -0.19;
    pose.lean = 67.0;
    if (index == 4) {
      return pose;
    }
    workout_access_feet(&pose, anchor, 0);
    pose.pelvis.y = 0.40;
    pose.pelvis.z = anchor->pelvis.z;
    pose.lean = 72.0;
    if (index == 5) {
      return pose;
    }
    TaiChiRig rig = workout_rig();
    return workout_blend(&pose, anchor, 0.64, &rig);
  }
  if (support == WORKOUT_SUPPORT_BACK || support == WORKOUT_SUPPORT_BENCH) {
    int last = (support == WORKOUT_SUPPORT_BACK ? 8 : 6);
    if (index >= last) {
      return *anchor;
    }
    // Get both feet ahead of the hips before lowering. For crunches,
    // plant hands behind the seat, recline onto the back, then release.
    workout_access_feet(&pose, anchor, 0);
    pose.pelvis = taichi_v3(0.025, 0.82, anchor->feet[0].z * 0.37);
    if (index == 1) {
      return pose;
    }
    workout_access_feet(&pose, anchor, 1);
    pose.pelvis = taichi_v3(0.0, 0.78, anchor->feet[0].z * 0.74);
    if (index == 2) {
      return pose;
    }
    pose.pelvis = taichi_v3(0.0, 0.57, anchor->feet[0].z * 0.52);
    pose.lean = 31.0;
    workout_hands_at(&pose, WORKOUT_AT_ARM, 70.0, 12.0, 0.95);
    if (index == 3) {
      return pose;
    }
    if (support == WORKOUT_SUPPORT_BENCH) {
      pose.pelvis = taichi_v3(0.0, 0.51, -0.10);
      pose.lean = -3.0;
      pose.hands[0] = anchor->hands[0];
      pose.hands[1] = anchor->hands[1];
      if (index == 5) {
        pose.pelvis.z = -0.16;
        pose.pelvis.y = 0.53;
        pose.lean = 0.0;
      }
      return pose;
    }
    pose.pelvis = taichi_v3(0.0, 0.138, 0.115);
    pose.lean = -25.0;
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.24, 0.045, -0.17);
    workout_flat_hands(&pose, 1.0);
    if (index == 4) {
      return pose;
    }
    pose.pelvis = taichi_v3(0.0, 0.12, 0.04);
    pose.lean = -29.0;
    if (index == 5) {
      return pose;
    }
    pose.pelvis = anchor->pelvis;
    pose.lean = -55.0;
    if (index == 6) {
      return pose;
    }
    pose.lean = -80.0;
    return pose;
  }
  // Side plank: lower through a side-facing squat, set the lower hand on
  // the mat and extend the lower leg before stacking the upper foot.
  if (index >= 10) {
    return *anchor;
  }
  workout_foot(&pose, 1, -0.27, 0.0, -12.0, 0.0, 0.0);
  pose.pelvis = taichi_v3(-0.07, 0.79, 0.0);
  if (index >= 2) {
    pose.pelvis = taichi_v3(-0.08, 0.57, -0.07);
    pose.lean = 25.0;
    pose.bend = -15.0;
    workout_hands_at(&pose, WORKOUT_AT_ARM, 56.0, 52.0, 0.96);
  }
  if (index >= 3) {
    pose.pelvis = taichi_v3(-0.17, 0.30, -0.035);
    pose.lean = 14.0;
    pose.bend = -47.0;
    pose.hands[1].mode = WORKOUT_AT_WORLD;
    pose.hands[1].at = taichi_v3(-0.60, 0.035, 0.0);
    pose.hands[1].flat = 1.0;
  }
  if (index >= 4) {
    workout_foot(&pose, 0, 0.35, 0.10, 8.0, 0.0, 0.0);
  }
  if (index >= 5) {
    workout_foot(&pose, 1, 0.05, -0.29, -5.0, 0.0, 0.0);
    pose.bend = -55.0;
  }
  if (index >= 6) {
    workout_foot(&pose, 1, 0.39, -0.12, 0.0, 0.0, 0.0);
    pose.bend = -62.0;
  }
  if (index >= 7) {
    workout_foot(&pose, 1, 0.59, 0.0, 0.0, 0.0, 0.0);
    pose.bend = -70.0;
  }
  if (index >= 8) {
    workout_foot(&pose, 0, 0.66, 0.0, 0.0, 0.0, 0.16);
    pose.bend = -74.0;
  }
  if (index >= 9) {
    pose.pelvis = taichi_v3(-0.16, 0.32, 0.0);
    pose.lean = 1.0;
  }
  return (block.variant == WORKOUT_CUSTOM_LEFT ? workout_mirror(pose) : pose);
}

static WorkoutPose workout_access_pose(WorkoutBlock block, int64_t time_ms,
                                       TaiChiRig *rig) {
  WorkoutPose start = workout_custom_key(block, 0).pose;
  int seconds = workout_access_seconds(block.exercise);
  if (time_ms <= 0) {
    return workout_standing();
  }
  if (time_ms >= seconds * 1000) {
    return start;
  }
  int index = (int)(time_ms / 1000);
  WorkoutPose from = workout_access_key(block, &start, index);
  WorkoutPose to = workout_access_key(block, &start, index + 1);
  double u = (double)(time_ms % 1000) / 1000.0;
  return workout_path_pose(&from, &to, u, rig, true);
}

typedef struct {
  WorkoutPose pose;
  TaiChiFraming framing;
  int prop;
  double prop_opacity;
} WorkoutCustomFrame;

static TaiChiFraming workout_custom_framing(int from, int to, double u) {
  TaiChiFraming a = workout_framing_for(from);
  TaiChiFraming b = workout_framing_for(to);
  TaiChiFraming value = a;
  value.camera.yaw = a.camera.yaw + (b.camera.yaw - a.camera.yaw) * u;
  value.camera.tilt = a.camera.tilt + (b.camera.tilt - a.camera.tilt) * u;
  value.camera.center = taichi_lerp3(a.camera.center, b.camera.center, u);
  value.view_height = a.view_height + (b.view_height - a.view_height) * u;
  value.view_center = a.view_center + (b.view_center - a.view_center) * u;
  return value;
}

static WorkoutCustomFrame workout_sequence_frame(WorkoutBlock next, WorkoutBlock prior,
                                                 WorkoutPhase phase, int elapsed_ms,
                                                 int length_ms, TaiChiRig *rig) {
  if (phase == WORKOUT_PHASE_WORK) {
    return (WorkoutCustomFrame){.pose =
                                    workout_custom_active_pose(next, elapsed_ms, rig),
                                .framing = workout_framing_for(next.exercise),
                                .prop = next.exercise,
                                .prop_opacity = 1.0};
  }
  int departure =
      (prior.exercise < 0 ? 0 : workout_access_seconds(prior.exercise) * 1000);
  int arrival = length_ms - workout_access_seconds(next.exercise) * 1000;
  int time = elapsed_ms;
  if (time < departure) {
    return (WorkoutCustomFrame){
        .pose = workout_access_pose(prior, (int64_t)(departure - time), rig),
        .framing = workout_framing_for(prior.exercise),
        .prop = prior.exercise,
        .prop_opacity = 1.0};
  }
  if (time >= arrival) {
    return (WorkoutCustomFrame){
        .pose = workout_access_pose(next, (int64_t)(time - arrival), rig),
        .framing = workout_framing_for(next.exercise),
        .prop = next.exercise,
        .prop_opacity = 1.0};
  }
  double blend = (double)(time - departure) / (double)(arrival - departure);
  int prop = (blend < 0.5 ? prior.exercise : next.exercise);
  double opacity = (blend < 0.5 ? 1.0 - workout_ease(blend * 2.0)
                                : workout_ease((blend - 0.5) * 2.0));
  return (WorkoutCustomFrame){.pose = workout_standing(),
                              .framing = workout_custom_framing(
                                  prior.exercise, next.exercise, workout_ease(blend)),
                              .prop = prop,
                              .prop_opacity = opacity};
}

/* A foot either keeps its heel or ball planted while turning, or gets
   clear of the floor before travelling to its next point of support. */
static FootPose workout_step_foot(FootPose from, FootPose to, double u,
                                  const TaiChiRig *rig) {
  FootPose foot = workout_lerp_foot(from, to, taichi_smoothstep(u));
  double distance = taichi_hypot(to.x - from.x, to.z - from.z);
  bool from_floor = from.lift < 0.0001;
  bool to_floor = to.lift < 0.0001;
  if ((!from_floor && !to_floor) ||
      (distance < 0.002 && fabs(to.yaw - from.yaw) * TAICHI_DEGREE < 0.001)) {
    return foot;
  }
  double travel = taichi_step_travel(u, from_floor, to_floor);
  foot.yaw = workout_lerp_angle(from.yaw, to.yaw, travel);
  double a_yaw = from.yaw * TAICHI_DEGREE;
  double b_yaw = to.yaw * TAICHI_DEGREE;
  TaiChiVec2 a_heel = taichi_v2(from.x - sin(a_yaw) * rig->heel_back,
                                from.z - cos(a_yaw) * rig->heel_back);
  TaiChiVec2 b_heel =
      taichi_v2(to.x - sin(b_yaw) * rig->heel_back, to.z - cos(b_yaw) * rig->heel_back);
  TaiChiVec2 a_ball =
      taichi_v2(from.x + sin(a_yaw) * rig->ball, from.z + cos(a_yaw) * rig->ball);
  TaiChiVec2 b_ball =
      taichi_v2(to.x + sin(b_yaw) * rig->ball, to.z + cos(b_yaw) * rig->ball);
  bool on_floor = from_floor && to_floor;
  bool on_heel = on_floor && from.pitch >= 0.0 && to.pitch >= 0.0 &&
                 taichi_hypot(a_heel.x - b_heel.x, a_heel.y - b_heel.y) < 0.002;
  bool on_ball = on_floor && !on_heel && from.pitch <= 0.0 && to.pitch <= 0.0 &&
                 taichi_hypot(a_ball.x - b_ball.x, a_ball.y - b_ball.y) < 0.002;
  if (on_heel || on_ball) {
    TaiChiVec2 pivot = on_heel ? a_heel : a_ball;
    double offset = on_heel ? rig->heel_back : -rig->ball;
    double angle = foot.yaw * TAICHI_DEGREE;
    foot.x = pivot.x + sin(angle) * offset;
    foot.z = pivot.y + cos(angle) * offset;
    double raise = TAICHI_PIVOT_RAISE * taichi_step_raise(u) / TAICHI_DEGREE;
    foot.pitch += on_heel ? raise : -raise;
    return foot;
  }
  foot.x = workout_lerp_angle(from.x, to.x, travel);
  foot.z = workout_lerp_angle(from.z, to.z, travel);
  foot.lift += taichi_step_clearance(distance) * taichi_step_raise(u);
  return foot;
}

static void prop_quad(TaiChiFlatFrame *frame, const TaiChiFlatView *view, TaiChiVec3 a,
                      TaiChiVec3 b, TaiChiVec3 c, TaiChiVec3 d, uint32_t color,
                      double opacity) {
  if (frame->op_count >= TAICHI_FLAT_OP_CAPACITY ||
      frame->point_count > TAICHI_FLAT_POINT_CAPACITY - 4) {
    return;
  }
  TaiChiVec3 corners[] = {a, b, c, d};
  frame->ops[frame->op_count++] = (TaiChiFlatOp){.kind = TAICHI_FLAT_FILL,
                                                 .color = color,
                                                 .alpha = opacity,
                                                 .first = frame->point_count,
                                                 .count = 4};
  for (int i = 0; i < 4; i++) {
    TaiChiVec3 relative = taichi_sub3(corners[i], view->center);
    frame->points[frame->point_count++] =
        taichi_v2(taichi_dot3(relative, view->right), taichi_dot3(relative, view->up));
  }
}

static void prop_box(TaiChiFlatFrame *frame, const TaiChiFlatView *view, TaiChiVec3 low,
                     TaiChiVec3 high, uint32_t top, uint32_t front, uint32_t side,
                     double opacity) {
  if (view->toward.y > 0.0) {
    prop_quad(frame, view, taichi_v3(low.x, high.y, low.z),
              taichi_v3(high.x, high.y, low.z), taichi_v3(high.x, high.y, high.z),
              taichi_v3(low.x, high.y, high.z), top, opacity);
  }
  if (fabs(view->toward.z) > 0.02) {
    double z = view->toward.z > 0.0 ? high.z : low.z;
    prop_quad(frame, view, taichi_v3(low.x, low.y, z), taichi_v3(high.x, low.y, z),
              taichi_v3(high.x, high.y, z), taichi_v3(low.x, high.y, z), front,
              opacity);
  }
  if (fabs(view->toward.x) > 0.02) {
    double x = view->toward.x > 0.0 ? high.x : low.x;
    prop_quad(frame, view, taichi_v3(x, low.y, low.z), taichi_v3(x, low.y, high.z),
              taichi_v3(x, high.y, high.z), taichi_v3(x, high.y, low.z), side, opacity);
  }
}

static void workout_props(TaiChiFlatFrame *frame, int exercise, TaiChiCamera camera,
                          bool dark, double opacity) {
  WorkoutProp prop = workout_prop_for(exercise);
  if (!prop.wall && !prop.bench) {
    return;
  }
  TaiChiFlatView view;
  taichi_flat_view_set(&view, camera);
  if (prop.wall) {
    uint32_t face = dark ? 0x31444a : 0xd3e2dd;
    uint32_t edge = dark ? 0x26363b : 0xb6ccc5;
    prop_box(frame, &view, taichi_v3(-0.55, 0.0, prop.wall_at - 0.08),
             taichi_v3(0.55, 1.95, prop.wall_at), edge, face, edge, opacity);
    return;
  }
  uint32_t top = dark ? 0x9a7556 : 0x8c6448;
  uint32_t side = dark ? 0x7a5a41 : 0x6e4c36;
  uint32_t leg = dark ? 0x6a4d38 : 0x5c3f2d;
  double near = taichi_min(prop.bench_near, prop.bench_far);
  double far = taichi_max(prop.bench_near, prop.bench_far);
  double half = 0.3;
  double slab = 0.045;
  double xs[] = {-half + 0.03, half - 0.07};
  double zs[] = {near + 0.03, far - 0.07};
  double center = (near + far) * 0.5;
  for (int pass = 0; pass < 2; pass++) {
    for (int x = 0; x < 2; x++) {
      for (int z = 0; z < 2; z++) {
        TaiChiVec3 offset = taichi_v3(xs[x] + 0.02, 0.0, zs[z] + 0.02 - center);
        bool behind = taichi_dot3(view.toward, offset) < 0.0;
        if ((pass == 0) == behind) {
          prop_box(frame, &view, taichi_v3(xs[x], 0.0, zs[z]),
                   taichi_v3(xs[x] + 0.04, WORKOUT_BENCH_TOP - slab, zs[z] + 0.04), leg,
                   leg, leg, opacity);
        }
      }
    }
  }
  prop_box(frame, &view, taichi_v3(-half, WORKOUT_BENCH_TOP - slab, near),
           taichi_v3(half, WORKOUT_BENCH_TOP, far), top, side, side, opacity);
}

void workout_meshes(TaiChiFlatFrame *frame, TaiChiMeshes *meshes, WorkoutBlock next,
                    WorkoutBlock prior, WorkoutPhase phase, int elapsed_ms,
                    int length_ms, int total_ms, int custom, int man, int dark,
                    double width, double height) {
  TaiChiRig rig = workout_rig();
  WorkoutCustomFrame picture;
  if (custom) {
    picture = workout_sequence_frame(next, prior, phase, elapsed_ms, length_ms, &rig);
  } else {
    int exercise = next.exercise;
    picture.framing = workout_framing_for(exercise);
    picture.prop = exercise;
    picture.prop_opacity = 1.0;
    picture.pose = phase == WORKOUT_PHASE_WORK
                       ? workout_pose_at(exercise, elapsed_ms, &rig)
                       : workout_rest_pose(exercise, phase, elapsed_ms, total_ms, &rig);
    if (phase == WORKOUT_PHASE_REST && exercise == WORKOUT_WALL_SIT) {
      TaiChiFraming start = workout_framing_for(WORKOUT_JUMPING_JACKS);
      picture.framing.camera.yaw =
          workout_lerp_angle(start.camera.yaw, picture.framing.camera.yaw,
                             taichi_smooth_ramp(elapsed_ms, 0.0, 2000.0));
      picture.prop_opacity = taichi_smooth_ramp(elapsed_ms, 0.0, 1200.0);
    }
  }
  double aspect = width / height;
  picture.framing.view_height = taichi_max(picture.framing.view_height, 2.2 / aspect);
  frame->op_count = 0;
  frame->point_count = 0;
  if (picture.prop >= 0 && picture.prop_opacity > 0.0) {
    workout_props(frame, picture.prop, picture.framing.camera, dark,
                  picture.prop_opacity);
  }
  TaiChiSolved solved = workout_solve(&picture.pose, &rig);
  const char *id = man ? "indigoMan" : "jadeWoman";
  taichi_flat_append(frame, &solved, &rig, id, 9, picture.framing.camera);
  taichi_stage_meshes(frame, picture.framing, 0, height, meshes);
}
