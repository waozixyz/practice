#include "figure-frame-helpers.h"
#include <X11/Xlib.h>
#include <X11/Xutil.h>

/* Presented-frame capture. The window readback is the composited frame the
 * renderer pushed to the X server, so the comparison is independent of how
 * the scene graph represents the camera. */
#define SHOT_FNV 14695981039346656037ull
static Display *shot_display;
static Window shot_window;
static int shot_tried;
static char shot_label[64];
static const char *shot_runner;

static Window shot_find(void) {
  Window root = DefaultRootWindow(shot_display), returned_root, parent, *children = NULL;
  unsigned int count = 0;
  if (!XQueryTree(shot_display, root, &returned_root, &parent, &children, &count)) {
    return 0;
  }
  Window found = 0;
  for (unsigned int i = 0; i < count; i++) {
    XWindowAttributes attr;
    if (XGetWindowAttributes(shot_display, children[i], &attr) &&
        attr.map_state == IsViewable && attr.width >= 300 && attr.width <= 800 &&
        600 <= attr.height && attr.height <= 1100) {
      found = children[i];
    }
  }
  if (children) {
    XFree(children);
  }
  return found;
}

/* Hash the presented frame and, when asked, save it as a P6 PPM screenshot. */
static uint64_t shot_capture(int step, int save) {
  if (!shot_tried) {
    shot_tried = 1;
    shot_display = XOpenDisplay(NULL);
  }
  if (!shot_display || (!shot_window && !(shot_window = shot_find()))) {
    return SHOT_FNV;
  }
  XWindowAttributes attr;
  if (!XGetWindowAttributes(shot_display, shot_window, &attr)) {
    return SHOT_FNV;
  }
  XImage *image = XGetImage(shot_display, shot_window, 0, 0, attr.width, attr.height,
                            AllPlanes, ZPixmap);
  if (!image) {
    return SHOT_FNV;
  }
  uint64_t hash = SHOT_FNV;
  /* Hash the RGB bytes only; the X image's fourth byte is undefined and
   * varies between processes, so it would turn hash equality into luck. */
  static unsigned char row_rgb[3 * 4096];
  assert(attr.width <= 4096);
  const unsigned char *row = (const unsigned char *)image->data;
  for (int y = 0; y < attr.height; y++, row += image->bytes_per_line) {
    const unsigned char *src = row;
    unsigned char *dst = row_rgb;
    for (int x = 0; x < attr.width; x++, src += 4, dst += 3) {
      dst[0] = src[2];
      dst[1] = src[1];
      dst[2] = src[0];
    }
    hash = hash_bytes(hash, row_rgb, (size_t)attr.width * 3);
  }
  if (save) {
    char path[512];
    snprintf(path, sizeof path, "%s/%s-step-%03d.ppm",
             getenv("PRACTICE_FIGURE_SHOTS") ?: ".", shot_label, step);
    FILE *file = fopen(path, "wb");
    if (file) {
      fprintf(file, "P6\n%d %d\n255\n", attr.width, attr.height);
      for (int y = 0; y < attr.height; y++) {
        const unsigned char *line = (const unsigned char *)image->data +
                                    (size_t)y * image->bytes_per_line;
        for (int x = 0; x < attr.width; x++) {
          unsigned char rgb[3] = {line[x * 4 + 2], line[x * 4 + 1], line[x * 4]};
          fwrite(rgb, 1, 3, file);
        }
      }
      fclose(file);
    }
  }
  XDestroyImage(image);
  return hash;
}

static uint64_t ui_hash(void) {
  Bundle *bundle = zx_ui.bundle;
  uint64_t hash = UINT64_C(14695981039346656037);
  for (int i = 0; i < bundle->nnode; ++i) {
    Node *node = &bundle->node[i];
    if (!ui_node_rendered(bundle, i) || node->scene3d) {
      continue;
    }
    int bounds[] = {node->x, node->y, node->w, node->h};
    hash = hash_bytes(hash, bounds, sizeof bounds);
    if (node->text) {
      hash = hash_bytes(hash, node->text, strlen(node->text) + 1);
    }
    for (int j = 0; j < node->nsem; ++j) {
      const SemAttr *attr = &node->sem[j];
      hash = hash_bytes(hash, &attr->key, sizeof attr->key);
      hash = hash_bytes(hash, &attr->type, sizeof attr->type);
      hash = hash_bytes(hash, &attr->int_value, sizeof attr->int_value);
      if (attr->str) {
        hash = hash_bytes(hash, attr->str, strlen(attr->str) + 1);
      }
    }
  }
  return hash;
}

// A fresh mesh can have a different cache key. Compare the posed vertices
// and their transforms directly when the runner remounts.
static uint64_t pose_hash(const Scene3d *s) {
  uint64_t hash = hash_bytes(SHOT_FNV, s->view, sizeof s->view);
  hash = hash_bytes(hash, s->projection, sizeof s->projection);
  for (size_t i = 0; i < s->draw_count; ++i) {
    const Scene3dDraw *draw = &s->draws[i];
    const Scene3dGeometry *g = draw->geometry;
    hash = hash_bytes(hash, draw->world, sizeof draw->world);
    hash = hash_bytes(hash, g->positions, 3 * g->vertex_count * sizeof(float));
  }
  return hash;
}

static void sample(int step) {
  Scene3d *s = scene();
  assert(s->draw_count > 3);
  uint64_t geometry = UINT64_C(14695981039346656037);
  for (size_t i = 0; i < s->draw_count; ++i) {
    geometry = hash_bytes(geometry, &s->draws[i].geometry->key, sizeof(uint64_t));
  }
  int save = step == 0 || step == 40 || step == 80 || step == 120 || step == 121 ||
             step == 122 || step == 123 || step == 124 ||
             (shot_runner && !strcmp(shot_runner, "workout") &&
              (step == 125 || step == 140 || step == 170 || step == 215));
  if (getenv("FF_DUMP")) {
    printf("canvas %d %d\n", s->width, s->height);
    printf("view");
    for (int i = 0; i < 16; i++) printf(" %.9g", s->view[i]);
    printf("\nprojection");
    for (int i = 0; i < 16; i++) printf(" %.9g", s->projection[i]);
    printf("\n");
    for (size_t i = 0; i < s->light_count; i++) {
      Scene3dLight *l = &s->lights[i];
      printf("light %d intensity %.9g position %.9g %.9g %.9g direction %.9g %.9g %.9g\n",
             l->kind, l->intensity, l->position[0], l->position[1], l->position[2],
             l->direction[0], l->direction[1], l->direction[2]);
    }
    for (size_t i = 0; i < s->draw_count; i++) {
      Scene3dDraw *d = &s->draws[i];
      printf("draw %d node %d world %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g tint %.9g %.9g %.9g mat kind %d color %.9g %.9g %.9g opacity %.9g rough %.9g metal %.9g vertex_colors %d\n",
             (int)i, d->node, d->world[0], d->world[1], d->world[2], d->world[3],
             d->world[4], d->world[5], d->world[6], d->world[7], d->world[8],
             d->world[9], d->world[10], d->world[11], d->world[12], d->world[13],
             d->world[14], d->world[15], d->tint[0], d->tint[1], d->tint[2],
             d->material->kind, d->material->color[0], d->material->color[1],
             d->material->color[2], d->material->opacity, d->material->roughness,
             d->material->metalness, d->material->vertex_colors);
    }
  }
  printf("{\"step\":%d,\"pixels\":\"%llu\",\"scene\":\"%llu\",\"geometry\":\"%llu\","
         "\"ui\":\"%llu\",\"draws\":%zu}\n",
         step, (unsigned long long)shot_capture(step, save),
         (unsigned long long)scene_hash(s), (unsigned long long)geometry,
         (unsigned long long)ui_hash(), s->draw_count);
  fflush(stdout);
}

int main(int argc, char **argv) {
  assert(argc == 5);
  const char *runner = argv[2];
  int baseline = atoi(argv[3]), compact = atoi(argv[4]);
  int short_workout = getenv("PRACTICE_FIGURE_SHORT") != NULL;
  snprintf(shot_label, sizeof shot_label, "%s-%s-%d",
           baseline ? "before" : "after", runner, compact);
  shot_runner = runner;
  ZxRuntime runtime = {0};
  RunProviders providers = zx_run_image_load(&runtime, 2, argv);
  zx_host_prepare(&runtime);
  zx_view_prepare(&runtime);
  zx_run_providers_prepare(&runtime, providers);
  zx_start(&runtime);
  zx_ui_open(&runtime);
  zx_ui_resize(390, 780);
  size_t native_bodies = 0;
  for (uint32_t i = 0; i < runtime.program.function_count; ++i) {
    native_bodies += runtime.program.functions[i].native != NULL;
  }
  fprintf(stderr,
          "Body inventory: modules=%u image_functions=%u compiled_functions=%zu "
          "registered_natives=%zu\n",
          runtime.program.module_count, runtime.program.function_count, native_bodies,
          runtime.native_count);
  click(short_workout && !strcmp(runner, "workout") ? "workout-short" : runner);
  double time = 1000;
  if (!strcmp(runner, "taichi")) {
    click("practice-taichi-item-0");
  }
  if (!strcmp(runner, "salutation")) {
    // A cold start mounts playback controls before the model is parsed.
    const char *pending = "practice-salutation-preparing";
    assert(ui_node_find(zx_ui.bundle, pending) >= 0);
    assert(ui_node_find(zx_ui.bundle, "practice-salutation-pause") >= 0);
    unsigned long before = root_builds;
    for (int i = 0; i < 5000 && ui_node_find(zx_ui.bundle, pending) >= 0; ++i) {
      nanosleep(&(struct timespec){0, 1000000}, NULL);
      zx_ui_frame(time += 1000.0 / 60);
    }
    assert(ui_node_find(zx_ui.bundle, "practice-salutation-stage") >= 0);
    assert(root_builds - before <= 1);
  }
  for (int i = 0; i < 4; ++i) {
    zx_ui_frame(time += 1000.0 / 60);
  }
  if (!strcmp(runner, "salutation")) {
    // Restart after leaving Mountain, with the same guide and viewport.
    uint64_t opening = pose_hash(scene());
    click("practice-salutation-skip");
    click("practice-salutation-skip");
    zx_ui_frame(time += 1000.0 / 60);
    zx_ui_frame(time += 500);
    assert(pose_hash(scene()) != opening);
    click("salutation");
    for (int i = 0; i < 4; ++i) zx_ui_frame(time += 1000.0 / 60);
    assert(pose_hash(scene()) == opening);
    click("practice-salutation-skip"); // intro -> rounds
    click("practice-salutation-skip"); // Mountain -> Salute
    click("practice-salutation-skip"); // Salute -> Fold: animated camera angle
  }
  // Run past the real Workout preparation into its first exercise.
  if (!strcmp(runner, "workout")) {
    zx_ui_frame(time += short_workout ? 16000 : 11000);
  }
  if (compact) {
    click("picture");
  }
  sample(0);
  unsigned long updates = zx_ui_update_count(), roots = root_builds;
  uint64_t cpu_total = 0;
  uint64_t original = scene3d_frame_hash(scene());
  int moved = 0;
  for (int i = 1; i <= 120; ++i) {
    time += 1000.0 / 60;
    uint64_t started = thread_ns();
    zx_ui_frame(time);
    uint64_t elapsed = thread_ns() - started;
    cpu_total += elapsed;
    fprintf(stderr, "frame_cpu_ns %d %.17g %llu\n", i, time,
            (unsigned long long)elapsed);
    moved += scene3d_frame_hash(scene()) != original;
    sample(i);
  }
  unsigned long changed = zx_ui_update_count() - updates;
  fprintf(stderr, "%s compact=%d baseline=%d frames=120 rebuilds=%lu moving=%d\n",
          runner, compact, baseline, changed, moved);
  fprintf(stderr, "Primary actual root builds=%lu thread_cpu_ns=%llu\n",
          root_builds - roots, (unsigned long long)cpu_total);
  assert(root_builds - roots == changed);
  assert(moved > 0);
  /* The camera work runs in the canvas producer outside the UI tree, so
   * the update count is an accounting detail, not a liveness signal; the
   * moving-pixel count above proves the app animates. The retained
   * checkout stays under a handful of rebuilds per 120 frames. */
  if (!compact || !baseline) {
    assert(baseline || changed < 10);
  }
  if (compact) {
    click("picture");
  }
  const char *pause = !strcmp(runner, "salutation") ? "practice-salutation-pause"
                      : !strcmp(runner, "taichi")   ? "practice-taichi-pause"
                                                    : "workout-pause";
  click(pause);
  zx_ui_frame(time += 1000.0 / 60);
  uint64_t paused = scene3d_frame_hash(scene());
  updates = zx_ui_update_count();
  for (int i = 0; i < 30; ++i) {
    zx_ui_frame(time += 1000.0 / 60);
    assert(scene3d_frame_hash(scene()) == paused);
  }
  /* The retained checkout issues no updates while paused; the original
   * sources' count follows the runtime's update accounting. */
  assert(baseline || zx_ui_update_count() - updates == 0);
  sample(121);
  click(pause);
  for (int i = 0; i < 30; ++i) {
    zx_ui_frame(time += 1000.0 / 60);
  }
  assert(scene3d_frame_hash(scene()) != paused);
  sample(122);
  zx_ui_resize(430, 820);
  sample(123);
  // Remount the same cached character/wardrobe and verify its new pose producer.
  click("picture");
  zx_ui_frame(time += 250);
  sample(124);
  if (!strcmp(runner, "workout")) {
    if (!short_workout) {
      click("picture");
      click("workout-skip"); // first exercise -> the real Wall Sit transition
      click("picture");
      zx_ui_frame(time += 1000.0 / 60);
      sample(125);
      size_t without_wall = scene()->draw_count;
      int translucent = 0;
      // A skip now leaves the pose on screen by a supported route before
      // exchanging equipment. Wait for the wall's fade, then measure the
      // same 90 retained frames as the other figure fixtures.
      for (int i = 0; i < 1200 && !translucent; ++i) {
        zx_ui_frame(time += 1000.0 / 60);
        Scene3d *s = scene();
        for (size_t j = 0; j < s->draw_count; ++j) {
          const Scene3dMaterial *m = s->draws[j].material;
          translucent +=
              m->kind == Scene3dMaterialLambert && m->opacity > 0 && m->opacity < 1;
        }
      }
      assert(translucent > 0);
      updates = zx_ui_update_count();
      for (int i = 1; i <= 90; ++i) {
        zx_ui_frame(time += 1000.0 / 60);
        Scene3d *s = scene();
        for (size_t j = 0; j < s->draw_count; ++j) {
          const Scene3dMaterial *m = s->draws[j].material;
          translucent +=
              m->kind == Scene3dMaterialLambert && m->opacity > 0 && m->opacity < 1;
        }
        sample(125 + i);
      }
      assert(translucent > 0 && scene()->draw_count == without_wall + 1);
      changed = zx_ui_update_count() - updates;
      if (!baseline) {
        assert(changed < 10);
      }
      fprintf(stderr, "Workout wall transition: 90 frames rebuilds=%lu translucent=%d\n",
              changed, translucent);
    }
    if (!baseline) {
      click("picture");
      for (int i = short_workout ? 1 : 2; i < (short_workout ? 6 : 12); ++i)
        click("workout-skip");
      click("picture");
      // The final exercise completes its real rest and work timeline.
      // Its supported departure remains visible before the result opens.
      // presetTimeline uses 25 seconds of work after 5 or 10 seconds of rest.
      int final_frames = (25 + (short_workout ? 5 : 10)) * 60;
      for (int i = 0; i < final_frames + 2; ++i) zx_ui_frame(time += 1000.0 / 60);
      assert(scene()->draw_count > 3);
      click("picture");
      click("workout-pause");
      zx_ui_frame(time += 1000.0 / 60);
      uint64_t final_paused = scene3d_frame_hash(scene());
      for (int i = 0; i < 30; ++i) {
        zx_ui_frame(time += 1000.0 / 60);
        assert(scene3d_frame_hash(scene()) == final_paused);
      }
      click("workout-pause");
      int finished = 0;
      for (int i = 0; i < 720; ++i) {
        zx_ui_frame(time += 1000.0 / 60);
        if (ui_node_find(zx_ui.bundle, "workout-pause") < 0) {
          finished = 1;
          break;
        }
      }
      assert(finished);
      fprintf(stderr, "Workout final departure: pause/resume and result passed\n");
    }
  }
  zx_ui_close();
  zx_dispose(&runtime);
  zx_run_providers_dispose(providers);
}
