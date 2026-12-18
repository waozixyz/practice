#ifndef PRACTICE_SALUTATION_H
#define PRACTICE_SALUTATION_H
#include "taichi.h"

/* Ticks are 1/60 s. Intro and closing have their own clocks. */
typedef struct {
  int phase, step, other_side, ticks, breath_ticks, step_ticks;
} SalutationTime;

void salutation_scene(SalutationTime time, int male, double aspect, TaiChiRig *rig,
                      TaiChiSolved *solved, TaiChiFraming *framing);
#endif
