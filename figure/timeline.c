/* Samples a list of keyed poses into a continuous motion, as the course
   studio's timeline does.

   Body channels use monotone cubic curves, so weight, sinking and turning
   never overshoot. Hands use Catmull-Rom curves, so they travel in smooth
   arcs through their keys. Feet that stay on the floor never slide: a
   foot that keeps its heel, ball or ankle point pivots about it exactly,
   and a foot that moves lifts off. */

#include "taichi.h"

/* A step this much short of its reading time is long enough. */
#define READING_SLACK 0.001
#define SAME_POINT 0.002
/* A stepping foot rises over this share of its time at each end, and
   travels only once this share has passed, clear of the floor by then. */
#define STEP_RISE 0.25
#define STEP_PEEL 0.12
/* The reference figure's heel and ball offsets from the ankle point,
   which the choreography's feet are measured with. */
#define REFERENCE_HEEL_BACK 0.051
#define REFERENCE_BALL 0.1445

enum { FOOT_STILL, FOOT_HEEL, FOOT_BALL, FOOT_ANKLE, FOOT_STEP };

static int foot_base(int side) {
  return side == 0 ? TAICHI_FOOT_LEFT : TAICHI_FOOT_RIGHT;
}

static int hand_base(int side) {
  return side == 0 ? TAICHI_HAND_LEFT : TAICHI_HAND_RIGHT;
}

/* --- Building ------------------------------------------------------------ */

static int push(TaiChiTimeline *timeline, const TaiChiKey *key, double read, double t,
                int held) {
  if (timeline->count >= TAICHI_TIMELINE_CAPACITY) {
    return 0;
  }
  TaiChiTimelineKey *entry = &timeline->keys[timeline->count];
  entry->t = t;
  entry->cue = held ? -1 : key->cue;
  entry->read = held ? 0.0 : read;
  entry->held = held;
  entry->look.kind = key->look_kind;
  entry->look.yaw = key->look_yaw;
  entry->look.pitch = key->look_pitch;
  for (int channel = 0; channel < TAICHI_CHANNEL_COUNT; channel++) {
    entry->channels[channel] = key->channels[channel];
  }
  timeline->count++;
  return 1;
}

/* The key whose segment starts showing the words of cued key `index`: the
   key before it, or one earlier when that key is a lead-in (no words of
   its own and not a pause). */
static int cue_start(const TaiChiTimeline *timeline, int index) {
  int lead = index - 1;
  if (lead >= 1 && timeline->keys[lead].cue < 0 && !timeline->keys[lead].held) {
    return lead - 1;
  }
  return lead;
}

/* Slows every cued step whose words would not stay on screen for their
   reading time, until they do. Pauses after a step count as reading
   time. */
static void slow_for_reading(TaiChiTimeline *timeline) {
  int count = timeline->count;
  int index = 1;
  while (index < count && timeline->keys[index].cue < 0) {
    index++;
  }
  while (index < count) {
    int next = index + 1;
    while (next < count && timeline->keys[next].cue < 0) {
      next++;
    }
    int start = cue_start(timeline, index);
    int end = count - 1;
    if (next < count) {
      end = cue_start(timeline, next);
    }
    double shown = timeline->keys[end].t - timeline->keys[start].t;
    double motion = timeline->keys[index].t - timeline->keys[start].t;
    double need = timeline->keys[index].read;
    if (shown < need - READING_SLACK && motion > 0.0) {
      double stretch = (need - shown) / motion;
      double origin = timeline->keys[start].t;
      for (int later = start + 1; later <= count - 1; later++) {
        if (later <= index) {
          timeline->keys[later].t += (timeline->keys[later].t - origin) * stretch;
        } else {
          timeline->keys[later].t += need - shown;
        }
      }
    }
    index = next;
  }
}

static TaiChiVec2 ground_point(double x, double z, double yaw, int which) {
  double offset = 0.0;
  if (which == FOOT_HEEL) {
    offset = -REFERENCE_HEEL_BACK;
  } else if (which == FOOT_BALL) {
    offset = REFERENCE_BALL;
  }
  return taichi_v2(x + sin(yaw) * offset, z + cos(yaw) * offset);
}

static int same_point(TaiChiVec2 a, TaiChiVec2 b) {
  return taichi_hypot(a.x - b.x, a.y - b.y) < SAME_POINT;
}

/* How a foot gets from one key to the next. */
static int foot_motion(const TaiChiTimelineKey *a, const TaiChiTimelineKey *b,
                       int base) {
  double ax = a->channels[base + TAICHI_FOOT_X];
  double az = a->channels[base + TAICHI_FOOT_Z];
  double ayaw = a->channels[base + TAICHI_FOOT_YAW];
  double bx = b->channels[base + TAICHI_FOOT_X];
  double bz = b->channels[base + TAICHI_FOOT_Z];
  double byaw = b->channels[base + TAICHI_FOOT_YAW];
  int same_ankle = same_point(taichi_v2(ax, az), taichi_v2(bx, bz));
  if (same_ankle && fabs(ayaw - byaw) < 0.000001) {
    return FOOT_STILL;
  }
  if (same_point(ground_point(ax, az, ayaw, FOOT_HEEL),
                 ground_point(bx, bz, byaw, FOOT_HEEL))) {
    return FOOT_HEEL;
  }
  if (same_point(ground_point(ax, az, ayaw, FOOT_BALL),
                 ground_point(bx, bz, byaw, FOOT_BALL))) {
    return FOOT_BALL;
  }
  if (same_ankle) {
    return FOOT_ANKLE;
  }
  return FOOT_STEP;
}

/* Monotone tangents for body channels, Catmull-Rom ones for hands. */
static void prepare(TaiChiTimeline *timeline) {
  int count = timeline->count;
  for (int channel = 0; channel < TAICHI_CHANNEL_COUNT; channel++) {
    timeline->tangents[0][channel] = 0.0;
    timeline->tangents[count - 1][channel] = 0.0;
    for (int index = 1; index < count - 1; index++) {
      double before = timeline->keys[index].t - timeline->keys[index - 1].t;
      double after = timeline->keys[index + 1].t - timeline->keys[index].t;
      double previous = timeline->keys[index - 1].channels[channel];
      double value = timeline->keys[index].channels[channel];
      double next = timeline->keys[index + 1].channels[channel];
      double tangent = 0.0;
      if (channel < TAICHI_BODY_CHANNEL_COUNT) {
        double slope_before = (value - previous) / before;
        double slope_after = (next - value) / after;
        if (slope_before * slope_after > 0.0) {
          tangent = 3.0 * (before + after) /
                    ((2.0 * after + before) / slope_before +
                     (after + 2.0 * before) / slope_after);
        }
      } else {
        int held =
            fabs(value - previous) < 0.000000001 || fabs(next - value) < 0.000000001;
        if (!held) {
          tangent = (next - previous) /
                    (timeline->keys[index + 1].t - timeline->keys[index - 1].t);
        }
      }
      timeline->tangents[index][channel] = tangent;
    }
  }
  for (int index = 0; index < count - 1; index++) {
    for (int side = 0; side < 2; side++) {
      timeline->foot_motions[index][side] = foot_motion(
          &timeline->keys[index], &timeline->keys[index + 1], foot_base(side));
    }
  }
  timeline->start = timeline->keys[0].t;
  timeline->duration = timeline->keys[count - 1].t - timeline->start;
}

/* The item's keys from the form or its own key set, moved to start at
   time zero and stretched by its scale, pausing after every key that ends
   a cued step for its hold; an item with step words slows each step until
   its words can be read. */
int taichi_timeline_for_item(TaiChiTimeline *timeline, const TaiChiCourse *course,
                             const TaiChiItem *item,
                             double (*reading_seconds)(void *context, int cue),
                             void *reading_context) {
  timeline->count = 0;
  if (item->source == TAICHI_SOURCE_LOCKED || !taichi_item_source_valid(course, item)) {
    return 0;
  }
  int first;
  int last;
  if (item->source == TAICHI_SOURCE_KEY_SET) {
    const TaiChiKeySet *set = &course->key_sets[item->first];
    first = set->first;
    last = set->first + set->count - 1;
  } else {
    const TaiChiKeySet *set = &course->key_sets[0];
    first = set->first + item->first;
    last = set->first + item->last;
  }
  double origin = course->keys[first].t;
  double shift = 0.0;
  for (int index = first; index <= last; index++) {
    const TaiChiKey *key = &course->keys[index];
    double read = key->read;
    if (item->step_words && key->cue >= 0 && reading_seconds) {
      double spoken = reading_seconds(reading_context, key->cue);
      if (spoken > read) {
        read = spoken;
      }
    }
    double t = (key->t - origin) * item->scale + shift;
    if (!push(timeline, key, read, t, 0)) {
      return 0;
    }
    if (item->hold > 0.0 && key->cue >= 0 && index != last) {
      shift += item->hold;
      if (!push(timeline, key, read, t + item->hold, 1)) {
        return 0;
      }
    }
  }
  if (item->step_words) {
    slow_for_reading(timeline);
  }
  if (timeline->count < 2) {
    return 0;
  }
  prepare(timeline);
  return 1;
}

/* --- Stepping feet ---------------------------------------------------------- */

/* A stepping foot's extra height for its clearance, 0 at both ends and
   whole through the middle third of the step. */
double taichi_step_raise(double u) {
  return taichi_smoothstep(taichi_clamp(u / STEP_RISE, 0.0, 1.0)) *
         taichi_smoothstep(taichi_clamp((1.0 - u) / STEP_RISE, 0.0, 1.0));
}

/* How far along its way a stepping foot is: one leaving the floor travels
   only once it has risen, and one landing has arrived before it comes
   down, so neither drags along the floor. */
double taichi_step_travel(double u, int from_floor, int to_floor) {
  double begin = from_floor ? STEP_PEEL : 0.0;
  double finish = to_floor ? STEP_PEEL : 0.0;
  return taichi_smoothstep(
      taichi_clamp((u - begin) / (1.0 - begin - finish), 0.0, 1.0));
}

/* How high a foot clears the floor (metres, for the reference figure) on a
   step of DISTANCE. */
double taichi_step_clearance(double distance) {
  return taichi_clamp(0.3 * distance, 0.035, 0.07);
}

/* --- Sampling --------------------------------------------------------------- */

static double hermite(double y0, double y1, double m0, double m1, double span,
                      double u) {
  double u2 = u * u;
  double u3 = u2 * u;
  return (2.0 * u3 - 3.0 * u2 + 1.0) * y0 + (u3 - 2.0 * u2 + u) * span * m0 +
         (-2.0 * u3 + 3.0 * u2) * y1 + (u3 - u2) * span * m1;
}

typedef struct {
  int index;
  double u;
} Segment;

static Segment segment_at(const TaiChiTimeline *timeline, double time) {
  int count = timeline->count;
  Segment segment = {0, 0.0};
  if (time <= timeline->keys[0].t) {
    return segment;
  }
  if (time >= timeline->keys[count - 1].t) {
    segment.index = count - 2;
    segment.u = 1.0;
    return segment;
  }
  int low = 0;
  int high = count - 1;
  while (high - low > 1) {
    int middle = (low + high) / 2;
    if (timeline->keys[middle].t <= time) {
      low = middle;
    } else {
      high = middle;
    }
  }
  double span = timeline->keys[low + 1].t - timeline->keys[low].t;
  segment.index = low;
  segment.u = span > 0.0 ? (time - timeline->keys[low].t) / span : 1.0;
  return segment;
}

static double channel_at(const TaiChiTimeline *timeline, int index, int channel,
                         double span, double u) {
  return hermite(timeline->keys[index].channels[channel],
                 timeline->keys[index + 1].channels[channel],
                 timeline->tangents[index][channel],
                 timeline->tangents[index + 1][channel], span, u);
}

/* A key's hand frame: +Y against its fingers, +Z toward its palm's side. */
static TaiChiQuat hand_frame(const double *channels, int fingers, int palm) {
  TaiChiVec3 y = taichi_normalize3(
      taichi_v3(-channels[fingers], -channels[fingers + 1], -channels[fingers + 2]));
  TaiChiVec3 hint = taichi_v3(channels[palm], channels[palm + 1], channels[palm + 2]);
  TaiChiVec3 z = taichi_add_scaled3(hint, y, -taichi_dot3(hint, y));
  if (taichi_length_squared3(z) < 0.00000001) {
    z = taichi_add_scaled3(taichi_v3(0.0, 0.0, 1.0), y, -y.z);
  }
  z = taichi_normalize3(z);
  return taichi_from_basis(taichi_normalize3(taichi_cross3(y, z)), y, z);
}

TaiChiPose taichi_timeline_sample(const TaiChiTimeline *timeline, double time) {
  Segment segment = segment_at(timeline, timeline->start + time);
  int index = segment.index;
  double u = segment.u;
  const TaiChiTimelineKey *from = &timeline->keys[index];
  const TaiChiTimelineKey *to = &timeline->keys[index + 1];
  double span = to->t - from->t;
  TaiChiPose pose;
  for (int channel = 0; channel < TAICHI_CHANNEL_COUNT; channel++) {
    pose.channels[channel] = channel_at(timeline, index, channel, span, u);
  }
  for (int side = 0; side < 2; side++) {
    int base = foot_base(side);
    int motion = timeline->foot_motions[index][side];
    double ax = from->channels[base + TAICHI_FOOT_X];
    double az = from->channels[base + TAICHI_FOOT_Z];
    double ayaw = from->channels[base + TAICHI_FOOT_YAW];
    if (motion == FOOT_STILL) {
      pose.channels[base + TAICHI_FOOT_X] = ax;
      pose.channels[base + TAICHI_FOOT_Z] = az;
    } else if (motion == FOOT_HEEL || motion == FOOT_BALL) {
      TaiChiVec2 pivot = ground_point(ax, az, ayaw, motion);
      double offset = motion == FOOT_HEEL ? REFERENCE_HEEL_BACK : -REFERENCE_BALL;
      /* A flat foot turning on its heel lifts its toes first, and one
         turning on its ball its heel, and turns while they are up. */
      double yaw = channel_at(timeline, index, base + TAICHI_FOOT_YAW, span,
                              taichi_step_travel(u, 1, 1));
      pose.channels[base + TAICHI_FOOT_YAW] = yaw;
      pose.channels[base + TAICHI_FOOT_X] = pivot.x + sin(yaw) * offset;
      pose.channels[base + TAICHI_FOOT_Z] = pivot.y + cos(yaw) * offset;
      double raise = TAICHI_PIVOT_RAISE * taichi_step_raise(u);
      pose.channels[base + TAICHI_FOOT_PITCH] += motion == FOOT_HEEL ? raise : -raise;
    } else {
      /* A step, or a turn on the spot about the ankle: a foot leaving the
         floor rises clear before it travels, and a landing foot finishes
         turning and moving before it touches down. */
      int from_floor = from->channels[base + TAICHI_FOOT_LIFT] < 0.0001;
      int to_floor = to->channels[base + TAICHI_FOOT_LIFT] < 0.0001;
      double travel = u;
      if (from_floor || to_floor) {
        travel = taichi_step_travel(u, from_floor, to_floor);
        double bx = to->channels[base + TAICHI_FOOT_X];
        double bz = to->channels[base + TAICHI_FOOT_Z];
        pose.channels[base + TAICHI_FOOT_LIFT] +=
            taichi_step_clearance(taichi_hypot(ax - bx, az - bz)) *
            taichi_step_raise(u);
      }
      pose.channels[base + TAICHI_FOOT_X] =
          channel_at(timeline, index, base + TAICHI_FOOT_X, span, travel);
      pose.channels[base + TAICHI_FOOT_Z] =
          channel_at(timeline, index, base + TAICHI_FOOT_Z, span, travel);
      pose.channels[base + TAICHI_FOOT_YAW] =
          channel_at(timeline, index, base + TAICHI_FOOT_YAW, span, travel);
    }
  }
  for (int side = 0; side < 2; side++) {
    int shape = foot_base(side) + TAICHI_FOOT_SHAPE;
    double total = 0.0;
    for (int part = 0; part < 3; part++) {
      total += taichi_max(0.0, pose.channels[shape + part]);
    }
    if (total == 0.0) {
      total = 1.0;
    }
    for (int part = 0; part < 3; part++) {
      pose.channels[shape + part] =
          taichi_max(0.0, pose.channels[shape + part]) / total;
    }
    int lift = foot_base(side) + TAICHI_FOOT_LIFT;
    pose.channels[lift] = taichi_max(0.0, pose.channels[lift]);
  }
  /* Each hand turns as one piece, from one key's way to the next's, rather
     than its finger and palm directions blending on their own, which can
     pass through nothing and flip the hand over. */
  for (int side = 0; side < 2; side++) {
    int fingers = hand_base(side) + TAICHI_HAND_FINGERS;
    int palm = hand_base(side) + TAICHI_HAND_PALM;
    TaiChiQuat turn =
        taichi_slerp(hand_frame(from->channels, fingers, palm),
                     hand_frame(to->channels, fingers, palm), taichi_smoothstep(u));
    TaiChiVec3 pointing = taichi_rotate(taichi_v3(0.0, -1.0, 0.0), turn);
    TaiChiVec3 facing = taichi_rotate(taichi_v3(0.0, 0.0, 1.0), turn);
    pose.channels[fingers] = pointing.x;
    pose.channels[fingers + 1] = pointing.y;
    pose.channels[fingers + 2] = pointing.z;
    pose.channels[palm] = facing.x;
    pose.channels[palm + 1] = facing.y;
    pose.channels[palm + 2] = facing.z;
  }
  /* A six-second breath gently opens the chest and settles the stance;
     support points stay fixed and the legs are solved again underneath. */
  double breath = sin((timeline->start + time) * 2.0 * TAICHI_PI / 6.0);
  pose.channels[TAICHI_SINK] += 0.002 * breath;
  pose.channels[TAICHI_LEAN] -= 0.15 * TAICHI_DEGREE * breath;
  pose.channels[TAICHI_LOAD] = taichi_clamp(pose.channels[TAICHI_LOAD], 0.0, 1.0);
  pose.look_from = from->look;
  pose.look_to = to->look;
  pose.look_blend = taichi_smoothstep(u);
  return pose;
}

/* The words for the step being played at `time`: those of the key the
   motion is heading to, else past a lead-in key the one after's, else the
   last words shown, which stay until new words start. The first key's own
   words belong to the motion before the item and never show. */
int taichi_timeline_cue(const TaiChiTimeline *timeline, double time) {
  Segment segment = segment_at(timeline, timeline->start + time);
  int next = segment.index + 1;
  if (timeline->keys[next].cue >= 0) {
    return timeline->keys[next].cue;
  }
  if (!timeline->keys[next].held && next + 1 < timeline->count &&
      timeline->keys[next + 1].cue >= 0) {
    return timeline->keys[next + 1].cue;
  }
  for (int index = segment.index; index >= 1; index--) {
    if (timeline->keys[index].cue >= 0) {
      return timeline->keys[index].cue;
    }
  }
  return -1;
}

void taichi_timeline_bounds(const TaiChiTimeline *timeline, double scale,
                            TaiChiBounds *bounds) {
  bounds->low_x = bounds->low_z = 1000.0;
  bounds->high_x = bounds->high_z = -1000.0;
  for (int index = 0; index < timeline->count; index++) {
    for (int side = 0; side < 2; side++) {
      int base = foot_base(side);
      double x = timeline->keys[index].channels[base + TAICHI_FOOT_X] * scale;
      double z = timeline->keys[index].channels[base + TAICHI_FOOT_Z] * scale;
      bounds->low_x = taichi_min(bounds->low_x, x);
      bounds->high_x = taichi_max(bounds->high_x, x);
      bounds->low_z = taichi_min(bounds->low_z, z);
      bounds->high_z = taichi_max(bounds->high_z, z);
    }
  }
  /* The travelling views follow the figure's first facing. */
  bounds->facing = timeline->keys[0].channels[TAICHI_FACING];
}
