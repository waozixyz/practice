#include "figure-frame-helpers.h"
#include "zx/execution_profile.h"
#include <sys/resource.h>
#include "frame-paint.h"

#include <GLES3/gl3.h>
static int draw_profile;
static unsigned long draw_calls;
static uint64_t draw_cpu;
void __real_platform_redraw(const App *);

void __wrap_platform_redraw(const App *app) {
  uint64_t started = draw_profile ? thread_ns() : 0;
  __real_platform_redraw(app);
  if (draw_profile) {
    draw_cpu += thread_ns() - started;
  }
  draw_calls++;
}

static double stamp;

static double wall_clock(void *host) {
  (void)host;
  return 1797480000.0 + stamp / 1000;
}

static uint64_t semantics(void) {
  Bundle *b = zx_ui.bundle;
  uint64_t h = UINT64_C(14695981039346656037);
  for (int i = 0; i < b->nnode; i++) {
    Node *n = &b->node[i];
    if (!ui_node_rendered(b, i) || (!n->text && !n->nsem)) {
      continue;
    }
    int bounds[] = {n->x, n->y, n->w, n->h};
    h = hash_bytes(h, bounds, sizeof bounds);
    if (n->text) {
      h = hash_bytes(h, n->text, strlen(n->text) + 1);
    }
    for (int j = 0; j < n->nsem; j++) {
      SemAttr *a = &n->sem[j];
      h = hash_bytes(h, &a->key, sizeof a->key);
      h = hash_bytes(h, &a->type, sizeof a->type);
      h = hash_bytes(h, &a->int_value, sizeof a->int_value);
      if (a->str) {
        h = hash_bytes(h, a->str, strlen(a->str) + 1);
      }
    }
  }
  return h;
}

/* The parts of the semantics digest, to explain a mismatch. */
static void texts_print(int step) {
  Bundle *b = zx_ui.bundle;
  for (int i = 0; i < b->nnode; i++) {
    Node *n = &b->node[i];
    if (!ui_node_rendered(b, i) || (!n->text && !n->nsem)) {
      continue;
    }
    printf("text %d %d,%d,%d,%d %s", step, n->x, n->y, n->w, n->h,
           n->text ? n->text : "");
    for (int j = 0; j < n->nsem; j++) {
      printf(" [%d:%d:%d:%s]", n->sem[j].key, n->sem[j].type, n->sem[j].int_value,
             n->sem[j].str ? n->sem[j].str : "");
    }
    putchar('\n');
  }
}

static void output(int i) {
  Scene3d *s = scene();
  if (getenv("PRACTICE_TEXT")) {
    texts_print(i);
  }
  assert(s->draw_count > 3);
  printf("{\"step\":%d,\"time\":%.17g,\"scene\":\"%llu\",\"paint\":\"%llu\","
         "\"semantics\":\"%llu\",\"draws\":%zu}\n",
         i, stamp, (unsigned long long)scene_hash(s),
         (unsigned long long)paint_digest(&zx_ui.bundle->scene),
         (unsigned long long)semantics(), s->draw_count);
}

static void tick(double delta) {
  stamp += delta;
  zx_ui_frame(stamp);
}

/* Bytes that each function allocated itself, over the traced frames. */
static void spans_print(ZxExecutionProfile *prof) {
  ZxModuleTrace *trace = prof->trace;
  ZxRuntime *r = prof->runtime;
  uint64_t *bytes = calloc(prof->count, sizeof *bytes);
  uint64_t *calls = calloc(prof->count, sizeof *calls);
  assert(bytes && calls);
  for (uint32_t i = 1; i <= trace->used; i++) {
    if (trace->spans[i].function < prof->count) {
      bytes[trace->spans[i].function] += trace->spans[i].self.bytes;
      calls[trace->spans[i].function]++;
    }
  }
  for (uint32_t i = 0; i < prof->count; i++) {
    if (bytes[i]) {
      ZxFunction *f = &r->program.functions[i];
      char *name = zx_to_utf8(r, r->program.strings[f->name]);
      char *module = zx_to_utf8(r, r->program.strings[r->program.modules[f->module].id]);
      printf("span %llu %llu %s %s\n", (unsigned long long)bytes[i],
             (unsigned long long)calls[i], module, name);
      free(name);
      free(module);
    }
  }
  printf("spans dropped=%llu\n", (unsigned long long)trace->dropped);
  free(bytes);
  free(calls);
}

int main(int argc, char **argv) {
  assert(argc == 4 && getenv("DISPLAY") && !getenv("WAYLAND_DISPLAY") &&
         !getenv("DBUS_SESSION_BUS_ADDRESS") &&
         !strcmp(getenv("HARMONY_DESKTOP_RECOVERY"), "0"));
  const char *runner = argv[2];
  int baseline = atoi(argv[3]);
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
    tick(1000.0 / 60);
  }
  char request[100];
  snprintf(request, sizeof request, "start-exercise:%s",
           !strcmp(runner, "salutation") ? "sunsalutation" : runner);
  ZxValue input = zx_utf8(&r, request);
  ZxValue service = zx_export(&r, "app", "PracticeService");
  ZxValue result = zx_call(&r, service, &input, 1);
  char *text = zx_to_utf8(&r, result);
  assert(!strcmp(text, "{\"status\":\"ok\"}"));
  free(text);
  zx_ui_update();
  if (!strcmp(runner, "workout")) {
    assert(ui_node_find(zx_ui.bundle, "workout-pause") >= 0);
  }
  if (!strcmp(runner, "taichi")) {
    click("practice-taichi-item-0");
  }
  for (int i = 0; i < 4; i++) {
    tick(1000.0 / 60);
  }
  if (!strcmp(runner, "salutation")) {
    click("practice-salutation-skip");
    click("practice-salutation-skip");
    click("practice-salutation-skip");
  }
  if (!strcmp(runner, "workout")) {
    tick(11000);
  }
  ZxExecutionProfile prof = {.runtime = &r, .count = r.program.function_count};
  ZxHeapProfile heap = {.runtime = &r, .live = r.heap_count};
  size_t initial_bytes = r.allocation_bytes;
  int heap_enabled = getenv("PRACTICE_HEAP") != NULL;
  int profile = getenv("PRACTICE_ENTRIES") != NULL;
  int spans = heap_enabled && getenv("PRACTICE_SPANS") != NULL;
  if (profile) {
    prof.entries = calloc(prof.count, sizeof *prof.entries);
    assert(prof.entries);
    zx_execution_profile = &prof;
  }
  if (heap_enabled) {
    zx_heap_profile = &heap;
  }
  draw_profile = getenv("PRACTICE_DRAW") != NULL;
  unsigned long roots = root_builds, paints = draw_calls;
  uint64_t paint_cpu = draw_cpu;
  uint64_t cpu_total = 0, original = scene3d_frame_hash(scene());
  int moved = 0;
  output(0);
  for (int i = 1; i <= 240; i++) {
    stamp += 1000.0 / 60;
    if (spans && (i == 101 || i == 111)) {
      if (i == 101) {
        prof.trace = calloc(1, sizeof *prof.trace);
        prof.entries = prof.entries ? prof.entries : calloc(prof.count, sizeof *prof.entries);
        assert(prof.trace && prof.entries);
        zx_execution_profile = &prof;
      } else {
        zx_execution_profile = NULL;
        spans_print(&prof);
        free(prof.trace);
        prof.trace = NULL;
        zx_execution_profile = profile ? &prof : NULL;
      }
    }
    size_t allocated = r.allocation_bytes;
    unsigned long built = root_builds;
    uint64_t started = thread_ns();
    zx_ui_frame(stamp);
    uint64_t cpu = thread_ns() - started;
    cpu_total += cpu;
    /* A collection inside the frame restarts the byte counter. */
    if (heap_enabled && r.allocation_bytes >= allocated) {
      printf("heap %d %zu %lu\n", i, r.allocation_bytes - allocated,
             root_builds - built);
    }
    printf("cpu %d %llu\n", i, (unsigned long long)cpu);
    moved += scene3d_frame_hash(scene()) != original;
    output(i);
  }
  if (heap_enabled) {
    zx_profile_allocations(&heap, &r);
  }
  zx_heap_profile = NULL;
  zx_execution_profile = NULL;
  printf("primary roots=%lu cpu_ns=%llu moving=%d objects=%llu bytes=%llu "
         "collections=%llu gc_ns=%llu\n",
         root_builds - roots, (unsigned long long)cpu_total, moved,
         (unsigned long long)heap.objects,
         (unsigned long long)(heap_enabled ? heap.bytes - initial_bytes : 0),
         (unsigned long long)heap.collections, (unsigned long long)heap.pause);
  fflush(stdout);
  assert(moved > 0);
  printf("native_draw calls=%lu cpu_ns=%llu profiled=%d\n", draw_calls - paints,
         (unsigned long long)(draw_cpu - paint_cpu), draw_profile);
  fflush(stdout);
  /* A frame that leaves the picture as it was needs no draw. */
  assert(draw_calls - paints >= (unsigned long)moved);
  if (draw_profile) {
    const GLubyte *vendor = glGetString(GL_VENDOR),
                  *renderer = glGetString(GL_RENDERER),
                  *version = glGetString(GL_VERSION);
    printf("graphics vendor=%s renderer=%s version=%s\n",
           vendor ? (const char *)vendor : "unavailable",
           renderer ? (const char *)renderer : "unavailable",
           version ? (const char *)version : "unavailable");
  }
  draw_profile = 0;
  if (profile) {
    for (uint32_t i = 0; i < prof.count; i++) {
      if (prof.entries[i].compiled || prof.entries[i].interpreted) {
        ZxFunction *f = &r.program.functions[i];
        char *name = zx_to_utf8(&r, r.program.strings[f->name]);
        char *module =
            zx_to_utf8(&r, r.program.strings[r.program.modules[f->module].id]);
        printf("entry %u %llu %llu %s %s\n", i,
               (unsigned long long)prof.entries[i].interpreted,
               (unsigned long long)prof.entries[i].compiled, module, name);
        free(name);
        free(module);
      }
    }
    printf("loaded %llu %llu\n", (unsigned long long)prof.loaded.interpreted,
           (unsigned long long)prof.loaded.compiled);
    free(prof.entries);
  }
  const char *pause = !strcmp(runner, "salutation") ? "practice-salutation-pause"
                      : !strcmp(runner, "taichi")   ? "practice-taichi-pause"
                                                    : "workout-pause";
  click(pause);
  tick(1000.0 / 60);
  uint64_t held = scene3d_frame_hash(scene());
  for (int i = 0; i < 30; i++) {
    tick(1000.0 / 60);
    assert(scene3d_frame_hash(scene()) == held);
  }
  output(241);
  click(pause);
  for (int i = 0; i < 30; i++) {
    tick(1000.0 / 60);
  }
  assert(scene3d_frame_hash(scene()) != held);
  output(242);
  zx_ui_resize(430, 820);
  output(243);
  click(!strcmp(runner, "salutation") ? "practice-salutation-skip"
        : !strcmp(runner, "taichi")   ? "practice-taichi-skip"
                                      : "workout-skip");
  tick(1000.0 / 60);
  output(244);
  for (int i = 1; i <= 120; i++) {
    tick(1000.0 / 60);
    output(244 + i);
  }
  struct rusage usage;
  assert(!getrusage(RUSAGE_SELF, &usage));
  printf("peak_rss_kib %ld modules=%u image_functions=%u registered_natives=%zu "
         "baseline=%d\n",
         usage.ru_maxrss, r.program.module_count, r.program.function_count,
         r.native_count, baseline);
  zx_ui_close();
  zx_dispose(&r);
  zx_run_providers_dispose(providers);
  puts("PASS actual full Practice runner");
  return 0;
}
