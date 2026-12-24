#include "figure-frame-helpers.h"
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <pthread.h>
#include <stdint.h>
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

/* What a visitor sees is the GPU worker's present, not the UI thread's build.
 * ZIRAN_FRAME_TIMING=1 makes the worker print every shown frame as
 * "ZX_FRAME <started> <done> <result>" on the monotonic clock, next to the
 * warm draw and the texture uploads it performed. A monitor thread reads
 * those lines so the harness times the real host path, including the GPU
 * work and presentation that thread_ns on the UI thread never sees. */
#define PRESENTED_MAX 512

static pthread_mutex_t shown_lock = PTHREAD_MUTEX_INITIALIZER;
static struct {
  uint64_t start, done;
  int result;
} shown[PRESENTED_MAX];
static int shown_count;
static uint64_t warm_view_start, warm_view_done, warm_draw_ns, upload_ns;
static long upload_textures;
static uint64_t three_shader_ns, three_upload_ns, three_decode_ns;
static int real_stderr = -1;

static void note_line(const char *line) {
  unsigned long long a = 0, b = 0, c = 0;
  long count = 0;
  int result = 0;
  if (sscanf(line, "ZX_FRAME\t%llu\t%llu\t%d", &a, &b, &result) == 3) {
    pthread_mutex_lock(&shown_lock);
    if (shown_count < PRESENTED_MAX) {
      shown[shown_count].start = a;
      shown[shown_count].done = b;
      shown[shown_count].result = result;
      shown_count++;
    }
    pthread_mutex_unlock(&shown_lock);
    return;
  }
  if (sscanf(line, "ZX_WARM_VIEW\t%llu\t%llu\t%d", &a, &b, &result) == 3) {
    pthread_mutex_lock(&shown_lock);
    warm_view_start = a;
    warm_view_done = b;
    pthread_mutex_unlock(&shown_lock);
    return;
  }
  if (sscanf(line, "ZX_WARM\t%llu\t%d", &a, &result) == 2) {
    pthread_mutex_lock(&shown_lock);
    warm_draw_ns = a;
    pthread_mutex_unlock(&shown_lock);
    return;
  }
  if (sscanf(line, "ZX_UPLOAD\t%llu\t%ld", &a, &count) == 2) {
    pthread_mutex_lock(&shown_lock);
    upload_ns = a;
    upload_textures = count;
    pthread_mutex_unlock(&shown_lock);
    return;
  }
  if (sscanf(line, "ZX_THREE\tshader=%llu\tupload=%llu\tdecode=%llu", &a, &b,
             &c) == 3) {
    pthread_mutex_lock(&shown_lock);
    three_shader_ns = a;
    three_upload_ns = b;
    three_decode_ns = c;
    pthread_mutex_unlock(&shown_lock);
  }
}

static void *monitor(void *argument) {
  int fd = (int)(intptr_t)argument;
  char chunk[4096];
  char line[1024];
  size_t used = 0;
  for (;;) {
    ssize_t got = read(fd, chunk, sizeof chunk);
    if (got <= 0) {
      break;
    }
    for (ssize_t i = 0; i < got; ++i) {
      if (chunk[i] != '\n' && used + 1 < sizeof line) {
        line[used++] = chunk[i];
        continue;
      }
      line[used] = 0;
      if (real_stderr >= 0) {
        ssize_t ignored = write(real_stderr, line, used);
        ignored = write(real_stderr, "\n", 1);
        (void)ignored;
      }
      note_line(line);
      used = 0;
    }
  }
  return NULL;
}

static uint64_t mono_ns(void) {
  struct timespec time;
  assert(clock_gettime(CLOCK_MONOTONIC, &time) == 0);
  return (uint64_t)time.tv_sec * UINT64_C(1000000000) + (uint64_t)time.tv_nsec;
}

static void pause_ms(int ms) {
  struct timespec pause = {0, (long)ms * 1000 * 1000};
  nanosleep(&pause, NULL);
}

/* The first shown frame completed after MARKER whose scene was queued after
 * START_AFTER, waiting until DEADLINE. */
static int presented_after(uint64_t marker, uint64_t start_after,
                           uint64_t deadline, uint64_t *done) {
  while (mono_ns() < deadline) {
    pthread_mutex_lock(&shown_lock);
    for (int i = 0; i < shown_count; ++i) {
      if (shown[i].done > marker && shown[i].start > start_after &&
          shown[i].result > 0) {
        *done = shown[i].done;
        pthread_mutex_unlock(&shown_lock);
        return 1;
      }
    }
    pthread_mutex_unlock(&shown_lock);
    pause_ms(4);
  }
  return 0;
}

/* Presented frames only: a failed draw or present never counts. */
static long shown_since(uint64_t t) {
  long count = 0;
  pthread_mutex_lock(&shown_lock);
  for (int i = 0; i < shown_count; ++i) {
    if (shown[i].result > 0 && shown[i].done > t) {
      count++;
    }
  }
  pthread_mutex_unlock(&shown_lock);
  return count;
}

/* The newest presented frame completed by T, used while the monitor's
 * records for that moment settle. */
static uint64_t presented_done_by(uint64_t start_after, uint64_t t) {
  uint64_t newest = 0;
  pthread_mutex_lock(&shown_lock);
  for (int i = 0; i < shown_count; ++i) {
    if (shown[i].result > 0 && shown[i].start > start_after &&
        shown[i].done <= t && shown[i].done > newest) {
      newest = shown[i].done;
    }
  }
  pthread_mutex_unlock(&shown_lock);
  return newest;
}

/* The newest frame started after START_AFTER and completed by T, waiting
 * until the records stop moving so a pairing cannot miss the frame. */
static uint64_t presented_done_stable(uint64_t start_after, uint64_t t) {
  uint64_t newest = presented_done_by(start_after, t);
  for (int i = 0; i < 4; ++i) {
    pause_ms(3);
    uint64_t again = presented_done_by(start_after, t);
    if (again == newest) {
      return newest;
    }
    newest = again;
  }
  return newest;
}

/* The visitor sees the GPU worker's present, not this thread's build:
 * wait until a frame queued after T presented and presents went quiet. */
static void present_quiet(uint64_t after, long quiet_ms, uint64_t deadline) {
  long seen = shown_since(after);
  uint64_t changed_at = mono_ns();
  for (;;) {
    pause_ms(8);
    uint64_t now = mono_ns();
    if (now >= deadline) {
      return;
    }
    long current = shown_since(after);
    if (current != seen) {
      seen = current;
      changed_at = now;
      continue;
    }
    if (seen > 0 && now - changed_at >= (uint64_t)quiet_ms * 1000000ULL) {
      return;
    }
  }
}

/* The warm draw runs on the GPU worker; wait for its last report. */
static int wait_warm(void) {
  uint64_t deadline = mono_ns() + 2000000000ULL;
  while (mono_ns() < deadline) {
    pthread_mutex_lock(&shown_lock);
    uint64_t done = warm_view_done;
    pthread_mutex_unlock(&shown_lock);
    if (done) {
      return 1;
    }
    pause_ms(4);
  }
  return 0;
}

static void timing_report(void) {
  pthread_mutex_lock(&shown_lock);
  uint64_t warm_view = warm_view_done, warm = warm_draw_ns, upload = upload_ns;
  uint64_t shader = three_shader_ns, decode = three_decode_ns;
  uint64_t texture = three_upload_ns;
  long textures = upload_textures;
  pthread_mutex_unlock(&shown_lock);
  if (warm_view && warm_view_start) {
    printf("warm-view ns=%llu\n",
           (unsigned long long)(warm_view_done - warm_view_start));
  }
  if (warm) {
    printf("warm draw ns=%llu\n", (unsigned long long)warm);
  }
  if (upload) {
    printf("renderer upload ns=%llu textures=%ld\n", (unsigned long long)upload,
           textures);
  }
  if (shader || texture || decode) {
    printf("three shader ns=%llu upload ns=%llu decode ns=%llu\n",
           (unsigned long long)shader, (unsigned long long)texture,
           (unsigned long long)decode);
  }
}

/* The window's own pixels prove what actually reached the screen. */
typedef struct {
  int width, height;
  unsigned *pixels;
} Shot;

static Display *shots_display;
static Window shots_window;

static void shots_open(void) {
  shots_display = XOpenDisplay(NULL);
  assert(shots_display);
  Window root = DefaultRootWindow(shots_display);
  Window parent, *children = NULL;
  unsigned count = 0;
  assert(XQueryTree(shots_display, root, &parent, &parent, &children, &count));
  Window best = 0;
  long best_area = 0;
  for (unsigned i = 0; children && i < count; ++i) {
    XWindowAttributes attributes;
    if (!XGetWindowAttributes(shots_display, children[i], &attributes) ||
        attributes.map_state != IsViewable || attributes.width < 300 ||
        attributes.height < 600) {
      continue;
    }
    long area = (long)attributes.width * attributes.height;
    if (area > best_area) {
      best_area = area;
      best = children[i];
    }
  }
  if (children) {
    XFree(children);
  }
  assert(best);
  shots_window = best;
}

static Shot shot_capture(void) {
  XWindowAttributes attributes;
  assert(XGetWindowAttributes(shots_display, shots_window, &attributes));
  XImage *image = XGetImage(shots_display, shots_window, 0, 0, attributes.width,
                            attributes.height, AllPlanes, ZPixmap);
  assert(image && image->bits_per_pixel == 32);
  Shot shot;
  shot.width = attributes.width;
  shot.height = attributes.height;
  shot.pixels = malloc((size_t)shot.width * shot.height * sizeof *shot.pixels);
  assert(shot.pixels);
  for (int y = 0; y < shot.height; ++y) {
    memcpy(shot.pixels + (size_t)y * shot.width,
           (const unsigned char *)image->data +
               (size_t)y * image->bytes_per_line,
           (size_t)shot.width * sizeof *shot.pixels);
  }
  XDestroyImage(image);
  return shot;
}

static void shot_free(Shot *shot) {
  free(shot->pixels);
  shot->pixels = NULL;
}

static double shots_differ(const Shot *a, const Shot *b) {
  assert(a->width == b->width && a->height == b->height);
  size_t total = (size_t)a->width * a->height, changed = 0;
  for (size_t i = 0; i < total; ++i) {
    int dr = (int)(a->pixels[i] & 255) - (int)(b->pixels[i] & 255);
    int dg =
        (int)((a->pixels[i] >> 8) & 255) - (int)((b->pixels[i] >> 8) & 255);
    int db =
        (int)((a->pixels[i] >> 16) & 255) - (int)((b->pixels[i] >> 16) & 255);
    if (abs(dr) > 16 || abs(dg) > 16 || abs(db) > 16) {
      changed++;
    }
  }
  return (double)changed / (double)total;
}

static int scene_node(void) {
  Bundle *bundle = zx_ui.bundle;
  for (int i = 0; i < bundle->nnode; ++i) {
    if (bundle->node[i].scene3d && bundle->node[i].scene3d->scene.draw_count) {
      return i;
    }
  }
  return -1;
}

/* How much of the posed figure's box differs from its own background. */
static double figure_fraction(const Shot *shot, int node) {
  const Node *box = &zx_ui.bundle->node[node];
  int scale = shot->width / 390;
  if (scale < 1) {
    scale = 1;
  }
  int x0 = box->x * scale, y0 = box->y * scale;
  int x1 = (box->x + box->w) * scale, y1 = (box->y + box->h) * scale;
  if (x0 < 0) {
    x0 = 0;
  }
  if (y0 < 0) {
    y0 = 0;
  }
  if (x1 > shot->width) {
    x1 = shot->width;
  }
  if (y1 > shot->height) {
    y1 = shot->height;
  }
  if (x1 - x0 < 8 || y1 - y0 < 8) {
    return 0;
  }
  unsigned background = shot->pixels[(size_t)y0 * shot->width + x0 + 2];
  long figure = 0;
  long total = (long)(x1 - x0) * (y1 - y0);
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      unsigned pixel = shot->pixels[(size_t)y * shot->width + x];
      int dr = (int)(pixel & 255) - (int)(background & 255);
      int dg = (int)((pixel >> 8) & 255) - (int)((background >> 8) & 255);
      int db = (int)((pixel >> 16) & 255) - (int)((background >> 16) & 255);
      if (abs(dr) + abs(dg) + abs(db) > 150) {
        figure++;
      }
    }
  }
  return (double)figure / (double)total;
}

/* A tap that arrives while the page is still being prepared: the host sees
 * input waiting, so the prepare stops where it is. */
static int waiting_calls;

static int interrupt_preparation(void) {
  return ++waiting_calls >= 3;
}

/* Builds the page behind Start the way a host does while nobody touches the
 * app, and then measures what the first real frames of the runner cost on the
 * real host path: the UI build, the GPU draw and the present. Modes:
 * warm (default) prepares ahead with the warm draw; cold prepares ahead with
 * the warm draw off; now taps Start with no prepare at all; during taps while
 * the prepare is still running. ZIRAN_THREE_TIMING=1 separates shader
 * preparation from texture uploads, and ZIRAN_FRAME_TIMING=1 feeds the
 * presentation monitor. */
int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IONBF, 0);
  assert(argc == 2 && getenv("DISPLAY") && !getenv("WAYLAND_DISPLAY") &&
         !getenv("DBUS_SESSION_BUS_ADDRESS") &&
         !strcmp(getenv("HARMONY_DESKTOP_RECOVERY"), "0"));
  const char *card = getenv("PRACTICE_AHEAD_CARD");
  card = card && *card ? card : "sunsalutation";
  int kind = !strcmp(card, "taichi") ? 3 : 2;
  const char *mode = getenv("PRACTICE_AHEAD_MODE");
  mode = mode && *mode ? mode : "warm";
  int cold = !strcmp(mode, "cold");
  int immediate = !strcmp(mode, "now");
  int during = !strcmp(mode, "during");
  int salutation = !strcmp(card, "sunsalutation");
  int noprobes = getenv("PRACTICE_AHEAD_NOPROBE") != NULL;
  printf("mode=%s card=%s\n", mode, card);

  int watch[2];
  assert(pipe(watch) == 0);
  real_stderr = dup(STDERR_FILENO);
  assert(real_stderr >= 0);
  assert(dup2(watch[1], STDERR_FILENO) == STDERR_FILENO);
  close(watch[1]);
  pthread_t watcher;
  int watching = pthread_create(&watcher, NULL, monitor,
                                (void *)(intptr_t)watch[0]);
  assert(watching == 0);
  (void)watching;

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
    stamp += 1000.0 / 60;
    zx_ui_frame(stamp);
  }
  shots_open();
  click(kind == 3 ? "practice-kinds-tab-3" : "practice-kinds-tab-2");
  for (int i = 0; i < 4; i++) {
    stamp += 1000.0 / 60;
    zx_ui_frame(stamp);
  }
  /* Late home images decode on the GPU worker: give them real time and
   * frames to present before the baseline shot. */
  for (int i = 0; i < 12; i++) {
    pause_ms(30);
    stamp += 1000.0 / 60;
    zx_ui_frame(stamp);
  }
  /* Baseline pixels must be the presented home, not a queued build. */
  present_quiet(mono_ns(), 150, mono_ns() + 3000000000ULL);
  if (immediate) {
    printf("ahead skipped: Start without any prepared page\n");
  } else {
    ZxValue ahead = zx_export(&r, "view.tsx", "startAhead");
    assert(ahead.type == ZX_FUNCTION);
    ZxValue page = zx_call(&r, ahead, NULL, 0);
    char *found = zx_to_utf8(&r, zx_get(&r, page, zx_utf8(&r, "id")));
    assert(!strcmp(found, card));
    free(found);
    ZxValue show = zx_get(&r, page, zx_utf8(&r, "show"));
    assert(show.type == ZX_FUNCTION);
    Shot home = shot_capture();
    if (cold) {
      /* The warm draw off: the prepared page never reaches the GPU worker. */
      zx_ui_prepared = NULL;
    }
    if (during) {
      waiting_calls = 0;
      zx_ui_input_waiting = interrupt_preparation;
    }
    unsigned long roots = root_builds;
    uint64_t started = thread_ns();
    assert(zx_ui_build_ahead(show, stamp));
    uint64_t ahead_cpu = thread_ns() - started;
    if (during) {
      zx_ui_input_waiting = NULL;
    }
    printf("ahead cpu_ns=%llu roots=%lu\n", (unsigned long long)ahead_cpu,
           root_builds - roots);
    if (!cold && wait_warm()) {
      pause_ms(250);
      Shot kept = shot_capture();
      double drift = shots_differ(&home, &kept);
      printf("prepared-home drift %.4f\n", drift);
      assert(drift < 0.02); /* the warm draw never touches the window */
      shot_free(&kept);
    }
    shot_free(&home);
    if (!during) {
      for (int i = 0; i < 64; i++) {
        stamp += 1000.0 / 60; /* past the quiet second a host waits for */
        zx_ui_frame(stamp);
      }
    }
  }
  /* The runner's Start replaces the home; baseline pixels are the last
   * presented home frames, drained like any host before the tap. */
  present_quiet(mono_ns(), 150, mono_ns() + 3000000000ULL);
  Shot before = shot_capture();
  char request[100];
  snprintf(request, sizeof request, "start-exercise:%s", card);
  ZxValue input = zx_utf8(&r, request);
  ZxValue service = zx_export(&r, "app.tsx", "PracticeService");
  uint64_t marker = mono_ns();
  ZxValue result = zx_call(&r, service, &input, 1);
  char *text = zx_to_utf8(&r, result);
  static const char ok[] = {'{', '"', 's', 't', 'a', 't', 'u', 's', '"',
                            ':', '"', 'o', 'k', '"', '}', 0};
  assert(!strcmp(text, ok));
  free(text);
  int figure_at = 0;
  uint64_t figure_queued = 0;
  /* One mid-loop pixel probe bounds the first figure presentation. */
  uint64_t probe_visible = 0, probe_lower = 0;
  for (int i = 1; i <= 30; i++) {
    stamp += 1000.0 / 60;
    uint64_t frame_started = thread_ns();
    uint64_t enqueue_at = mono_ns();
    zx_ui_frame(stamp);
    uint64_t enqueue_done = mono_ns();
    if (i <= 12 || i == 30) {
      printf("runner frame %d t0=%llu t1=%llu cpu=%llu\n", i,
             (unsigned long long)enqueue_at, (unsigned long long)enqueue_done,
             (unsigned long long)(thread_ns() - frame_started));
    }
    if (!figure_at && scene_node() >= 0) {
      figure_at = i;
      figure_queued = mono_ns();
    }
    if (i == 2 && !noprobes) {
      uint64_t snap = mono_ns();
      Shot probe = shot_capture();
      uint64_t probe_end = mono_ns();
      printf("probe capture t0=%llu t1=%llu\n", (unsigned long long)snap,
             (unsigned long long)probe_end);
      int node = scene_node();
      double fraction = node >= 0 ? figure_fraction(&probe, node) : 0.0;
      printf("probe figure ns=%llu\n",
             (unsigned long long)(mono_ns() - probe_end));
      if (fraction > 0.02) {
        /* The pixels pair with the newest presented frame once the
         * monitor has caught up; a pre-Start record means the frame's
         * report is still in flight, so the capture end bounds it. */
        uint64_t paired_at = mono_ns();
        uint64_t paired = presented_done_stable(figure_queued, probe_end);
        printf("probe pair ns=%llu\n",
               (unsigned long long)(mono_ns() - paired_at));
        probe_visible = paired ? paired : probe_end;
      } else {
        probe_lower = snap;
      }
      shot_free(&probe);
    }
  }
  printf("runner-loop wall ms=%.1f\n", (double)(mono_ns() - marker) / 1e6);
  uint64_t visible_done = 0;
  if (salutation) {
    /* The first shown frame whose pixels carry the posed figure. Pixels
     * pair with the newest presented frame at capture time, so the
     * reported time is an upper bound; the previous clean capture bounds
     * it from below. */
    assert(figure_at);
    Shot visible = {0};
    int visible_node = -1;
    int candidates = 0;
    uint64_t searched = figure_queued;
    uint64_t figure_lower = probe_lower;
    uint64_t deadline = mono_ns() + 5000000000ULL;
    for (;;) {
      uint64_t done;
      if (!presented_after(searched, figure_queued, deadline, &done)) {
        break;
      }
      searched = done;
      uint64_t snap = mono_ns();
      shot_free(&visible);
      visible = shot_capture();
      visible_node = scene_node();
      candidates++;
      double fraction =
          visible_node >= 0 ? figure_fraction(&visible, visible_node) : 0.0;
      uint64_t newest = presented_done_stable(figure_queued, mono_ns());
      if (fraction > 0.02) {
        /* The monitor has caught up: the pixels pair with that frame. */
        visible_done = newest ? newest : mono_ns();
        break;
      }
      figure_lower = newest > snap ? newest : snap;
    }
    if (probe_visible && probe_visible < visible_done) {
      visible_done = probe_visible;
    }
    assert(visible_done);
    double changed = shots_differ(&before, &visible);
    double figure = figure_fraction(&visible, visible_node);
    printf(
        "start-to-visible ms=%.1f lower ms=%.1f figure-frame=%d "
        "page-changed=%.4f ",
        (double)(visible_done - marker) / 1e6,
        figure_lower ? (double)(figure_lower - marker) / 1e6 : 0.0, figure_at,
        changed);
    printf("figure=%.4f candidates=%d\n", figure, candidates);
    assert(changed > 0.1); /* the whole page moved on: nothing stale */
    shot_free(&visible);
  } else {
    uint64_t deadline = mono_ns() + 5000000000ULL;
    assert(presented_after(marker, 0, deadline, &visible_done));
    printf("start-to-first-frame ms=%.1f\n",
           (double)(visible_done - marker) / 1e6);
  }
  shot_free(&before);
  /* Gaps between the frames the visitor actually sees after the figure. */
  uint64_t previous = visible_done;
  uint64_t deadline = mono_ns() + 1000000000ULL;
  uint64_t max_gap = 0;
  uint64_t gaps[64];
  int stalls = 0, shown_frames = 0;
  for (;;) {
    uint64_t done;
    if (!presented_after(previous, 0, deadline, &done)) {
      break;
    }
    uint64_t gap = done - previous;
    if (shown_frames < 64) {
      gaps[shown_frames] = gap;
    }
    if (gap > max_gap) {
      max_gap = gap;
    }
    if (gap > 50000000ULL) {
      stalls++;
    }
    shown_frames++;
    previous = done;
  }
  printf("shown frames=%d max-gap ms=%.1f stalls-over-50ms=%d gaps ms=", shown_frames,
         (double)max_gap / 1e6, stalls);
  for (int i = 0; i < shown_frames && i < 64; ++i) {
    printf("%.1f ", (double)gaps[i] / 1e6);
  }
  printf("\n");
  /* Sun Salutation plays at once; Tai Chi waits for a chosen lesson in its
   * course dialog, so this case measures the runner's first open only. */
  if (salutation) {
    click("practice-salutation-skip");
    click("practice-salutation-skip");
    click("practice-salutation-skip");
  }
  for (int i = 0; i < 4; i++) {
    stamp += 1000.0 / 60;
    zx_ui_frame(stamp);
  }
  timing_report();
  printf("PASS ahead %s (%s)\n", card, mode);
  zx_ui_close();
  zx_dispose(&r);
  zx_run_providers_dispose(providers);
  XCloseDisplay(shots_display);
  return 0;
}
