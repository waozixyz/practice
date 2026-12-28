#include "zx/ui/internal.h"
#include "zx/runner.h"
#include "ui/tree.h"
#include "ui/scene3d_internal.h"
#include "platform/x11/images.h"
#include "../modules/three/surface.h"
#include <EGL/egl.h>
#include <GLES3/gl3.h>
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

void zx_host_prepare(ZxRuntime *);
void zx_view_prepare(ZxRuntime *);

static Scene3dNode *banner(const char *name) {
  char id[96];
  snprintf(id, sizeof id, "practice-banner-%s", name);
  int index = ui_node_find(zx_ui.bundle, id);
  assert(index >= 0);
  Scene3dNode *root = zx_ui.bundle->node[index].scene3d;
  assert(root && root->scene.draw_count >= 6 && root->rendered_hash);
  return root;
}

// The renderer cache key includes resource IDs and pointers. A remount can
// replace a joint palette without changing a single rendered pixel.
static EGLDisplay display = EGL_NO_DISPLAY;
static EGLContext context;
static EGLSurface target;
static ThreeSurface *surface;

static uint64_t rendered_hash(const Scene3d *scene) {
  if (!surface) {
    display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    assert(eglInitialize(display, NULL, NULL));
    const EGLint config_attrs[] = {EGL_SURFACE_TYPE, EGL_PBUFFER_BIT,
                                   EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_NONE};
    EGLConfig config;
    EGLint count;
    assert(eglChooseConfig(display, config_attrs, &config, 1, &count) && count);
    const EGLint size[] = {EGL_WIDTH, 1, EGL_HEIGHT, 1, EGL_NONE};
    target = eglCreatePbufferSurface(display, config, size);
    const EGLint version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
    context = eglCreateContext(display, config, EGL_NO_CONTEXT, version);
    assert(target && context && eglMakeCurrent(display, target, target, context));
    surface = three_surface_create(x11_image_pixels);
    assert(surface);
  }
  three_surface_draw(surface, scene);
  const unsigned char *pixels = three_surface_pixels(surface);
  assert(pixels && glGetError() == GL_NO_ERROR);
  uint64_t hash = UINT64_C(14695981039346656037);
  size_t length = (size_t)scene->width * scene->height * 4;
  for (size_t i = 0; i < length; ++i) {
    hash = (hash ^ pixels[i]) * UINT64_C(1099511628211);
  }
  return hash;
}

static uint64_t image_hash(void) {
  Bundle *b = zx_ui.bundle;
  for (int i = 0; i < b->scene.nimage; ++i) {
    const Scene3d *scene = b->scene.image[i].scene3d;
    if (scene) return rendered_hash(scene);
  }
  assert(0 && "Missing Three canvas");
  return 0;
}

static const Scene3dDraw *layer(const Scene3d *scene, int order) {
  for (size_t i = 0; i < scene->draw_count; ++i) {
    if (scene->draws[i].render_order == order) return &scene->draws[i];
  }
  fprintf(stderr, "Missing %d of %zu draws:", order, scene->draw_count);
  for (size_t i = 0; i < scene->draw_count; ++i) fprintf(stderr, " %d", scene->draws[i].render_order);
  fputc(10, stderr);
  assert(0 && "Missing scene layer");
  return NULL;
}

static void check_ground(int card) {
  static const char *names[] = {"workout", "workout-short", "taichi", "sunsalutation",
                                "meditation", "astral_projection", "whm", "patterns"};
  const Scene3d *scene = &banner(names[card])->scene;
  const Scene3dDraw *ground = layer(scene, 2), *shadow = layer(scene, 3);
  assert(ground->geometry->vertex_count > 96 && ground->material->has_map);
  assert(ground->world[12] == 0 && ground->world[14] == 0);
  assert(shadow->world[12] == 0 && shadow->world[14] == 0);
  assert(fabsf(ground->world[13] + .2f) < .0001f);
  assert(scene->camera_position[0] == 0 && !scene->orthographic);
  // The guide is a real glTF body, including on cards with transparent effects.
  size_t vertices = 0;
  for (size_t i = 0; i < scene->draw_count; ++i) {
    const Scene3dDraw *draw = &scene->draws[i];
    for (size_t u = 0; u < draw->material->uniform_count; ++u) {
      const Scene3dUniform *uniform = &draw->material->uniforms[u];
      if (card == 5) {
        // The unskinned Rest and Spirit nodes are centred. The cord is offset.
        if (!strcmp(uniform->name, "nodeMatrix") && uniform->count == 16 &&
            draw->world[12] == 0 && draw->world[14] == 0) {
          vertices += draw->geometry->vertex_count;
        }
      } else if (!strcmp(uniform->name, "jointPalette")) {
        assert(draw->world[12] == 0 && draw->world[14] == 0);
        vertices += draw->geometry->vertex_count;
      }
    }
  }
  assert(vertices > 1000);
}

static double cpu_ms(void) {
  struct timespec t;
  assert(!clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &t));
  return t.tv_sec * 1000.0 + t.tv_nsec / 1000000.0;
}

static double elapsed_ms(void) {
  struct timespec t;
  assert(!clock_gettime(CLOCK_MONOTONIC, &t));
  return t.tv_sec * 1000.0 + t.tv_nsec / 1000000.0;
}

static void click(const char *id) {
  int index = ui_node_find(zx_ui.bundle, id);
  assert(index >= 0);
  assert(zx_ui_activate(index));
}

// Resolve the actual published image after every frame, including frames
// where only the phase label changed and the disc stayed at the same radius.
static void check_breathing(void) {
  int previous = 0, changes = 0;
  for (int frame = 0; frame <= 32 * 60; ++frame) {
    zx_ui_frame(1000 + frame * (1000.0 / 60));
    Bundle *b = zx_ui.bundle;
    int circle = ui_node_find(b, "practice-patterns-circle");
    assert(circle >= 0);
    int found = 0;
    for (int i = 0; i < b->scene.nimage; ++i) {
      AppImage image = b->scene.image[i];
      int owner = image.owner_node - 1;
      while (owner >= 0 && owner != circle) owner = b->node[owner].parent;
      if (owner != circle) continue;
      assert(image.w > 0 && image.h > 0 && app_load_image(&image));
      assert(image.bytes && image.length > 8);
      changes += previous != image.resource;
      previous = image.resource;
      ++found;
    }
    assert(found == 1);
  }
  assert(changes > 900);
  printf("PASS 1921 live circle frames across eight phase changes (%d paints)\n", changes);
}

int main(int argc, char **argv) {
  assert(argc == 3);
  int baseline = atoi(argv[2]);
  ZxRuntime runtime = {0};
  RunProviders providers = zx_run_image_load(&runtime, 2, argv);
  zx_host_prepare(&runtime);
  zx_view_prepare(&runtime);
  zx_run_providers_prepare(&runtime, providers);
  zx_start(&runtime);
  zx_ui_open(&runtime);
  zx_ui_resize(390, 780);
  assert(zx_ui.bundle->scene.nimage > 0);
  assert(zx_ui.frames.count > 1);
  double time = 1000;
  if (baseline == 5) {
    for (int i = 0; i < 3; i++) click("art");
    const int sizes[][2] = {{390, 780}, {1911, 865}, {800, 800}, {320, 700}};
    for (int size = 0; size < 4; ++size) {
      int width = sizes[size][0];
      zx_ui_resize(width, sizes[size][1]);
      zx_ui_frame(time += 17);
      for (int night = 0; night < 2; night++) {
        const Scene3d *scene = &banner("sunsalutation")->scene;
        assert(scene->width == width && scene->height > 0);
        for (int side = -1; side <= 1; side += 2) {
          zx_ui_pointer_move(side < 0 ? 1 : width - 2, 190);
          for (int i = 0; i < 48; i++) {
            zx_ui_frame(time += 17);
            check_ground(3);
          }
          scene = &banner("sunsalutation")->scene;
          float turn = layer(scene, -2)->world[8];
          printf("%d night=%d side=%d landscape=%.4f\n", width, night, side, turn);
          assert(side * turn > .008f && side * turn <= .0093f);
          assert(layer(scene, 2)->world[8] == 0);
        }
        click("dark");
      }
    }
    goto finish;
  }
  if (baseline == 3) {
    check_breathing();
    goto finish;
  }
  if (baseline == 4) {
    click("rebuild");
    for (int i = 0; i < 3; i++) click("art");
    for (int night = 0; night < 2; night++) {
      uint64_t previous = image_hash();
      int changes = 0;
      for (int i = 0; i < 30; i++) {
        zx_ui_frame(time += 33);
        uint64_t current = image_hash();
        changes += previous != current;
        previous = current;
      }
      assert(changes >= 6);
      click("dark");
    }
    puts("PASS light and dark Yoga skies during host rebuilds");
    goto finish;
  }
  if (baseline == 2) {
    click("cycle");
    for (int i = 0; i < 5; i++) {
      zx_ui_frame(time += 17);
    }
    const char *names[] = {"whm", "meditation", "patterns", "astral_projection",
                           "taichi", "sunsalutation", "workout", "workout-short",
                           "workout-custom"};
    for (int pass = 0; pass < 36; pass++) {
      double start = elapsed_ms();
      click("cycle-art-next");
      double change = elapsed_ms() - start;
      const char *name = names[(pass + 3) % 9];
      assert(layer(&banner(name)->scene, 2)->world[14] == 0);
      double peak = 0, total = 0;
      for (int i = 0; i < 60; i++) {
        start = cpu_ms();
        zx_ui_frame(time += 1000.0 / 60);
        double dt = cpu_ms() - start;
        peak = fmax(peak, dt);
        total += dt;
      }
      printf("switch %s elapsed_ms %.3f frames_ms %.3f peak_ms %.3f\n",
             name, change, total, peak);
    }
    goto finish;
  }
  for (int card = 0; card < 2; ++card) {
    for (int night = 0; night < 2; ++night) {
      zx_ui_frame(time);
      unsigned long before = zx_ui_update_count();
      double started = cpu_ms();
      int changed = 0;
      for (int i = 1; i <= 120; ++i) {
        changed += zx_ui_frame(time + i * (1000.0 / 60)) != ZX_UI_UNCHANGED;
      }
      double elapsed = cpu_ms() - started;
      unsigned long updates = zx_ui_update_count() - before;
      printf("{\"custom\":%d,\"dark\":%d,\"frames\":120,\"updates\":%lu,\"changed\":%d,"
             "\"cpu_ms\":%.3f}\n",
             card, night, updates, changed, elapsed);
      printf("image_hash %llu\n", (unsigned long long)image_hash());
      fflush(stdout);
      assert(updates == (baseline ? 120 : 0));
      assert(baseline ? changed == 120 : (changed >= 46 && changed <= 50));
      time += 2500;
      click("dark");
    }
    click("custom");
  }
  // Move just the retained scene without rebuilding the surrounding view.
  uint64_t rest_hash = image_hash();
  zx_ui_pointer_move(380, 200);
  unsigned long pointer_before = zx_ui_update_count();
  for (int i = 1; i <= 120; ++i) {
    zx_ui_frame(time + i * (1000.0 / 60));
  }
  if (!baseline) {
    check_ground(0);
    float turn = fabsf(layer(&banner("workout")->scene, -2)->world[8]);
    assert(turn > .008f && turn <= .0093f);
  }
  assert(image_hash() != rest_hash);
  printf("pointer_hash %llu\n", (unsigned long long)image_hash());
  assert(zx_ui_update_count() - pointer_before == (baseline ? 120 : 0));
  time += 2500;
  zx_ui_pointer_leave();
  for (int i = 1; i <= 120; ++i) {
    zx_ui_frame(time + i * (1000.0 / 60));
  }
  if (!baseline) assert(fabsf(layer(&banner("workout")->scene, -2)->world[8]) < .001f);
  printf("return_hash %llu\n", (unsigned long long)image_hash());
  time += 2500;
  click("reduced");
  zx_ui_frame(time);
  unsigned long before = zx_ui_update_count();
  for (int i = 1; i <= 60; ++i) {
    zx_ui_frame(time + i * (1000.0 / 60));
  }
  assert(zx_ui_update_count() - before == (baseline ? 60 : 0));
  if (!baseline) {
    for (int card = 1; card <= 7; ++card) {
      click("art");
      for (int theme = 0; theme < 2; ++theme) {
        time += 2500;
        zx_ui_frame(time);
        // A change of motion preference remounts the layers. Dispatch the
        // new image callbacks once before measuring the stationary scene.
        zx_ui_frame(time + 16);
        uint64_t still = image_hash();
        zx_ui_pointer_move(370, 180);
        for (int i = 1; i <= 30; ++i) {
          assert(zx_ui_frame(time + 16 + i * (1000.0 / 60)) == ZX_UI_UNCHANGED);
        }
        assert(image_hash() == still);
        click("reduced");
        time += 600;
        zx_ui_frame(time);
        before = zx_ui_update_count();
        zx_ui_pointer_move(360, 180);
        int changed = 0;
        for (int i = 1; i <= 90; ++i) {
          changed += zx_ui_frame(time + i * (1000.0 / 60)) != ZX_UI_UNCHANGED;
          check_ground(card);
        }
        printf("painted card %d night %d: %d of 90 frames, %lu rebuilds\n",
               card, theme, changed, zx_ui_update_count() - before);
        fflush(stdout);
        assert(changed > 0 && image_hash() != still);
        assert(zx_ui_update_count() == before);
        click("reduced");
        click("dark");
      }
    }
  }
finish:
  if (surface) {
    three_surface_destroy(surface);
    eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    eglDestroyContext(display, context);
    eglDestroySurface(display, target);
    eglTerminate(display);
  }
  zx_ui_close();
  zx_dispose(&runtime);
  zx_run_providers_dispose(providers);
  return 0;
}
