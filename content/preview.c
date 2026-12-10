/* The released free Tai Chi recordings, stored as encoded clips in one
   indexed resource. Only the requested line is copied and decoded. */
#include "preview.h"

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { HEADER_SIZE = 8, NAME_SIZE = 64, ENTRY_SIZE = 72, CLIP_LIMIT = 1048576 };

static uint32_t read32(const unsigned char *bytes) {
  return (uint32_t)bytes[0] | (uint32_t)bytes[1] << 8 | (uint32_t)bytes[2] << 16 |
         (uint32_t)bytes[3] << 24;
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
  if (count < 4 || args[0].type != ZX_OBJECT) {
    return zx_void();
  }
  ZxValue index = zx_get(runtime, args[0], zx_utf8(runtime, "__ziranResource"));
  if (index.type != ZX_NUMBER || index.number < 0 ||
      index.number >= runtime->program.resource_count ||
      index.number != floor(index.number)) {
    return zx_void();
  }
  const ZxResource *resource = &runtime->program.resources[(uint32_t)index.number];
  const unsigned char *bytes = resource->bytes;
  if (resource->length < HEADER_SIZE || memcmp(bytes, "PVP1", 4)) {
    return zx_void();
  }
  uint32_t entries = read32(bytes + 4);
  if (entries > (resource->length - HEADER_SIZE) / ENTRY_SIZE) {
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
  if (!append_name(runtime, args[3], name, &length)) {
    return zx_void();
  }
  uint32_t first = 0, end = entries;
  while (first < end) {
    uint32_t middle = first + (end - first) / 2;
    const unsigned char *entry = bytes + HEADER_SIZE + (size_t)middle * ENTRY_SIZE;
    int comparison = memcmp(name, entry, NAME_SIZE);
    if (comparison < 0) {
      end = middle;
    } else if (comparison > 0) {
      first = middle + 1;
    } else {
      uint32_t offset = read32(entry + NAME_SIZE);
      uint32_t size = read32(entry + NAME_SIZE + 4);
      size_t payload = HEADER_SIZE + (size_t)entries * ENTRY_SIZE;
      if (offset < payload || offset > resource->length || !size || size > CLIP_LIMIT ||
          size > resource->length - offset) {
        return zx_void();
      }
      ZxValue *values = malloc((size_t)size * sizeof *values);
      if (!values) {
        return zx_void();
      }
      for (uint32_t i = 0; i < size; i++) {
        values[i] = zx_number(bytes[offset + i]);
      }
      ZxValue result = zx_array(runtime, values, size);
      free(values);
      return result;
    }
  }
  return zx_void();
}

void zx_practice_preview_register(ZxRuntime *runtime) {
  zx_register_native(runtime, "practice.previewVoice", preview_voice);
}
