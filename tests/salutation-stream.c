/* From Practice after building the SDK portable runtime with make runner-portable
   sdk=../../ziran/ziran
   cc -std=c11 -O2 -ffunction-sections -fdata-sections -Wl,--gc-sections -I"$sdk/src" \
     tests/salutation-stream.c figure/{salutation,vrm,solve,workout,timeline,course}.c \
     "$sdk/build/libzx.a" "$sdk/src/zx/context.c" -DZX_PORTABLE -lm -lpthread -ldl \
     -lpcre2-16 -o "$TMPDIR/salutation-stream"
*/
#include "../figure/natives.c"
#include <assert.h>
#include <time.h>

static void compare(ZxValue a, ZxValue b) {
  assert(a.type == b.type);
  if (a.type == ZX_NUMBER) {
    assert(a.number == b.number);
    return;
  }
  assert(a.type == ZX_ARRAY || a.type == ZX_OBJECT);
  assert(a.heap->length == b.heap->length);
  for (size_t i = 0; i < a.heap->length; i++) compare(a.heap->items[i], b.heap->items[i]);
}

int main(void) {
  ZxRuntime r = {0};
  zx_initialize(&r);
  r.collection_paused = 1;
  ZxValue stream = salutation_stream(&r, zx_void(), NULL, 0);
  ZxValue second = salutation_stream(&r, zx_void(), NULL, 0);
  ZxValue args[] = {zx_number(1), zx_number(0), zx_number(0), zx_number(0), zx_number(480),
                    zx_number(480), zx_number(0), zx_number(332), zx_number(395)};
  ZxValue snapshot = salutation_frame(&r, zx_void(), args, 9);
  ZxValue still = zx_call(&r, second, args, 9);
  ZxValue keep[] = {stream, second, snapshot, still};
  r.root = zx_array(&r, keep, 4);
  r.collection_paused = 0;
  for (int i = 0; i < 480; i++) {
    args[1] = zx_number(i % 12);
    args[2] = zx_number(i / 12 % 2);
    args[3] = zx_number(i);
    args[6] = zx_number(i / 24 % 2);
    args[7] = zx_number(i % 2 ? 180 : 332);
    ZxValue actual = zx_call(&r, stream, args, 9);
    ZxValue expected = salutation_frame(&r, zx_void(), args, 9);
    compare(actual, expected);
    compare(snapshot, still);
    if (i % 20 == 0) zx_collect(&r);
  }
  size_t costs[2];
  for (int mode = 0; mode < 2; mode++) {
    ZxValue read = mode ? stream : zx_native_closure(&r, salutation_frame, NULL, 0);
    r.retained = read;
    zx_collect(&r);
    r.collection_paused = 1;
    size_t start = r.heap_count, bytes = r.allocation_bytes;
    clock_t begin = clock();
    for (int i = 0; i < 480; i++) {
      args[3] = zx_number(i);
      zx_call(&r, read, args, 9);
    }
    costs[mode] = r.heap_count - start;
    if (mode) assert(r.allocation_bytes == bytes);
    printf("%s %.2f objects %.2f bytes %.2f us/frame\n", mode ? "stream" : "snapshot",
           costs[mode] / 480., (r.allocation_bytes - bytes) / 480.,
           (clock() - begin) * 1e6 / CLOCKS_PER_SEC / 480.);
    r.collection_paused = 0;
  }
  assert(costs[0] > 0 && costs[1] == 0);
  zx_dispose(&r);
}
