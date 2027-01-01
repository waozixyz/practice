/* Practice's figure natives: the Tai Chi course read once from course.tch,
   the timeline of the item being played, and for a moment of it or of a
   Workout the VRM figure's pose and the camera that frames it. */

#include "../content/preview.h"
#include "../content/banner.h"
#include "workout.h"
#include "salutation.h"
#include "vrm.h"
#include "zx/runtime.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  TaiChiCourse course;
  TaiChiTimeline timeline;
  int playing;
} TaiChi;

static void finalize(void *data) {
  free(data);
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

/* Whether the course character with this id is a man. */
static int character_male(const char *id, int length) {
  return ((size_t)length == strlen("indigoMan") && !memcmp(id, "indigoMan", length)) ||
         ((size_t)length == strlen("monk") && !memcmp(id, "monk", length));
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
                        zx_boolean(character_male(id, length))};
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
static int item_free(const TaiChiCourse *course, int item) {
  if (item < 0 || item >= course->item_count) {
    return 0;
  }
  int length;
  const char *id = taichi_course_string(course, course->items[item].id, &length);
  if (length > 12 && !memcmp(id, "foundations/", 12)) {
    return 1;
  }
  return length > 9 && !memcmp(id, "lesson-", 7) && id[7] >= '1' && id[7] <= '3' &&
         id[8] == '/';
}

static ZxValue free_item(ZxRuntime *r, ZxValue self, const ZxValue *args,
                         size_t count) {
  (void)r;
  double item = zx_check_number(args, count, 0, "taiChi.free");
  const TaiChiCourse *course = &state_of(self)->course;
  return zx_boolean(item >= 0 && item < course->item_count && item == floor(item) &&
                    item_free(course, (int)item));
}

static ZxValue play(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)r;
  TaiChi *taichi = state_of(self);
  double item = zx_check_number(args, count, 0, "taiChi.play");
  taichi->playing = -1;
  int owned = count > 1 && args[1].type == ZX_BOOLEAN && args[1].number != 0;
  if (item != floor(item) || item < 0 || item >= taichi->course.item_count ||
      (!owned && !item_free(&taichi->course, (int)item)) ||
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

static ZxValue vec3_value(ZxRuntime *r, TaiChiVec3 vector) {
  ZxValue values[] = {zx_number(vector.x), zx_number(vector.y), zx_number(vector.z)};
  return zx_array(r, values, 3);
}

/* The VRM figure's bone rotations and placement. The VRoid models face -Z,
   so the model turns half round to face the course's +Z. The runner reads
   the pose with its own stage camera views (runners/framing.ts). */
static ZxValue pose_bones(ZxRuntime *r, const TaiChiVrmPose *pose, ZxValue *rotations) {
  ZxValue names[TAI_CHI_VRM_BONES];
  for (int bone = 0; bone < TAI_CHI_VRM_BONES; bone++) {
    TaiChiQuat q = pose ? pose->rotation[bone] : taichi_identity();
    ZxValue parts[] = {zx_number(q.x), zx_number(q.y), zx_number(q.z), zx_number(q.w)};
    names[bone] = zx_utf8(r, taichi_vrm_bone_names[bone]);
    rotations[bone] = zx_array(r, parts, 4);
  }
  return zx_object(r, names, rotations, TAI_CHI_VRM_BONES);
}

static ZxValue placed_pose(ZxRuntime *r, const TaiChiVrmPose *pose, ZxValue bones) {
  static const char *const fields[] = {"pose", "position", "rotation", "scale"};
  ZxValue values[] = {
      bones,
      vec3_value(r, pose->position),
      vec3_value(r, taichi_v3(0, TAICHI_PI, 0)),
      vec3_value(r, taichi_v3(pose->scale, pose->scale, pose->scale)),
  };
  return record(r, fields, values, sizeof values / sizeof *values);
}

static ZxValue pose_record(ZxRuntime *r, TaiChiVrmPose pose) {
  ZxValue rotations[TAI_CHI_VRM_BONES];
  return placed_pose(r, &pose, pose_bones(r, &pose, rotations));
}

/* The studio framing a runner's camera shows, as a view record. */
static ZxValue view_value(ZxRuntime *r, const TaiChiFraming *framing) {
  static const char *const fields[] = {"yaw",     "tilt",       "center",
                                       "viewHeight", "viewCenter"};
  ZxValue values[] = {zx_number(framing->camera.yaw), zx_number(framing->camera.tilt),
                      vec3_value(r, framing->camera.center),
                      zx_number(framing->view_height),
                      zx_number(framing->view_center)};
  return record(r, fields, values, sizeof values / sizeof *values);
}

/* The figure at `time` of the playing item: character, camera view and
   the picture's width and height in pixels; undefined when nothing plays. */
static ZxValue vrm_frame(ZxRuntime *r, ZxValue self, const ZxValue *args,
                         size_t count) {
  TaiChi *taichi = state_of(self);
  double time = zx_check_number(args, count, 0, "taiChi.vrmFrame");
  double character = zx_check_number(args, count, 1, "taiChi.vrmFrame");
  double view = zx_check_number(args, count, 2, "taiChi.vrmFrame");
  double width = zx_check_number(args, count, 3, "taiChi.vrmFrame");
  double height = zx_check_number(args, count, 4, "taiChi.vrmFrame");
  if (!playing(taichi) || !isfinite(time) || character != floor(character) ||
      character < 0 || character >= taichi->course.character_count ||
      view != floor(view) || view < 0 || view >= TAICHI_VIEW_COUNT || !(width > 0) ||
      !(height > 0)) {
    return zx_void();
  }
  const TaiChiCourse *course = &taichi->course;
  TaiChiRig rig = taichi_rig_for(course, (int)character);
  TaiChiPose sample = taichi_timeline_sample(&taichi->timeline, time);
  TaiChiSolved solved = taichi_solve_pose(&sample, &rig);
  int length;
  const char *id =
      taichi_course_string(course, course->characters[(int)character].id, &length);
  TaiChiVrmPose pose = taichi_vrm_pose(&solved, &rig, character_male(id, length));
  /* The framed foot extents and first facing the runner's stage views read. */
  TaiChiBounds bounds;
  taichi_timeline_bounds(&taichi->timeline, rig.scale, &bounds);
  ZxValue frame = pose_record(r, pose);
  ZxValue corners[] = {zx_number(bounds.low_x), zx_number(bounds.high_x),
                       zx_number(bounds.low_z), zx_number(bounds.high_z)};
  zx_set(r, frame, zx_utf8(r, "bounds"), zx_array(r, corners, 4));
  zx_set(r, frame, zx_utf8(r, "facing"), zx_number(bounds.facing));
  return frame;
}

/* One digit of base64url text, or -1. */
static int base64url_digit(unsigned unit) {
  return unit >= 'A' && unit <= 'Z'   ? (int)unit - 'A'
         : unit >= 'a' && unit <= 'z' ? (int)unit - 'a' + 26
         : unit >= '0' && unit <= '9' ? (int)unit - '0' + 52
         : unit == '-'                ? 62
         : unit == '_'                ? 63
                                      : -1;
}

/* Decodes unpadded base64url text, which a course bundled as text is, to at most three
   quarters of its length. The number of bytes, or -1. */
static int64_t course_text(const ZxHeap *text, unsigned char *bytes) {
  size_t size = 0;
  unsigned held = 0;
  for (size_t index = 0; index < text->length; index++) {
    int digit = base64url_digit(text->text[index]);
    if (digit < 0) {
      return -1;
    }
    held = held << 6 | (unsigned)digit;
    if (index % 4) {
      bytes[size++] = (unsigned char)(held >> (6 - 2 * (index % 4)));
    }
  }
  /* The last digit's bits beyond the last byte are zero. */
  static const unsigned unused[] = {0, 0, 15, 3};
  size_t rest = text->length % 4;
  return rest == 1 || (held & unused[rest]) ? -1 : (int64_t)size;
}

/* Reads course.tch from its bytes or its base64url text; undefined when they are not a
   whole course. */
static ZxValue load(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  if (count < 1 || (args[0].type != ZX_ARRAY && args[0].type != ZX_STRING)) {
    zx_error("taiChiLoad needs the course bytes");
  }
  ZxHeap *source = args[0].heap;
  unsigned char *bytes = malloc(source->length ? source->length : 1);
  TaiChi *taichi = calloc(1, sizeof *taichi);
  if (!bytes || !taichi) {
    free(bytes);
    free(taichi);
    zx_error("cannot read the Tai Chi course");
  }
  size_t size = source->length;
  int valid = 1;
  if (args[0].type == ZX_STRING) {
    int64_t decoded = course_text(source, bytes);
    valid = decoded >= 0;
    size = valid ? (size_t)decoded : 0;
  } else {
    for (size_t index = 0; index < size; index++) {
      ZxValue item = source->items[index];
      if (item.type != ZX_NUMBER || item.number < 0 || item.number > 255 ||
          item.number != floor(item.number)) {
        valid = 0;
        break;
      }
      bytes[index] = (unsigned char)item.number;
    }
  }
  valid = valid && taichi_course_parse(&taichi->course, bytes, size);
  free(bytes);
  if (!valid) {
    free(taichi);
    return zx_void();
  }
  taichi->playing = -1;
  ZxValue state = zx_userdata(r, &taichi_class, taichi, zx_void());
  static const char *const names[] = {"outline",  "play", "cue",
                                      "nextStep", "free", "vrmFrame"};
  ZxValue values[] = {zx_native_closure(r, outline, &state, 1),
                      zx_native_closure(r, play, &state, 1),
                      zx_native_closure(r, cue, &state, 1),
                      zx_native_closure(r, next_step, &state, 1),
                      zx_native_closure(r, free_item, &state, 1),
                      zx_native_closure(r, vrm_frame, &state, 1)};
  return record(r, names, values, sizeof values / sizeof *values);
}

// Keep the live reader's property names rooted with the pose. Recreating them
// on every tick causes collisions in the runtime's small, weak text cache.
enum {
  KEY_EXERCISE, KEY_VARIANT, KEY_SECONDS, KEY_PRIOR, KEY_PRIOR_VARIANT,
  KEY_PHASE, KEY_ELAPSED, KEY_LENGTH, KEY_TOTAL, KEY_WIDTH, KEY_HEIGHT,
  KEY_CUSTOM, KEY_MAN, KEY_DARK, KEY_BOXES, KEY_OPACITY, KEY_COUNT
};

static void workout_keys(ZxRuntime *r, ZxValue *keys) {
  keys[KEY_EXERCISE] = zx_utf8(r, "exercise");
  keys[KEY_VARIANT] = zx_utf8(r, "variant");
  keys[KEY_SECONDS] = zx_utf8(r, "seconds");
  keys[KEY_PRIOR] = zx_utf8(r, "previous");
  keys[KEY_PRIOR_VARIANT] = zx_utf8(r, "previousVariant");
  keys[KEY_PHASE] = zx_utf8(r, "phase");
  keys[KEY_ELAPSED] = zx_utf8(r, "elapsed");
  keys[KEY_LENGTH] = zx_utf8(r, "length");
  keys[KEY_TOTAL] = zx_utf8(r, "total");
  keys[KEY_WIDTH] = zx_utf8(r, "width");
  keys[KEY_HEIGHT] = zx_utf8(r, "height");
  keys[KEY_CUSTOM] = zx_utf8(r, "custom");
  keys[KEY_MAN] = zx_utf8(r, "man");
  keys[KEY_DARK] = zx_utf8(r, "dark");
  keys[KEY_BOXES] = zx_utf8(r, "boxes");
  keys[KEY_OPACITY] = zx_utf8(r, "boxOpacity");
}

static double number_field(ZxRuntime *r, ZxValue input, ZxValue key) {
  ZxValue field = zx_get(r, input, key);
  return field.type == ZX_NUMBER ? field.number : NAN;
}

static int valid_integer(double value, int minimum, int maximum) {
  return value >= minimum && value <= maximum && value == floor(value);
}

static const ZxClass workout_player_class = {
    .name = "Workout playback", .finalize = finalize};

static ZxValue workout_finish_duration(ZxRuntime *r, ZxValue self,
                                       const ZxValue *args, size_t count) {
  (void)r; (void)self;
  if (count != 1 || args[0].type != ZX_NUMBER ||
      !valid_integer(args[0].number, 0, WORKOUT_MOVE_COUNT - 1))
    zx_error("invalid final workout exercise");
  return zx_number(workout_finish_ms((int)args[0].number));
}

static ZxValue workout_player(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)self; (void)args; (void)count;
  WorkoutPlayback *p = calloc(1, sizeof *p);
  if (!p) zx_error("cannot create workout playback");
  return zx_userdata(r, &workout_player_class, p, zx_void());
}

// The runner owns the native playback. The traced handle may outlive the
// last canvas callback, so disarm it before freeing its private allocation.
static ZxValue release_workout_player(ZxRuntime *r, ZxValue self,
                                      const ZxValue *args, size_t count) {
  (void)r; (void)self;
  if (count != 1 || args[0].type != ZX_USERDATA ||
      args[0].heap->userdata_class != &workout_player_class)
    zx_error("invalid workout playback");
  WorkoutPlayback *p = zx_userdata_data(args[0], &workout_player_class);
  args[0].heap->data = NULL;
  free(p);
  return zx_void();
}

static ZxValue workout_player_finished(ZxRuntime *r, ZxValue self,
                                       const ZxValue *args, size_t count) {
  (void)r; (void)self;
  WorkoutPlayback *p = count == 1 ?
      zx_userdata_data(args[0], &workout_player_class) : NULL;
  if (!p) zx_error("invalid workout playback");
  return zx_boolean(workout_playback_finished(p));
}

static ZxValue workout_player_transitioning(ZxRuntime *r, ZxValue self,
                                            const ZxValue *args, size_t count) {
  (void)r; (void)self;
  WorkoutPlayback *p = count == 1 ?
      zx_userdata_data(args[0], &workout_player_class) : NULL;
  if (!p) zx_error("invalid workout playback");
  return zx_boolean(p->seeking);
}

// Only the live reader lends its result until the next sample. viewFrame
// consumes the view immediately and creates a new renderer frame each time.
enum {
  STREAM_FRAME = TAI_CHI_VRM_BONES, STREAM_POSITION, STREAM_SCALE,
  STREAM_VIEW, STREAM_CENTER, STREAM_YAW, STREAM_HEIGHT, STREAM_MIDDLE, STREAM_TILT,
  STREAM_COUNT, STREAM_BOXES = STREAM_COUNT, STREAM_KEYS,
  WORKOUT_STREAM_COUNT = STREAM_KEYS + KEY_COUNT
};

static void update_vec3(ZxRuntime *r, ZxValue vector, TaiChiVec3 v) {
  zx_set(r, vector, zx_number(0), zx_number(v.x));
  zx_set(r, vector, zx_number(1), zx_number(v.y));
  zx_set(r, vector, zx_number(2), zx_number(v.z));
}

static ZxValue sample_pose(ZxRuntime *r, const TaiChiVrmPose *pose, const TaiChiFraming *framing,
                           const ZxValue *buffer) {
  if (buffer) {
    // Three reads the four numbers synchronously into its own transform store.
    for (int i = 0; i < TAI_CHI_VRM_BONES; i++) {
      TaiChiQuat q = pose->rotation[i];
      ZxValue rotation = buffer[i];
      zx_set(r, rotation, zx_number(0), zx_number(q.x));
      zx_set(r, rotation, zx_number(1), zx_number(q.y));
      zx_set(r, rotation, zx_number(2), zx_number(q.z));
      zx_set(r, rotation, zx_number(3), zx_number(q.w));
    }
    update_vec3(r, buffer[STREAM_POSITION], pose->position);
    update_vec3(r, buffer[STREAM_SCALE], taichi_v3(pose->scale, pose->scale, pose->scale));
    update_vec3(r, buffer[STREAM_CENTER], framing->camera.center);
    ZxValue view = buffer[STREAM_VIEW];
    zx_set(r, view, buffer[STREAM_YAW], zx_number(framing->camera.yaw));
    zx_set(r, view, buffer[STREAM_TILT], zx_number(framing->camera.tilt));
    zx_set(r, view, buffer[STREAM_HEIGHT], zx_number(framing->view_height));
    zx_set(r, view, buffer[STREAM_MIDDLE], zx_number(framing->view_center));
    return buffer[STREAM_FRAME];
  }
  ZxValue frame = pose_record(r, *pose);
  zx_set(r, frame, zx_utf8(r, "view"), view_value(r, framing));
  return frame;
}

static ZxValue equipment_boxes(ZxRuntime *r, const WorkoutScene *scene) {
  ZxValue boxes[WORKOUT_BOX_CAPACITY];
  static const char *const box_fields[] = {"low", "high", "color"};
  for (int index = 0; index < scene->box_count; index++) {
    const WorkoutBox *box = &scene->boxes[index];
    char color[8];
    snprintf(color, sizeof color, "#%06x", (unsigned)(box->color & 0xffffff));
    ZxValue values[] = {vec3_value(r, box->low), vec3_value(r, box->high),
                        zx_utf8(r, color)};
    boxes[index] = record(r, box_fields, values, 3);
  }
  return zx_array(r, boxes, (size_t)scene->box_count);
}

/* The Workout's moment as a VRM figure frame, with its wall or bench as
   `boxes` (low and high corners in metres, CSS colour) drawn at
   `boxOpacity`. */
static ZxValue workout_sample(ZxRuntime *r, const ZxValue *args, size_t count,
                              const ZxValue *buffer, const ZxValue *keys) {
  if (count != 4 || args[0].type != ZX_OBJECT) {
    zx_error("workoutFrame requires frame parameters");
  }
  ZxValue input = args[0];
  double exercise = number_field(r, input, keys[KEY_EXERCISE]);
  double variant = number_field(r, input, keys[KEY_VARIANT]);
  double seconds = number_field(r, input, keys[KEY_SECONDS]);
  double prior = number_field(r, input, keys[KEY_PRIOR]);
  double prior_variant = number_field(r, input, keys[KEY_PRIOR_VARIANT]);
  double phase = number_field(r, input, keys[KEY_PHASE]);
  double elapsed = number_field(r, input, keys[KEY_ELAPSED]);
  double length = number_field(r, input, keys[KEY_LENGTH]);
  double total = number_field(r, input, keys[KEY_TOTAL]);
  double width = number_field(r, input, keys[KEY_WIDTH]);
  double height = number_field(r, input, keys[KEY_HEIGHT]);
  double custom = number_field(r, input, keys[KEY_CUSTOM]);
  double man = number_field(r, input, keys[KEY_MAN]);
  double dark = number_field(r, input, keys[KEY_DARK]);
  if (!valid_integer(exercise, 0, WORKOUT_MOVE_COUNT - 1) ||
      !valid_integer(variant, 0, 3) || !valid_integer(seconds, 5, 300) ||
      !valid_integer(prior, -1, WORKOUT_MOVE_COUNT - 1) ||
      !valid_integer(prior_variant, 0, 3) ||
      !valid_integer(phase, WORKOUT_PHASE_PREPARE, WORKOUT_PHASE_FINISH) ||
      !valid_integer(length, 1, 20 * 60 * 1000) ||
      !valid_integer(elapsed, 0, (int)length) ||
      !valid_integer(total, 0, 24 * 60 * 60 * 1000) || !valid_integer(custom, 0, 1) ||
      !valid_integer(man, 0, 1) || !valid_integer(dark, 0, 1) ||
      !(width >= 1 && width <= 4096) || !(height >= 1 && height <= 4096)) {
    zx_error("invalid Workout figure frame");
  }
  WorkoutBlock next = {(int)exercise, (int)variant, (int)seconds};
  WorkoutBlock previous = {(int)prior, (int)prior_variant, 0};
  WorkoutScene scene;
  WorkoutPlayback *p = zx_userdata_data(args[1], &workout_player_class);
  if (!p || args[2].type != ZX_NUMBER || !isfinite(args[2].number) ||
      args[3].type != ZX_BOOLEAN)
    zx_error("invalid workout playback clock");
  workout_playback_scene(p, &scene, next, previous, (WorkoutPhase)phase,
                        (int)elapsed, (int)length, (int)total, (int)custom,
                        (int)dark, width / height, args[2].number, args[3].number != 0);
  TaiChiVrmPose pose = workout_vrm_pose(p, &scene, (int)man, args[3].number != 0);
  ZxValue frame = sample_pose(r, &pose, &scene.framing, buffer);
  // During a seek the visible equipment can still belong to the previous
  // move. Only the displayed prop and theme determine its geometry and ink.
  // Opacity changes independently, and hidden equipment has no boxes.
  ZxValue key = zx_number(scene.box_count ? 1 + 2 * p->shown.prop + dark : 0);
  ZxValue boxes = buffer ? zx_get(r, buffer[STREAM_BOXES], key) : zx_void();
  if (boxes.type != ZX_ARRAY) {
    boxes = equipment_boxes(r, &scene);
    if (buffer) {
      zx_set(r, buffer[STREAM_BOXES], key, boxes);
    }
  }
  zx_set(r, frame, keys[KEY_BOXES], boxes);
  zx_set(r, frame, keys[KEY_OPACITY], zx_number(scene.box_opacity));
  return frame;
}

static ZxValue workout_frame(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  ZxValue keys[KEY_COUNT];
  workout_keys(r, keys);
  return workout_sample(r, args, count, NULL, keys);
}

static ZxValue sample_workout_stream(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  return workout_sample(r, args, count, self.heap->items, self.heap->items + STREAM_KEYS);
}

static ZxValue salutation_sample(ZxRuntime *r, const ZxValue *args, size_t count,
                                  const ZxValue *buffer) {
  double argsn[9];
  for (size_t i = 0; i < 9; i++) {
    argsn[i] = zx_check_number(args, count, i, "practice.salutationFrame");
  }
  if (!valid_integer(argsn[0], 0, 2) || !valid_integer(argsn[1], 0, 11) ||
      !valid_integer(argsn[2], 0, 1) || !valid_integer(argsn[3], 0, 4320) ||
      !valid_integer(argsn[4], 1, 720) || !valid_integer(argsn[5], 1, 1440) ||
      !valid_integer(argsn[6], 0, 1) || !(argsn[7] >= 1 && argsn[7] <= 4096) ||
      !(argsn[8] >= 1 && argsn[8] <= 4096)) {
    zx_error("invalid Sun Salutation figure frame");
  }
  SalutationTime time = {(int)argsn[0], (int)argsn[1], (int)argsn[2],
                         (int)argsn[3], (int)argsn[4], (int)argsn[5]};
  TaiChiRig rig;
  TaiChiSolved solved;
  TaiChiFraming framing;
  salutation_scene(time, (int)argsn[6], argsn[7] / argsn[8], &rig, &solved, &framing);
  TaiChiVrmPose pose = taichi_vrm_pose(&solved, &rig, (int)argsn[6]);
  return sample_pose(r, &pose, &framing, buffer);
}

static ZxValue salutation_frame(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  return salutation_sample(r, args, count, NULL);
}

static ZxValue sample_stream(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  return salutation_sample(r, args, count, self.heap->items);
}

// A stream owns its mutable bone arrays through traced native captures. The
// snapshot API remains independent for the home card and character previews.
static ZxValue pose_stream(ZxRuntime *r, ZxNative sample) {
  ZxValue buffer[WORKOUT_STREAM_COUNT];
  TaiChiVrmPose initial = {.scale = 1};
  TaiChiFraming framing = {0};
  ZxValue frame = placed_pose(r, &initial, pose_bones(r, NULL, buffer));
  ZxValue view = view_value(r, &framing);
  zx_set(r, frame, zx_utf8(r, "view"), view);
  buffer[STREAM_FRAME] = frame;
  buffer[STREAM_POSITION] = zx_get(r, frame, zx_utf8(r, "position"));
  buffer[STREAM_SCALE] = zx_get(r, frame, zx_utf8(r, "scale"));
  buffer[STREAM_VIEW] = view;
  buffer[STREAM_CENTER] = zx_get(r, view, zx_utf8(r, "center"));
  buffer[STREAM_YAW] = zx_utf8(r, "yaw");
  buffer[STREAM_TILT] = zx_utf8(r, "tilt");
  buffer[STREAM_HEIGHT] = zx_utf8(r, "viewHeight");
  buffer[STREAM_MIDDLE] = zx_utf8(r, "viewCenter");
  if (sample == sample_workout_stream) {
    buffer[STREAM_BOXES] = zx_array(r, NULL, 0);
    workout_keys(r, buffer + STREAM_KEYS);
    return zx_native_closure(r, sample, buffer, WORKOUT_STREAM_COUNT);
  }
  return zx_native_closure(r, sample, buffer, STREAM_COUNT);
}

static ZxValue salutation_stream(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self; (void)args; (void)count;
  return pose_stream(r, sample_stream);
}

static ZxValue workout_stream(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self; (void)args; (void)count;
  return pose_stream(r, sample_workout_stream);
}

/* Emit only animated bones. SkinnedModel resets omitted joints to their bind
 * rotation, including at zero crossings and during the two box holds. */
static ZxValue banner_pose(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  double card = zx_check_number(args, count, 0, "practice.bannerPose");
  double time = zx_check_number(args, count, 1, "practice.bannerPose");
  if (!valid_integer(card, 0, 9) || !isfinite(time) || time < 0 || time > 1e12) {
    zx_error("invalid banner pose");
  }
  TaiChiVrmPose pose = banner_vrm_pose((int)card, time);
  ZxValue names[TAI_CHI_VRM_BONES + 1], rotations[TAI_CHI_VRM_BONES + 1];
  size_t used = 0;
  for (int bone = 0; bone <= TAI_CHI_VRM_BONES; bone++) {
    bool abdomen = bone == TAI_CHI_VRM_BONES;
    TaiChiQuat q = abdomen ? banner_abdomen((int)card, time) : pose.rotation[bone];
    if (!q.x && !q.y && !q.z && q.w == 1) continue;
    ZxValue values[] = {zx_number(q.x), zx_number(q.y), zx_number(q.z), zx_number(q.w)};
    names[used] = zx_utf8(r, abdomen ? "Abdomen" : taichi_vrm_bone_names[bone]);
    rotations[used++] = zx_array(r, values, 4);
  }
  return zx_object(r, names, rotations, used);
}

void zx_practice_register(ZxRuntime *r, void *host) {
  (void)host;
  zx_practice_preview_register(r);
  zx_practice_banner_register(r);
  zx_register_native(r, "practice.bannerPose", banner_pose);
  zx_register_native(r, "practice.taiChiLoad", load);
  zx_register_native(r, "practice.workoutFrame", workout_frame);
  zx_register_native(r, "practice.workoutStream", workout_stream);
  zx_register_native(r, "practice.workoutPlayer", workout_player);
  zx_register_native(r, "practice.releaseWorkoutPlayer", release_workout_player);
  zx_register_native(r, "practice.workoutPlayerFinished", workout_player_finished);
  zx_register_native(r, "practice.workoutPlayerTransitioning", workout_player_transitioning);
  zx_register_native(r, "practice.workoutFinishDuration", workout_finish_duration);
  zx_register_native(r, "practice.salutationFrame", salutation_frame);
  zx_register_native(r, "practice.salutationStream", salutation_stream);
}
