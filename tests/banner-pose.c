/* cc -std=c99 -O2 -ffunction-sections -Wl,--gc-sections tests/banner-pose.c
 *    figure/vrm.c -lm -o "$TMPDIR/banner-pose" */
#include "../figure/vrm.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static double pitch_change(TaiChiVrmPose a, TaiChiVrmPose b, const char *name) {
  for (int i = 0; i < TAI_CHI_VRM_BONES; i++) {
    if (strcmp(name, taichi_vrm_bone_names[i])) continue;
    TaiChiQuat x = a.rotation[i], y = b.rotation[i];
    return 2 * (atan2(x.x, x.w) - atan2(y.x, y.w)) / TAICHI_DEGREE;
  }
  assert(0);
  return 0;
}

int main(void) {
  TaiChiVrmPose inhale = banner_vrm_pose(1, TAICHI_PI / 2 / 1.18);
  TaiChiVrmPose exhale = banner_vrm_pose(1, 1.5 * TAICHI_PI / 1.18);
  double spine = pitch_change(inhale, exhale, "spine");
  double chest = pitch_change(inhale, exhale, "chest");
  assert(spine > 7.9 && chest > 5.8);
  assert(fabs(spine + chest + pitch_change(inhale, exhale, "head")) < 4.1);
  for (int i = 0; i < TAI_CHI_VRM_BONES; i++) {
    const char *name = taichi_vrm_bone_names[i];
    if (strstr(name, "Leg") || strstr(name, "Foot")) {
      assert(!memcmp(&inhale.rotation[i], &exhale.rotation[i], sizeof(TaiChiQuat)));
    }
  }
  for (int tick = 0; tick <= 32 * 60; tick++) {
    double t = (tick % 960) / 60.0;
    double phase = fmin(1, fmax(0, fmin(t, 12 - t) / 4));
    TaiChiVrmPose seated = banner_vrm_pose(1, (1.5 + phase) * TAICHI_PI / 1.18);
    TaiChiVrmPose box = banner_vrm_pose(3, tick / 60.0);
    for (int i = 0; i < TAI_CHI_VRM_BONES; i++) {
      if (!strcmp(taichi_vrm_bone_names[i], "rightFoot")) {
        assert(fabs(pitch_change(box, seated, "rightFoot") + 16) < 1e-8);
      } else {
        TaiChiQuat a = box.rotation[i], b = seated.rotation[i];
        assert(a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w > 1 - 1e-12);
      }
    }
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
  puts("PASS steady seated breathing and continuous 60 Hz joint motion for all guides");
}
