#include "banner_box.h"

#include <math.h>
#include <stdint.h>
#include <string.h>

typedef struct {
  int left, top, width, height;
  unsigned char *pixels;
} BoxTile;

/* The released home banner draws these lights behind the figure and its
   four-second-per-edge breath marker in front of the figure. */
static void box_pixel(BoxTile canvas, int x, int y, uint32_t color, double opacity) {
  x -= canvas.left;
  y -= canvas.top;
  if (opacity <= 0 || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) {
    return;
  }
  unsigned char *pixel = canvas.pixels + ((size_t)y * canvas.width + x) * 4;
  double before = pixel[3] / 255.0;
  double alpha = opacity + before * (1 - opacity);
  for (int channel = 0; channel < 3; channel++) {
    double value = (color >> (16 - channel * 8)) & 255;
    pixel[channel] =
        (unsigned char)((value * opacity + pixel[channel] * before * (1 - opacity)) /
                            alpha +
                        0.5);
  }
  pixel[3] = (unsigned char)(alpha * 255 + 0.5);
}

// A compact light profile with zero slope at both ends. Only the narrow strip
// around a line or the small square around a point needs to be shaded.
static double glow(double distance2, double radius2) {
  if (distance2 >= radius2) {
    return 0;
  }
  double t = 1 - distance2 / radius2;
  return t * t * t;
}

static void light(BoxTile tile, double cx, double cy, double radius, uint32_t color,
                  double opacity) {
  int left = (int)floor(cx - radius), right = (int)ceil(cx + radius);
  int top = (int)floor(cy - radius), bottom = (int)ceil(cy + radius);
  for (int y = top; y < bottom; y++) {
    double dy = y + 0.5 - cy;
    for (int x = left; x < right; x++) {
      double dx = x + 0.5 - cx;
      box_pixel(tile, x, y, color, opacity * glow(dx * dx + dy * dy, radius * radius));
    }
  }
}

// Coordinates along an edge increase clockwise. The head can be past the
// end of this edge, so the tail travels through a corner without restarting.
static const double tail = 0.42;

static void trace(BoxTile tile, int side, double x, double y, double length,
                  double unit, int night, int moving, double head) {
  int vertical = side & 1;
  double start = vertical ? y : x, center = vertical ? x : y;
  double direction = side < 2 ? 1 : -1;
  double from = start + direction * length * (moving ? fmax(0, head - tail) : 0);
  double to = start + direction * length * (moving ? fmin(1, head) : 1);
  double radius = unit * (moving ? 9 : 5);
  int first = (int)floor(fmin(from, to)), last = (int)ceil(fmax(from, to));
  int low = (int)floor(center - radius), high = (int)ceil(center + radius);
  for (int row = low; row < high; row++) {
    double d = fabs(row + 0.5 - center);
    double halo = glow(d * d, radius * radius);
    double core = fmin(1, fmax(0, (moving ? 1.05 : 0.62) * unit + 0.5 - d));
    for (int col = first; col < last; col++) {
      int px = vertical ? row : col, py = vertical ? col : row;
      if (moving) {
        double behind = head - direction * (col + 0.5 - start) / length;
        double fade = fmin(1, fmax(0, 1 - behind / tail));
        fade *= fade * (3 - 2 * fade);
        box_pixel(tile, px, py, night ? 0xffae3d : 0xffb134, 0.58 * halo * fade);
        box_pixel(tile, px, py, 0xfffce4, core * fade);
      } else {
        box_pixel(tile, px, py, night ? 0xffa637 : 0xbc6816, halo * 0.22);
        box_pixel(tile, px, py, night ? 0xffcf83 : 0xfff4c1, core * 0.86);
      }
    }
  }
}

static void box_circle(BoxTile canvas, double cx, double cy, double radius,
                       uint32_t color, double opacity) {
  int first_x = (int)fmax(floor(cx - radius - 1), canvas.left);
  int last_x = (int)fmin(ceil(cx + radius + 1), canvas.left + canvas.width);
  int first_y = (int)fmax(floor(cy - radius - 1), canvas.top);
  int last_y = (int)fmin(ceil(cy + radius + 1), canvas.top + canvas.height);
  for (int y = first_y; y < last_y; y++) {
    for (int x = first_x; x < last_x; x++) {
      double dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      double coverage = fmax(0, fmin(radius + 0.5 - sqrt(dx * dx + dy * dy), 1));
      box_pixel(canvas, x, y, color, opacity * coverage);
    }
  }
}

int practice_box_paint(int night, double seconds, int foreground,
                       PracticeBannerCanvas canvas) {
  if (!canvas.pixels || canvas.width < 1 || canvas.width > 896 || canvas.height < 1 ||
      canvas.height > 448 || canvas.view.width <= 0 || canvas.view.height <= 0 ||
      !isfinite(seconds) || seconds < 0 || (night != 0 && night != 1) ||
      (foreground != 0 && foreground != 1)) {
    return 0;
  }
  memset(canvas.pixels, 0, (size_t)canvas.width * canvas.height * 4);
  double art_width = canvas.width / canvas.view.width;
  double art_height = canvas.height / canvas.view.height;
  double left = art_width * (night ? 0.394 : 0.3625);
  double top = art_height * (night ? 0.340 : 0.2275);
  // Round only the storage origin. Keep the original subpixel coverage math.
  BoxTile tile = {(int)(art_width * canvas.view.left),
                  (int)(art_height * canvas.view.top), canvas.width, canvas.height,
                  canvas.pixels};
  double width = art_width * (night ? 0.208 : 0.269);
  double height = art_height * (night ? 0.407 : 0.5125);
  double unit = fmax(0.6, art_height / 320);
  double xs[] = {left, left + width, left + width, left};
  double ys[] = {top, top, top + height, top + height};
  if (foreground) {
    double edge = fmod(seconds, 16) / 4;
    int side = (int)edge, next = (side + 1) % 4, previous = (side + 3) % 4;
    double progress = edge - side;
    double x = xs[side] + (xs[next] - xs[side]) * progress;
    double y = ys[side] + (ys[next] - ys[side]) * progress;
    trace(tile, side, xs[side], ys[side], side & 1 ? height : width, unit, night, 1,
          progress);
    if (progress < tail) {
      trace(tile, previous, xs[previous], ys[previous], previous & 1 ? height : width,
            unit, night, 1, 1 + progress);
    }
    // A small bloom on the beat makes each change of direction easy to follow.
    double beat = 1 - 4 * progress * (1 - progress);
    double radius = unit * (4.4 + 0.9 * beat * beat);
    light(tile, x, y, radius * 4.8, 0xffaf33, 0.46);
    light(tile, x, y, radius * 2.6, 0xffe48c, 0.92);
    box_circle(tile, x, y, radius, night ? 0xffcc68 : 0xe8a13c, 1);
    box_circle(tile, x, y, radius - unit, 0xfffef3, 1);
    return 1;
  }
  for (int side = 0; side < 4; side++) {
    trace(tile, side, xs[side], ys[side], side & 1 ? height : width, unit, night, 0, 0);
  }
  for (int i = 0; i < 4; i++) {
    light(tile, xs[i], ys[i], unit * 12, 0xffc352, 0.5);
    box_circle(tile, xs[i], ys[i], unit * 3.2, night ? 0xffcb72 : 0xf2bd61, 1);
    box_circle(tile, xs[i], ys[i], unit * 2.3, 0xfffbe6, 1);
  }
  return 1;
}
