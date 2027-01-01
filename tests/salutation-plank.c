// cc -std=c99 -Ifigure tests/salutation-plank.c figure/salutation.c figure/workout.c figure/solve.c figure/timeline.c figure/course.c -lm -o "$TMPDIR/plank-test"
#include "salutation.h"
#include "solve.h"
#include <assert.h>
#include <stdio.h>

static TaiChiSolved frame(int male, int side, int breath, int step, int tick) {
  SalutationTime time = {1, step, side, tick, breath, step == 4 ? 2 * breath : breath};
  TaiChiRig rig;
  TaiChiSolved solved;
  TaiChiFraming view;
  salutation_scene(time, male, 1, &rig, &solved, &view);
  return solved;
}

static void plank(int male, int side, int breath) {
  int move = breath < 480 ? breath * 3 / 4 : 360;
  int rear = 1 - side;
  TaiChiSolved start = frame(male, side, breath, 3, breath);
  TaiChiSolved end = frame(male, side, breath, 4, 2 * breath);
  TaiChiSolved prev = start;
  for (int tick = 0; tick <= move; ++tick) {
    TaiChiSolved s = frame(male, side, breath, 4, tick);
    TaiChiVec3 k = s.knees[side], a = s.ankles[side];
    assert(k.y < s.chest.y + 0.012 && k.y > 0.070);
    assert(a.y < 0.225);
    assert(taichi_distance3(k, prev.knees[side]) * move < 3.0);
    if (tick == move / 8) {
      assert(s.pelvis.y > start.pelvis.y + 0.05);
      assert(a.y < start.ankles[side].y + 0.01);
    }
    for (int i = 0; i < 2; ++i) {
      assert(taichi_distance3(s.wrists[i], start.wrists[i]) < 1e-6);
      assert(taichi_distance3(s.palms[i], start.palms[i]) < 1e-6);
    }
    // Full extension limits the rear leg's reach at the authored endpoint.
    assert(taichi_distance3(s.balls[rear], start.balls[rear]) <=
           taichi_distance3(end.balls[rear], start.balls[rear]) + 0.0001);
    if (tick == 0 || tick == move) {
      TaiChiSolved target = tick ? end : start;
      assert(taichi_distance3(s.pelvis, target.pelvis) < 1e-6);
      assert(taichi_distance3(k, target.knees[side]) < 1e-6);
      assert(taichi_distance3(a, target.ankles[side]) < 1e-6);
    }
    prev = s;
  }
}

static void return_lunge(int male, int side, int breath) {
  int move = breath < 480 ? breath * 3 / 4 : 360;
  TaiChiSolved start = frame(male, side, breath, 7, breath);
  TaiChiSolved prev = start;
  for (int step = 8; step <= 10; ++step) {
    for (int tick = 0; tick <= breath; ++tick) {
      TaiChiSolved s = frame(male, side, breath, step, tick);
      for (int i = 0; i < 2; ++i) {
        double delta = taichi_distance3(s.knees[i], prev.knees[i]);
        if (tick == 0)
          assert(delta < 1e-6);
        assert(delta * move < 3.5);
        if (step < 10) {
          assert(taichi_distance3(s.wrists[i], start.wrists[i]) < 1e-6);
          assert(taichi_distance3(s.palms[i], start.palms[i]) < 1e-6);
        }
      }
      prev = s;
    }
  }
}

// Project the mat corners and the shadow rim onto the camera's horizontal
// axis during both turns, including the narrow portrait and square stages.
static void mat_fits(void) {
  const double aspects[] = {0.69, 0.84, 1.0, 1.8};
  for (int i = 0; i < 4; ++i)
    for (int step = 0; step < 12; ++step)
      for (int tick = 0; tick <= 480; tick += 12) {
        SalutationTime time = {1, step, 0, tick, 480, 480};
        TaiChiRig rig;
        TaiChiSolved solved;
        TaiChiFraming view;
        salutation_scene(time, i % 2, aspects[i], &rig, &solved, &view);
        double x = cos(view.camera.yaw), z = -sin(view.camera.yaw);
        double offset = x * view.camera.center.x + z * (view.camera.center.z + 0.09);
        double edge = view.view_height * aspects[i] / 2;
        for (int j = 0; j < 48; ++j) {
          double angle = 2 * TAICHI_PI * j / 48;
          assert(fabs(x * 0.59 * cos(angle) + z * 1.28 * sin(angle) - offset) < edge);
          assert(fabs(x * (j & 1 ? 0.37 : -0.37) + z * (j & 2 ? 0.995 : -0.995) - offset) < edge);
        }
      }
}

// The toe segment used to turn almost 15 degrees in one 60 Hz frame.
static void toe_roll(int male, int side, int breath) {
  int move = breath < 480 ? breath * 3 / 4 : 360;
  for (int step = 6; step <= 7; ++step) {
    TaiChiSolved prev = frame(male, side, breath, step - 1, breath);
    for (int tick = 0; tick <= move; ++tick) {
      TaiChiSolved next = frame(male, side, breath, step, tick);
      for (int foot = 0; foot < 2; ++foot) {
        TaiChiQuat a = prev.toes_quats[foot], b = next.toes_quats[foot];
        double dot = fabs(a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w);
        assert(2 * acos(fmin(1, dot)) * move < 1080 * TAICHI_DEGREE);
      }
      prev = next;
    }
  }
}

int main(void) {
  mat_fits();
  for (int male = 0; male < 2; ++male)
    for (int side = 0; side < 2; ++side)
      for (int seconds = 3; seconds <= 12; ++seconds) {
        return_lunge(male, side, seconds * 60);
        plank(male, side, seconds * 60);
        toe_roll(male, side, seconds * 60);
      }
  puts("Sun Salutation plank and return lunge passed for both rigs, both sides and 3-12 s breaths");
  return 0;
}
