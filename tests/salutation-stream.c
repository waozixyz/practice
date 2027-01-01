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
  if (a.type == ZX_STRING) {
    assert(zx_same_value(a, b));
    return;
  }
  if (a.type == ZX_NUMBER) {
    assert(a.number == b.number);
    return;
  }
  assert(a.type == ZX_ARRAY || a.type == ZX_OBJECT);
  assert(a.heap->length == b.heap->length);
  for (size_t i = 0; i < a.heap->length; i++) compare(a.heap->items[i], b.heap->items[i]);
}

// Exercise both guides, dynamic props and repeated collection during a session.
static void workout_frames(ZxRuntime *r) {
  static const char *const fields[] = {
      "exercise", "variant", "seconds", "previous", "previousVariant", "phase", "elapsed",
      "length", "total", "width", "height", "custom", "man", "dark"};
  ZxValue zero[14] = {0};
  ZxValue input = record(r, fields, zero, 14);
  ZxValue stream = workout_stream(r, zx_void(), NULL, 0);
  ZxValue live = workout_player(r, zx_void(), NULL, 0);
  ZxValue player = workout_player(r, zx_void(), NULL, 0);
  ZxValue other = workout_stream(r, zx_void(), NULL, 0);
  ZxValue keep[] = {input, stream, live, player, other};
  r->root = zx_array(r, keep, 5);
  size_t bytes[2] = {0}, props = 0, frames = 0;
  ZxValue first = zx_void();
  ZxHeap *equipment[1 + 2 * WORKOUT_MOVE_COUNT] = {0};
  size_t reused = 0;
  for (int man = 0; man < 2; man++) {
    for (int move = 0; move < WORKOUT_MOVE_COUNT; move++) {
      for (int i = 0; i < 50; i++) {
        int elapsed = i * 500, total = (int)frames * 500;
        double values[] = {move, 0, 25, move - 1, 0, WORKOUT_PHASE_WORK, elapsed, 25000,
                           total, i % 2 ? 332 : 210, 395, 0, man, (move + i / 15) % 2};
        for (int j = 0; j < 14; j++) zx_set(r, input, zx_utf8(r, fields[j]), zx_number(values[j]));
        ZxValue args[] = {input, player, zx_number(total), zx_boolean(i == 15)};
        size_t before = r->allocation_bytes;
        ZxValue expected = workout_frame(r, zx_void(), args, 4);
        bytes[0] += r->allocation_bytes - before;
        args[1] = live;
        before = r->allocation_bytes;
        ZxValue actual = zx_call(r, stream, args, 4);
        size_t allocated = r->allocation_bytes - before;
        bytes[1] += allocated;
        compare(expected, actual);
        if (!frames) {
          first = actual;
          args[1] = workout_player(r, zx_void(), NULL, 0);
          ZxValue separate = zx_call(r, other, args, 4);
          assert(zx_get(r, separate, zx_utf8(r, "boxes")).heap !=
                 zx_get(r, actual, zx_utf8(r, "boxes")).heap);
          assert(zx_get(r, separate, zx_utf8(r, "pose")).heap !=
                 zx_get(r, actual, zx_utf8(r, "pose")).heap);
        }
        assert(first.heap == actual.heap);
        ZxHeap *boxes = zx_get(r, actual, zx_utf8(r, "boxes")).heap;
        WorkoutPlayback *playback = zx_userdata_data(live, &workout_player_class);
        int slot = boxes->length ? 1 + 2 * playback->shown.prop + (int)values[13] : 0;
        assert(slot >= 0 && slot <= 2 * WORKOUT_MOVE_COUNT);
        if (equipment[slot]) {
          assert(equipment[slot] == boxes && allocated == 0);
          reused++;
        }
        equipment[slot] = boxes;
        if (boxes->length) props++;
        if (++frames % 20 == 0) zx_collect(r);
      }
    }
  }
  printf("workout: %zu frames, %zu with props, %.2f -> %.2f bytes/frame\n", frames, props,
         (double)bytes[0] / frames, (double)bytes[1] / frames);
  assert(props && props < frames && bytes[1] < bytes[0] / 20);
  assert(reused >= frames - (1 + 2 * WORKOUT_MOVE_COUNT));
  // Retain the stale handle across collection. Another player's lifetime is
  // independent, and runtime disposal must never free this allocation twice.
  void *other_player = zx_userdata_data(player, &workout_player_class);
  assert(other_player && zx_userdata_data(live, &workout_player_class) != other_player);
  release_workout_player(r, zx_void(), &live, 1);
  assert(!zx_userdata_data(live, &workout_player_class));
  release_workout_player(r, zx_void(), &live, 1);
  zx_collect(r);
  assert(zx_userdata_data(player, &workout_player_class) == other_player);
  printf("released %zu native bytes per workout before collection\n", sizeof(WorkoutPlayback));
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
  workout_frames(&r);
  zx_dispose(&r);
}
