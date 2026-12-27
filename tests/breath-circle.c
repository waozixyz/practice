// cc -std=c99 -O2 tests/breath-circle.c -lm -o "$TMPDIR/breath-circle"
#include "../content/breath_circle.h"
#include <assert.h>
#include <stdio.h>
#include <time.h>

static unsigned char pixels[320 * 320 * 4];
static const int colors[][2] = {{0x58efdb, 0x477de1}, {0x63cfff, 0x6759ed},
                                {0xffb451, 0xff476c}, {0xc584ff, 0x5baaff},
                                {0xff81b4, 0xff8a57}, {-1, -1}};

static unsigned render(BreathArt *art, BreathLook look, int n, float amount,
                       int marks, float fraction) {
  assert(breath_circle(art, pixels, n, amount, marks, fraction, 1, look));
  unsigned hash = 0, visible = 0;
  for (int i = 0; i < n * n * 4; i++) {
    hash = hash * 31 + pixels[i];
    if (i % 4 == 3 && pixels[i])
      visible++;
  }
  assert(visible > 40 && visible < (unsigned)n * n);
  assert(!pixels[3]);
  return hash;
}

static void check_motion(BreathArt *art, BreathLook look) {
  // Isolate the artwork from changes to the ring or counter.
  unsigned original = render(art, look, 320, .5f, 0, 0);
  unsigned char alpha[320 * 320];
  unsigned total = 0, change = 0;
  for (int i = 0; i < 320 * 320; i++) {
    alpha[i] = pixels[4 * i + 3];
    total += alpha[i];
    if (abs(i % 320 - 160) < 8 && abs(i / 320 - 160) < 8)
      assert(alpha[i] <= 39);
  }
  assert(render(art, look, 320, .5001f, 0, 0) != original);
  for (int i = 0; i < 320 * 320; i++)
    change += abs(alpha[i] - pixels[4 * i + 3]);
  assert(change < total / 100);
  BreathLook custom = look;
  custom.color = 0x74e9a3;
  custom.accent = 0x53c6cb;
  unsigned green = render(art, custom, 320, .5f, 0, 0);
  assert(green != original);
  custom.accent = 0xff1122;
  assert(render(art, custom, 320, .5f, 0, 0) != green);
  assert(render(art, look, 320, .5f, 0, 1) == original);
  assert(!art->layers);
}

int main(int argc, char **argv) {
  BreathArt art = {0};
  unsigned hashes[6];
  for (int skin = 0; skin < 6; skin++) {
    BreathLook look = {skin, colors[skin][0], colors[skin][1], 0, 0, -1, 5, 100,
                       0};
    hashes[skin] = render(&art, look, 320, 1, 30, .43f);
    if (argc == 2) {
      char path[1024];
      snprintf(path, sizeof path, "%s/%d.rgba", argv[1], skin);
      FILE *f = fopen(path, "wb");
      assert(f);
      assert(fwrite(pixels, 1, sizeof pixels, f) == sizeof pixels);
      fclose(f);
    }
    for (int i = 0; i < skin; i++)
      assert(hashes[i] != hashes[skin]);
    if (skin < 5)
      check_motion(&art, look);
    else
      assert(hashes[skin] == 1364051677u); // Original Classic disc and ring.
    BreathInk *layers = art.layers;
    assert(render(&art, look, 320, 0, 30, .43f) != hashes[skin]);
    assert(render(&art, look, 320, 1, 30, .43f) == hashes[skin]);
    clock_t start = clock();
    for (int i = 0; i < 60; i++)
      assert(breath_circle(&art, pixels, 320, i / 59.f, 30, i / 59.f, 1, look));
    printf("design %d: %.3f ms/frame\n", skin,
           (clock() - start) * 1000. / CLOCKS_PER_SEC / 60);
    for (int style = 0; style < 4; style++)
      for (int placement = 0; placement < 3; placement++) {
        look.style = style;
        look.placement = placement;
        look.width = 9;
        look.size = 60;
        look.ring_color = 0xff1122;
        unsigned empty = render(&art, look, 96, 0, 15, 0);
        unsigned full = render(&art, look, 96, 0, 15, 1);
        assert((full == empty) == (style == 3));
        render(&art, look, 96, 0, 999, .25f);
        assert(art.layers == layers);
      }
    look.thumbnail = 1;
    render(&art, look, 96, 1, 0, 0);
    if (argc == 2) {
      char path[1024];
      snprintf(path, sizeof path, "%s/tile%d.rgba", argv[1], skin);
      FILE *tile = fopen(path, "wb");
      assert(tile);
      assert(fwrite(pixels, 1, 96*96*4, tile) == 96*96*4);
      fclose(tile);
    }
  }
  free(art.layers);
}
