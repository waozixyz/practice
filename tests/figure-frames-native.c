#include "zx/ui/internal.h"
#include "zx/runner.h"
#include "ui/tree.h"
#include "ui/scene3d_internal.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

void zx_host_prepare(ZxRuntime *);
void zx_view_prepare(ZxRuntime *);

static unsigned long root_builds;
void __real_zx_ui_tree_refresh(void);

void __wrap_zx_ui_tree_refresh(void) {
  root_builds++;
  __real_zx_ui_tree_refresh();
}

static uint64_t thread_ns(void) {
  struct timespec t;
  assert(clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t) == 0);
  return (uint64_t)t.tv_sec * UINT64_C(1000000000) + t.tv_nsec;
}

static uint64_t hash_bytes(uint64_t hash, const void *data, size_t length) {
  const unsigned char *bytes = data;
  for (size_t i = 0; i < length; ++i) {
    hash = (hash ^ bytes[i]) * UINT64_C(1099511628211);
  }
  return hash;
}

static void click(const char *id) {
  int index = ui_node_find(zx_ui.bundle, id);
  if (index < 0) {
    fprintf(stderr, "Missing control %s\n", id);
  }
  assert(index >= 0 && zx_ui_activate(index));
  zx_ui_update();
}

static Scene3d *scene(void) {
  Bundle *bundle = zx_ui.bundle;
  for (int i = 0; i < bundle->nnode; ++i) {
    if (bundle->node[i].scene3d && bundle->node[i].scene3d->scene.draw_count) {
      return &bundle->node[i].scene3d->scene;
    }
  }
  assert(!"Missing posed figure");
  return NULL;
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

// Renderer cache hashes intentionally include texture pointers. This digest
// compares complete render inputs by value across independent native processes.
#define FIELD(hash, object, member)                                                    \
  hash = hash_bytes(hash, &(object)->member, sizeof(object)->member)

static uint64_t texture_hash(uint64_t hash, const AppImage *source) {
  AppImage image = *source;
  assert(app_load_image(&image) && image.bytes && image.length);
  FIELD(hash, &image, length);
  return hash_bytes(hash, image.bytes, image.length);
}

static uint64_t scene_hash(const Scene3d *s) {
  uint64_t hash = UINT64_C(14695981039346656037);
  FIELD(hash, s, width);
  FIELD(hash, s, height);
  FIELD(hash, s, view);
  FIELD(hash, s, projection);
  FIELD(hash, s, camera_world);
  FIELD(hash, s, camera_position);
  FIELD(hash, s, orthographic);
  FIELD(hash, s, has_background);
  FIELD(hash, s, background);
  FIELD(hash, s, has_fog);
  FIELD(hash, s, fog_color);
  FIELD(hash, s, fog_near);
  FIELD(hash, s, fog_far);
  FIELD(hash, s, tone_mapping);
  FIELD(hash, s, output_srgb);
  FIELD(hash, s, draw_count);
  FIELD(hash, s, light_count);
  for (size_t i = 0; i < s->draw_count; ++i) {
    const Scene3dDraw *d = &s->draws[i];
    const Scene3dMaterial *m = d->material;
    FIELD(hash, d, world);
    FIELD(hash, d->geometry, key);
    FIELD(hash, d, tint);
    FIELD(hash, d, billboard);
    FIELD(hash, d, primitive);
    FIELD(hash, d, render_order);
    FIELD(hash, m, kind);
    FIELD(hash, m, color);
    FIELD(hash, m, emissive);
    FIELD(hash, m, opacity);
    FIELD(hash, m, alpha_test);
    FIELD(hash, m, roughness);
    FIELD(hash, m, metalness);
    FIELD(hash, m, emissive_intensity);
    FIELD(hash, m, size);
    FIELD(hash, m, line_width);
    FIELD(hash, m, dash_scale);
    FIELD(hash, m, dash_size);
    FIELD(hash, m, gap_size);
    FIELD(hash, m, size_attenuation);
    FIELD(hash, m, rotation);
    FIELD(hash, m, transparent);
    FIELD(hash, m, side);
    FIELD(hash, m, blending);
    FIELD(hash, m, depth_test);
    FIELD(hash, m, depth_write);
    FIELD(hash, m, tone_mapped);
    FIELD(hash, m, vertex_colors);
    FIELD(hash, m, fog);
    FIELD(hash, m, has_map);
    FIELD(hash, m, uniform_count);
    if (m->has_map) {
      hash = texture_hash(hash, &m->map);
    }
    if (m->vertex_shader) {
      hash = hash_bytes(hash, m->vertex_shader, strlen(m->vertex_shader) + 1);
    }
    if (m->fragment_shader) {
      hash = hash_bytes(hash, m->fragment_shader, strlen(m->fragment_shader) + 1);
    }
    for (size_t j = 0; j < m->uniform_count; ++j) {
      const Scene3dUniform *u = &m->uniforms[j];
      hash = hash_bytes(hash, u->name, strlen(u->name) + 1);
      FIELD(hash, u, type);
      FIELD(hash, u, count);
      FIELD(hash, u, color);
      FIELD(hash, u, raw);
      assert(u->count >= 0 && u->count <= 16);
      hash = hash_bytes(hash, u->values, u->count * sizeof *u->values);
      if (u->type == Scene3dUniformTexture) {
        hash = texture_hash(hash, &u->image);
      }
    }
  }
  for (size_t i = 0; i < s->light_count; ++i) {
    const Scene3dLight *l = &s->lights[i];
    FIELD(hash, l, kind);
    FIELD(hash, l, color);
    FIELD(hash, l, ground);
    FIELD(hash, l, intensity);
    FIELD(hash, l, position);
    FIELD(hash, l, direction);
    FIELD(hash, l, distance);
    FIELD(hash, l, decay);
    FIELD(hash, l, cone_cos);
    FIELD(hash, l, penumbra_cos);
  }
  return hash;
}

#undef FIELD

static void sample(int step) {
  Scene3d *s = scene();
  assert(s->draw_count > 3);
  uint64_t geometry = UINT64_C(14695981039346656037);
  for (size_t i = 0; i < s->draw_count; ++i) {
    geometry = hash_bytes(geometry, &s->draws[i].geometry->key, sizeof(uint64_t));
  }
  printf("{\"step\":%d,\"scene\":\"%llu\",\"geometry\":\"%llu\",\"ui\":\"%llu\","
         "\"draws\":%zu}\n",
         step, (unsigned long long)scene_hash(s), (unsigned long long)geometry,
         (unsigned long long)ui_hash(), s->draw_count);
  fflush(stdout);
}

int main(int argc, char **argv) {
  assert(argc == 5);
  const char *runner = argv[2];
  int baseline = atoi(argv[3]), compact = atoi(argv[4]);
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
  click(runner);
  double time = 1000;
  if (!strcmp(runner, "workout")) {
    click("workout-begin");
  }
  if (!strcmp(runner, "taichi")) {
    click("practice-taichi-item-0");
  }
  for (int i = 0; i < 4; ++i) {
    zx_ui_frame(time += 1000.0 / 60);
  }
  if (!strcmp(runner, "salutation")) {
    click("practice-salutation-skip"); // intro -> rounds
    click("practice-salutation-skip"); // Mountain -> Salute
    click("practice-salutation-skip"); // Salute -> Fold: animated camera angle
  }
  // Run past the real Workout preparation into its first exercise.
  if (!strcmp(runner, "workout")) {
    zx_ui_frame(time += 11000);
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
  if (!compact || baseline) {
    assert(changed == 120);
  } else {
    assert(changed < 10);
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
  assert(zx_ui_update_count() - updates == (baseline ? 30 : 0));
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
    click("picture");
    click("workout-skip"); // first exercise -> the real Wall Sit transition
    click("picture");
    zx_ui_frame(time += 1000.0 / 60);
    sample(125);
    size_t without_wall = scene()->draw_count;
    int translucent = 0;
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
    assert(baseline ? changed == 90 : changed < 10);
    fprintf(stderr, "Workout wall transition: 90 frames rebuilds=%lu translucent=%d\n",
            changed, translucent);
  }
  zx_ui_close();
  zx_dispose(&runtime);
  zx_run_providers_dispose(providers);
}
