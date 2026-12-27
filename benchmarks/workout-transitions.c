/* Compare the shipped native playback path with the pre-transition renderer. */
#define _POSIX_C_SOURCE 200809L
#include "workout.h"
#include <stdio.h>
#include <string.h>
#include <time.h>
static double cpu_time(void) {
  struct timespec t;
  clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &t);
  return t.tv_sec + t.tv_nsec * 1e-9;
}
int main(int argc, char **argv) {
  const char *mode = argc > 1 ? argv[1] : "normal";
  int work_only = !strcmp(mode, "work"), rest_only = !strcmp(mode, "rest");
  int skipping = !strcmp(mode, "skip");
  WorkoutScene scene = {0};
#ifndef WORKOUT_BENCH_BASELINE
  WorkoutPlayback player = {0};
#endif
  volatile double checksum = 0;
  const int samples = 240000;
  int skip_work = 0;
  double start = cpu_time();
  for (int f = 0; f < samples; f++) {
    int exercise = f / 2100 % 12;
    int t = f % 2100 * 1000 / 60;
    int rest = t < 10000;
    WorkoutBlock next = {exercise, 0, 30};
    WorkoutBlock prior = {(exercise + 11) % 12, 0, 30};
    int local = rest ? t : t - 10000;
    int length = rest ? 10000 : 25000;
    int total = f * 1000 / 60;
    if (work_only || rest_only) {
      int frames = rest_only ? 600 : 1800;
      exercise = f / frames % 18;
      next.exercise = exercise;prior.exercise = (exercise + 17) % 18;
      rest = rest_only;length = rest ? 10000 : 30000;
      local = f % frames * 1000 / 60;
#ifndef WORKOUT_BENCH_BASELINE
      if (f % frames == 0) player = (WorkoutPlayback){0};
#endif
    } else if (skipping) {
      int slot = f / 900;
      next.exercise = slot % 18;prior.exercise = (next.exercise + 17) % 18;
      rest = 0;length = 30000;
      if (f % 900 == 0) skip_work = 0;
#ifdef WORKOUT_BENCH_BASELINE
      skip_work = f % 900 * 1000 / 60;
#else
      if (f % 900 && !player.seeking) skip_work += f % 3 == 0 ? 16 : 17;
#endif
      local = skip_work;total = slot * 40000 + local;
    } else {
      next.seconds = prior.seconds = 25;
    }
#ifdef WORKOUT_BENCH_BASELINE
    workout_scene(&scene, next, prior, rest ? WORKOUT_PHASE_REST : WORKOUT_PHASE_WORK,
                  local, length, total, 0, 0, 1.43);
#else
    workout_playback_scene(&player, &scene, next, prior,
                          rest ? WORKOUT_PHASE_REST : WORKOUT_PHASE_WORK,
                          local, length, total, 0, 0, 1.43,
                          f * 1000.0 / 60, false);
#endif
    checksum += scene.solved.knees[0].y;
  }
  printf("%.3f %.6f\n", (cpu_time() - start) * 1e9 / samples, checksum);
}
