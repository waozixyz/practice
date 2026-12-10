/* Practice's Tai Chi natives: the course read once from course.tch, the
   timeline of the item being played, and the flat figure for a moment of
   it as a three.js scene group of soft-edged meshes. */

#include "stage.h"
#include "zx/runtime.h"
#include "zx/ui/builder.h"

#include <stdlib.h>
#include <string.h>

typedef struct {
  TaiChiCourse course;
  TaiChiTimeline timeline;
  int playing;
  TaiChiFlatFrame frame;
  TaiChiMeshes meshes;
  ZxValue *numbers;
  size_t number_capacity;
} TaiChi;

static void finalize(void *data) {
  TaiChi *taichi = data;
  free(taichi->numbers);
  free(taichi);
}

static const ZxClass taichi_class = {.name = "Tai Chi course", .finalize = finalize};

static TaiChi *state_of(ZxValue self) {
  return zx_userdata_data(self.heap->items[0], &taichi_class);
}

static ZxValue text(ZxRuntime *r, const TaiChiCourse *course, int index) {
  int length;
  const char *bytes = taichi_course_string(course, index, &length);
  return zx_utf8_bytes(r, bytes, (size_t)length);
}

static ZxValue record(ZxRuntime *r, const char *const *names, const ZxValue *values,
                      size_t count) {
  ZxValue keys[16];
  for (size_t index = 0; index < count; index++) {
    keys[index] = zx_utf8(r, names[index]);
  }
  return zx_object(r, keys, values, count);
}

/* The outline the course screens show: its strings, modules, lessons,
   items, marks and characters, with indices as course.tch numbers them. */
static ZxValue outline(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)args;
  (void)count;
  const TaiChiCourse *course = &state_of(self)->course;
  ZxValue *values = malloc(sizeof *values * TAICHI_KEY_CAPACITY);
  if (!values) {
    zx_error("cannot read the Tai Chi course outline");
  }
  for (int index = 0; index < course->string_count; index++) {
    values[index] = text(r, course, index);
  }
  ZxValue strings = zx_array(r, values, (size_t)course->string_count);

  static const char *const module_names[] = {"title", "lessonFirst", "lessonCount"};
  for (int index = 0; index < course->module_count; index++) {
    const TaiChiModule *module = &course->modules[index];
    ZxValue fields[] = {zx_number(module->title), zx_number(module->lesson_first),
                        zx_number(module->lesson_count)};
    values[index] = record(r, module_names, fields, 3);
  }
  ZxValue modules = zx_array(r, values, (size_t)course->module_count);

  static const char *const lesson_names[] = {"title", "subtitle", "summary",
                                             "itemFirst", "itemCount"};
  for (int index = 0; index < course->lesson_count; index++) {
    const TaiChiLesson *lesson = &course->lessons[index];
    ZxValue fields[] = {zx_number(lesson->title), zx_number(lesson->subtitle),
                        zx_number(lesson->summary), zx_number(lesson->item_first),
                        zx_number(lesson->item_count)};
    values[index] = record(r, lesson_names, fields, 5);
  }
  ZxValue lessons = zx_array(r, values, (size_t)course->lesson_count);

  static const char *const item_names[] = {"id",       "title",     "version",
                                           "kind",     "source",    "stepWords",
                                           "duration", "markFirst", "markCount"};
  for (int index = 0; index < course->item_count; index++) {
    const TaiChiItem *item = &course->items[index];
    ZxValue fields[] = {zx_number(item->id),        zx_number(item->title),
                        zx_number(item->version),   zx_number(item->kind),
                        zx_number(item->source),    zx_boolean(item->step_words),
                        zx_number(item->duration),  zx_number(item->mark_first),
                        zx_number(item->mark_count)};
    values[index] = record(r, item_names, fields, 9);
  }
  ZxValue items = zx_array(r, values, (size_t)course->item_count);

  static const char *const mark_names[] = {"title", "start", "end"};
  for (int index = 0; index < course->mark_count; index++) {
    const TaiChiMark *mark = &course->marks[index];
    ZxValue fields[] = {zx_number(mark->title), zx_number(mark->start),
                        zx_number(mark->end)};
    values[index] = record(r, mark_names, fields, 3);
  }
  ZxValue marks = zx_array(r, values, (size_t)course->mark_count);

  static const char *const character_names[] = {"id", "name", "male"};
  for (int index = 0; index < course->character_count; index++) {
    const TaiChiCharacter *character = &course->characters[index];
    int length;
    const char *id = taichi_course_string(course, character->id, &length);
    ZxValue fields[] = {text(r, course, character->id), zx_number(character->name),
                        zx_boolean(taichi_flat_male(id, length))};
    values[index] = record(r, character_names, fields, 3);
  }
  ZxValue characters = zx_array(r, values, (size_t)course->character_count);
  free(values);

  static const char *const names[] = {"strings", "modules", "lessons",
                                      "items",   "marks",   "characters"};
  ZxValue fields[] = {strings, modules, lessons, items, marks, characters};
  return record(r, names, fields, 6);
}

/* Builds the item's timeline; its duration in seconds, or -1 for an item
   that cannot play. */
static ZxValue play(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)r;
  TaiChi *taichi = state_of(self);
  double item = zx_check_number(args, count, 0, "taiChi.play");
  taichi->playing = -1;
  if (item != floor(item) || item < 0 || item >= taichi->course.item_count ||
      !taichi_timeline_for_item(&taichi->timeline, &taichi->course,
                                &taichi->course.items[(int)item], NULL, NULL)) {
    return zx_number(-1);
  }
  taichi->playing = (int)item;
  return zx_number(taichi->timeline.duration);
}

static int playing(const TaiChi *taichi) {
  return taichi->playing >= 0;
}

/* The string of the step words at a time of the playing item, or -1. */
static ZxValue cue(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)r;
  TaiChi *taichi = state_of(self);
  double time = zx_check_number(args, count, 0, "taiChi.cue");
  return zx_number(playing(taichi) ? taichi_timeline_cue(&taichi->timeline, time) : -1);
}

/* The start of the cued step after or before `time`, for the skips. */
static ZxValue next_step(ZxRuntime *r, ZxValue self, const ZxValue *args,
                         size_t count) {
  (void)r;
  TaiChi *taichi = state_of(self);
  double time = zx_check_number(args, count, 0, "taiChi.nextStep");
  int forward = count > 1 && args[1].type == ZX_BOOLEAN ? (int)args[1].number : 0;
  if (!playing(taichi)) {
    return zx_number(0);
  }
  const TaiChiTimeline *timeline = &taichi->timeline;
  double origin = timeline->start;
  if (forward) {
    for (int index = 1; index < timeline->count; index++) {
      double t = timeline->keys[index - 1].t - origin;
      if (timeline->keys[index].cue >= 0 && t > time + 0.05) {
        return zx_number(t);
      }
    }
    return zx_number(timeline->duration);
  }
  double best = 0.0;
  for (int index = 1; index < timeline->count; index++) {
    double t = timeline->keys[index - 1].t - origin;
    if (timeline->keys[index].cue >= 0 && t < time - 1.0) {
      best = t;
    }
  }
  return zx_number(best);
}

static ZxValue numbers(ZxRuntime *r, TaiChi *taichi, const float *source,
                       size_t length) {
  if (length > taichi->number_capacity) {
    ZxValue *grown = realloc(taichi->numbers, sizeof *grown * length);
    if (!grown) {
      zx_error("cannot build the Tai Chi figure");
    }
    taichi->numbers = grown;
    taichi->number_capacity = length;
  }
  for (size_t index = 0; index < length; index++) {
    taichi->numbers[index] = zx_number(source[index]);
  }
  return zx_array(r, taichi->numbers, length);
}

static ZxValue indices(ZxRuntime *r, TaiChi *taichi, const uint32_t *source,
                       size_t length) {
  if (length > taichi->number_capacity) {
    ZxValue *grown = realloc(taichi->numbers, sizeof *grown * length);
    if (!grown) {
      zx_error("cannot build the Tai Chi figure");
    }
    taichi->numbers = grown;
    taichi->number_capacity = length;
  }
  for (size_t index = 0; index < length; index++) {
    taichi->numbers[index] = zx_number((double)source[index]);
  }
  return zx_array(r, taichi->numbers, length);
}

static ZxValue attribute(ZxRuntime *r, const char *attach, ZxValue array,
                         int item_size) {
  ZxValue args[] = {array, zx_number(item_size)};
  ZxUiProperty properties[] = {{"attach", zx_utf8(r, attach)},
                               {"args", zx_array(r, args, 2)}};
  return zx_ui_element(r, "bufferAttribute", properties, 2, NULL, 0);
}

/* One run of the figure's meshes, drawn in painting order over what came
   before it. */
static ZxValue run_mesh(ZxRuntime *r, TaiChi *taichi, int index, ZxValue edge) {
  const TaiChiMeshes *meshes = &taichi->meshes;
  const TaiChiMeshRun *run = &meshes->runs[index];
  ZxValue geometry_children[] = {
      attribute(r, "attributes-position",
                numbers(r, taichi, meshes->positions + run->vertex_first * 3,
                        (size_t)run->vertex_count * 3),
                3),
      attribute(r, "attributes-uv",
                numbers(r, taichi, meshes->uvs + run->vertex_first * 2,
                        (size_t)run->vertex_count * 2),
                2),
      attribute(r, "attributes-color",
                numbers(r, taichi, meshes->colors + run->vertex_first * 3,
                        (size_t)run->vertex_count * 3),
                3),
      attribute(r, "index",
                indices(r, taichi, meshes->indices + run->index_first,
                        (size_t)run->index_count),
                1)};
  ZxValue geometry = zx_ui_element(r, "bufferGeometry", NULL, 0, geometry_children, 4);
  ZxUiProperty material_properties[] = {
      {"map", edge},
      {"vertexColors", zx_boolean(1)},
      {"transparent", zx_boolean(1)},
      {"opacity", zx_number(run->alpha_level / 255.0)},
      {"depthTest", zx_boolean(0)},
      {"depthWrite", zx_boolean(0)},
      {"side", zx_number(2)},
      {"toneMapped", zx_boolean(0)}};
  ZxValue material =
      zx_ui_element(r, "meshBasicMaterial", material_properties, 8, NULL, 0);
  ZxValue mesh_children[] = {geometry, material};
  ZxUiProperty mesh_properties[] = {{"renderOrder", zx_number(index)}};
  return zx_ui_element(r, "mesh", mesh_properties, 1, mesh_children, 2);
}

/* The figure at `time` of the playing item: character, camera view, the
   picture's width and height in pixels and the soft-edge texture. A group
   for an orthographic canvas of that size. */
static ZxValue figure(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  TaiChi *taichi = state_of(self);
  double time = zx_check_number(args, count, 0, "taiChi.figure");
  double character = zx_check_number(args, count, 1, "taiChi.figure");
  double view = zx_check_number(args, count, 2, "taiChi.figure");
  double width = zx_check_number(args, count, 3, "taiChi.figure");
  double height = zx_check_number(args, count, 4, "taiChi.figure");
  ZxValue edge = count > 5 ? args[5] : zx_void();
  if (!playing(taichi) || character != floor(character) || character < 0 ||
      character >= taichi->course.character_count || view != floor(view) || view < 0 ||
      view >= TAICHI_VIEW_COUNT || !(width > 0.0) || !(height > 0.0)) {
    return zx_ui_element(r, "group", NULL, 0, NULL, 0);
  }
  const TaiChiCourse *course = &taichi->course;
  TaiChiPose pose = taichi_timeline_sample(&taichi->timeline, time);
  TaiChiRig rig = taichi_rig_for(course, (int)character);
  TaiChiSolved solved = taichi_solve_pose(&pose, &rig);
  TaiChiFraming framing =
      taichi_stage_framing(&taichi->timeline, &rig, (int)view, width / height);
  int length;
  const char *id =
      taichi_course_string(course, course->characters[(int)character].id, &length);
  taichi_flat_paint(&taichi->frame, &solved, &rig, id, length, framing.camera);
  taichi_stage_meshes(&taichi->frame, framing, taichi_view_mirrored((int)view), height,
                      &taichi->meshes);
  ZxValue children[TAICHI_MESH_RUN_CAPACITY];
  for (int index = 0; index < taichi->meshes.run_count; index++) {
    children[index] = run_mesh(r, taichi, index, edge);
  }
  return zx_ui_element(r, "group", NULL, 0, children, (size_t)taichi->meshes.run_count);
}

/* Reads course.tch from its bytes; undefined when they are not a whole
   course. */
static ZxValue load(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  if (count < 1 || args[0].type != ZX_ARRAY) {
    zx_error("taiChiLoad needs the course bytes");
  }
  ZxHeap *array = args[0].heap;
  unsigned char *bytes = malloc(array->length ? array->length : 1);
  TaiChi *taichi = calloc(1, sizeof *taichi);
  if (!bytes || !taichi) {
    free(bytes);
    free(taichi);
    zx_error("cannot read the Tai Chi course");
  }
  int valid = 1;
  for (size_t index = 0; index < array->length; index++) {
    ZxValue item = array->items[index];
    if (item.type != ZX_NUMBER || item.number < 0 || item.number > 255 ||
        item.number != floor(item.number)) {
      valid = 0;
      break;
    }
    bytes[index] = (unsigned char)item.number;
  }
  valid = valid && taichi_course_parse(&taichi->course, bytes, array->length);
  free(bytes);
  if (!valid) {
    free(taichi);
    return zx_void();
  }
  taichi->playing = -1;
  ZxValue state = zx_userdata(r, &taichi_class, taichi, zx_void());
  static const char *const names[] = {"outline", "play", "cue", "nextStep", "figure"};
  ZxValue values[] = {
      zx_native_closure(r, outline, &state, 1), zx_native_closure(r, play, &state, 1),
      zx_native_closure(r, cue, &state, 1), zx_native_closure(r, next_step, &state, 1),
      zx_native_closure(r, figure, &state, 1)};
  return record(r, names, values, 5);
}

void zx_practice_register(ZxRuntime *r, void *host) {
  (void)host;
  zx_register_native(r, "practice.taiChiLoad", load);
}
