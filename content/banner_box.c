#include "banner_box.h"

#include <math.h>
#include <stdint.h>
#include <string.h>

/* The released home banner draws these lights behind the figure and its
   four-second-per-edge breath marker in front of the figure. */
static void box_pixel(PracticeBannerCanvas canvas, int x, int y, uint32_t color,
                      double opacity) {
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

static void box_rectangle(PracticeBannerCanvas canvas, double left, double top,
                          double width, double height, uint32_t color, double opacity) {
  int first_x = (int)fmax(floor(left), 0);
  int last_x = (int)fmin(ceil(left + width), canvas.width);
  int first_y = (int)fmax(floor(top), 0);
  int last_y = (int)fmin(ceil(top + height), canvas.height);
  for (int y = first_y; y < last_y; y++) {
    double vertical = fmin(y + 1, top + height) - fmax(y, top);
    for (int x = first_x; x < last_x; x++) {
      double horizontal = fmin(x + 1, left + width) - fmax(x, left);
      box_pixel(canvas, x, y, color, opacity * vertical * horizontal);
    }
  }
}

static void box_circle(PracticeBannerCanvas canvas, double cx, double cy, double radius,
                       uint32_t color, double opacity) {
  int first_x = (int)fmax(floor(cx - radius - 1), 0);
  int last_x = (int)fmin(ceil(cx + radius + 1), canvas.width);
  int first_y = (int)fmax(floor(cy - radius - 1), 0);
  int last_y = (int)fmin(ceil(cy + radius + 1), canvas.height);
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
      canvas.height > 448 || !isfinite(seconds) || seconds < 0 ||
      (night != 0 && night != 1) || (foreground != 0 && foreground != 1)) {
    return 0;
  }
  memset(canvas.pixels, 0, (size_t)canvas.width * canvas.height * 4);
  double art_height = canvas.width * 0.5;
  double art_top = (canvas.height - art_height) * 0.5;
  double left = canvas.width * (night ? 0.394 : 0.3625);
  double top = art_top + art_height * (night ? 0.340 : 0.2275);
  double width = canvas.width * (night ? 0.208 : 0.269);
  double height = art_height * (night ? 0.407 : 0.5125);
  if (foreground) {
    double edge = fmod(seconds, 16) / 4;
    int phase = (int)floor(edge);
    double progress = edge - phase;
    double x = left, y = top;
    if (phase == 0) {
      x += width * progress;
    } else if (phase == 1) {
      x += width;
      y += height * progress;
    } else if (phase == 2) {
      x += width * (1 - progress);
      y += height;
    } else {
      y += height * (1 - progress);
    }
    double radius = art_height * 0.023 * 0.5;
    box_circle(canvas, x, y, radius, night ? 0x966d47 : 0xc28957, 1);
    box_circle(canvas, x, y, fmax(radius - 1, 0), night ? 0xffdf92 : 0xfff9dc, 1);
    return 1;
  }
  double thickness = fmax(1, art_height * 0.006), half = thickness * 0.5;
  uint32_t color = night ? 0xffbe66 : 0xfff0b4;
  box_rectangle(canvas, left, top - half, width, thickness, color, 235.0 / 255);
  box_rectangle(canvas, left, top + height - half, width, thickness, color,
                235.0 / 255);
  box_rectangle(canvas, left - half, top, thickness, height, color, 235.0 / 255);
  box_rectangle(canvas, left + width - half, top, thickness, height, color,
                235.0 / 255);
  double radius = art_height * (night ? 0.016 : 0.027);
  for (int corner = 0; corner < 4; corner++) {
    double x = left + (corner == 1 || corner == 2 ? width : 0);
    double y = top + (corner >= 2 ? height : 0);
    box_circle(canvas, x, y, radius * 1.8, night ? 0xffc46c : 0xfff3bc, 70.0 / 255);
    box_circle(canvas, x, y, radius, night ? 0xffdc94 : 0xfffbe2, 1);
  }
  return 1;
}
