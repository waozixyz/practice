#ifndef PRACTICE_FRAME_PAINT_H
#define PRACTICE_FRAME_PAINT_H

#include "ui/css/gradient.h"
#define VALUE(h, x) h = hash_bytes(h, &(x), sizeof(x))

static uint64_t shadows_digest(uint64_t h, const BoxShadows *s) {
  VALUE(h, s->count);
  for (unsigned i = 0; i < s->count; i++) {
    const BoxShadow *b = &s->layers[i];
    VALUE(h, b->x);
    VALUE(h, b->y);
    VALUE(h, b->blur);
    VALUE(h, b->spread);
    VALUE(h, b->color);
  }
  return h;
}

static uint64_t border_digest(uint64_t h, const CssBorderPaint *b) {
  VALUE(h, b->active);
  if (!b->active) {
    return h;
  }
  VALUE(h, b->radius);
  VALUE(h, b->width);
  VALUE(h, b->shape);
  VALUE(h, b->color);
  VALUE(h, b->style);
  VALUE(h, b->background.origin);
  VALUE(h, b->background.area);
  VALUE(h, b->background.size);
  VALUE(h, b->background.offset);
  VALUE(h, b->background.clip);
  VALUE(h, b->background.repeat);
  return h;
}

static uint64_t gradient_digest(uint64_t h, const CssGradient *g) {
  int present = g != NULL;
  VALUE(h, present);
  if (!g) {
    return h;
  }
  VALUE(h, g->kind);
  VALUE(h, g->repeating);
  VALUE(h, g->linear_light);
  VALUE(h, g->direction_x);
  VALUE(h, g->direction_y);
  VALUE(h, g->circle);
  VALUE(h, g->extent);
  VALUE(h, g->explicit_size);
  VALUE(h, g->angle);
  VALUE(h, g->from_end);
  for (int i = 0; i < 2; i++) {
    VALUE(h, g->center[i].value);
    VALUE(h, g->center[i].unit);
    VALUE(h, g->radius[i].value);
    VALUE(h, g->radius[i].unit);
  }
  VALUE(h, g->count);
  for (unsigned i = 0; i < g->count; i++) {
    const CssGradientStop *v = &g->stops[i];
    VALUE(h, v->color);
    VALUE(h, v->positioned);
    VALUE(h, v->hinted);
    if (v->positioned) {
      VALUE(h, v->position.value);
      VALUE(h, v->position.unit);
    }
    if (v->hinted) {
      VALUE(h, v->hint.value);
      VALUE(h, v->hint.unit);
    }
  }
  return h;
}

#undef VALUE
#include "ui/svg.h"

static uint64_t paint_digest(App *a) {
  uint64_t h = UINT64_C(14695981039346656037);
#define HASH(x) h = hash_bytes(h, &(x), sizeof(x))
#define STR(s)                                                                         \
  if (s)                                                                               \
  h = hash_bytes(h, s, strlen(s))
  HASH(a->w);
  HASH(a->h);
  HASH(a->bg);
  HASH(a->nimage);
  HASH(a->nbutton);
  HASH(a->ntext);
  HASH(a->nrect);
  HASH(a->npaint);
  for (int i = 0; i < a->npaint; i++) {
    AppPaint t = a->paint[i];
    HASH(t.kind);
    HASH(t.index);
    HASH(t.clipped);
    if (t.clipped) {
      HASH(t.clip);
    }
    HASH(t.shape_count);
    if (t.shape_count) {
      HASH(t.shape.kind);
      HASH(t.shape.x);
      HASH(t.shape.y);
      HASH(t.shape.w);
      HASH(t.shape.h);
      HASH(t.shape.radius);
    }
    if (app_transform_group(&t)) {
      HASH(t.transform);
    }
  }
  for (int i = 0; i < a->ntext; i++) {
    AppText t = a->text[i];
    STR(t.text);
    HASH(t.x);
    HASH(t.y);
    HASH(t.size);
    HASH(t.color);
    HASH(t.weight);
    HASH(t.font);
    HASH(t.italic);
    HASH(t.letter_spacing);
    HASH(t.decoration);
    HASH(t.decoration_color);
    HASH(t.password);
    HASH(t.clip_x);
    HASH(t.clip_y);
    HASH(t.clip_w);
    HASH(t.clip_h);
  }
  for (int i = 0; i < a->nbutton; i++) {
    AppButton t = a->button[i];
    STR(t.label);
    HASH(t.x);
    HASH(t.y);
    HASH(t.w);
    HASH(t.h);
    HASH(t.color);
    HASH(t.kind);
    HASH(t.foreground);
    HASH(t.border);
    HASH(t.radius);
    HASH(t.border_color);
    HASH(t.appearance.kind);
    HASH(t.appearance.state);
    h = shadows_digest(h, &t.shadows);
    h = border_digest(h, &t.css_box);
    h = gradient_digest(h, t.background_gradient);
    HASH(t.size);
    HASH(t.weight);
    HASH(t.font);
    HASH(t.italic);
    HASH(t.letter_spacing);
  }
  for (int i = 0; i < a->nrect; i++) {
    AppRect t = a->rect[i];
    HASH(t.x);
    HASH(t.y);
    HASH(t.w);
    HASH(t.h);
    HASH(t.color);
    HASH(t.radius);
    HASH(t.border);
    HASH(t.border_color);
    HASH(t.appearance.kind);
    HASH(t.appearance.state);
    h = shadows_digest(h, &t.shadows);
    h = border_digest(h, &t.css_box);
    h = gradient_digest(h, t.background_gradient);
  }
  for (int i = 0; i < a->nimage; i++) {
    AppImage t = a->image[i];
    HASH(t.x);
    HASH(t.y);
    HASH(t.w);
    HASH(t.h);
    HASH(t.tint);
    HASH(t.tinted);
    HASH(t.html);
    HASH(t.sx);
    HASH(t.sy);
    HASH(t.sw);
    HASH(t.sh);
    HASH(t.radius);
    HASH(t.frame_x);
    HASH(t.frame_y);
    HASH(t.live_frame);
    HASH(t.object_fit);
    HASH(t.object_x);
    HASH(t.object_y);
    int svg = t.svg != NULL, three = t.scene3d != NULL;
    HASH(svg);
    HASH(three);
    if (t.svg) {
      const SvgImage *v = t.svg;
      HASH(v->count);
      for (size_t j = 0; j < v->count; j++) {
        const SvgPath *q = &v->paths[j];
        HASH(q->count);
        HASH(q->fill);
        HASH(q->stroke);
        HASH(q->stroke_width);
        HASH(q->closed);
        HASH(q->ellipse);
        HASH(q->cap);
        HASH(q->join);
        h = hash_bytes(h, q->points, q->count * sizeof *q->points);
      }
    }
    if (!t.svg && !t.scene3d && app_load_image(&t)) {
      STR(t.mime);
      HASH(t.length);
      if (t.bytes && t.length) {
        h = hash_bytes(h, t.bytes, t.length);
      }
    }
  }
  return h;
}

#undef HASH
#undef STR

#endif
