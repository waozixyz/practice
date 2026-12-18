/* The bundled Tai Chi and Sun Salutation recordings, stored in indexed
   resources. Only the requested line is copied and decoded. */
#include "preview.h"

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "zx/sha256.h"

enum {
  HEADER_SIZE = 12,
  NAME_SIZE = 64,
  PREFIX = 136,
  STREAM_FIELDS = 14,
  PAGE_FIELDS = 8,
  PAGE_HEADER = 27,
  CLIP_LIMIT = 1048576,
  PACK_LIMIT = 33554448,
  CHUNK_LIMIT = 1048576
};

static uint32_t read32(const unsigned char *bytes) {
  return (uint32_t)bytes[0] | (uint32_t)bytes[1] << 8 | (uint32_t)bytes[2] << 16 |
         (uint32_t)bytes[3] << 24;
}

/* A downloaded preview pack assembling in C, one HTTP chunk at a time, so a
   slice never crosses the host boundary one byte per value until it is whole
   and matches the SHA-256 the bundled slice table expects. */
typedef struct {
  unsigned char *bytes;
  size_t size, used;
  char sha256[65];
  int whole;
} PreviewPack;

static void clear_preview_pack(PreviewPack *pack) {
  free(pack->bytes);
  pack->bytes = NULL;
  pack->whole = 0;
}

static void finalize_preview_pack(void *data) {
  clear_preview_pack(data);
  free(data);
}

static const ZxClass preview_pack_class = {.name = "Practice preview pack",
                                           .finalize = finalize_preview_pack};

static int sha_hex(const char *text) {
  size_t length = strlen(text);
  if (length != 64) {
    return 0;
  }
  for (size_t i = 0; i < length; i++) {
    char c = text[i];
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) {
      return 0;
    }
  }
  return 1;
}

static ZxValue preview_append(ZxRuntime *, ZxValue, const ZxValue *, size_t);
static ZxValue preview_finish(ZxRuntime *, ZxValue, const ZxValue *, size_t);
static ZxValue preview_part(ZxRuntime *, ZxValue, const ZxValue *, size_t);
static ZxValue preview_close(ZxRuntime *, ZxValue, const ZxValue *, size_t);

static ZxValue preview_begin(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                             size_t count) {
  (void)self;
  if (count < 2 || args[0].type != ZX_NUMBER || args[0].number <= 0 ||
      args[0].number > PACK_LIMIT || args[0].number != floor(args[0].number)) {
    return zx_void();
  }
  size_t sha_length;
  char *sha256 =
      zx_check_string(runtime, args, count, 1, &sha_length, "practice.previewBegin");
  PreviewPack *pack =
      sha256 && sha_length == 64 && sha_hex(sha256) ? calloc(1, sizeof *pack) : NULL;
  if (pack) {
    pack->size = (size_t)args[0].number;
    memcpy(pack->sha256, sha256, 65);
    pack->bytes = malloc(pack->size);
    if (!pack->bytes) {
      free(pack);
      pack = NULL;
    }
  }
  free(sha256);
  if (!pack) {
    return zx_void();
  }
  ZxValue state = zx_userdata(runtime, &preview_pack_class, pack, zx_void());
  static const char *const names[] = {"append", "finish", "part", "close",
                                      "previewState"};
  ZxValue keys[5], values[5];
  for (size_t i = 0; i < 5; i++) {
    keys[i] = zx_utf8(runtime, names[i]);
  }
  values[0] = zx_native_closure(runtime, preview_append, &state, 1);
  values[1] = zx_native_closure(runtime, preview_finish, &state, 1);
  values[2] = zx_native_closure(runtime, preview_part, &state, 1);
  values[3] = zx_native_closure(runtime, preview_close, &state, 1);
  values[4] = state;
  return zx_object(runtime, keys, values, 5);
}

static ZxValue preview_append(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)runtime;
  PreviewPack *pack = zx_userdata_data(self.heap->items[0], &preview_pack_class);
  int valid = pack->bytes && count && args[0].type == ZX_ARRAY;
  const ZxHeap *chunk = valid ? args[0].heap : NULL;
  valid =
      valid && chunk->length <= CHUNK_LIMIT && chunk->length <= pack->size - pack->used;
  for (size_t i = 0; valid && i < chunk->length; i++) {
    ZxValue byte = chunk->items[i];
    valid = byte.type == ZX_NUMBER && byte.number >= 0 && byte.number <= 255 &&
            byte.number == floor(byte.number);
    if (valid) {
      pack->bytes[pack->used++] = (unsigned char)byte.number;
    }
  }
  if (!valid) {
    clear_preview_pack(pack);
  }
  return zx_boolean(valid);
}

static ZxValue preview_finish(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)runtime;
  (void)args;
  (void)count;
  PreviewPack *pack = zx_userdata_data(self.heap->items[0], &preview_pack_class);
  char digest[65];
  int whole = pack->bytes && pack->used == pack->size;
  if (whole) {
    zx_sha256_hex((const char *)pack->bytes, pack->used, digest);
    whole = memcmp(digest, pack->sha256, 64) == 0;
  }
  if (!whole) {
    clear_preview_pack(pack);
  }
  pack->whole = whole;
  return zx_boolean(whole);
}

static ZxValue preview_part(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                            size_t count) {
  PreviewPack *pack = zx_userdata_data(self.heap->items[0], &preview_pack_class);
  if (!pack->bytes || !pack->whole || count < 2 || args[0].type != ZX_NUMBER ||
      args[1].type != ZX_NUMBER || args[0].number < 0 || args[1].number <= 0 ||
      args[0].number != floor(args[0].number) || args[1].number != floor(args[1].number)) {
    return zx_void();
  }
  size_t offset = (size_t)args[0].number;
  size_t length = (size_t)args[1].number;
  if (offset > pack->used || length > pack->used - offset) {
    return zx_void();
  }
  ZxValue *values = malloc(length * sizeof *values);
  if (!values) {
    return zx_void();
  }
  for (size_t i = 0; i < length; i++) {
    values[i] = zx_number(pack->bytes[offset + i]);
  }
  ZxValue result = zx_array(runtime, values, length);
  free(values);
  return result;
}

static ZxValue preview_close(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                             size_t count) {
  (void)runtime;
  (void)args;
  (void)count;
  clear_preview_pack(zx_userdata_data(self.heap->items[0], &preview_pack_class));
  return zx_void();
}

/* PVP4 shares the Opus identification and comment pages. Restore the serial,
 * gain and original checksums, then expand just this recording's audio pages. */
static unsigned char *unpack_clip(const unsigned char *bytes, size_t length,
                                  uint32_t entries, size_t width, uint32_t slot,
                                  size_t *size) {
  size_t stride = width + 12;
  if (slot >= entries || length < HEADER_SIZE + PREFIX ||
      entries > (length - HEADER_SIZE - PREFIX) / (stride + STREAM_FIELDS)) {
    return NULL;
  }
  const unsigned char *first = bytes + HEADER_SIZE + width;
  const unsigned char *entry = first + slot * stride;
  const unsigned char *prefix = bytes + HEADER_SIZE + entries * stride;
  const unsigned char *stream = prefix + PREFIX + slot * STREAM_FIELDS;
  size_t start = HEADER_SIZE + entries * (stride + STREAM_FIELDS) + PREFIX;
  size_t tables = read32(first + 4), bodies = read32(first + 8);
  if (tables < start || bodies < tables || bodies > length || (bodies - tables) % 4) {
    return NULL;
  }
  size_t segments = (bodies - tables) / 4;
  size_t table_end = tables + segments;
  size_t h = read32(entry), t = read32(entry + 4), b = read32(entry + 8);
  int last = slot + 1 == entries;
  size_t h_end = last ? tables : read32(entry + stride);
  size_t t_end = last ? table_end : read32(entry + stride + 4);
  size_t b_end = last ? length : read32(entry + stride + 8);
  if (h < start || h >= h_end || h_end > tables || t < tables || t > t_end ||
      t_end > table_end || b < bodies || b > b_end || b_end > length ||
      (h_end - h) % PAGE_FIELDS) {
    return NULL;
  }
  size_t pages = (h_end - h) / PAGE_FIELDS;
  if (pages > CLIP_LIMIT / PAGE_HEADER || t_end - t > CLIP_LIMIT / 4 ||
      b_end - b > CLIP_LIMIT) {
    return NULL;
  }
  *size = PREFIX + pages * PAGE_HEADER + 4 * (t_end - t) + (b_end - b);
  if (*size > CLIP_LIMIT) {
    return NULL;
  }
  unsigned char *clip = malloc(*size);
  if (!clip) {
    return NULL;
  }
  memcpy(clip, prefix, PREFIX);
  memcpy(clip + 14, stream, 4);
  memcpy(clip + 22, stream + 4, 4);
  memcpy(clip + 44, stream + 8, 2);
  memcpy(clip + 61, stream, 4);
  memcpy(clip + 69, stream + 10, 4);
  unsigned char *out = clip + PREFIX;
  for (size_t page = 0; page < pages; page++, h += PAGE_FIELDS) {
    unsigned count = bytes[h + 7];
    if (count > t_end - t) {
      free(clip);
      return NULL;
    }
    memset(out, 0, PAGE_HEADER);
    memcpy(out, "OggS", 4);
    out[5] = page + 1 == pages ? 4 : 0;
    memcpy(out + 6, bytes + h, 3);
    memcpy(out + 14, stream, 4);
    unsigned sequence = (unsigned)page + 2;
    out[18] = (unsigned char)sequence;
    out[19] = (unsigned char)(sequence >> 8);
    memcpy(out + 22, bytes + h + 3, 5);
    memcpy(out + PAGE_HEADER, bytes + t, count);
    out += PAGE_HEADER + count;
    for (unsigned i = 0; i < count; i++, t++) {
      size_t segment_size = bytes[t];
      if (segment_size < 3 || segment_size - 3 > b_end - b) {
        free(clip);
        return NULL;
      }
      out[0] = bytes[t + segments];
      out[1] = bytes[t + 2 * segments];
      memcpy(out + 2, bytes + b, segment_size - 3);
      out[segment_size - 1] = bytes[t + 3 * segments];
      out += segment_size;
      b += segment_size - 3;
    }
  }
  if (t != t_end || b != b_end) {
    free(clip);
    return NULL;
  }
  return clip;
}

static int append_name(ZxRuntime *runtime, ZxValue value, char *name, size_t *length) {
  if (value.type != ZX_STRING) {
    return 0;
  }
  size_t size;
  char *text = zx_check_string(runtime, &value, 1, 0, &size, "practice.previewVoice");
  int valid = size > 0 && size < NAME_SIZE - *length;
  for (size_t i = 0; valid && i < size; i++) {
    char c = text[i];
    valid = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
  }
  if (valid) {
    memcpy(name + *length, text, size);
    *length += size;
    name[*length] = 0;
  }
  free(text);
  return valid;
}

static ZxValue preview_voice(ZxRuntime *runtime, ZxValue self, const ZxValue *args,
                             size_t count) {
  (void)self;
  if (count < 4 || (args[0].type != ZX_OBJECT && args[0].type != ZX_USERDATA)) {
    return zx_void();
  }
  ZxValue index = args[0].type == ZX_OBJECT
                      ? zx_get(runtime, args[0], zx_utf8(runtime, "__ziranResource"))
                      : zx_void();
  const unsigned char *bytes;
  size_t total;
  if (index.type == ZX_NUMBER && index.number >= 0 &&
      index.number < runtime->program.resource_count &&
      index.number == floor(index.number)) {
    const ZxResource *resource = &runtime->program.resources[(uint32_t)index.number];
    bytes = resource->bytes;
    total = resource->length;
  } else {
    ZxValue state = zx_get(runtime, args[0], zx_utf8(runtime, "previewState"));
    PreviewPack *pack = state.type == ZX_USERDATA
                            ? zx_userdata_data(state, &preview_pack_class) : NULL;
    if (pack == NULL || !pack->whole) {
      return zx_void();
    }
    bytes = pack->bytes;
    total = pack->used;
  }
  if (total < HEADER_SIZE) {
    return zx_void();
  }
  int verbatim = !memcmp(bytes, "PVO1", 4);
  if (!verbatim && memcmp(bytes, "PVP4", 4)) {
    return zx_void();
  }
  uint32_t entries = read32(bytes + 4);
  size_t width = read32(bytes + 8);
  size_t stride = width + (verbatim ? 8 : 12);
  if (!width || width >= NAME_SIZE || entries > (total - HEADER_SIZE) / stride) {
    return zx_void();
  }
  char name[NAME_SIZE] = {0};
  size_t length = 0;
  if (!append_name(runtime, args[1], name, &length) || length + 1 >= NAME_SIZE) {
    return zx_void();
  }
  name[length++] = '/';
  name[length] = 0;
  /* The released default voice is stored under "default" in the index. */
  if (args[2].type != ZX_STRING) {
    return zx_void();
  }
  size_t voice_length;
  char *voice =
      zx_check_string(runtime, args, count, 2, &voice_length, "practice.previewVoice");
  int default_voice = voice_length == 0;
  free(voice);
  if (default_voice) {
    if (length + 7 >= NAME_SIZE) {
      return zx_void();
    }
    memcpy(name + length, "default", 7);
    length += 7;
  } else if (!append_name(runtime, args[2], name, &length)) {
    return zx_void();
  }
  if (length + 1 >= NAME_SIZE) {
    return zx_void();
  }
  name[length++] = '/';
  name[length] = 0;
  if (!append_name(runtime, args[3], name, &length) || length > width) {
    return zx_void();
  }
  uint32_t first = 0, end = entries;
  while (first < end) {
    uint32_t middle = first + (end - first) / 2;
    const unsigned char *entry = bytes + HEADER_SIZE + (size_t)middle * stride;
    int comparison = memcmp(name, entry, width);
    if (comparison < 0) {
      end = middle;
    } else if (comparison > 0) {
      first = middle + 1;
    } else {
      size_t size;
      unsigned char *owned = NULL;
      const unsigned char *clip;
      if (verbatim) {
        size_t start = read32(entry + width);
        size = read32(entry + width + 4);
        if (start < HEADER_SIZE + entries * stride || start > total ||
            !size || size > CLIP_LIMIT || size > total - start) {
          return zx_void();
        }
        clip = bytes + start;
      } else {
        owned = unpack_clip(bytes, total, entries, width, middle, &size);
        if (!owned) {
          return zx_void();
        }
        clip = owned;
      }
      ZxValue *values = malloc(size * sizeof *values);
      if (!values) {
        free(owned);
        return zx_void();
      }
      for (size_t i = 0; i < size; i++) {
        values[i] = zx_number(clip[i]);
      }
      free(owned);
      ZxValue result = zx_array(runtime, values, size);
      free(values);
      return result;
    }
  }
  return zx_void();
}

void zx_practice_preview_register(ZxRuntime *runtime) {
  zx_register_native(runtime, "practice.previewVoice", preview_voice);
  zx_register_native(runtime, "practice.previewBegin", preview_begin);
}
