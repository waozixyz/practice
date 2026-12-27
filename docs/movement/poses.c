/* Sample the same authored clips and inverse kinematics as the app. */
#include "salutation.h"
#include "vrm.h"
#include "workout.h"
#include <stdio.h>
#include <stdlib.h>

static TaiChiCourse course;
static TaiChiTimeline timeline;
static unsigned char bytes[512 * 1024];

static void course_label(int key) {
  int n = 0;
  const char *label = key < 0 ? NULL : taichi_course_string(&course, key, &n);
  printf("\t%.*s", n, label ? label : "");
}

// Stream the actual course labels and durations so private reviews can include
// a full studio export without putting that content in the public repository.
static void catalog(void) {
  for (int l = 0; l < course.lesson_count; ++l) {
    const TaiChiLesson *lesson = &course.lessons[l];
    for (int j = 0; j < lesson->item_count; ++j) {
      int i = lesson->item_first + j;
      TaiChiItem *item = &course.items[i];
      if (!taichi_timeline_for_item(&timeline, &course, item, NULL, NULL)) continue;
      printf("%d\t%.6f", i, timeline.duration);
      course_label(lesson->title);
      course_label(item->title);
      course_label(item->version);
      putchar('\n');
    }
  }
}

static void equipment(const WorkoutScene *scene) {
  printf(" %.5f %d", scene->box_opacity, scene->box_count);
  for (int j = 0; j < scene->box_count; ++j) {
    WorkoutBox b = scene->boxes[j];
    printf(" %g %g %g %g %g %g %u", b.low.x, b.low.y, b.low.z,
           b.high.x, b.high.y, b.high.z, b.color);
  }
}

int main(int argc, char **argv) {
  if (argc != 5 && argc != 6)
    return 1;
  int kind = atoi(argv[1]), item = atoi(argv[2]), count = atoi(argv[3]);
  double speed = atof(argv[4]), aspect = 1.2;
  // Yoga item bits select the figure and the leading leg for contact checks.
  int male = kind == 0 ? (item & 1) : argc == 6 && atoi(argv[5]);
  TaiChiBounds bounds = {0};
  if (kind == 1) {
    size_t len = fread(bytes, 1, sizeof bytes, stdin);
    if (!taichi_course_parse(&course, bytes, len))
      return 2;
    if (item == -2) {
      catalog();
      return 0;
    }
    if (item < 0) {
      for (int i = 0; i < course.item_count; i++) {
        int n;
        const char *id = taichi_course_string(&course, course.items[i].id, &n);
        if (taichi_timeline_for_item(&timeline, &course, course.items + i, NULL,
                                     NULL))
          printf("%d %.*s %.2f\n", i, n, id, timeline.duration);
      }
      return 0;
    }
    if (item >= course.item_count ||
        !taichi_timeline_for_item(&timeline, &course, course.items + item, NULL,
                                  NULL))
      return 3;
    taichi_timeline_bounds(&timeline, taichi_rig_for(&course, 0).scale,
                           &bounds);
  }
  for (int bone = 0; bone < TAI_CHI_VRM_BONES; bone++)
    printf("%s ", taichi_vrm_bone_names[bone]);
  puts("");
  WorkoutPlayback player = {0};
  for (int i = 0; i < count; i++) {
    double seconds = i * speed / 30;
    TaiChiRig rig;
    TaiChiSolved solved;
    TaiChiFraming camera = {0};
    WorkoutScene scene;
    if (kind == 0) {
      int tick = (int)round(seconds * 60), step = tick / 480;
      if (step > 4)
        step--;
      int start = (step + (step > 4)) * 480;
      SalutationTime time = {
          1, step, (item >> 1) & 1, tick - start, 480, step == 4 ? 960 : 480};
      salutation_scene(time, male, aspect, &rig, &solved, &camera);
    } else if (kind == 1) {
      rig = taichi_rig_for(&course, 0);
      TaiChiPose pose = taichi_timeline_sample(&timeline, seconds);
      solved = taichi_solve_pose(&pose, &rig);
      camera.camera.tilt = atan2(.47, 5.2);
      camera.camera.center = taichi_v3((bounds.low_x + bounds.high_x) / 2, 0,
                                       (bounds.low_z + bounds.high_z) / 2);
      camera.view_height =
          fmax(2 * hypot(5.2, .47) * .30573068145866034 * .8 +
                   (bounds.high_z - bounds.low_z) * sin(camera.camera.tilt),
               (1.66 + bounds.high_x - bounds.low_x) / aspect);
      camera.view_center = .88;
    } else {
      int ms = (int)round(seconds * 1000);
      // Kind 3 samples a whole preset, including contact transitions and rest.
      int preset = kind == 3, short_set = preset ? item : item >= 12;
      int interval = short_set ? 30000 : 35000;
      int index = ms / interval, ready = short_set ? 5000 : 10000;
      int work = preset ? interval - ready : 30000;
      WorkoutBlock block = {preset ? index + (short_set ? 12 : 0) : item, 0, work / 1000};
      WorkoutBlock prior = {preset ? (index ? block.exercise - 1 : -1) : item, 0, work / 1000};
      int within = preset ? ms % interval - ready : ms;
      WorkoutPhase phase = within >= 0 ? WORKOUT_PHASE_WORK :
                           index ? WORKOUT_PHASE_REST : WORKOUT_PHASE_PREPARE;
      workout_playback_scene(&player, &scene, block, prior, phase,
                             within >= 0 ? within : within + ready,
                             within >= 0 ? work : ready, ms, 0, 0, aspect, ms, false);
      rig = scene.rig;
      solved = scene.solved;
      camera = scene.framing;
    }
    TaiChiVrmPose p = kind >= 2 ? workout_vrm_pose(&player, &scene, male, false)
                                : taichi_vrm_pose(&solved, &rig, male);
    printf("%.8f %.8f %.8f %.8f %.8f %.8f %.8f %.8f %.8f %.8f", p.position.x,
           p.position.y, p.position.z, p.scale, camera.camera.yaw,
           camera.camera.tilt, camera.camera.center.x, camera.camera.center.z,
           camera.view_height, camera.view_center);
    for (int b = 0; b < TAI_CHI_VRM_BONES; b++) {
      TaiChiQuat q = p.rotation[b];
      printf(" %.8f %.8f %.8f %.8f", q.x, q.y, q.z, q.w);
    }
    if (kind >= 3) equipment(&scene);
    puts("");
  }
}
