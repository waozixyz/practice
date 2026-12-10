/* Reads course.tch, the Tai Chi course as the course studio exports it:
   strings, key poses, painted characters and the outline of modules,
   lessons and items. Every field is little-endian; a file that is cut
   short or does not match the layout is rejected whole. */

#include "taichi.h"

#include <string.h>

typedef struct {
  const unsigned char *bytes;
  size_t length;
  size_t at;
  int failed;
} Reader;

/* Each read moves past its field; reading past the end marks the reader
   failed and returns no field. */
static const unsigned char *take(Reader *reader, size_t size) {
  if (reader->failed || size > reader->length - reader->at) {
    reader->failed = 1;
    return NULL;
  }
  const unsigned char *field = reader->bytes + reader->at;
  reader->at += size;
  return field;
}

static int read_u8(Reader *reader) {
  const unsigned char *field = take(reader, 1);
  return field ? field[0] : 0;
}

static int read_u16(Reader *reader) {
  const unsigned char *field = take(reader, 2);
  return field ? field[0] | field[1] << 8 : 0;
}

static uint32_t read_u32(Reader *reader) {
  const unsigned char *field = take(reader, 4);
  if (!field) {
    return 0;
  }
  return (uint32_t)field[0] | (uint32_t)field[1] << 8 | (uint32_t)field[2] << 16 |
         (uint32_t)field[3] << 24;
}

static int read_s32(Reader *reader) {
  uint32_t bits = read_u32(reader);
  int32_t value;
  memcpy(&value, &bits, sizeof value);
  return value;
}

static double read_f32(Reader *reader) {
  uint32_t bits = read_u32(reader);
  float value;
  memcpy(&value, &bits, sizeof value);
  return (double)value;
}

static int read_count(Reader *reader, int capacity) {
  int count = read_s32(reader);
  if (count < 0 || count > capacity) {
    reader->failed = 1;
    return 0;
  }
  return count;
}

static int read_string_index(Reader *reader, const TaiChiCourse *course) {
  int index = read_s32(reader);
  if (index < -1 || index >= course->string_count) {
    reader->failed = 1;
    return -1;
  }
  return index;
}

static void read_strings(Reader *reader, TaiChiCourse *course) {
  course->string_count = read_count(reader, TAICHI_STRING_CAPACITY);
  course->string_bytes_used = 0;
  for (int index = 0; index < course->string_count && !reader->failed; index++) {
    int length = read_u16(reader);
    if (course->string_bytes_used + length > TAICHI_STRING_BYTES) {
      reader->failed = 1;
      return;
    }
    const unsigned char *text = take(reader, (size_t)length);
    if (!text) {
      return;
    }
    course->string_starts[index] = course->string_bytes_used;
    course->string_lengths[index] = length;
    memcpy(course->string_bytes + course->string_bytes_used, text, (size_t)length);
    course->string_bytes_used += length;
  }
}

static void read_key_sets(Reader *reader, TaiChiCourse *course) {
  course->key_set_count = read_count(reader, TAICHI_KEY_SET_CAPACITY);
  course->key_count = 0;
  for (int set = 0; set < course->key_set_count && !reader->failed; set++) {
    int count = read_count(reader, TAICHI_KEY_CAPACITY - course->key_count);
    if (reader->failed || count < 2) {
      reader->failed = 1;
      return;
    }
    course->key_sets[set].first = course->key_count;
    course->key_sets[set].count = count;
    for (int index = 0; index < count; index++) {
      TaiChiKey *key = &course->keys[course->key_count];
      key->t = read_f32(reader);
      key->cue = read_string_index(reader, course);
      key->read = read_f32(reader);
      key->look_kind = read_u8(reader);
      take(reader, 3);
      key->look_yaw = read_f32(reader);
      key->look_pitch = read_f32(reader);
      for (int channel = 0; channel < TAICHI_CHANNEL_COUNT; channel++) {
        key->channels[channel] = read_f32(reader);
      }
      course->key_count++;
    }
  }
}

static void read_characters(Reader *reader, TaiChiCourse *course) {
  course->character_count = read_count(reader, TAICHI_CHARACTER_CAPACITY);
  course->image_count = 0;
  for (int index = 0; index < course->character_count && !reader->failed; index++) {
    TaiChiCharacter *character = &course->characters[index];
    character->id = read_string_index(reader, course);
    character->name = read_string_index(reader, course);
    for (int field = 0; field < TAICHI_RIG_FIELD_COUNT; field++) {
      character->rig[field] = read_f32(reader);
    }
    int count = read_count(reader, TAICHI_IMAGE_CAPACITY - course->image_count);
    character->image_first = course->image_count;
    character->image_count = count;
    for (int image_index = 0; image_index < count && !reader->failed; image_index++) {
      TaiChiImage *image = &course->images[course->image_count];
      image->role = read_string_index(reader, course);
      image->path = read_string_index(reader, course);
      image->width = read_f32(reader);
      image->height = read_f32(reader);
      for (int point = 0; point < TAICHI_IMAGE_POINT_COUNT; point++) {
        image->points[point] = read_f32(reader);
      }
      for (int value = 0; value < TAICHI_IMAGE_VALUE_COUNT; value++) {
        image->values[value] = read_f32(reader);
      }
      course->image_count++;
    }
  }
}

int taichi_item_source_valid(const TaiChiCourse *course, const TaiChiItem *item) {
  if (item->source == TAICHI_SOURCE_LOCKED) {
    return item->first == -1 && item->last == -1 && item->duration == 0.0 &&
           item->mark_count == 0;
  }
  if (item->source == TAICHI_SOURCE_KEY_SET) {
    return item->first >= 0 && item->first < course->key_set_count;
  }
  if (item->source != TAICHI_SOURCE_FORM || course->key_set_count < 1) {
    return 0;
  }
  return item->first >= 0 && item->last > item->first &&
         item->last < course->key_sets[0].count && item->scale > 0.0 &&
         item->hold >= 0.0;
}

static void read_item(Reader *reader, TaiChiCourse *course) {
  TaiChiItem *item = &course->items[course->item_count];
  course->item_count++;
  item->id = read_string_index(reader, course);
  item->title = read_string_index(reader, course);
  item->version = read_string_index(reader, course);
  item->kind = read_u8(reader);
  item->view = read_u8(reader);
  item->mirror = read_u8(reader) != 0;
  item->source = read_u8(reader);
  item->step_words = read_u8(reader) != 0;
  item->first = read_s32(reader);
  item->last = read_s32(reader);
  item->scale = read_f32(reader);
  item->hold = read_f32(reader);
  item->duration = read_f32(reader);
  int marks = read_count(reader, TAICHI_MARK_CAPACITY - course->mark_count);
  item->mark_first = course->mark_count;
  item->mark_count = marks;
  for (int index = 0; index < marks && !reader->failed; index++) {
    TaiChiMark *mark = &course->marks[course->mark_count];
    course->mark_count++;
    mark->title = read_string_index(reader, course);
    mark->start = read_f32(reader);
    mark->end = read_f32(reader);
  }
  if (!taichi_item_source_valid(course, item)) {
    reader->failed = 1;
  }
}

static void read_outline(Reader *reader, TaiChiCourse *course) {
  course->module_count = read_count(reader, TAICHI_MODULE_CAPACITY);
  course->lesson_count = 0;
  course->item_count = 0;
  course->mark_count = 0;
  for (int module_index = 0; module_index < course->module_count && !reader->failed;
       module_index++) {
    TaiChiModule *module = &course->modules[module_index];
    module->title = read_string_index(reader, course);
    int lessons = read_count(reader, TAICHI_LESSON_CAPACITY - course->lesson_count);
    module->lesson_first = course->lesson_count;
    module->lesson_count = lessons;
    for (int lesson_index = 0; lesson_index < lessons && !reader->failed;
         lesson_index++) {
      TaiChiLesson *lesson = &course->lessons[course->lesson_count];
      course->lesson_count++;
      lesson->title = read_string_index(reader, course);
      lesson->subtitle = read_string_index(reader, course);
      lesson->summary = read_string_index(reader, course);
      int items = read_count(reader, TAICHI_ITEM_CAPACITY - course->item_count);
      lesson->item_first = course->item_count;
      lesson->item_count = items;
      for (int item_index = 0; item_index < items && !reader->failed; item_index++) {
        read_item(reader, course);
      }
    }
  }
}

int taichi_course_parse(TaiChiCourse *course, const unsigned char *bytes,
                        size_t length) {
  memset(course, 0, sizeof *course);
  if (length < 4 || memcmp(bytes, "TCH2", 4) != 0) {
    return 0;
  }
  Reader reader = {bytes, length, 4, 0};
  read_strings(&reader, course);
  read_key_sets(&reader, course);
  read_characters(&reader, course);
  read_outline(&reader, course);
  return !reader.failed && reader.at == length;
}

const char *taichi_course_string(const TaiChiCourse *course, int index, int *length) {
  if (index < 0 || index >= course->string_count) {
    *length = 0;
    return "";
  }
  *length = course->string_lengths[index];
  return course->string_bytes + course->string_starts[index];
}

/* --- Rotations ------------------------------------------------------------ */

TaiChiQuat taichi_normalize_quat(TaiChiQuat q) {
  double size = sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (size == 0.0) {
    return taichi_identity();
  }
  TaiChiQuat result = {q.x / size, q.y / size, q.z / size, q.w / size};
  return result;
}

/* Spherical interpolation from a toward b, as three.js `a.slerp(b, t)`. */
TaiChiQuat taichi_slerp(TaiChiQuat a, TaiChiQuat b, double t) {
  if (t == 0.0) {
    return a;
  }
  if (t == 1.0) {
    return b;
  }
  TaiChiQuat result = b;
  double cos_half = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  if (cos_half < 0.0) {
    result.x = -b.x;
    result.y = -b.y;
    result.z = -b.z;
    result.w = -b.w;
    cos_half = -cos_half;
  }
  if (cos_half >= 1.0) {
    return a;
  }
  double sin_squared = 1.0 - cos_half * cos_half;
  if (sin_squared <= 0.0000000000000002220446049250313) {
    double s = 1.0 - t;
    result.w = s * a.w + t * result.w;
    result.x = s * a.x + t * result.x;
    result.y = s * a.y + t * result.y;
    result.z = s * a.z + t * result.z;
    return taichi_normalize_quat(result);
  }
  double sin_half = sqrt(sin_squared);
  double half = atan2(sin_half, cos_half);
  double ratio_a = sin((1.0 - t) * half) / sin_half;
  double ratio_b = sin(t * half) / sin_half;
  result.w = a.w * ratio_a + result.w * ratio_b;
  result.x = a.x * ratio_a + result.x * ratio_b;
  result.y = a.y * ratio_a + result.y * ratio_b;
  result.z = a.z * ratio_a + result.z * ratio_b;
  return result;
}

/* The rotation whose local axes are the columns x, y and z, as three.js
   `setFromRotationMatrix(makeBasis(x, y, z))`. */
TaiChiQuat taichi_from_basis(TaiChiVec3 x, TaiChiVec3 y, TaiChiVec3 z) {
  double m11 = x.x, m12 = y.x, m13 = z.x;
  double m21 = x.y, m22 = y.y, m23 = z.y;
  double m31 = x.z, m32 = y.z, m33 = z.z;
  double trace = m11 + m22 + m33;
  TaiChiQuat q;
  if (trace > 0.0) {
    double s = 0.5 / sqrt(trace + 1.0);
    q.w = 0.25 / s;
    q.x = (m32 - m23) * s;
    q.y = (m13 - m31) * s;
    q.z = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    double s = 2.0 * sqrt(1.0 + m11 - m22 - m33);
    q.w = (m32 - m23) / s;
    q.x = 0.25 * s;
    q.y = (m12 + m21) / s;
    q.z = (m13 + m31) / s;
  } else if (m22 > m33) {
    double s = 2.0 * sqrt(1.0 + m22 - m11 - m33);
    q.w = (m13 - m31) / s;
    q.x = (m12 + m21) / s;
    q.y = 0.25 * s;
    q.z = (m23 + m32) / s;
  } else {
    double s = 2.0 * sqrt(1.0 + m33 - m11 - m22);
    q.w = (m21 - m12) / s;
    q.x = (m13 + m31) / s;
    q.y = (m23 + m32) / s;
    q.z = 0.25 * s;
  }
  return q;
}
