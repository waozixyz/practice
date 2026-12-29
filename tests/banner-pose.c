/* cc -std=c99 -O2 -ffunction-sections -Wl,--gc-sections tests/banner-pose.c
 *    figure/vrm.c -lm -o "$TMPDIR/banner-pose" */
#include "../figure/vrm.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static double fill_at(int card, double time) {
  TaiChiQuat q = banner_abdomen(card, time);
  assert(q.y == 0 && q.z == 0 && fabs(q.x*q.x + q.w*q.w - 1) < 1e-12);
  return -2 * atan2(q.x, q.w) / (8 * TAICHI_DEGREE);
}

int main(void) {
  for (int card = 0; card <= 3; card++) {
    if (card == 2) continue;
    TaiChiVrmPose rest = banner_vrm_pose(card, 0);
    double previous = 0;
    for (int tick = 0; tick <= 32 * 60; tick++) {
      double time = tick / 60.0;
      TaiChiVrmPose pose = banner_vrm_pose(card, time);
      assert(!memcmp(rest.rotation, pose.rotation, sizeof rest.rotation));
      double fill = fill_at(card, time);
      assert(fill >= 0 && fill <= 1 + 1e-12 && fabs(fill - previous) < .014);
      if (card == 3) {
        double t = fmod(time, 16);
        if (t <= 4) assert(fill >= previous);
        if (t >= 4 && t <= 8) assert(fabs(fill - 1) < 1e-12);
        if (t >= 8 && t <= 12) assert(fill <= previous);
        if (t >= 12) assert(fill == 0);
      }
      previous = fill;
    }
    double full = card == 0 ? 2 : card == 1 ? TAICHI_PI / 1.18 : 4;
    assert(fill_at(card, 0) == 0 && fabs(fill_at(card, full) - 1) < 1e-12);
  }
  for (int card = 0; card < 10; card++) {
    TaiChiVrmPose last = banner_vrm_pose(card, 0);
    for (int tick = 1; tick <= 16 * 60; tick++) {
      TaiChiVrmPose pose = banner_vrm_pose(card, tick / 60.0);
      for (int i = 0; i < TAI_CHI_VRM_BONES; i++) {
        TaiChiQuat q = pose.rotation[i], p = last.rotation[i];
        assert(fabs(q.x*q.x + q.y*q.y + q.z*q.z + q.w*q.w - 1) < 1e-10);
        assert(p.x*q.x + p.y*q.y + p.z*q.z + p.w*q.w > .9999);
      }
      last = pose;
    }
  }
  puts("PASS isolated belly breathing, box holds and continuous 60 Hz joint motion for all guides");
}
