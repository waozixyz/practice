#include "figure-frame-helpers.h"
#include <unistd.h>

void __real_platform_redraw(const App *);

void __wrap_platform_redraw(const App *app) {
  __real_platform_redraw(app);
}

static double stamp;

static double wall_clock(void *host) {
  (void)host;
  return 1797480000.0 + stamp / 1000;
}

static uint64_t real_ms(void) {
  struct timespec t;
  assert(clock_gettime(CLOCK_MONOTONIC, &t) == 0);
  return (uint64_t)t.tv_sec * 1000 + (uint64_t)t.tv_nsec / 1000000;
}

static int find(const char *id) { return ui_node_find(zx_ui.bundle, id); }

static void frame(void) {
  stamp += 1000.0 / 60;
  zx_ui_frame(stamp);
}

/* Counts the posed figure models among the character cards. */
static int posed(const char *const *ids, int count, int *mask) {
  int found = 0;
  *mask = 0;
  for (int i = 0; i < count; i++) {
    int index = find(ids[i]);
    if (index >= 0 && zx_ui.bundle->node[index].scene3d &&
        zx_ui.bundle->node[index].scene3d->scene.draw_count) {
      found++;
      *mask |= 1 << i;
    }
  }
  return found;
}

/* First opens beside the runner work: what the Statistics dialog, the
 * Customize screen and the first Lessons swipe cost, and how late the
 * Customize character figures arrive. */
int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IONBF, 0);
  assert(argc == 2 && getenv("DISPLAY") && !getenv("WAYLAND_DISPLAY") &&
         !getenv("DBUS_SESSION_BUS_ADDRESS") &&
         !strcmp(getenv("HARMONY_DESKTOP_RECOVERY"), "0"));
  ZxRuntime r = {0};
  RunProviders providers = zx_run_image_load(&r, 2, argv);
  zx_host_prepare(&r);
  r.now = wall_clock;
  zx_view_prepare(&r);
  zx_run_providers_prepare(&r, providers);
  zx_start(&r);
  zx_ui_open(&r);
  zx_ui_resize(390, 780);
  stamp = 1000;
  for (int i = 0; i < 4; i++) {
    frame();
  }
  click("practice-kinds-tab-2");
  for (int i = 0; i < 4; i++) {
    frame();
  }
  assert(find("practice-start-sunsalutation") >= 0);

  /* Statistics opens over the home page with the history chart. */
  uint64_t started = thread_ns();
  click("practice-statistics");
  uint64_t first = thread_ns() - started;
  printf("stats open cpu_ns=%llu\n", (unsigned long long)first);
  assert(find("practice-statistics-dialog") >= 0);
  for (int i = 1; i <= 8; i++) {
    started = thread_ns();
    frame();
    printf("stats cpu %d %llu\n", i,
           (unsigned long long)(thread_ns() - started));
  }
  assert(first < UINT64_C(100000000)); /* under 100 ms */
  zx_ui_key(0xff1b, "");
  zx_ui_update();
  frame();
  frame();
  assert(find("practice-statistics-dialog") < 0);

  /* Customize shows the character figures beside the page, one a frame
   * once its model file is read. The files read beside the program in
   * real time, so keep 60 fps pacing until both are up. */
  click("practice-customize-sunsalutation");
  const char *models[] = {"custom-sun_character-model-0",
                          "custom-sun_character-model-1"};
  int appeared[2] = {0, 0};
  int last_count = -1;
  uint64_t opened = real_ms();
  for (int i = 1; i <= 400; i++) {
    started = thread_ns();
    frame();
    int mask = 0;
    int count = posed(models, 2, &mask);
    for (int m = 0; m < 2; m++) {
      if ((mask & (1 << m)) && !appeared[m]) {
        appeared[m] = i;
      }
    }
    if (count != last_count) {
      printf("customize figures %d at frame %d cpu %llu real_ms %llu\n", count,
             i, (unsigned long long)(thread_ns() - started),
             (unsigned long long)(real_ms() - opened));
      last_count = count;
    }
    if (appeared[0] && appeared[1]) {
      break;
    }
    usleep(16000);
  }
  assert(find("custom-sun_character-model-0") >= 0);
  assert(appeared[0] && appeared[1]);
  printf("customize figures at frames %d and %d\n", appeared[0], appeared[1]);

  /* Back home, open the Lessons screen. Its first swipe scrolls the
   * lesson list the way the Moto finger does, through the pan path. */
  click("custom-back");
  for (int i = 0; i < 4; i++) {
    frame();
  }
  click("practice-kinds-tab-3");
  for (int i = 0; i < 4; i++) {
    frame();
  }
  assert(find("practice-start-taichi") >= 0);
  click("practice-start-taichi");
  int dialog = -1;
  for (int i = 0; i < 100 && (dialog = find("practice-taichi-course-dialog")) < 0; i++) {
    frame();
  }
  assert(dialog >= 0);
  for (int i = 0; i < 4; i++) {
    frame();
  }
  /* Press a lesson row on screen; rows below the fold hold content
   * coordinates that reach past the window. */
  int row = -1;
  for (int i = 0; i < 8 && row < 0; i++) {
    char id[40];
    snprintf(id, sizeof id, "practice-taichi-lesson-%d", i);
    int index = find(id);
    const Node *card = index >= 0 ? &zx_ui.bundle->node[index] : NULL;
    if (card && card->y > 0 && card->y + card->h < 780 && card->h > 0) {
      row = index;
    }
  }
  assert(row >= 0);
  char rowId[40];
  snprintf(rowId, sizeof rowId, "%s", ui_node_id(&zx_ui.bundle->node[row]));
  int x = zx_ui.bundle->node[row].x + zx_ui.bundle->node[row].w / 2;
  int y = zx_ui.bundle->node[row].y + zx_ui.bundle->node[row].h / 2;
  /* A touch on a plain lesson button takes no press; the finger still
   * goes down for the pan gesture, like the Activity delivers it. The
   * Activity hands over content-drag deltas, so a finger that moves up
   * asks for positive pixels. */
  zx_ui_pointer_down(x, y, "touch");
  /* The scrollable dialog keeps its offset on the top layer. */
  assert(zx_ui.dialogs.count > 0);
  /* A scrollable dialog keeps its rows inside its body box: the layer never
   * moves, the body's scroll offset does. The finger must reach that box. */
  int hit_row = ui_pointer_hit(zx_ui.bundle, x, y);
  ScrollBox *box = ui_scroll_owner(zx_ui.bundle, hit_row, 1);
  assert(box && box->max_y > 0);
  int scrolled_before = box->y;
  frame();
  started = thread_ns();
  zx_ui_pan_finger(0, x, y);
  zx_ui_pan(0, 24);
  frame();
  uint64_t swipe = thread_ns() - started;
  printf("lessons first swipe cpu_ns=%llu\n", (unsigned long long)swipe);
  for (int i = 1; i <= 3; i++) {
    zx_ui_pan_finger(0, x, y - 24 * i);
    zx_ui_pan(0, 24);
    frame();
  }
  zx_ui_pan_end(0, 0, 0, 1);
  zx_ui_pointer_up(x, y - 96, 0);
  for (int i = 0; i < 4; i++) {
    frame();
  }
  int settled = find(rowId);
  assert(settled >= 0);
  int hit_settled = ui_pointer_hit(zx_ui.bundle, x, y);
  ScrollBox *after_box = ui_scroll_owner(zx_ui.bundle, hit_settled, 1);
  assert(after_box == box);
  assert(after_box->y > scrolled_before);
  assert(swipe < UINT64_C(100000000)); /* under 100 ms */
  printf("PASS first-opens\n");
  zx_ui_close();
  zx_dispose(&r);
  zx_run_providers_dispose(providers);
  return 0;
}
