/* The original Sun Salutation choreography, in metres. +Y is up and +Z
   faces forward. Both rounds use the same camera and planted hand positions. */
#include "salutation.h"
#include "movement.h"

static double eased(double u) {
  return taichi_smoothstep(taichi_clamp(u, 0, 1));
}

static int move_ticks(SalutationTime time) {
  return (int)taichi_min(360, time.breath_ticks * 3 / 4);
}

static void joint_planes(WorkoutPose *pose, TaiChiRig *rig, int leading, double u) {
  WorkoutTrunk trunk = workout_trunk_for(pose, rig);
  for (int side = 0; side < 2; side++) {
    double sign = taichi_side_sign(side);
    // Open only the leading knee out alongside the ribs in a low lunge.
    double forward =
        taichi_smooth_ramp(pose->feet[side].z - pose->pelvis.z, 0.09, 0.30);
    if (side == leading) {
      // Keep the knee beside the ribs until the ankle passes under the hip.
      forward = 1 - eased((u - 0.28) / 0.45);
    }
    TaiChiVec3 knee = taichi_rotate(taichi_v3(sign * (0.025 + 0.52 * forward), 0, 1),
                                    workout_conjugate(trunk.pelvis_quat));
    knee.x *= sign;
    pose->knees[side] = knee;
    // Keep elbows facing back as the hands meet the ground during a fold.
    WorkoutHand *hand = &pose->hands[side];
    if (hand->flat > 0) {
      // When the chest lowers past the wrists, a fixed backward hint can
      // put the elbow below the floor. Keep the elbow above the line from
      // the shoulder to the planted wrist throughout the descent.
      TaiChiVec3 pole = taichi_v3(sign * 0.08, 0.6, -1);
      if (hand->mode == WORKOUT_AT_WORLD) {
        TaiChiVec3 reach = taichi_sub3(hand->at, trunk.shoulders[side]);
        pole = taichi_v3(sign * 0.046, reach.z, reach.y);
      }
      TaiChiVec3 elbow = taichi_rotate(pole, workout_conjugate(trunk.chest_quat));
      elbow.x *= sign;
      double weight = hand->flat;
      if (hand->mode == WORKOUT_AT_ARM) {
        // The blended arm already inherits the final planted pole.
        weight *= 1 - eased((weight - 0.8) / 0.2);
      }
      hand->pole = taichi_lerp3(hand->pole, elbow, weight);
    }
  }
}

// Forward travel for knee contact at each VRM's measured shin length.
static double kneeling_travel(int male) {
  return male ? 0.181 : 0.200;
}

static WorkoutPose posture(int step, int other_side, TaiChiRig *rig, int male) {
  WorkoutPose pose = workout_standing();
  pose.pelvis = taichi_v3(0, 0.904, 0.284);
  workout_feet(&pose, 0.075, 0.301, 0, 0, 0);
  // The VRM arms are shorter than the exercise rig. Keep a slight bend
  // at rest and overhead so neither elbow snaps out of full extension.
  workout_hands_at(&pose, WORKOUT_AT_ARM, 4, 20, male ? 0.833 : 0.855);
  joint_planes(&pose, rig, -1, 0);
  if (step < 0) {
    return pose;
  }
  if (step == 0 || step == 11) {
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.014, 1.20, 0.49);
    workout_elbows(&pose, 0.4, -1, -0.1);
    pose.hands[0].upright = pose.hands[1].upright = 1;
  } else if (step == 1) {
    workout_body(&pose, 0, 0.893, 0.31, 0, -8, 0, 0, -16, -14);
    workout_hands_at(&pose, WORKOUT_AT_ARM, 196, 12, 0.79);
  } else if (step == 10) {
    workout_hands_at(&pose, WORKOUT_AT_ARM, 178, 30, 0.78);
    pose.head = -8;
  } else {
    // The authored feet have different ankle-to-ball distances. Anchor the
    // ankle, then derive the ball contact when the toes roll under or over.
    double pitch = 75 * TAICHI_DEGREE;
    double back =
        -0.711 - rig->ankle_height * sin(pitch) - rig->ball * (1 - cos(pitch));
    if (step == 6) {
      back = -0.731 - rig->ankle_height - rig->ball;
    }
    // With the fingers rolled down, both VRMs rest 33 mm below the wrist.
    workout_hands_at(&pose, WORKOUT_AT_WORLD, 0.155, 0.033, 0.447);
    workout_flat_hands(&pose, 1);
    if (step == 2 || step == 9) {
      workout_body(&pose, 0, 0.694, 0.245, 0, 93, 0, 0, 62, -21);
    } else if (step == 3 || step == 8) {
      // Each VRM has a different thigh-to-shin ratio. Shift the pelvis back
      // just far enough for the trailing knee to settle on the mat while
      // leaving the hands, front foot and rear toes planted.
      workout_body(&pose, 0, 0.342, male ? -0.024 : -0.038, 0, 43, 0, 0, 55, -44);
      workout_foot(&pose, 1, -0.075, back, 0, -75, 0);
      if ((step == 8) != other_side) {
        pose = workout_mirror(pose);
      }
    } else {
      workout_feet(&pose, 0.075, step == 7 ? -0.75 : back, 0,
                   step == 6   ? -170
                   : step == 7 ? -22
                               : -75,
                   0);
      if (step == 4) {
        workout_body(&pose, 0, 0.343, 0.105, 0, 77, 0, 0, 0, -12);
        workout_elbows(&pose, 0.55, -0.7, -0.35);
      } else if (step == 5) {
        // Draw the toes in with the knees so the shoulders travel beyond
        // the wrists. The bend then keeps both elbows pointing backward.
        workout_body(&pose, 0, 0.31, 0.136, 0, 121, 0, 0, 0, -96);
        for (int side = 0; side < 2; side++) {
          pose.feet[side].z += kneeling_travel(male);
        }
      } else if (step == 6) {
        workout_body(&pose, 0, 0.13, 0.095, 0, 52, 0, 0, -14, -72);
      } else {
        workout_body(&pose, 0, 0.657, -0.121, 0, 138, 0, 0, 0, -22);
      }
    }
  }
  joint_planes(&pose, rig, -1, 0);
  return pose;
}

static WorkoutPose sequence(SalutationTime time, TaiChiRig *rig, int male) {
  const int prayer = 96;
  if (time.phase == 0) {
    return posture(-1, 0, rig, male);
  }
  if (time.phase == 2) {
    WorkoutPose start = posture(11, 0, rig, male), rest = posture(-1, 0, rig, male);
    return workout_blend(&start, &rest, eased((double)time.ticks / prayer), rig);
  }
  int step = time.step;
  int move = step == 0 ? prayer : move_ticks(time);
  WorkoutPose to = posture(step, time.other_side, rig, male);
  if (time.ticks >= move) {
    // Let the chest rise during a hold without moving the contact points.
    int held = time.ticks - move, length = time.step_ticks - move;
    if (held > 0 && held < length) {
      double breaths = taichi_max(1, (length + 120) / 240);
      double swell = sin(TAICHI_PI * breaths * held / length);
      to.curl -= 2 * swell * swell;
      to.head -= 1.5 * swell * swell;
    }
    joint_planes(&to, rig, -1, 0);
    return to;
  }
  WorkoutPose from = posture(step - 1, time.other_side, rig, male);
  double u = (double)time.ticks / move;
  double body = eased(u / 0.84), head = eased((u - 0.16) / 0.84);
  WorkoutPose pose = workout_blend(&from, &to, body, rig);
  WorkoutPose arms = workout_blend(&from, &to, eased((u - 0.08) / 0.84), rig);
  for (int side = 0; side < 2; side++) {
    pose.hands[side] = arms.hands[side];
    // Soften the elbows during the sweep and turn the fingers forward
    // before the hands reach the mat.
    WorkoutHand *hand = &pose.hands[side];
    if (step == 2 || step == 10) {
      double flat = hand->flat;
      hand->at.z -= (0.12 + 0.30 * flat * flat * flat) * flat * (1 - flat);
      hand->pole.x += 2.0 * flat * (1 - flat);
      hand->flat += 0.9 * flat * flat * (1 - flat);
    }
    pose.feet[side] =
        (step == 5 || step == 6 || step == 7 || (step == 8 && to.feet[side].z < 0))
            ? workout_lerp_foot(from.feet[side], to.feet[side], step == 5 ? body : head)
            : workout_step_foot(from.feet[side], to.feet[side], u, rig);
  }
  int leading = -1;
  if (step == 3) {
    // Wait for the trailing foot to reach the back of the mat before
    // settling onto that knee.
    pose.pelvis.y = from.pelvis.y + (to.pelvis.y - from.pelvis.y) * eased(u);
    // Fold over the thigh while the rear knee is still travelling.
    double arc = sin(TAICHI_PI * u);
    pose.lean += 10 * arc * arc;
  } else if (step == 4) {
    // Rise before toe-off and stay back over the planted leg until the
    // stepping knee clears the mat. Round the upper back as the hips rise
    // so both VRMs can reach the planted wrists without stretching.
    double rise = eased(u / 0.30) * (1 - eased((u - 0.52) / 0.40));
    pose.lean += 14 * rise;
    pose.curl += 13 * rise;
    pose.pelvis.y += 0.16 * rise;
    // Move onto the supporting toes gradually, keeping the hip over the
    // stepping ankle as it swings back rather than folding the thigh up.
    pose.pelvis.z = from.pelvis.z + (to.pelvis.z - from.pelvis.z) * eased(u) - 0.04 * rise;
    // Rolling onto the ball already raises the ankle. Add only toe clearance.
    leading = from.feet[0].z > 0 ? 0 : 1;
    pose.feet[leading].pitch = to.feet[leading].pitch * taichi_step_travel(u, 1, 1);
    pose.feet[leading].lift = 0.022 * taichi_step_raise(u) * eased(u / 0.35);
  } else if (step == 6) {
    // Extend the legs while rolling off the balls of the feet. Otherwise
    // the intermediate ankle targets drive bent knees through the mat.
    double slide = sin(TAICHI_PI * taichi_clamp(u / 0.85, 0, 1));
    for (int side = 0; side < 2; side++) {
      pose.feet[side].z -= (male ? 0.053 : 0.042) * slide * slide;
    }
    // Start lifting the chest before lowering the hips into cobra.
    double press = sin(TAICHI_PI * taichi_clamp(u / 0.48, 0, 1));
    pose.pelvis.y += 0.012 * press * press;
    double travel = kneeling_travel(male);
    pose.pelvis.z = from.pelvis.z +
                    (to.pelvis.z - from.pelvis.z + travel) * eased(u / 0.6) -
                    travel * head;
    // Keep the longer shin clear until the foot finishes rolling over.
    if (male) {
      pose.pelvis.z += 0.004 * eased((u - 0.67) / 0.12) * (1 - eased((u - 0.79) / 0.16));
    }
  } else if (step == 7) {
    double rise = eased(u / 0.6);
    pose.pelvis.y = from.pelvis.y + (to.pelvis.y - from.pelvis.y) * rise;
    pose.lean = workout_lerp_angle(from.lean, to.lean, rise);
  }
  pose.head = workout_lerp_angle(from.head, to.head, head);
  joint_planes(&pose, rig, leading, u);
  return pose;
}

void salutation_scene(SalutationTime time, int male, double aspect, TaiChiRig *rig,
                      TaiChiSolved *solved, TaiChiFraming *framing) {
  *rig = workout_rig();
  // Measured sole and ball offsets after each VRM is scaled to the rig.
  rig->ankle_height = male ? 0.112 : 0.084;
  rig->ball = male ? 0.154 : 0.127;
  WorkoutPose pose = sequence(time, rig, male);
  if (time.phase == 1 && ((time.step >= 2 && time.step <= 4) ||
                          (time.step >= 8 && time.step <= 10))) {
    // Keep the thigh outside the ribs in both directions. The stepping
    // foot already has a lateral knee guide on the way into plank.
    double swing = time.step == 4 ? 0.52 : 1.2;
    double opening = swing * taichi_smooth_ramp(pose.lean, 43, 63);
    if (male) {
      // The wider trousers need extra clearance in a deep fold. The first
      // lunge folds over the front leg before the trailing knee settles.
      opening += 0.55 * taichi_smooth_ramp(pose.lean, 0, 43);
      if (time.step != 8 && time.step != 4)
        opening += 2.0 * taichi_smooth_ramp(pose.lean, 63, 88);
      if (time.step == 3) {
        double travel = eased((double)time.ticks / move_ticks(time));
        opening += 3.5 * sin(TAICHI_PI * travel);
      }
    }
    for (int side = 0; side < 2; ++side) {
      double advance = taichi_smooth_ramp(pose.feet[side].z, -0.75, -0.12);
      // Ease the angle so a wide bend does not snap outward at toe-off.
      pose.knees[side].x += tan(advance * atan(opening));
    }
  }
  *solved = salutation_solve(&pose, rig);
  // The model's fingers rise away from the heel of the palm in the bind
  // pose. Roll the hands into contact as the fold settles onto the mat.
  double flat = pose.hands[0].flat;
  if (flat > 0) {
    TaiChiQuat roll = taichi_axis_angle(taichi_v3(1, 0, 0), 11.6 * TAICHI_DEGREE * flat);
    for (int side = 0; side < 2; side++) {
      TaiChiVec3 wrist = solved->wrists[side];
      TaiChiVec3 palm = taichi_sub3(solved->palms[side], wrist);
      solved->palms[side] = taichi_add3(wrist, taichi_rotate(palm, roll));
      solved->hand_quats[side] = taichi_multiply(roll, solved->hand_quats[side]);
    }
  }
  // The exercise solver pivots about a point at the ball. Account for the
  // thickness of the toes as each VRM rolls over that point, independently
  // of the lift that controls how far the toes bend.
  if (time.phase == 1 && (time.step == 6 || time.step == 7)) {
    for (int side = 0; side < 2; side++) {
      double roll = -pose.feet[side].pitch;
      // On the longer toe segment the geometric floor limit releases near
      // vertical. Ease through that angle instead of snapping to the entire
      // free rotation in one tick. The toes only uncurl as the foot rolls
      // past its ball, with the same path in reverse going into Downward Dog.
      if (!male && roll > 125 && roll < 160) {
        double d = roll - 135;
        double limit = (52 + 1.8 * d + 0.084 * d * d) * TAICHI_DEGREE;
        TaiChiQuat toe = solved->toes_quats[side];
        if (2 * atan2(toe.x, toe.w) > limit) {
          toe = taichi_axis_angle(taichi_v3(1, 0, 0), limit);
          solved->toes_quats[side] = toe;
          solved->toes[side] = taichi_add3(solved->balls[side], taichi_rotate(
              taichi_v3(0, 0, rig->toe_tip - rig->ball), toe));
        }
      }
      double contact = eased((roll - 75) / 18) * (1 - eased((roll - 109) / 31));
      solved->ankles[side].y += (male ? 0.014 : 0.005) * contact;
    }
  }
  // Turn with the forward fold so the floor sequence reads in profile.
  // Keep the angle fixed through both lunges, plank, cobra and downward dog.
  double floor_view = 0;
  if (time.phase == 1 && time.step >= 2 && time.step <= 10) {
    double move = move_ticks(time);
    double progress = eased(time.ticks / move);
    floor_view = time.step == 2 ? progress : time.step == 10 ? 1 - progress : 1;
  }
  framing->camera.yaw = (-20 - 52 * floor_view) * TAICHI_DEGREE;
  framing->camera.tilt = 7 * TAICHI_DEGREE;
  double extended = 0;
  if (time.phase == 1 && time.step >= 3 && time.step <= 9) {
    double progress = eased((double)time.ticks / move_ticks(time));
    extended = time.step == 3 ? progress : time.step == 9 ? 1 - progress : 1;
  }
  framing->camera.center =
      taichi_v3(0.031, 0, 0.20 + 0.31 * floor_view - 0.47 * extended);
  framing->view_height = taichi_max(
      2.28 - 0.55 * floor_view, (1.38 + 0.24 * floor_view + 0.47 * extended) / aspect);
  // Keep the authored figure window and extend only its clipped sides.
  // Project YogaMat's box and elliptical shadow (runners/scene.tsx) onto
  // camera right. Moving along this axis preserves the vertical framing.
  double x = cos(framing->camera.yaw), z = -sin(framing->camera.yaw);
  double shadow_x = 0.59 * x, shadow_z = 1.28 * z;
  double radius = taichi_max(0.37 * fabs(x) + 0.995 * fabs(z),
                             sqrt(shadow_x * shadow_x + shadow_z * shadow_z)) + 0.01;
  double offset = x * framing->camera.center.x + z * (framing->camera.center.z + 0.09);
  double half = framing->view_height * aspect / 2;
  double left = taichi_max(0, radius + offset - half);
  double right = taichi_max(0, radius - offset - half);
  framing->camera.center.x += x * (right - left) / 2;
  framing->camera.center.z += z * (right - left) / 2;
  framing->view_height += (left + right) / aspect;
  framing->view_center = 0.96 - 0.38 * floor_view - 0.10 * extended;
}
