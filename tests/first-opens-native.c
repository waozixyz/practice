#include "figure-frame-helpers.h"
#include <unistd.h>

void __real_platform_redraw(const App *);

void __wrap_platform_redraw(const App *app) {
  __real_platform_redraw(app);
}

/* A root rebuild bypasses the retained 3D update path. Count both paths. */
static unsigned long pose_updates;
int __real_zx_ui_scene3d_frame(int, ZxValue);

int __wrap_zx_ui_scene3d_frame(int index, ZxValue result) {
  int mode = __real_zx_ui_scene3d_frame(index, result);
  if (mode >= 0) {
    pose_updates++;
  }
  return mode;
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

static double breath_progress(void) {
  int index = find("practice-salutation-breath");
  assert(index >= 0);
  const SemAttr *value = ui_node_attribute(&zx_ui.bundle->node[index], SEM_VALUENOW);
  assert(value && value->type == SEM_STRING && value->str);
  return strtod(value->str, NULL);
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

/* A populated draw is a renderer input, not a presentation timestamp. */
static void start_salutation(int dwell, int warm) {
  int button = find("practice-start-sunsalutation");
  assert(button >= 0);
  const Node *start = &zx_ui.bundle->node[button];
  int x = start->x + start->w / 2, y = start->y + start->h / 2;
  uint64_t tapped = real_ms();
  zx_ui_pointer_down(x, y, "touch");
  zx_ui_pointer_tap(x, y);
  unsigned long mounted = root_builds;
  const char *stage[] = {"practice-salutation-stage"};
  int mask = 0, controls = -1;
  while (real_ms() - tapped < 5000) {
    frame();
    if (controls < 0 && find("practice-salutation-pause") >= 0)
      controls = (int)(real_ms() - tapped);
    if (posed(stage, 1, &mask)) break;
    usleep(16000);
  }
  assert(controls >= 0 && mask == 1);
  if (getenv("PRACTICE_STARTUP_CHECK")) {
    unsigned long populated = root_builds;
    frame();
    printf("startup switched=%d warm=%d roots_to_pose=%lu roots_after_pose=%lu\n",
           getenv("PRACTICE_SWITCH") != NULL, warm, populated - mounted,
           root_builds - populated);
    assert(posed(stage, 1, &mask));
    /* A warm restart has no pending model or character preference writes. */
    if (warm) assert(populated == mounted);
    unsigned long intro_roots = root_builds;
    unsigned long before = pose_updates;
    double breath = breath_progress();
    uint64_t intro = scene3d_frame_hash(scene());
    for (int i = 0; i < 12; ++i) frame();
    printf("intro scene updates=%lu roots=%lu\n", pose_updates - before,
           root_builds - intro_roots);
    /* A service poll may invalidate the screen, but each breath tick must not. */
    assert(root_builds - intro_roots <= 2);
    assert(breath_progress() > breath);
    assert(pose_updates == before);
    assert(scene3d_frame_hash(scene()) == intro);
    /* The introduction holds still. Advance to the first moving pose. */
    click("practice-salutation-skip");
    frame();
    unsigned long moving_roots = root_builds;
    before = pose_updates;
    uint64_t previous = scene3d_frame_hash(scene());
    int changed = 0;
    for (int i = 0; i < 12; ++i) {
      frame();
      uint64_t current = scene3d_frame_hash(scene());
      changed += current != previous;
      previous = current;
    }
    printf("moving poses=%d retained updates=%lu roots=%lu\n", changed,
           pose_updates - before, root_builds - moving_roots);
    assert(changed > 0 && pose_updates > before);
    assert(root_builds - moving_roots <= 2);
    return;
  }
  printf("dwell_ms=%d switched=%d controls_ms=%d scene_ms=%llu mask=%d warm=%d\n", dwell,
         getenv("PRACTICE_SWITCH") != NULL, controls,
         (unsigned long long)(real_ms() - tapped), mask, warm);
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
  /* The settings and home document workers use real time. Let them run
   * between startup frames before sampling the first button's hit box. */
  for (int i = 0; i < 4; i++) {
    usleep(16000);
    frame();
  }
  const char *actions[] = {"skin-chest", "skin-shop", "practice-statistics",
                           "practice-preferences", "practice-customize-whm"};
  for (size_t i = 0; i < sizeof actions / sizeof *actions; ++i) {
    int at = find(actions[i]);
    assert(at >= 0);
    const Node *button = &zx_ui.bundle->node[at];
    assert(button->w >= 44 && button->h >= 44);
    zx_ui_pointer_move(button->x + button->w / 2, button->y + button->h / 2);
    frame();
    button = &zx_ui.bundle->node[find(actions[i])];
    const Style *style = &zx_ui.bundle->style[button->style_id];
    printf("hover %s cursor=%d background=%lx color=%lx\n", actions[i],
           zx_ui.bundle->scene.cursor, (unsigned long)style->bg, (unsigned long)style->color);
    assert(zx_ui.bundle->scene.cursor == CURSOR_POINTER);
    assert(style->bg == STYLE_TRANSPARENT);
    if (strcmp(actions[i], "practice-customize-whm") == 0) {
      int title = find("practice-title-whm");
      assert(title >= 0);
      unsigned ink = zx_ui.bundle->style[zx_ui.bundle->node[title].style_id].color;
      assert(style->color == (ink < 0x808080 ? ink : 0xffffff));
    } else {
      assert(style->color == 0xffffff);
    }
  }
  zx_ui_pointer_leave();
  if (getenv("PRACTICE_SWITCH")) {
    click("skin-shop");
    frame();
    for (int width = 320; width <= 390; width += 35) {
      zx_ui_resize(width, 780);
      frame();
      int all = find("skin-filter-0"), mine = find("skin-filter-1"), wallet = find("skin-balance");
      assert(all >= 0 && mine >= 0 && wallet >= 0);
      const Node *nodes = zx_ui.bundle->node;
      int middle = nodes[wallet].y + nodes[wallet].h / 2;
      assert(nodes[all].y <= middle && middle < nodes[all].y + nodes[all].h);
      assert(nodes[mine].y <= middle && middle < nodes[mine].y + nodes[mine].h);
      assert(nodes[mine].x + nodes[mine].w <= nodes[wallet].x);
      assert(nodes[wallet].x + nodes[wallet].w <= width);
    }
    int tile = find("skin-tile-1");
    assert(tile >= 0);
    ScrollBox *box = ui_scroll_owner(zx_ui.bundle, tile, 1);
    assert(box && box->max_y > 0);
    int x = 195, y = 450;
    zx_ui_pointer_down(x, y, "touch");
    for (int i = 0; i < 4; ++i) {
      zx_ui_pan_finger(0, x, y - i * 24);
      zx_ui_pan(0, 24);
      frame();
    }
    zx_ui_pan_end(0, 0, 0, 1);
    zx_ui_pointer_up(x, y - 96, 0);
    for (int i = 0; i < 8; ++i) frame();
    int offset = ui_scroll_owner(zx_ui.bundle, find("skin-tile-1"), 1)->y;
    assert(offset > 0);
    click("skin-tile-1");
    for (int i = 0; i < 20; ++i) frame();
    assert(ui_scroll_owner(zx_ui.bundle, find("skin-tile-1"), 1)->y == offset);
    click("skin-apply");
    assert(find("skin-pack-0") >= 0 && find("skin-confirm") < 0);
    click("skin-wallet-back");
    click("skin-tile-2");
    click("skin-apply");
    assert(find("skin-confirm") >= 0 && find("skin-product") >= 0);
    assert(find("skin-balance") < 0 && find("skin-payment-balance") >= 0);
    click("skin-cancel");
    click("skin-dialog-close");
    puts("PASS stable touch scroll, insufficient Stars and Ember confirmation");
  }
  if (getenv("PRACTICE_CAROUSEL")) {
    const char *starts[] = {"practice-start-whm", "practice-start-meditation",
                            "practice-start-patterns", "practice-start-astral_projection"};
    click("practice-kinds-tab-1");
    for (int i = 0; i < 4; ++i) frame();
    int card = 0;
    while (card < 4 && find(starts[card]) < 0) ++card;
    assert(card < 4);
    for (int trial = 0; trial < 9; ++trial) {
      int index = find("practice-home-carousel-stage");
      assert(index >= 0);
      const Node *stage = &zx_ui.bundle->node[index];
      int x = stage->x + stage->w * 3 / 4, y = stage->y + stage->h / 2;
      int step = stage->w / 12;
      zx_ui_pointer_down(x, y, "touch");
      for (int move = 1; move <= 6; ++move) {
        zx_ui_pointer_move(x - step * move, y);
        frame();
      }
      uint64_t start = thread_ns();
      zx_ui_pointer_up(x - step * 6, y, 0);
      uint64_t release = thread_ns() - start;
      stamp = zx_frame_clock();
      uint64_t selection_frame = 0;
      card = (card + 1) % 4;
      int changed = 0;
      for (int i = 1; i <= 45; ++i) {
        start = thread_ns();
        frame();
        if (!changed && find(starts[card]) >= 0) {
          changed = i;
          selection_frame = thread_ns() - start;
        }
        usleep(16000);
      }
      printf("carousel release %d to %s cpu_ns=%llu selected_frame=%d selection_cpu_ns=%llu\n", trial,
             starts[card], (unsigned long long)release, changed, (unsigned long long)selection_frame);
      assert(changed && find(starts[card]) >= 0);
    }
    zx_ui_close();
    zx_dispose(&r);
    zx_run_providers_dispose(providers);
    return 0;
  }
  click("practice-kinds-tab-2");
  if (getenv("PRACTICE_DWELL_MS")) {
    int dwell = atoi(getenv("PRACTICE_DWELL_MS"));
    if (getenv("PRACTICE_SWITCH")) {
      click("skin-shop");
      click("custom-sun_character-1");
      click("skin_background");
      click("skin-background-1");
      click("skin-background-3");
      click("skin-dialog-close");
    }
    frame();
    for (int elapsed = 0; elapsed < dwell;) {
      int delta = dwell - elapsed > 16 ? 16 : dwell - elapsed;
      usleep(delta * 1000);
      elapsed += delta;
      zx_ui_frame(stamp += delta);
    }
    start_salutation(dwell, 0);
    frame();
    if (getenv("PRACTICE_SWITCH")) {
      click("practice-salutation-skins");
      const char *cards[] = {"custom-sun_character-model-0", "custom-sun_character-model-1"};
      int cards_mask = 0;
      for (int i = 0; i < 300 && posed(cards, 2, &cards_mask) < 2; ++i) {
        frame();
        usleep(16000);
      }
      assert(cards_mask == 3);
      zx_ui_resize(350, 780);
      frame();
      assert(posed(cards, 2, &cards_mask) == 2);
      click("skin_background");
      click("skin-background-2");
      click("sun-guide");
      assert(posed(cards, 2, &cards_mask) == 2);
      click("custom-sun_character-0");
      assert(posed(cards, 2, &cards_mask) == 2);
      puts("PASS both guide previews survive resize, sky selection and character change");
      click("skin-dialog-close");
      const char *stage[] = {"practice-salutation-stage"};
      int mask = 0;
      for (int i = 0; i < 300 && !posed(stage, 1, &mask); i++) {
        frame();
        usleep(16000);
      }
      assert(mask && find("skin-dialog") < 0);
    }
    click("practice-salutation-pause");
    frame();
    uint64_t paused = scene3d_frame_hash(scene());
    for (int i = 0; i < 12; ++i) frame();
    assert(scene3d_frame_hash(scene()) == paused);
    click("practice-salutation-pause");
    frame();
    click("practice-salutation-exit");
    frame();
    int save = find("practice-salutation-exit-save");
    assert(save < 0 || !ui_node_visible(zx_ui.bundle, save));
    click("practice-salutation-exit-discard");
    for (int i = 0; i < 3; ++i) frame();
    assert(find("practice-salutation-stage") < 0);
    start_salutation(0, 1);
    zx_ui_close();
    zx_dispose(&r);
    zx_run_providers_dispose(providers);
    return 0;
  }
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

  /* The palette shows the character figures in the dialog, one a frame
   * once its model file is read. The files read beside the program in
   * real time, so keep 60 fps pacing until both are up. */
  click("practice-customize-sunsalutation");
  assert(find("custom-sun_character-0") < 0);
  click("custom-back");
  click("skin-shop");
  assert(find("skin_timer") < 0 && find("skin-balance") < 0);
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
  click("skin-dialog-close");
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
