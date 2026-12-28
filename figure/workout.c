#include "workout.h"
#include "movement.h"

#include <stdbool.h>

#define WORKOUT_HEIGHT 1.65
#define WORKOUT_WALL_OFFSET (-0.29)
#define WORKOUT_BENCH_TOP 0.42
#define WORKOUT_EXCHANGE_MS 1200

enum { WORKOUT_CURSOR_STANDING, WORKOUT_CURSOR_ACTIVE, WORKOUT_CURSOR_ACCESS, WORKOUT_CURSOR_SIDE_SETTLE };
enum { WORKOUT_SEEK_ACTIVE_OUT, WORKOUT_SEEK_ACCESS_OUT, WORKOUT_SEEK_EXCHANGE,
       WORKOUT_SEEK_ACCESS_IN, WORKOUT_SEEK_ACTIVE_IN, WORKOUT_SEEK_SIDE_OUT,
       WORKOUT_SEEK_SIDE_RETURN, WORKOUT_SEEK_SIDE_IN, WORKOUT_SEEK_SIDE_LOW_IN,
       WORKOUT_SEEK_SIDE_ROLL_IN };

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

enum {
  WORKOUT_CUSTOM_ORDINARY,
  WORKOUT_CUSTOM_LEFT,
  WORKOUT_CUSTOM_RIGHT,
  WORKOUT_CUSTOM_SHALLOW
};

static bool workout_gentle_exercise(int exercise) {
  return exercise >= WORKOUT_STEP_JACKS && exercise < WORKOUT_MOVE_COUNT;
}

typedef WorkoutCachedKey WorkoutKey;

// --- Building poses --------------------------------------------------------------

WorkoutPose workout_standing(void) {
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

void workout_body(WorkoutPose *pose, double x, double y, double z, double yaw,
                  double lean, double bend, double twist, double curl, double head) {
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
void workout_hands_at(WorkoutPose *pose, int mode, double x, double y, double z) {
  workout_hand_at(pose, 0, mode, x, y, z);
  workout_hand_at(pose, 1, mode, (mode == WORKOUT_AT_ARM ? x : -x), y, z);
}

void workout_elbows(WorkoutPose *pose, double x, double y, double z) {
  pose->hands[0].pole = taichi_v3(x, y, z);
  pose->hands[1].pole = taichi_v3(x, y, z);
}

void workout_flat_hands(WorkoutPose *pose, double flat) {
  pose->hands[0].flat = flat;
  pose->hands[1].flat = flat;
}

void workout_foot(WorkoutPose *pose, int side, double x, double z, double yaw,
                  double pitch, double lift) {
  pose->feet[side] =
      (FootPose){.x = x, .z = z, .yaw = yaw, .pitch = pitch, .lift = lift};
}

// Both feet mirrored across her middle.
void workout_feet(WorkoutPose *pose, double x, double z, double yaw, double pitch,
                  double lift) {
  workout_foot(pose, 0, x, z, yaw, pitch, lift);
  workout_foot(pose, 1, -x, z, -yaw, pitch, lift);
}

static void workout_knees(WorkoutPose *pose, double x, double y, double z) {
  pose->knees[0] = taichi_v3(x, y, z);
  pose->knees[1] = taichi_v3(x, y, z);
}

// The same pose on her other side.
WorkoutPose workout_mirror(WorkoutPose pose) {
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

static PlacedFoot workout_placed_foot(WorkoutPose *pose, int side, TaiChiRig *rig);

// Pivot the whole plank about the ankles. During a roll the hip sockets
// rotate around that axis while both toe pads stay planted. Subtract the
// lateral part of each leg's reach before solving the centreline length.
static void workout_push_alignment(WorkoutPose *pose, TaiChiRig *rig) {
  TaiChiVec3 ankle = workout_placed_foot(pose, 0, rig).ankle;
  double roll = pose->twist * 0.35 * TAICHI_DEGREE;
  double dx = rig->hip_half_width * cos(roll) - ankle.x;
  double across = rig->hip_half_width * sin(roll);
  double leg = rig->leg_length * 0.9994; // small, forward knee bend
  double span = rig->hip_drop + sqrt(leg * leg - dx * dx - across * across);
  double rise = pose->pelvis.y - ankle.y;
  double run = sqrt(span * span - rise * rise);
  pose->pelvis.z = ankle.z + run;
  pose->lean = atan2(run, rise) / TAICHI_DEGREE;
}

static WorkoutPose workout_push_up(bool down) {
  WorkoutPose pose = workout_standing();
  TaiChiRig rig = workout_rig();
  pose.pelvis.y = down ? 0.215 : 0.345;
  pose.head = down ? -5.0 : -8.0;
  workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.2, 0.035, 0.43);
  workout_elbows(&pose, 0.42, -0.85, -0.25);
  workout_flat_hands(&pose, 1.0);
  workout_feet(&pose, 0.09, -0.985, 0.0, -75.0, 0.0);
  workout_push_alignment(&pose, &rig);
  return pose;
}

// The supporting palm stays fixed. Sweep the other hand outside the ribs
// as the chest opens, keeping the elbow on the trailing side of the arc.
static WorkoutPose workout_rotation(int side, double turn, TaiChiRig *rig) {
  WorkoutPose pose = workout_push_up(false);
  pose.twist = -80.0 * turn;
  pose.pelvis.y += 0.075 * turn;
  pose.head += 6.0 * turn;
  workout_push_alignment(&pose, rig);
  WorkoutHand *hand = &pose.hands[1];
  WorkoutTrunk trunk = workout_trunk_for(&pose, rig);
  double angle = TAICHI_PI * turn;
  double reach = rig->arm_length * 1.04;
  hand->at.x = hand->at.x * (1 - turn) + trunk.shoulders[1].x * turn - reach * sin(angle);
  hand->at.y += (trunk.shoulders[1].y + reach - hand->at.y) * (1 - cos(angle)) * 0.5;
  hand->at.z += (trunk.shoulders[1].z - hand->at.z) * turn;
  hand->flat = 1 - turn;
  return side == 0 ? pose : workout_mirror(pose);
}

// The side plank on her right hand, raised, or with her hips let down.
static WorkoutPose workout_side_plank(bool raised) {
  WorkoutPose pose = workout_standing();
  if (raised) {
    workout_body(&pose, -0.165, 0.430, 0.0, 0.0, 0.0, -70.0, 0.0, 0.0, 0.0);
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
  workout_body(&pose, -0.16, 0.30, 0.218, -90.0, 69.0, 0.0, 0.0, 0.0, -10.0);
  workout_hand_at(&pose, 0, WORKOUT_AT_WORLD, -0.6, 0.035, WORKOUT_SIDE_ROLL_SHIFT);
  workout_hand_at(&pose, 1, WORKOUT_AT_WORLD, -0.6, 0.035, 0.0);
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
      workout_foot(&pose, 1, -0.09, 0.45, -4.0, 0.0, WORKOUT_BENCH_TOP);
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
    TaiChiRig rig = workout_rig();
    pose.pelvis.y = 0.226;
    pose.head = -6;
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.115, 0.036, 0.648);
    workout_elbows(&pose, 0.0, -0.6, 1.0);
    workout_flat_hands(&pose, 1.0);
    workout_feet(&pose, 0.09, -0.985, 0.0, -75.0, 0.0);
    workout_push_alignment(&pose, &rig);
    return workout_key_of(pose, 4000, 0);
  }
  if (exercise == WORKOUT_HIGH_KNEES) {
    workout_body(&pose, 0.0, 0.915, 0.0, 0.0, -3.0, 0.0, 0.0, 0.0, 0.0);
    workout_elbows(&pose, 0.1, -0.4, -1.0);
    workout_foot(&pose, 0, 0.09, 0.0, 5.0, -18.0, 0.0);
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
    if (index == 3 || index == 7) {
      TaiChiRig rig = workout_rig();
      return workout_key_of(workout_rotation(index == 7, 1, &rig), 450, 850);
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

double workout_lerp_angle(double a, double b, double u) {
  return a + (b - a) * u;
}

FootPose workout_lerp_foot(FootPose a, FootPose b, double u) {
  FootPose foot = {0};
  foot.x = a.x + (b.x - a.x) * u;
  foot.z = a.z + (b.z - a.z) * u;
  foot.yaw = a.yaw + (b.yaw - a.yaw) * u;
  foot.pitch = a.pitch + (b.pitch - a.pitch) * u;
  foot.lift = a.lift + (b.lift - a.lift) * u;
  return foot;
}

WorkoutTrunk workout_trunk_for(WorkoutPose *pose, TaiChiRig *rig) {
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

TaiChiQuat workout_conjugate(TaiChiQuat q) {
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

WorkoutPose workout_blend(WorkoutPose *a, WorkoutPose *b, double u, TaiChiRig *rig) {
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
// Ease the breath out before either support changes. Keep the pelvis and
// planted hand fixed in side plank, and the feet fixed during recovery.
static void workout_breathe(WorkoutPose *pose, int64_t time_ms, double amount, bool lift) {
  double phase = (double)(time_ms % 4000) / 4000.0 * TAICHI_PI * 2.0;
  double breath = sin(phase) * amount;
  pose->curl -= breath * 1.2;
  if (lift) pose->pelvis.y += breath * 0.003;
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

// --- Solving ---------------------------------------------------------------------

TaiChiRig workout_rig(void) {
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

// Limit flexion to 155 degrees for this guide. A target closer than the
// cosine-rule distance would fold the forearm or calf into the upper limb.
static TaiChiVec3 workout_reach(TaiChiVec3 root, TaiChiVec3 target, double a, double b,
                               TaiChiVec3 fallback) {
  TaiChiVec3 offset = taichi_sub3(target, root);
  double min2 = a * a + b * b + 2 * a * b * cos(155 * TAICHI_DEGREE);
  double d2 = taichi_length_squared3(offset);
  if (d2 >= min2) return target;
  TaiChiVec3 axis = taichi_normalize3(d2 < 1e-12 ? fallback : offset);
  return taichi_add_scaled3(root, axis, sqrt(min2));
}

static TaiChiSolved solve_limbs(WorkoutPose *pose, TaiChiRig *rig, bool limit_flexion) {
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
    if (limit_flexion) target = workout_reach(shoulder, target, rig->upper_arm, rig->fore_arm, pole);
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
    TaiChiVec3 ankle = foot.ankle;
    if (limit_flexion) ankle = workout_reach(hip, ankle, rig->thigh, rig->shin, pole);
    TwoBone leg = taichi_solve_two_bone(hip, ankle, rig->thigh, rig->shin, pole,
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

TaiChiSolved workout_solve(WorkoutPose *pose, TaiChiRig *rig) {
  return solve_limbs(pose, rig, true);
}

// Yoga supplies its own reach and planted-hand constraints during deep folds.
TaiChiSolved salutation_solve(WorkoutPose *pose, TaiChiRig *rig) {
  return solve_limbs(pose, rig, false);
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

// Time from standing, pelvis velocity (m/s), lean and side bend (degrees/s).
// Keep the body moving through support changes. Only the two endpoints
// come to rest, so each route also works in reverse on departure.
typedef struct { int ms; double x, y, z, lean, bend; } WorkoutTransfer;
typedef struct { const WorkoutTransfer *keys; int last; } WorkoutRoute;

static WorkoutRoute workout_route(int exercise) {
  static const WorkoutTransfer upright[] = {
    {0}, {1000, 0.16, 0, 0, 0, 0}, { .ms = 2000 }};
  static const WorkoutTransfer wall[] = {
    {0}, {900, 0.035, -0.014, 0, 0, 0}, {2300, 0.035, 0, 0, 0, 0},
    {3700, -0.022, -0.035, -0.075, 0, 0}, {5550, 0, -0.11, 0, 0, 0}, { .ms = 8000 }};
  static const WorkoutTransfer hands[] = {
    {0}, {500, 0.065, -0.13, 0.11, 16, 0}, {1100, 0, -0.38, -0.08, 72, 0},
    {1800, 0.032, -0.025, -0.055, 0, 0}, {3300, 0, 0, -0.018, 0, 0},
    {5200, 0, -0.03, 0, 0, 0}, {6100, 0, -0.03, 0, 0, 0}, { .ms = 7000 }};
  static const WorkoutTransfer back[] = {
    {0}, {1000, 0.065, -0.06, 0.19, 0, 0}, {2000, -0.025, -0.095, 0, 10, 0},
    {3000, 0, -0.35, -0.15, 0, 0}, {4000, 0, -0.055, -0.092, -8, 0},
    {5000, 0, -0.018, -0.055, -12, 0}, {6000, 0, 0, 0, -30, 0},
    {7000, 0, 0, 0, -17, 0}, { .ms = 8000 }};
  static const WorkoutTransfer bench[] = {
    {0}, {1000, 0.065, -0.06, 0.12, 0, 0}, {2000, -0.025, -0.095, -0.035, -12, 0},
    {3000, 0, -0.14, 0, 0, 0}, {4000, 0, 0, -0.055, 12, 0},
    {5000, 0, 0.01, -0.07, 0, 0}, { .ms = 6000 }};
  static const WorkoutTransfer side[] = {
    {0}, {700, -0.065, -0.22, -0.04, 12, -12}, {1600, -0.024, -0.22, 0, 0, -34},
    {2600, -0.04, -0.10, 0, 0, -17}, {3800, 0, 0, 0, 0, -5},
    {5100, 0, 0, 0, 0, -2}, {6400, 0, 0, 0, 0, -1}, {7600, 0, 0, 0, 0, -1},
    {8600, 0, 0.012, 0.04, 0, 0}, {9400, 0, 0, 0.03, 0, 0}, { .ms = 10000 }};
#define ROUTE(keys) {keys, sizeof(keys) / sizeof(keys[0]) - 1}
  static const WorkoutRoute routes[] = {
    [WORKOUT_SUPPORT_UPRIGHT] = ROUTE(upright), [WORKOUT_SUPPORT_WALL] = ROUTE(wall),
    [WORKOUT_SUPPORT_HANDS] = ROUTE(hands), [WORKOUT_SUPPORT_BACK] = ROUTE(back),
    [WORKOUT_SUPPORT_BENCH] = ROUTE(bench), [WORKOUT_SUPPORT_SIDE] = ROUTE(side)};
#undef ROUTE
  return routes[workout_block_support(exercise)];
}

static int workout_access_ms(int exercise) {
  WorkoutRoute route = workout_route(exercise);
  return route.keys[route.last].ms;
}

int workout_finish_ms(int exercise) {
  return workout_access_ms(exercise) + WORKOUT_EXCHANGE_MS;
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
      return workout_key_of(workout_standing(), 0, 360);
    }
    WorkoutKey key = workout_keyframe(
        exercise, (index == 3 || workout_custom_mirror_lead(block) ? 1 : 0));
    key.pose.twist = -6 * taichi_clamp((key.pose.feet[0].z - key.pose.feet[1].z) / 0.24, -1, 1);
    return workout_key_of(key.pose, 0, 370);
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
  // Spend the old dead time moving through each turnaround. Preserve the
  // authored cadence, deliberate strength holds and changes of support.
  if (workout_gentle_exercise(exercise) || exercise == WORKOUT_JUMPING_JACKS ||
      exercise == WORKOUT_STEP_UPS || exercise == WORKOUT_LUNGES ||
      exercise == WORKOUT_TRICEPS_DIPS || exercise == WORKOUT_CRUNCHES) {
    int settle = key.hold_ms / 5;
    key.move_ms += key.hold_ms - settle;
    key.hold_ms = settle;
  }
  if (workout_custom_mirror_lead(block)) {
    key.pose = workout_mirror(key.pose);
  }
  if (exercise == WORKOUT_EASY_MARCH || exercise == WORKOUT_BACK_TAPS || exercise == WORKOUT_STEP_UPS)
    key.pose.twist = -6 * taichi_clamp((key.pose.feet[0].z - key.pose.feet[1].z) / 0.24, -1, 1);
  if (block.variant == WORKOUT_CUSTOM_SHALLOW && index == 1) {
    WorkoutKey upright = workout_keyframe(exercise, 0);
    TaiChiRig rig = workout_rig();
    key.pose = workout_blend(&upright.pose, &key.pose, 0.46, &rig);
  }
  return key;
}

static void workout_active_cache(WorkoutActiveCache *cache, WorkoutBlock block) {
  if (cache->initialized && cache->block.exercise == block.exercise &&
      cache->block.variant == block.variant && cache->block.seconds == block.seconds) {
    return;
  }
  cache->block = block;
  cache->count = workout_custom_cycle_count(block);
  cache->period_ms = 0;
  for (int index = 0; index < cache->count; index++) {
    cache->keys[index] = workout_custom_key(block, index);
    cache->period_ms += cache->keys[index].hold_ms + cache->keys[index].move_ms;
  }
  cache->initialized = true;
}

// Preserves stationary foot contact in world space even while the pelvis
// turns. A foot first lifts, then travels, then lands. Feet already elevated
// on a bench use the same swing when moving between support surfaces.
static FootPose workout_path_foot(FootPose from, FootPose to, double from_yaw,
                                  double to_yaw, double body_yaw, double u,
                                  bool clearance, double max_clearance, const TaiChiRig *rig) {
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
    // A back step travels with a relaxed foot, then rolls onto the toes.
    // Rolling early lifts the ankle directly under a crouched hip and
    // forces a fast, deeply folded knee circle.
    if (b.pitch < a.pitch)
      pose.pitch = a.pitch + (b.pitch - a.pitch) * workout_ease_range(u, 0.60, 1.0);
    else if (b.pitch > a.pitch)
      pose.pitch = a.pitch + (b.pitch - a.pitch) * workout_ease_range(u, 0.0, 0.40);
    if (u < 0.35) {
      pose.lift = a.lift + (peak - a.lift) * workout_ease_range(u, 0.0, 0.35);
    } else if (u > 0.60) {
      pose.lift = peak + (b.lift - peak) * workout_ease_range(u, 0.60, 1.0);
    } else {
      pose.lift = peak;
    }
    if (a.pitch < 0 || b.pitch < 0) {
      // Curling toes can reach the floor even with the ball raised. Keep
      // the whole foot clear during translation, then lower about the toe
      // at its final contact instead of dragging the curled tip along it.
      pose.pitch = a.pitch * (1 - workout_ease_range(u, 0, 0.20)) +
                   b.pitch * workout_ease_range(u, 0.78, 1);
      FootPose anchor = u < 0.20 ? a : b;
      if ((u < 0.20 || u > 0.78) && pose.pitch < 0 && pose.lift < 0.065 &&
          anchor.lift < 0.0001 && anchor.pitch < 0) {
        double toe = rig->toe_tip - rig->ball;
        double toe_y, offset;
        if (pose.pitch >= -90 && anchor.pitch >= -90) {
          // In this contact range the ball is directly above its ground
          // point. Solve the toe's floor-limited curl in the foot plane;
          // this is the same geometry as taichi_place_foot, without two
          // quaternion constructions and its iterative toe-floor search.
          double curl = pose.pitch * TAICHI_DEGREE *
              taichi_min(1, pose.lift / (0.04 * rig->scale));
          double along = cos(curl);
          toe_y = pose.lift + toe * sin(curl);
          if (toe_y < 0) {
            double rise = pose.lift / toe;
            along = sqrt(taichi_max(0, 1 - rise * rise));toe_y = 0;
          }
          offset = toe * (1 - along);
          double planted = 1 - workout_ease_range(toe_y, 0.001, 0.03);
          TaiChiVec3 forward = taichi_forward_of(pose.yaw * TAICHI_DEGREE);
          pose.x += forward.x * offset * planted;
          pose.z += forward.z * offset * planted;
        } else {
          // Past vertical, the ankle rolls onto the top of the foot.
          FootPose current = pose;
          current.x /= rig->scale;current.z /= rig->scale;current.lift /= rig->scale;
          current.yaw *= TAICHI_DEGREE;current.pitch *= TAICHI_DEGREE;
          anchor.x /= rig->scale;anchor.z /= rig->scale;anchor.lift /= rig->scale;
          anchor.yaw *= TAICHI_DEGREE;anchor.pitch *= TAICHI_DEGREE;
          PlacedFoot foot = taichi_place_foot(current, rig);
          PlacedFoot contact = taichi_place_foot(anchor, rig);
          double planted = 1 - workout_ease_range(foot.toe_tip.y, 0.001, 0.03);
          pose.x += (contact.toe_tip.x - foot.toe_tip.x) * planted;
          pose.z += (contact.toe_tip.z - foot.toe_tip.z) * planted;
        }
      }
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
      (taichi_max(from->pelvis.y, to->pelvis.y) < 0.43 ? 0.035 : 0.13);
  for (int side = 0; side < 2; side++) {
    pose.feet[side] =
        workout_path_foot(from->feet[side], to->feet[side], from->yaw, to->yaw,
                          pose.yaw, u, foot_clearance, maximum_clearance, rig);
    if (from->hands[side].mode != to->hands[side].mode) {
      WorkoutTrunk a = workout_trunk_for(from, rig);
      WorkoutTrunk b = workout_trunk_for(to, rig);
      TaiChiVec3 first = workout_hand_target(from, &a, side, rig);
      TaiChiVec3 last = workout_hand_target(to, &b, side, rig);
      pose.hands[side].mode = WORKOUT_AT_WORLD;
      pose.hands[side].at = taichi_lerp3(first, last, eased);
    }
  }
  if (from->twist != to->twist)
    workout_path_bend(&pose, from, to, eased, rig);
  return pose;
}

/* Roll around the long axis of the straight trunk. Interpolating its Euler
   components tips the shoulders upward midway and lifts the planted hand. */
static WorkoutPose workout_side_roll_between(WorkoutPose *from, WorkoutPose *to,
                                             double u, TaiChiRig *rig) {
  if (u <= 0) return *from;
  if (u >= 1) return *to;
  WorkoutPose end = *to;
  end.yaw = from->yaw + remainder(to->yaw - from->yaw, 360.0);
  to = &end;
  WorkoutPose pose = workout_path_pose(from, to, u, rig, true);
  double linear_yaw = pose.yaw;
  TaiChiQuat a = taichi_body_quat(from->yaw * TAICHI_DEGREE,
      from->lean * TAICHI_DEGREE, from->bend * TAICHI_DEGREE);
  TaiChiQuat b = taichi_body_quat(to->yaw * TAICHI_DEGREE,
      to->lean * TAICHI_DEGREE, to->bend * TAICHI_DEGREE);
  TaiChiQuat q = taichi_slerp(a, b, workout_ease(u));
  double m23 = 2 * (q.y * q.z - q.x * q.w);
  pose.lean = asin(taichi_clamp(-m23, -1, 1)) / TAICHI_DEGREE;
  pose.yaw = atan2(2 * (q.x * q.z + q.y * q.w),
                   1 - 2 * (q.x * q.x + q.y * q.y)) / TAICHI_DEGREE;
  pose.bend = -atan2(2 * (q.x * q.y + q.z * q.w),
                     1 - 2 * (q.x * q.x + q.z * q.z)) / TAICHI_DEGREE;
  for (int side = 0; side < 2; side++)
    pose.feet[side].yaw += linear_yaw - pose.yaw;
  workout_path_bend(&pose, from, to, workout_ease(u), rig);
  return pose;
}

static WorkoutPose workout_custom_active_pose(WorkoutBlock block, int64_t time_ms,
                                              TaiChiRig *rig, WorkoutActiveCache *cache) {
  int64_t length = (int64_t)block.seconds * 1000;
  if (cache) workout_active_cache(cache, block);
  // The preset side hold includes both sides. Roll through supported
  // face-down contact, and return to the entry side before departure.
  if (block.exercise == WORKOUT_SIDE_PLANK && block.variant == WORKOUT_CUSTOM_ORDINARY) {
    WorkoutPose low = cache ? cache->keys[0].pose : workout_side_plank(false);
    if (time_ms <= 0 || time_ms >= length) return low;
    WorkoutPose high = cache ? cache->keys[1].pose : workout_side_plank(true);
    WorkoutPose middle = workout_side_plank_roll(rig);
    WorkoutPose other = workout_rolled(low);
    // The authored 30-second clock maps 25 s to rolls at 12.5–14.5 and 23–25 s.
    int64_t t = time_ms * 30000 / length;
    int64_t roll_start = t >= 27600 ? 27600 : 15000;
    if ((t >= 15000 && t < 17400) || t >= 27600) {
      int64_t local = t - roll_start;
      bool returning = roll_start == 27600;
      WorkoutPose from = local < 1200 ? (returning ? other : low) : middle;
      WorkoutPose to = local < 1200 ? middle : (returning ? low : other);
      return workout_side_roll_between(&from, &to,
                                       (double)(local % 1200) / 1200.0, rig);
    }
    bool second = t >= 17400;
    int64_t start = second ? 17400 : 0;
    int64_t end = second ? 27600 : 15000;
    double amount = workout_ease_range((double)(t - start), 0, 1200) *
                    workout_ease_range((double)(end - t), 0, 1200);
    WorkoutPose pose = workout_path_pose(&low, &high, amount, rig, false);
    workout_breathe(&pose, time_ms, amount, false);
    return second ? workout_rolled(pose) : pose;
  }
  int count = cache ? cache->count : workout_custom_cycle_count(block);
  if (time_ms <= 0 || time_ms >= length) {
    return cache ? cache->keys[0].pose : workout_custom_key(block, 0).pose;
  }
  if (count == 1) {
    WorkoutPose first = cache ? cache->keys[0].pose : workout_custom_key(block, 0).pose;
    // Breathe while holding the contact points. The envelope brings the
    // pose back to the same position and velocity at the end of the hold.
    double amount = workout_ease_range((double)time_ms, 0.0, 700.0) *
                    workout_ease_range((double)(length - time_ms), 0.0, 700.0);
    workout_breathe(&first, time_ms, amount, true);
    if (block.exercise == WORKOUT_PLANK) workout_push_alignment(&first, rig);
    return first;
  }
  int period = cache ? cache->period_ms : 0;
  if (!cache) for (int index = 0; index < count; index++) {
    WorkoutKey key = workout_custom_key(block, index);
    period += key.hold_ms + key.move_ms;
  }
  int64_t cycles = length / period;
  if (cycles < 1) {
    cycles = 1;
  }
  double t = (double)((time_ms * cycles * period) % length) / (double)length;
  // Fractional phase is retained when fitting whole repetitions into a
  // block. This keeps both active endpoints in a settled support pose.
  t += (double)((time_ms * cycles * period / length) % period);
  for (int index = 0; index < count; index++) {
    WorkoutKey storage;
    WorkoutKey *key;
    if (cache) key = &cache->keys[index];
    else {storage = workout_custom_key(block, index);key = &storage;}
    if (t < (double)key->hold_ms) {
      WorkoutPose hold = key->pose;
      if (block.exercise == WORKOUT_SIDE_PLANK) {
        double amount = workout_ease_range(t, 0, 500) * workout_ease_range(key->hold_ms - t, 0, 500);
        workout_breathe(&hold, time_ms, amount, false);
      }
      return hold;
    }
    t -= (double)key->hold_ms;
    if (t < (double)key->move_ms) {
      WorkoutKey following;
      WorkoutKey *next;
      if (cache) next = &cache->keys[(index + 1) % count];
      else {following = workout_custom_key(block, (index + 1) % count);next = &following;}
      double u = t / (double)key->move_ms;
      int jump = block.exercise == WORKOUT_JUMPING_JACKS;
      WorkoutPose pose;
      if (block.exercise == WORKOUT_PUSH_UPS || block.exercise == WORKOUT_PUSH_UP_ROTATION) {
        double twist = key->pose.twist + next->pose.twist;
        if (twist != 0) {
          double turn = key->pose.twist == 0 ? u : 1 - u;
          return workout_rotation(twist > 0, turn * turn * (3 - 2 * turn), rig);
        }
        // Controlled descent, quicker drive off the bottom. Keep both holds.
        double t = u * u * (3 - 2 * u);
        if (key->pose.pelvis.y < next->pose.pelvis.y) t += 0.32 * t * (1 - t);
        pose = workout_blend(&key->pose, &next->pose, t, rig);
        workout_push_alignment(&pose, rig);
        return pose;
      }
      if (block.exercise == WORKOUT_LUNGES) {
        // Step into and out of a split stance one foot at a time. The
        // other foot bears weight while the moving foot clears the floor.
        pose = workout_blend(&key->pose, &next->pose, workout_ease(u), rig);
        bool entering = next->pose.pelvis.y < key->pose.pelvis.y;
        WorkoutPose *split = entering ? &next->pose : &key->pose;
        int front = split->feet[0].z > split->feet[1].z ? 0 : 1;
        int first = entering ? front : 1 - front;
        for (int side = 0; side < 2; side++) {
          double step = side == first ? taichi_clamp(u / 0.45, 0, 1) :
                                       taichi_clamp((u - 0.55) / 0.45, 0, 1);
          pose.feet[side] = workout_path_foot(key->pose.feet[side], next->pose.feet[side],
              key->pose.yaw, next->pose.yaw, pose.yaw, step, true, 0.13, rig);
        }
      } else {
        pose = workout_path_pose(&key->pose, &next->pose, u, rig, !jump);
      }
      // Keep the planted limb on its original path. On free swings the
      // shoulder starts after weight transfer, then the elbow softens.
      double arc = 16 * u * u * (1 - u) * (1 - u);
      for (int side = 0; side < 2; side++) {
        WorkoutHand a = key->pose.hands[side], b = next->pose.hands[side];
        if (a.mode != WORKOUT_AT_ARM || b.mode != WORKOUT_AT_ARM || a.at.x == b.at.x ||
            block.exercise == WORKOUT_SQUATS) continue;
        double follow = workout_ease(u - 0.045 * arc);
        pose.hands[side].at = taichi_lerp3(a.at, b.at, follow);
        pose.hands[side].at.z -= 0.025 * arc;
      }
      if (block.exercise == WORKOUT_SQUATS) {
        // Let the chest tip forward slightly before full depth, then
        // straighten near the top. Keep the gaze and reach steady.
        double travel = workout_ease(u);
        double hinge = 12.0 * travel * (1.0 - travel);
        if (block.variant == WORKOUT_CUSTOM_SHALLOW) hinge *= 0.46;
        pose.curl += hinge;
        pose.head -= hinge;
        for (int side = 0; side < 2; side++) pose.hands[side].at.x += hinge;
      }
      if (jump) {
        double clearance = sin(u * TAICHI_PI);
        workout_lift(&pose, workout_hop(block.exercise) * clearance * clearance);
      }
      return pose;
    }
    t -= (double)key->move_ms;
  }
  return cache ? cache->keys[0].pose : workout_custom_key(block, 0).pose;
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
    pose.pelvis.x = 0.012;
    pose.lean = 4.0;
    // Begin raising the arms as weight transfers onto the first foot.
    for (int side = 0; side < 2; side++)
      if (anchor->hands[side].mode == WORKOUT_AT_ARM)
        pose.hands[side].at = taichi_lerp3(pose.hands[side].at, anchor->hands[side].at, 0.5);
    pose.pelvis.z = anchor->pelvis.z * 0.5;
    pose.pelvis.y = 0.866;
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
    const double crouch_z = 0.16;
    pose.pelvis.z = crouch_z * 0.5;
    pose.pelvis.y = 0.86;
    workout_foot(&pose, 0, 0.10, crouch_z, 7.0, 0.0, 0.0);
    if (index == 1) {
      return pose;
    }
    workout_foot(&pose, 1, -0.10, crouch_z - 0.08, -7.0, 0.0, 0.0);
    pose.pelvis = taichi_v3(0.0, 0.6, crouch_z - 0.04);
    pose.lean = 27.0;
    workout_hands_at(&pose, WORKOUT_AT_ARM, 48.0, 16.0, 0.94);
    workout_knees(&pose, 0.52, 0.0, 0.85);
    if (index == 2) {
      return pose;
    }
    pose.pelvis = taichi_v3(0.0, 0.45, crouch_z - 0.19);
    pose.lean = 83.0;
    workout_knees(&pose, 0.72, 0.0, 0.80);
    pose.hands[0] = anchor->hands[0];
    pose.hands[1] = anchor->hands[1];
    if (index == 3) {
      return pose;
    }
    workout_access_feet(&pose, anchor, 1);
    // Give the trailing knee room, then load both toes while lowering
    // into the press or the forearm hold. Neither foot slides on the mat.
    pose.pelvis.z = -0.085;
    if (index == 4) return pose;
    pose = *anchor;
    pose.pelvis.y = index == 5 ? 0.382 : (0.382 + anchor->pelvis.y) * 0.5;
    TaiChiRig rig = workout_rig();
    workout_push_alignment(&pose, &rig);
    return pose;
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
    if (support == WORKOUT_SUPPORT_BENCH) {
      // Reach back to the edge while the hips are still above it; only
      // after both hands bear weight do the hips move forward and down.
      pose.pelvis = taichi_v3(0.0, 0.60, -0.10);
      pose.lean = -42.0;
      pose.hands[0] = anchor->hands[0];
      pose.hands[1] = anchor->hands[1];
    }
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
  // Side plank: widen into a staggered squat, plant the lower hand, then
  // extend each leg around the hips. The stagger keeps the folded knee
  // clear of its hip instead of collapsing the hip-to-ankle distance.
  if (index >= 10) {
    return *anchor;
  }
  workout_foot(&pose, 1, -0.35, -0.35, -12.0, 0.0, 0.0);
  pose.pelvis = taichi_v3(-0.07, 0.74, 0.0);
  if (index >= 2) {
    workout_foot(&pose, 0, 0.30, 0.15, 8.0, 0.0, 0.0);
    workout_foot(&pose, 1, -0.35, -0.35, -12.0, 0.0, 0.0);
    pose.pelvis = taichi_v3(-0.08, 0.57, -0.10);
    pose.lean = 20.0;
    pose.bend = -20.0;
    workout_hands_at(&pose, WORKOUT_AT_ARM, 56.0, 52.0, 0.96);
  }
  if (index >= 3) {
    pose.pelvis = taichi_v3(-0.12, 0.36, -0.10);
    pose.lean = 0.0;
    pose.bend = -55.0;
    pose.hands[1].mode = WORKOUT_AT_WORLD;
    pose.hands[1].at = taichi_v3(-0.60, 0.035, 0.0);
    pose.hands[1].flat = 1.0;
  }
  if (index >= 4) {
    pose.pelvis = taichi_v3(-0.16, 0.30, -0.10);
    pose.bend = -65.0;
  }
  if (index >= 5) {
    workout_foot(&pose, 0, 0.50, 0.18, 8.0, 0.0, 0.0);
    pose.bend = -68.0;
  }
  if (index >= 6) {
    workout_foot(&pose, 1, 0.10, -0.38, -5.0, 0.0, 0.0);
    pose.bend = -70.0;
  }
  if (index >= 7) {
    workout_foot(&pose, 1, 0.40, -0.25, 0.0, 0.0, 0.0);
    pose.bend = -70.0;
  }
  if (index >= 8) {
    workout_foot(&pose, 1, 0.59, 0.0, 0.0, 0.0, 0.0);
    pose.bend = -74.0;
  }
  if (index >= 9) {
    workout_foot(&pose, 0, 0.66, 0.0, 0.0, 0.0, 0.16);
    pose.pelvis = taichi_v3(-0.16, 0.33, 0.0);
    pose.lean = 1.0;
  }
  return (block.variant == WORKOUT_CUSTOM_LEFT ? workout_mirror(pose) : pose);
}

// Add the velocity terms of a quintic Hermite curve to workout_ease.
// Scaling by the segment duration gives both sides of each key the same
// velocity and zero acceleration, even when the step lengths differ.
static void workout_transfer(WorkoutPose *pose, WorkoutPose *key, WorkoutTransfer d,
                             double weight, TaiChiRig *rig) {
  TaiChiVec3 shift = taichi_v3(d.x, d.y, d.z);
  pose->pelvis = taichi_add_scaled3(pose->pelvis, shift, weight);
  pose->lean += weight * d.lean;
  pose->bend += weight * d.bend;
  // When switching reference frames, carry the free wrist with the trunk
  // up to the reach. A hand already on the mat or bench stays fixed.
  for (int side = 0; side < 2; side++) {
    if (pose->hands[side].mode != WORKOUT_AT_WORLD || key->hands[side].mode == WORKOUT_AT_WORLD)
      continue;
    WorkoutTrunk trunk = workout_trunk_for(key, rig);
    TaiChiVec3 hand = workout_hand_target(key, &trunk, side, rig);
    TaiChiVec3 omega = taichi_v3(d.lean * TAICHI_DEGREE, 0, 0);
    TaiChiVec3 axis = taichi_axis(trunk.pelvis_quat, 0, 0, 1);
    omega = taichi_add_scaled3(omega, axis, -d.bend * TAICHI_DEGREE);
    TaiChiVec3 velocity = taichi_add3(shift, taichi_cross3(omega, taichi_sub3(hand, key->pelvis)));
    pose->hands[side].at = taichi_add_scaled3(pose->hands[side].at, velocity, weight);
  }
}

static WorkoutPose workout_access_pose(WorkoutBlock block, int64_t time_ms,
                                       TaiChiRig *rig, WorkoutAccessCache *cache) {
  WorkoutRoute route = workout_route(block.exercise);
  if (time_ms <= 0) return workout_standing();
  if (time_ms >= route.keys[route.last].ms) return workout_custom_key(block, 0).pose;
  int support = workout_block_support(block.exercise);
  int index = 0;
  while (time_ms >= route.keys[index + 1].ms) index++;
  int duration = route.keys[index + 1].ms - route.keys[index].ms;
  time_ms -= route.keys[index].ms;
  WorkoutPose source, destination;
  WorkoutPose *from, *to;
  if (cache && cache->initialized && cache->index == index &&
      cache->block.exercise == block.exercise && cache->block.variant == block.variant &&
      cache->block.seconds == block.seconds) {
    from = &cache->from;to = &cache->to;
  } else {
    WorkoutPose start = workout_custom_key(block, 0).pose;
    source = workout_access_key(block, &start, index);
    destination = workout_access_key(block, &start, index + 1);
    from = &source;to = &destination;
    if (cache) {
      cache->from = source;cache->to = destination;cache->block = block;
      cache->index = index;cache->initialized = true;
    }
  }
  double u = (double)time_ms / duration;
  WorkoutPose pose = workout_path_pose(from, to, u, rig, true);
  for (int end = 0; end < 2; end++) {
    double t = end ? 1 - u : u, v = 1 - t;
    double weight = (end ? -1 : 1) * duration * 0.001 * t * v*v*v * (1 + 3*t);
    WorkoutTransfer d = route.keys[index + end];
    if (support == WORKOUT_SUPPORT_SIDE && block.variant == WORKOUT_CUSTOM_LEFT) {
      d.x = -d.x;
      d.bend = -d.bend;
    }
    if (support == WORKOUT_SUPPORT_HANDS && index == 4 && end) {
      // Match the ankle pivot used once both legs are extended.
      TaiChiVec3 ankle = workout_placed_foot(to, 0, rig).ankle;
      double run = to->pelvis.z - ankle.z;
      d.lean = -d.y / run / TAICHI_DEGREE;
      d.z = -d.y * (to->pelvis.y - ankle.y) / run;
    }
    workout_transfer(&pose, end ? to : from, d, weight, rig);
  }
  for (int side = 0; side < 2; side++) {
    if (support == WORKOUT_SUPPORT_UPRIGHT && to->hands[side].mode == WORKOUT_AT_ARM) {
      double reach = 2 * workout_ease((index + u) * 0.5) - index;
      pose.hands[side].at = taichi_lerp3(from->hands[side].at, to->hands[side].at, reach);
    }
    // A relaxed step crests once instead of hovering at full clearance.
    FootPose a = from->feet[side], b = to->feet[side];
    if (a.pitch == 0 && b.pitch == 0 && a.lift == 0 && b.lift == 0 && pose.feet[side].lift > 0) {
      double arc = 4 * u * (1 - u);
      double cap = taichi_max(from->pelvis.y, to->pelvis.y) < 0.43 ? 0.035 : 0.13;
      pose.feet[side].lift = arc * arc * arc * taichi_min(cap, 0.035 + 0.15 * taichi_hypot(b.x-a.x, b.z-a.z));
    }
  }
  if (support == WORKOUT_SUPPORT_HANDS) {
    if (index == 3 || index == 4) {
      // Keep the stepping ankle low and give it more time to pass the hip.
      int side = index == 3 ? 1 : 0;
      FootPose a = from->feet[side], b = to->feet[side];
      double step = taichi_clamp((u - 0.10) / 0.68, 0, 1);
      FootPose foot = workout_lerp_foot(a, b, step * step * (3 - 2 * step));
      foot.pitch = b.pitch * workout_ease_range(u, 0.49, 0.80);
      foot.lift = 0.10 * (workout_ease_range(u, 0, 0.35) - workout_ease_range(u, 0.78, 1));
      pose.feet[side] = foot;
      if (u > 0.78) {
        // As the toes uncurl, land on the final toe tip before the ball.
        PlacedFoot placed = workout_placed_foot(&pose, side, rig);
        double contact = 1 - workout_ease_range(placed.toe_tip.y, 0.001, 0.035);
        pose.feet[side].z += (b.z + rig->toe_tip - placed.toe_tip.z) * contact;
      }
    } else if (index >= 5) {
      workout_push_alignment(&pose, rig);
    }
  }
  if (support == WORKOUT_SUPPORT_SIDE)
    workout_path_bend(&pose, from, to, workout_ease(u), rig);
  // Access motions keep the kneecaps facing forward with the pelvis.
  // Transporting the bend around a deeply folded leg can choose the
  // opposite half-plane, sending the knee above the back on the way up.
  if (support == WORKOUT_SUPPORT_HANDS)
    for (int side = 0; side < 2; side++)
      pose.knees[side] = taichi_lerp3(from->knees[side], to->knees[side], workout_ease(u));
  return pose;
}

typedef WorkoutPicture WorkoutCustomFrame;

static TaiChiFraming workout_framing_between(TaiChiFraming a, TaiChiFraming b, double u) {
  TaiChiFraming value = a;
  value.camera.yaw = a.camera.yaw + (b.camera.yaw - a.camera.yaw) * u;
  value.camera.tilt = a.camera.tilt + (b.camera.tilt - a.camera.tilt) * u;
  value.camera.center = taichi_lerp3(a.camera.center, b.camera.center, u);
  value.view_height = a.view_height + (b.view_height - a.view_height) * u;
  value.view_center = a.view_center + (b.view_center - a.view_center) * u;
  return value;
}

static TaiChiFraming workout_custom_framing(int from, int to, double u) {
  return workout_framing_between(workout_framing_for(from), workout_framing_for(to), u);
}

static WorkoutCustomFrame workout_sequence_frame(WorkoutBlock next, WorkoutBlock prior,
                                                 WorkoutPhase phase, int elapsed_ms,
                                                 int length_ms, TaiChiRig *rig,
                                                 WorkoutActiveCache *cache,
                                                 WorkoutAccessCache *access,
                                                 WorkoutCursor *cursor, bool pose_needed) {
  if (phase == WORKOUT_PHASE_FINISH) {
    int out = workout_access_ms(prior.exercise);
    double opacity = 1 - workout_ease_range(elapsed_ms, out, out + WORKOUT_EXCHANGE_MS);
    if (cursor) *cursor = (WorkoutCursor){prior, WORKOUT_CURSOR_ACCESS,
        taichi_clamp(out - elapsed_ms, 0, out)};
    WorkoutPose pose = {0};
    if (pose_needed) pose = workout_access_pose(prior, out - elapsed_ms, rig, access);
    return (WorkoutCustomFrame){
        .pose = pose,
        .framing = workout_framing_for(prior.exercise),
        .prop = prior.exercise, .prop_opacity = opacity};
  }
  if (phase == WORKOUT_PHASE_WORK) {
    if (cursor) *cursor = (WorkoutCursor){next, WORKOUT_CURSOR_ACTIVE, elapsed_ms};
    WorkoutPose pose = {0};
    if (pose_needed) pose = workout_custom_active_pose(next, elapsed_ms, rig, cache);
    return (WorkoutCustomFrame){.pose = pose,
                                .framing = workout_framing_for(next.exercise),
                                .prop = next.exercise,
                                .prop_opacity = 1.0};
  }
  // Departure, camera/prop exchange, and arrival never overlap.
  int out = prior.exercise < 0 ? 0 : workout_access_ms(prior.exercise);
  int in = workout_access_ms(next.exercise);
  int exchange = length_ms < WORKOUT_EXCHANGE_MS ? length_ms / 3 : WORKOUT_EXCHANGE_MS;
  int available = length_ms - exchange;
  double scale = out + in > available ? (double)available / (out + in) : 1.0;
  int departure = (int)(out * scale);
  int arrival = length_ms - (int)(in * scale);
  int time = elapsed_ms;
  if (time < departure) {
    if (cursor) *cursor = (WorkoutCursor){prior, WORKOUT_CURSOR_ACCESS,
        (int64_t)((departure - time) / scale)};
    WorkoutPose pose = {0};
    if (pose_needed)
      pose = workout_access_pose(prior, (int64_t)((departure - time) / scale), rig, access);
    return (WorkoutCustomFrame){
        .pose = pose,
        .framing = workout_framing_for(prior.exercise),
        .prop = prior.exercise,
        .prop_opacity = 1.0};
  }
  if (time >= arrival) {
    if (cursor) *cursor = (WorkoutCursor){next, WORKOUT_CURSOR_ACCESS,
        (int64_t)((time - arrival) / scale)};
    WorkoutPose pose = {0};
    if (pose_needed)
      pose = workout_access_pose(next, (int64_t)((time - arrival) / scale), rig, access);
    return (WorkoutCustomFrame){
        .pose = pose,
        .framing = workout_framing_for(next.exercise),
        .prop = next.exercise,
        .prop_opacity = 1.0};
  }
  double blend = (double)(time - departure) / (double)(arrival - departure);
  if (cursor) *cursor = (WorkoutCursor){next, WORKOUT_CURSOR_STANDING, 0};
  int prop = (blend < 0.5 ? prior.exercise : next.exercise);
  double opacity = (blend < 0.5 ? 1.0 - workout_ease(blend * 2.0)
                                : workout_ease((blend - 0.5) * 2.0));
  WorkoutPose standing = workout_standing();
  if (arrival - departure > 1500) {
    double amount = workout_ease_range(time - departure, 0, 700) *
                    workout_ease_range(arrival - time, 0, 700);
    workout_breathe(&standing, time - departure, amount, false);
  }
  return (WorkoutCustomFrame){.pose = standing,
                              .framing = workout_custom_framing(
                                  prior.exercise, next.exercise, workout_ease(blend)),
                              .prop = prop,
                              .prop_opacity = opacity};
}

/* A foot either keeps its heel or ball planted while turning, or gets
   clear of the floor before travelling to its next point of support. */
FootPose workout_step_foot(FootPose from, FootPose to, double u, const TaiChiRig *rig) {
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

static void workout_box(WorkoutScene *scene, TaiChiVec3 low, TaiChiVec3 high,
                        uint32_t color) {
  if (scene->box_count < WORKOUT_BOX_CAPACITY) {
    scene->boxes[scene->box_count++] = (WorkoutBox){low, high, color};
  }
}

static void workout_equipment(WorkoutScene *scene, int exercise, bool dark) {
  WorkoutProp prop = workout_prop_for(exercise);
  if (prop.wall) {
    workout_box(scene, taichi_v3(-0.55, 0.0, prop.wall_at - 0.08),
                taichi_v3(0.55, 1.95, prop.wall_at), dark ? 0x31444a : 0xd3e2dd);
    return;
  }
  if (!prop.bench) {
    return;
  }
  uint32_t leg = dark ? 0x6a4d38 : 0x5c3f2d;
  double near = taichi_min(prop.bench_near, prop.bench_far);
  double far = taichi_max(prop.bench_near, prop.bench_far);
  double half = 0.3;
  double slab = 0.045;
  double xs[] = {-half + 0.03, half - 0.07};
  double zs[] = {near + 0.03, far - 0.07};
  for (int x = 0; x < 2; x++) {
    for (int z = 0; z < 2; z++) {
      workout_box(scene, taichi_v3(xs[x], 0.0, zs[z]),
                  taichi_v3(xs[x] + 0.04, WORKOUT_BENCH_TOP - slab, zs[z] + 0.04), leg);
    }
  }
  workout_box(scene, taichi_v3(-half, WORKOUT_BENCH_TOP - slab, near),
              taichi_v3(half, WORKOUT_BENCH_TOP, far), dark ? 0x9a7556 : 0x8c6448);
}

static void workout_picture_scene(WorkoutScene *scene, WorkoutPicture picture,
                                   int dark, double aspect) {
  picture.framing.view_height = taichi_max(picture.framing.view_height, 2.2 / aspect);
  scene->framing = picture.framing;
  scene->box_count = 0;
  scene->box_opacity = picture.prop_opacity;
  if (picture.prop >= 0 && picture.prop_opacity > 0.0) {
    workout_equipment(scene, picture.prop, dark);
  }
  scene->solved = workout_solve(&picture.pose, &scene->rig);
}

void workout_scene(WorkoutScene *scene, WorkoutBlock next, WorkoutBlock prior,
                   WorkoutPhase phase, int elapsed_ms, int length_ms, int total_ms,
                   int custom, int dark, double aspect) {
  scene->rig = workout_rig();
  (void)custom;
  (void)total_ms;
  WorkoutCustomFrame picture =
      workout_sequence_frame(next, prior, phase, elapsed_ms, length_ms, &scene->rig, NULL, NULL, NULL, true);
  workout_picture_scene(scene, picture, dark, aspect);
}

static bool workout_same_move(WorkoutBlock a, WorkoutBlock b) {
  return a.exercise == b.exercise && a.variant == b.variant;
}

static double workout_active_period(WorkoutBlock block, WorkoutActiveCache *cache) {
  workout_active_cache(cache, block);
  if (block.exercise == WORKOUT_SIDE_PLANK && block.variant == WORKOUT_CUSTOM_ORDINARY)
    return block.seconds * 1000;
  if (cache->count == 1) return 4000;
  int length = block.seconds * 1000;
  int cycles = length / cache->period_ms;
  return (double)length / (cycles > 0 ? cycles : 1);
}

static double workout_next_anchor(WorkoutBlock block, double time_ms,
                                  WorkoutActiveCache *cache) {
  double length = block.seconds * 1000;
  if (block.exercise == WORKOUT_SIDE_PLANK && block.variant == WORKOUT_CUSTOM_ORDINARY) {
    if (time_ms <= 0 || time_ms >= length) return time_ms;
    return time_ms <= length / 2 ? length / 2 : length;
  }
  double period = workout_active_period(block, cache);
  if (cache->count == 1) period = 2000; // Breathing crosses its contact anchor twice.
  double local = fmod(time_ms, period);
  if (local < 0.001 || (cache->count > 1 &&
      local / period * cache->period_ms < cache->keys[0].hold_ms)) return time_ms;
  return taichi_min(length, ceil(time_ms / period) * period);
}

static void workout_seek_exchange(WorkoutPlayback *p, WorkoutPicture standing,
                                   WorkoutPicture target) {
  p->origin = standing;
  p->exchange_framing = target.framing;
  p->motion_ms = 0;
  p->stage = WORKOUT_SEEK_EXCHANGE;
  p->exchange_prop = target.prop;
}

static void workout_seek_depart(WorkoutPlayback *p, WorkoutPicture target) {
  p->motion_block = p->cursor.block;
  p->motion_ms = p->cursor.time_ms;
  if (p->motion_block.exercise == WORKOUT_SIDE_PLANK &&
      (p->cursor.kind == WORKOUT_CURSOR_ACTIVE || p->cursor.kind == WORKOUT_CURSOR_SIDE_SETTLE)) {
    double t = p->cursor.time_ms / (p->motion_block.seconds * 1000) * 30000;
    bool ordinary = p->motion_block.variant == WORKOUT_CUSTOM_ORDINARY;
    if (ordinary && p->cursor.kind == WORKOUT_CURSOR_ACTIVE &&
        ((t >= 15000 && t < 17400) || t >= 27600)) {
      p->stage = WORKOUT_SEEK_SIDE_RETURN;
      p->motion_ms = t;
      p->motion_end_ms = t < 17400 ? 15000 : 30000;
    } else {
      p->stage = WORKOUT_SEEK_SIDE_OUT;
      p->origin = p->shown;p->motion_ms = 0;
      p->motion_end_ms = ordinary && t >= 17400 && t < 27600 ? 27600 : 0;
    }
  } else if (p->cursor.kind == WORKOUT_CURSOR_ACTIVE) {
    p->stage = WORKOUT_SEEK_ACTIVE_OUT;
    p->motion_end_ms = workout_next_anchor(p->motion_block, p->motion_ms, &p->active);
  } else if (p->cursor.kind == WORKOUT_CURSOR_ACCESS) {
    p->stage = WORKOUT_SEEK_ACCESS_OUT;
  } else {
    workout_seek_exchange(p, p->shown, target);
  }
}

/* Seeking follows the same keyed active and access trajectories as normal
   play. It never interpolates a supported pose directly to another stance. */
static WorkoutPicture workout_seek_picture(WorkoutPlayback *p, WorkoutPicture target,
                                            WorkoutCursor goal, double dt, bool moving,
                                            TaiChiRig *rig, WorkoutCursor *cursor) {
  WorkoutPicture picture = p->shown;
  *cursor = p->cursor;
  p->seek_ms += dt;
  if (p->stage == WORKOUT_SEEK_SIDE_OUT) {
    p->motion_ms = taichi_min(700, p->motion_ms + dt);
    WorkoutPose low = workout_custom_key(p->motion_block, 0).pose;
    if (p->motion_end_ms > 0) low = workout_rolled(low);
    picture.pose = workout_path_pose(&p->origin.pose, &low, p->motion_ms / 700, rig, false);
    *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_SIDE_SETTLE,
        p->motion_end_ms / 30000 * p->motion_block.seconds * 1000};
    if (p->motion_ms >= 700) {
      if (p->motion_end_ms > 0) {
        p->stage = WORKOUT_SEEK_SIDE_RETURN;p->motion_ms = 27600;p->motion_end_ms = 30000;
      } else {
        p->stage = WORKOUT_SEEK_ACCESS_OUT;
        p->motion_ms = workout_access_ms(p->motion_block.exercise);
      }
    }
  } else if (p->stage == WORKOUT_SEEK_SIDE_RETURN) {
    double direction = p->motion_end_ms > p->motion_ms ? 1 : -1;
    p->motion_ms += direction * taichi_min(dt * 30.0 / p->motion_block.seconds, fabs(p->motion_end_ms - p->motion_ms));
    double time = p->motion_ms / 30000 * p->motion_block.seconds * 1000;
    picture.pose = workout_custom_active_pose(p->motion_block, (int64_t)llround(time), rig, &p->active);
    *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACTIVE, time};
    if (fabs(p->motion_ms - p->motion_end_ms) < 0.001) {
      p->stage = WORKOUT_SEEK_ACCESS_OUT;
      p->motion_ms = workout_access_ms(p->motion_block.exercise);
    }
  } else if (p->stage == WORKOUT_SEEK_ACTIVE_OUT) {
    p->motion_ms = taichi_min(p->motion_end_ms, p->motion_ms + dt);
    picture.pose = workout_custom_active_pose(p->motion_block, (int64_t)ceil(p->motion_ms), rig, &p->active);
    *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACTIVE, ceil(p->motion_ms)};
    if (p->motion_ms >= p->motion_end_ms) {
      p->stage = WORKOUT_SEEK_ACCESS_OUT;
      p->motion_ms = workout_access_ms(p->motion_block.exercise);
    }
  } else if (p->stage == WORKOUT_SEEK_ACCESS_OUT) {
    p->motion_ms = taichi_max(0, p->motion_ms - dt * 2);
    picture.pose = workout_access_pose(p->motion_block, (int64_t)p->motion_ms, rig, &p->access);
    *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACCESS, (int64_t)p->motion_ms};
    if (p->motion_ms <= 0) {
      *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_STANDING, 0};
      workout_seek_exchange(p, picture, target);
    }
  } else if (p->stage == WORKOUT_SEEK_EXCHANGE) {
    if (target.prop != p->exchange_prop) {
      if (p->motion_ms >= WORKOUT_EXCHANGE_MS / 2)
        workout_seek_exchange(p, p->shown, target);
      p->exchange_prop = target.prop;
    }
    p->motion_ms = taichi_min(WORKOUT_EXCHANGE_MS, p->motion_ms + dt);
    double u = p->motion_ms / WORKOUT_EXCHANGE_MS;
    picture = p->origin;
    picture.pose = workout_standing();
    picture.framing = workout_framing_between(p->origin.framing, p->exchange_framing, workout_ease(u));
    if (u < 0.5) picture.prop_opacity *= 1 - workout_ease(u * 2);
    else {
      picture.prop = p->exchange_prop;
      picture.prop_opacity = target.prop_opacity * workout_ease(u * 2 - 1);
    }
    *cursor = (WorkoutCursor){goal.block, WORKOUT_CURSOR_STANDING, 0};
    double framing_error = fabs(picture.framing.camera.yaw - target.framing.camera.yaw) +
        fabs(picture.framing.camera.tilt - target.framing.camera.tilt) +
        fabs(picture.framing.view_height - target.framing.view_height) +
        fabs(picture.framing.view_center - target.framing.view_center) +
        taichi_distance3(picture.framing.camera.center, target.framing.camera.center);
    if (u >= 1 && framing_error >= 0.000001) {
      workout_seek_exchange(p, picture, target);
    } else if (u >= 1) {
      if (goal.kind == WORKOUT_CURSOR_STANDING ||
          (goal.kind == WORKOUT_CURSOR_ACCESS && goal.time_ms <= 0)) {
        p->seeking = false;picture = target;*cursor = goal;
      } else {
        p->motion_block = goal.block;
        p->motion_ms = 0;
        double access = workout_access_ms(goal.block.exercise);
        p->motion_end_ms = moving ? workout_next_anchor(goal.block,
            goal.time_ms + access / 2, &p->active) : -1;
        p->stage = WORKOUT_SEEK_ACCESS_IN;
      }
    }
  } else if (p->stage == WORKOUT_SEEK_ACCESS_IN) {
    if (goal.kind == WORKOUT_CURSOR_STANDING || !workout_same_move(goal.block, p->motion_block)) {
      workout_seek_depart(p, target);
    } else {
      double end = goal.kind == WORKOUT_CURSOR_ACCESS ? goal.time_ms :
                   workout_access_ms(p->motion_block.exercise);
      double distance = end - p->motion_ms;
      double step = dt * 2;
      if (moving && goal.kind == WORKOUT_CURSOR_ACTIVE && distance > 0 &&
          goal.block.exercise != WORKOUT_SIDE_PLANK) {
        // Land on the next live entry anchor rather than chasing a full
        // moving cycle after arriving. Slower access retains its contacts.
        if (p->motion_end_ms < 0)
          p->motion_end_ms = workout_next_anchor(goal.block,
              goal.time_ms + distance / 2, &p->active);
        double wait = taichi_max(dt, p->motion_end_ms - goal.time_ms);
        step = taichi_min(step, distance * dt / wait);
      }
      p->motion_ms += taichi_clamp(distance, -step, step);
      picture.pose = workout_access_pose(p->motion_block, (int64_t)p->motion_ms, rig, &p->access);
      *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACCESS, (int64_t)p->motion_ms};
      if (fabs(distance) <= step + 0.001) {
        if (goal.kind == WORKOUT_CURSOR_ACTIVE && goal.block.exercise == WORKOUT_SIDE_PLANK) {
          p->stage = WORKOUT_SEEK_SIDE_IN;p->motion_ms = 0;p->motion_end_ms = 0;
          p->origin = picture;
        } else if (goal.kind == WORKOUT_CURSOR_ACCESS || (moving &&
            goal.time_ms + dt >= p->motion_end_ms)) {
          if (goal.kind == WORKOUT_CURSOR_ACCESS)
            target.pose = workout_access_pose(goal.block, (int64_t)goal.time_ms, rig, &p->access);
          else
            target.pose = workout_custom_active_pose(goal.block, (int64_t)goal.time_ms, rig, &p->active);
          p->seeking = false;picture = target;*cursor = goal;
        } else {
          p->stage = WORKOUT_SEEK_ACTIVE_IN;p->motion_ms = 0;
        }
      }
    }
  } else if (p->stage == WORKOUT_SEEK_SIDE_IN || p->stage == WORKOUT_SEEK_SIDE_LOW_IN ||
             p->stage == WORKOUT_SEEK_SIDE_ROLL_IN) {
    if (goal.kind != WORKOUT_CURSOR_ACTIVE || !workout_same_move(goal.block, p->motion_block)) {
      workout_seek_depart(p, target);
    } else {
      bool ordinary = p->motion_block.variant == WORKOUT_CUSTOM_ORDINARY;
      double t = goal.time_ms / (p->motion_block.seconds * 1000) * 30000;
      bool other = ordinary && t >= 15000 && t < 27600;
      bool rolling = ordinary && ((t >= 15000 && t < 17400) || t >= 27600);
      if (p->stage == WORKOUT_SEEK_SIDE_IN &&
          (rolling || other != (p->motion_end_ms > 0))) {
        // Lower onto the current support anchor before changing sides.
        // A live target may begin its roll during this short hip settle.
        p->stage = WORKOUT_SEEK_SIDE_LOW_IN;p->motion_ms = 0;p->origin = p->shown;
      }
      if (p->stage == WORKOUT_SEEK_SIDE_LOW_IN) {
        p->motion_ms = taichi_min(700, p->motion_ms + dt);
        bool source_other = p->motion_end_ms > 0;
        WorkoutPose low = workout_custom_key(p->motion_block, 0).pose;
        if (source_other) low = workout_rolled(low);
        picture.pose = workout_path_pose(&p->origin.pose, &low, p->motion_ms / 700, rig, false);
        *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_SIDE_SETTLE,
            p->motion_end_ms / 30000 * p->motion_block.seconds * 1000};
        if (p->motion_ms >= 700) {
          if (rolling || source_other != other) {
            p->stage = WORKOUT_SEEK_SIDE_ROLL_IN;
            bool forward_roll = rolling ? t < 17400 : other;
            p->motion_ms = forward_roll ? (source_other ? 17400 : 15000) :
                                         (source_other ? 27600 : 30000);
            p->motion_end_ms = forward_roll ? (source_other ? 15000 : 17400) :
                                             (source_other ? 30000 : 27600);
          } else {
            p->stage = WORKOUT_SEEK_SIDE_IN;p->motion_ms = 0;p->origin = picture;
          }
        }
      } else if (p->stage == WORKOUT_SEEK_SIDE_ROLL_IN) {
        double end = p->motion_end_ms;
        if (rolling && t >= taichi_min(p->motion_ms, end) &&
            t <= taichi_max(p->motion_ms, end)) end = t;
        double direction = end > p->motion_ms ? 1 : -1;
        p->motion_ms += direction * taichi_min(dt * 30.0 / p->motion_block.seconds, fabs(end - p->motion_ms));
        double time = p->motion_ms / 30000 * p->motion_block.seconds * 1000;
        picture.pose = workout_custom_active_pose(p->motion_block, (int64_t)llround(time), rig, &p->active);
        *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACTIVE, time};
        if (fabs(p->motion_ms - end) < 0.001 && end != p->motion_end_ms) {
          p->seeking = false;picture = target;*cursor = goal;
        } else if (fabs(p->motion_ms - p->motion_end_ms) < 0.001) {
          p->stage = WORKOUT_SEEK_SIDE_IN;p->motion_ms = 0;
          p->motion_end_ms = p->motion_end_ms == 17400 || p->motion_end_ms == 27600 ? 27600 : 0;
          p->origin = picture;
        }
      } else {
        p->motion_ms = taichi_min(700, p->motion_ms + dt);
        picture.pose = workout_path_pose(&p->origin.pose, &target.pose,
            p->motion_ms / 700, rig, false);
        *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_SIDE_SETTLE,
            p->motion_end_ms / 30000 * p->motion_block.seconds * 1000};
        if (p->motion_ms >= 700) {p->seeking = false;picture = target;*cursor = goal;}
      }
    }
  } else {
    if (goal.kind != WORKOUT_CURSOR_ACTIVE || !workout_same_move(goal.block, p->motion_block) ||
        goal.block.seconds != p->motion_block.seconds) {
      workout_seek_depart(p, target);
    } else {
      double period = workout_active_period(p->motion_block, &p->active);
      double local = fmod(p->motion_ms, period), target_local = fmod(goal.time_ms, period);
      double gap = fmod(target_local - local + period, period);
      if (gap <= dt + 0.001 || period - gap <= dt + 0.001) {
        p->seeking = false;picture = target;*cursor = goal;
      } else {
        p->motion_ms += dt;
        if (p->motion_ms >= p->motion_block.seconds * 1000)
          p->motion_ms = fmod(p->motion_ms, period);
        picture.pose = workout_custom_active_pose(p->motion_block, (int64_t)p->motion_ms, rig, &p->active);
        *cursor = (WorkoutCursor){p->motion_block, WORKOUT_CURSOR_ACTIVE, (int64_t)p->motion_ms};
      }
    }
  }
  return picture;
}

void workout_playback_scene(WorkoutPlayback *p, WorkoutScene *scene,
                            WorkoutBlock next, WorkoutBlock prior, WorkoutPhase phase,
                            int elapsed_ms, int length_ms, int total_ms, int custom,
                            int dark, double aspect, double clock_ms, bool paused) {
  (void)custom;
  scene->rig = workout_rig();
  WorkoutCursor goal = {0};
  bool pose_needed = !p->seeking || p->stage == WORKOUT_SEEK_ACTIVE_IN ||
      p->stage == WORKOUT_SEEK_SIDE_IN || p->stage == WORKOUT_SEEK_SIDE_LOW_IN ||
      p->stage == WORKOUT_SEEK_SIDE_ROLL_IN;
  // Departure/exchange need only the destination cursor, framing and prop.
  // Keep the bounded key caches on the trajectory actually being rendered.
  WorkoutPicture target = workout_sequence_frame(next, prior, phase, elapsed_ms,
      length_ms, &scene->rig, &p->active, &p->access, &goal, pose_needed);
  if (!pose_needed && goal.kind == WORKOUT_CURSOR_ACCESS && goal.time_ms <= 0)
    target.pose = workout_standing();
  double dt = p->initialized ? taichi_max(0, clock_ms - p->clock_ms) : 0;
  int jump = total_ms - p->total_ms;
  bool finish_interrupt = phase == WORKOUT_PHASE_FINISH && p->initialized &&
                          p->seeking && !p->finishing;
  if (phase != WORKOUT_PHASE_FINISH) p->finishing_seek = false;
  if (finish_interrupt) {
    p->finishing_seek = true;p->finish_framing = p->shown.framing;
  }
  p->finishing = phase == WORKOUT_PHASE_FINISH;
  if (p->finishing_seek) {
    target = (WorkoutPicture){.pose = workout_standing(), .framing = p->finish_framing,
                              .prop = -1, .prop_opacity = 0};
    goal = (WorkoutCursor){next, WORKOUT_CURSOR_STANDING, 0};
  }
  if (p->initialized && (jump < 0 || jump > dt + 100 ||
      finish_interrupt ||
      (p->seeking && (!workout_same_move(next, p->goal) || next.seconds != p->goal.seconds)))) {
    bool departing = p->seeking && (p->stage == WORKOUT_SEEK_ACTIVE_OUT ||
                                    p->stage == WORKOUT_SEEK_ACCESS_OUT || p->stage == WORKOUT_SEEK_SIDE_OUT ||
                                    p->stage == WORKOUT_SEEK_SIDE_RETURN);
    if (!p->seeking) p->seek_ms = 0;
    p->goal = next;
    if (!departing) workout_seek_depart(p, target);
    p->seeking = true;
  }
  WorkoutCursor cursor = goal;
  if (p->initialized && paused) {
    target = p->shown;cursor = p->cursor;
  } else if (p->seeking) {
    target = workout_seek_picture(p, target, goal, taichi_min(dt, 50),
        goal.time_ms > p->goal_time_ms + 1 && goal.kind == WORKOUT_CURSOR_ACTIVE, &scene->rig, &cursor);
  }
  p->goal_time_ms = goal.time_ms;
  p->shown = target;p->cursor = cursor;
  p->block = cursor.block;
  if (p->block.exercise < 0) p->block = next;
  p->total_ms = total_ms;p->clock_ms = clock_ms;p->initialized = true;
  workout_picture_scene(scene, target, dark, aspect);
}

bool workout_playback_finished(const WorkoutPlayback *p) {
  return p && p->initialized && p->finishing && !p->seeking &&
         (p->cursor.kind == WORKOUT_CURSOR_STANDING ||
          (p->cursor.kind == WORKOUT_CURSOR_ACCESS && p->cursor.time_ms <= 0)) &&
         p->shown.prop_opacity <= 0;
}
