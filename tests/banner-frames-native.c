#include "zx/ui/internal.h"
#include "zx/runner.h"
#include "ui/tree.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

void zx_host_prepare(ZxRuntime *);
void zx_view_prepare(ZxRuntime *);

static uint64_t hash_bytes(uint64_t hash, const void *data, size_t length) {
  const unsigned char *bytes = data;
  for (size_t i = 0; i < length; ++i) {
    hash = (hash ^ bytes[i]) * UINT64_C(1099511628211);
  }
  return hash;
}

static uint64_t image_hash(void) {
  uint64_t hash = UINT64_C(14695981039346656037);
  App *scene = &zx_ui.bundle->scene;
  for (int i = 0; i < scene->nimage; ++i) {
    AppImage image = scene->image[i];
    assert(app_load_image(&image));
    int bounds[] = {image.x, image.y, image.w, image.h};
    hash = hash_bytes(hash, bounds, sizeof bounds);
    hash = hash_bytes(hash, image.bytes, image.length);
  }
  return hash;
}

static float layer_offset(const char *layer, const char *card) {
  char id[96];
  snprintf(id, sizeof id, "practice-banner-%s-%s", layer, card);
  int node = ui_node_find(zx_ui.bundle, id);
  assert(node >= 0);
  return zx_ui.bundle->node[node].image.frame_x;
}

static void check_ground(int card) {
  static const char *names[] = {"workout", "workout-short", "taichi", "sunsalutation",
                                "meditation", "astral_projection", "whm", "patterns"};
  const char *name = names[card];
  float floor_x = 0;
  assert(layer_offset("person", name) == floor_x);
  if (card < 6) {
    assert(layer_offset("shadow", name) == floor_x);
    assert(fabsf(layer_offset("scene", name)) <= 7);
  }
  if (card == 5) {
    int cord = ui_node_find(zx_ui.bundle, "practice-astral-cord");
    assert(cord >= 0 && zx_ui.bundle->node[cord].image.frame_x == floor_x);
    int spirit = ui_node_find(zx_ui.bundle, "practice-astral-spirit");
    assert(spirit >= 0);
    assert(fabsf(zx_ui.bundle->node[spirit].image.frame_y) <= 1.5f);
    assert(fabsf(zx_ui.bundle->node[spirit].image.frame_x) <= 1.1f);
  }
}

// An enclosing host can rebuild on the very frame that publishes a new sky.
// Inspect the actual scene resource, not just the painter's live handle.
static int check_sky(void) {
  Bundle *b = zx_ui.bundle;
  int node = ui_node_find(b, "practice-banner-sky-sunsalutation");
  assert(node >= 0);
  for (int i = 0; i < b->scene.nimage; i++) {
    AppImage image = b->scene.image[i];
    if (image.owner_node != node + 1) continue;
    assert(image.w > 0 && image.h > 0);
    assert(app_load_image(&image) && image.bytes && image.length > 8);
    assert(!strcmp(image.mime, "image/x-ziran-fragment"));
    return image.resource;
  }
  assert(0 && "missing Yoga sky");
  return 0;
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
        int terrain = ui_node_find(zx_ui.bundle, "practice-banner-scene-sunsalutation");
        assert(terrain >= 0);
        Node initial = zx_ui.bundle->node[terrain];
        assert(abs(initial.w - 2 * initial.h) <= 2);
        for (int side = -1; side <= 1; side += 2) {
          zx_ui_pointer_move(side < 0 ? 1 : width - 2, 190);
          for (int i = 0; i < 48; i++) {
            zx_ui_frame(time += 17);
            Node *n = &zx_ui.bundle->node[terrain];
            assert(n->w == initial.w && n->h == initial.h && n->y == initial.y);
            assert(n->x + n->image.frame_x <= 0);
            assert(n->x + n->image.frame_x + n->w >= width);
            check_ground(3);
          }
          float land = layer_offset("scene", "sunsalutation");
          float sky = layer_offset("sky", "sunsalutation");
          printf("%d night=%d side=%d landscape=%dx%d pan=%.2f sky=%.2f\n",
                 width, night, side, initial.w, initial.h, land, sky);
          fflush(stdout);
          assert(-side * land > 2 && -side * sky > 0 && fabsf(sky) < fabsf(land));
          check_sky();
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
      int previous = check_sky(), changes = 0;
      for (int i = 0; i < 30; i++) {
        zx_ui_frame(time += 33);
        int current = check_sky();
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
      assert(layer_offset("person", name) == 0);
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
      assert(changed == (baseline ? 120 : 0));
      time += 2500;
      click("dark");
    }
    click("custom");
  }
  // Mouse parallax must keep the existing pixels and geometry while using
  // retained image frames rather than rebuilding the surrounding view.
  uint64_t rest_hash = image_hash();
  zx_ui_pointer_move(380, 200);
  unsigned long pointer_before = zx_ui_update_count();
  for (int i = 1; i <= 120; ++i) {
    zx_ui_frame(time + i * (1000.0 / 60));
  }
  if (!baseline) {
    check_ground(0);
    assert(fabsf(layer_offset("scene", "workout")) > 1);
  }
  assert(image_hash() != rest_hash);
  printf("pointer_hash %llu\n", (unsigned long long)image_hash());
  assert(zx_ui_update_count() - pointer_before == (baseline ? 120 : 0));
  time += 2500;
  zx_ui_pointer_leave();
  for (int i = 1; i <= 120; ++i) {
    zx_ui_frame(time + i * (1000.0 / 60));
  }
  assert(image_hash() == rest_hash);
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
  zx_ui_close();
  zx_dispose(&runtime);
  zx_run_providers_dispose(providers);
  return 0;
}
