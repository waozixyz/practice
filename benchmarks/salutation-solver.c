/* Link a second VRM implementation as reference. See salutation-solver.md. */
#define _POSIX_C_SOURCE 200809L
#include "salutation.h"
#include "vrm.h"
#include <stdio.h>
#include <string.h>
#include <time.h>

extern TaiChiVrmPose reference(const TaiChiSolved *, const TaiChiRig *, int);
static TaiChiSolved states[128];
static TaiChiRig rig;
static volatile double consumer;

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t);
  return t.tv_sec + 1e-9 * t.tv_nsec;
}

static double sample(int guide, int baseline) {
  double start = now(), sum = 0;
  for (int j = 0; j < 128; j++) {
    TaiChiVrmPose pose = baseline ? reference(&states[j], &rig, guide)
                                 : taichi_vrm_pose(&states[j], &rig, guide);
    sum += pose.rotation[6].x;
  }
  consumer = sum;
  return (now() - start) * 1e6 / 128;
}

int main(void) {
  for (int guide = 0; guide < 2; guide++) {
    int count = 0;
    for (int side = 0; side < 2; side++) {
      for (int step = 0; step < 12; step++) {
        int duration = step == 4 ? 960 : 480;
        for (int tick = 0; tick < duration; tick++) {
          SalutationTime time = {1, step, side, tick, 480, duration};
          TaiChiSolved solved;
          TaiChiFraming view;
          salutation_scene(time, guide, 0.84, &rig, &solved, &view);
          TaiChiVrmPose before = reference(&solved, &rig, guide);
          TaiChiVrmPose after = taichi_vrm_pose(&solved, &rig, guide);
          if (memcmp(&before, &after, sizeof before)) {
            fprintf(stderr, "Mismatch guide %d side %d step %d tick %d\n", guide, side, step, tick);
            return 1;
          }
          // Sample evenly across both sides without timing the choreography.
          if (count % 98 == 0 && count / 98 < 128) states[count / 98] = solved;
          count++;
        }
      }
    }
    double old = 0, updated = 0;
    int wins = 0;
    for (int j = 0; j < 200; j++) {
      double x = sample(guide, j % 2), y = sample(guide, 1 - j % 2);
      double a = j % 2 ? x : y, b = j % 2 ? y : x;
      old += a;
      updated += b;
      wins += b < a;
    }
    printf("guide %d identical %d reference %.3f new %.3f us per VRM solve, wins %d/200\n",
           guide, count, old / 200, updated / 200, wins);
  }
  return 0;
}
