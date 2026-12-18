/* The Tai Chi figure: the course's key poses, the timeline that samples
   them and the solver that turns a pose into joints. Vectors and
   rotations are double precision and follow three.js, which the course
   studio is built on, so the app reproduces the studio's poses number
   for number.

   World axes: +Y up, the figure starts facing +Z, its left is +X. A yaw of
   t faces (sin t, 0, cos t), so a positive yaw turns the figure left. Side
   0 is the left, side 1 the right. */

#ifndef PRACTICE_TAICHI_H
#define PRACTICE_TAICHI_H

#include <math.h>
#include <stddef.h>
#include <stdint.h>

#define TAICHI_PI 3.141592653589793
#define TAICHI_DEGREE 0.017453292519943295

/* Body channels, then hand channels, in course.tch's order. */
#define TAICHI_CHANNEL_COUNT 49
#define TAICHI_BODY_CHANNEL_COUNT 25
#define TAICHI_RIG_FIELD_COUNT 26
#define TAICHI_IMAGE_POINT_COUNT 16
#define TAICHI_IMAGE_VALUE_COUNT 4

#define TAICHI_KEY_CAPACITY 2048
#define TAICHI_KEY_SET_CAPACITY 64
#define TAICHI_STRING_CAPACITY 1024
#define TAICHI_STRING_BYTES 32768
#define TAICHI_CHARACTER_CAPACITY 4
#define TAICHI_IMAGE_CAPACITY 64
#define TAICHI_MODULE_CAPACITY 8
#define TAICHI_LESSON_CAPACITY 32
#define TAICHI_ITEM_CAPACITY 160
#define TAICHI_MARK_CAPACITY 1024
#define TAICHI_TIMELINE_CAPACITY 512

#define TAICHI_SOURCE_FORM 0
#define TAICHI_SOURCE_KEY_SET 1
#define TAICHI_SOURCE_LOCKED 2

#define TAICHI_VIEW_FRONT 0
#define TAICHI_VIEW_BEHIND 1
#define TAICHI_VIEW_SIDE 2
#define TAICHI_VIEW_THREE_QUARTER 3
#define TAICHI_VIEW_COUNT 4

#define TAICHI_LOOK_AHEAD 0
#define TAICHI_LOOK_LEFT_HAND 1
#define TAICHI_LOOK_RIGHT_HAND 2
#define TAICHI_LOOK_ANGLES 3

/* Channel numbers. */
#define TAICHI_FACING 0
#define TAICHI_LOAD 1
#define TAICHI_SINK 2
#define TAICHI_HIPS 3
#define TAICHI_CHEST 4
#define TAICHI_LEAN 5
#define TAICHI_BEND 6
#define TAICHI_SHIFT_FORWARD 7
#define TAICHI_SHIFT_SIDE 8
/* Each foot: yaw, pitch, lift, x, z, then the hand shape (palm, fist,
   hook) of the same side; the right side follows the left. */
#define TAICHI_FOOT_LEFT 9
#define TAICHI_FOOT_RIGHT 17
#define TAICHI_FOOT_YAW 0
#define TAICHI_FOOT_PITCH 1
#define TAICHI_FOOT_LIFT 2
#define TAICHI_FOOT_X 3
#define TAICHI_FOOT_Z 4
#define TAICHI_FOOT_SHAPE 5
/* Each hand: at, palm, fingers and elbow, three values each. */
#define TAICHI_HAND_LEFT 25
#define TAICHI_HAND_RIGHT 37
#define TAICHI_HAND_AT 0
#define TAICHI_HAND_PALM 3
#define TAICHI_HAND_FINGERS 6
#define TAICHI_HAND_ELBOW 9

typedef struct {
  double x, y;
} TaiChiVec2;

typedef struct {
  double x, y, z;
} TaiChiVec3;

typedef struct {
  double x, y, z, w;
} TaiChiQuat;

/* --- Course -------------------------------------------------------------- */

typedef struct {
  double t;
  int cue;
  /* Seconds the cue's words need on screen to be read. */
  double read;
  int look_kind;
  /* Degrees, as in the choreography. */
  double look_yaw;
  double look_pitch;
  double channels[TAICHI_CHANNEL_COUNT];
} TaiChiKey;

typedef struct {
  int first;
  int count;
} TaiChiKeySet;

/* A painted part: its picture, size in pixels, named points and values.
   Points by role (pairs of x, y in pixels): head neck and crown; torso
   neck, hip and both armholes; limb root and end; hand wrist and
   fingertip; side shoe heel and toe; other shoes the ankle. Values:
   anterior, thickness, sign and whether the hand's across direction is
   the thumb. */
typedef struct {
  int role;
  int path;
  double width;
  double height;
  double points[TAICHI_IMAGE_POINT_COUNT];
  double values[TAICHI_IMAGE_VALUE_COUNT];
} TaiChiImage;

typedef struct {
  int id;
  int name;
  double rig[TAICHI_RIG_FIELD_COUNT];
  int image_first;
  int image_count;
} TaiChiCharacter;

typedef struct {
  int title;
  double start;
  double end;
} TaiChiMark;

typedef struct {
  int id;
  int title;
  int version;
  int kind;
  int view;
  int mirror;
  int source;
  /* Each step's words, slowed until they can be read, rather than the
     movement's name. */
  int step_words;
  int first;
  int last;
  double scale;
  double hold;
  double duration;
  int mark_first;
  int mark_count;
} TaiChiItem;

typedef struct {
  int title;
  int subtitle;
  int summary;
  int item_first;
  int item_count;
} TaiChiLesson;

typedef struct {
  int title;
  int lesson_first;
  int lesson_count;
} TaiChiModule;

typedef struct {
  int string_starts[TAICHI_STRING_CAPACITY];
  int string_lengths[TAICHI_STRING_CAPACITY];
  int string_count;
  char string_bytes[TAICHI_STRING_BYTES];
  int string_bytes_used;
  TaiChiKey keys[TAICHI_KEY_CAPACITY];
  int key_count;
  TaiChiKeySet key_sets[TAICHI_KEY_SET_CAPACITY];
  int key_set_count;
  TaiChiCharacter characters[TAICHI_CHARACTER_CAPACITY];
  int character_count;
  TaiChiImage images[TAICHI_IMAGE_CAPACITY];
  int image_count;
  TaiChiModule modules[TAICHI_MODULE_CAPACITY];
  int module_count;
  TaiChiLesson lessons[TAICHI_LESSON_CAPACITY];
  int lesson_count;
  TaiChiItem items[TAICHI_ITEM_CAPACITY];
  int item_count;
  TaiChiMark marks[TAICHI_MARK_CAPACITY];
  int mark_count;
} TaiChiCourse;

/* Reads course.tch; returns 0 when it is cut short or does not match the
   layout. */
int taichi_course_parse(TaiChiCourse *course, const unsigned char *bytes,
                        size_t length);

/* A string of the course's table and its length; empty for no string. */
const char *taichi_course_string(const TaiChiCourse *course, int index, int *length);

int taichi_item_source_valid(const TaiChiCourse *course, const TaiChiItem *item);

/* --- Timeline ------------------------------------------------------------ */

typedef struct {
  int kind;
  double yaw;
  double pitch;
} TaiChiLook;

/* A sampled pose: the channels, and the gaze moving from one key's to the
   next by look_blend. */
typedef struct {
  double channels[TAICHI_CHANNEL_COUNT];
  TaiChiLook look_from;
  TaiChiLook look_to;
  double look_blend;
} TaiChiPose;

typedef struct {
  double t;
  int cue;
  double read;
  /* A copy that pauses on the key before it, after a cued step. */
  int held;
  TaiChiLook look;
  double channels[TAICHI_CHANNEL_COUNT];
} TaiChiTimelineKey;

typedef struct {
  TaiChiTimelineKey keys[TAICHI_TIMELINE_CAPACITY];
  double tangents[TAICHI_TIMELINE_CAPACITY][TAICHI_CHANNEL_COUNT];
  /* Per key segment, how each foot moves: left then right. */
  int foot_motions[TAICHI_TIMELINE_CAPACITY][2];
  int count;
  double start;
  double duration;
} TaiChiTimeline;

/* Builds the item's timeline; 0 for a locked or invalid item. A reading
   time of each cue's words, when given, slows a step-by-step item further
   (reading_seconds may be NULL). */
int taichi_timeline_for_item(TaiChiTimeline *timeline, const TaiChiCourse *course,
                             const TaiChiItem *item,
                             double (*reading_seconds)(void *context, int cue),
                             void *reading_context);

/* The pose at `time` from the timeline's start. */
TaiChiPose taichi_timeline_sample(const TaiChiTimeline *timeline, double time);

/* The cue index for the step being played at `time`, or -1. */
int taichi_timeline_cue(const TaiChiTimeline *timeline, double time);

/* The timeline's framed foot extents in metres at `scale`, and the first
   key's facing, as the runner's stage camera views read them. */
typedef struct {
  double low_x, high_x, low_z, high_z;
  double facing;
} TaiChiBounds;

void taichi_timeline_bounds(const TaiChiTimeline *timeline, double scale,
                            TaiChiBounds *bounds);

/* A camera looking along a view yaw with a slight downward tilt. */
typedef struct {
  double yaw;
  double tilt;
  TaiChiVec3 center;
} TaiChiCamera;

/* The studio framing a runner's camera shows: the camera line, the metres
   of the picture's height and the height its middle shows. */
typedef struct {
  TaiChiCamera camera;
  double view_height;
  double view_center;
} TaiChiFraming;

/* --- Solver -------------------------------------------------------------- */

/* Body proportions in metres, as exported per character. */
typedef struct {
  double scale;
  double height;
  double ankle_height;
  double heel_back;
  double ball;
  double toe_tip;
  double foot_half_width;
  double shin;
  double thigh;
  double hip_half_width;
  double hip_drop;
  double spine[3];
  double neck;
  double head_height;
  double shoulder_half_width;
  double shoulder_drop;
  double upper_arm;
  double fore_arm;
  double palm_offset;
  double hand_length;
  double leg_length;
  double arm_length;
  double hip_height;
  double pelvis_height;
} TaiChiRig;

typedef struct {
  TaiChiVec3 pelvis;
  TaiChiQuat pelvis_quat;
  TaiChiVec3 spine1;
  TaiChiVec3 chest;
  TaiChiQuat chest_quat;
  TaiChiQuat head_quat;
  TaiChiVec3 neck_base;
  TaiChiVec3 shoulder_center;
  TaiChiVec3 head_center;
  TaiChiVec3 head_top;
  TaiChiVec3 com;
  TaiChiVec3 balance_target;
  double load;
  TaiChiVec3 shoulders[2];
  TaiChiVec3 elbows[2];
  TaiChiVec3 wrists[2];
  TaiChiVec3 palms[2];
  TaiChiQuat hand_quats[2];
  double hand_shapes[2][3];
  TaiChiVec3 hips[2];
  TaiChiVec3 knees[2];
  TaiChiVec3 ankles[2];
  TaiChiVec3 heels[2];
  TaiChiVec3 balls[2];
  TaiChiVec3 toes[2];
  TaiChiQuat foot_quats[2];
  TaiChiQuat toes_quats[2];
} TaiChiSolved;

TaiChiRig taichi_rig_for(const TaiChiCourse *course, int character);
TaiChiSolved taichi_solve_pose(const TaiChiPose *pose, const TaiChiRig *rig);

/* --- Vector and rotation helpers, shared by the solver and the retarget --- */

static inline TaiChiVec2 taichi_v2(double x, double y) {
  TaiChiVec2 v = {x, y};
  return v;
}

static inline TaiChiVec3 taichi_v3(double x, double y, double z) {
  TaiChiVec3 v = {x, y, z};
  return v;
}

static inline TaiChiVec3 taichi_add3(TaiChiVec3 a, TaiChiVec3 b) {
  return taichi_v3(a.x + b.x, a.y + b.y, a.z + b.z);
}

static inline TaiChiVec3 taichi_sub3(TaiChiVec3 a, TaiChiVec3 b) {
  return taichi_v3(a.x - b.x, a.y - b.y, a.z - b.z);
}

static inline TaiChiVec3 taichi_scale3(TaiChiVec3 a, double k) {
  return taichi_v3(a.x * k, a.y * k, a.z * k);
}

/* a + b * k */
static inline TaiChiVec3 taichi_add_scaled3(TaiChiVec3 a, TaiChiVec3 b, double k) {
  return taichi_v3(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
}

static inline double taichi_dot3(TaiChiVec3 a, TaiChiVec3 b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

static inline TaiChiVec3 taichi_cross3(TaiChiVec3 a, TaiChiVec3 b) {
  return taichi_v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

static inline double taichi_length_squared3(TaiChiVec3 a) {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

static inline double taichi_length3(TaiChiVec3 a) {
  return sqrt(taichi_length_squared3(a));
}

static inline double taichi_distance3(TaiChiVec3 a, TaiChiVec3 b) {
  return taichi_length3(taichi_sub3(a, b));
}

/* Scaled to length one; a zero vector stays zero. */
static inline TaiChiVec3 taichi_normalize3(TaiChiVec3 a) {
  double size = taichi_length3(a);
  if (size == 0.0) {
    return a;
  }
  return taichi_scale3(a, 1.0 / size);
}

static inline TaiChiVec3 taichi_lerp3(TaiChiVec3 a, TaiChiVec3 b, double u) {
  return taichi_v3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
}

static inline TaiChiVec3 taichi_flat3(TaiChiVec3 a) {
  return taichi_v3(a.x, 0.0, a.z);
}

static inline TaiChiQuat taichi_identity(void) {
  TaiChiQuat q = {0.0, 0.0, 0.0, 1.0};
  return q;
}

/* The rotation by `angle` about the unit `axis`. */
static inline TaiChiQuat taichi_axis_angle(TaiChiVec3 axis, double angle) {
  double half = angle / 2.0;
  double s = sin(half);
  TaiChiQuat q = {axis.x * s, axis.y * s, axis.z * s, cos(half)};
  return q;
}

/* a then b in the frame of a, as three.js `a.multiply(b)`. */
static inline TaiChiQuat taichi_multiply(TaiChiQuat a, TaiChiQuat b) {
  TaiChiQuat q;
  q.x = a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y;
  q.y = a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z;
  q.z = a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x;
  q.w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  return q;
}

static inline TaiChiVec3 taichi_rotate(TaiChiVec3 v, TaiChiQuat q) {
  double tx = 2.0 * (q.y * v.z - q.z * v.y);
  double ty = 2.0 * (q.z * v.x - q.x * v.z);
  double tz = 2.0 * (q.x * v.y - q.y * v.x);
  return taichi_v3(v.x + q.w * tx + q.y * tz - q.z * ty,
                   v.y + q.w * ty + q.z * tx - q.x * tz,
                   v.z + q.w * tz + q.x * ty - q.y * tx);
}

/* The local axis (x, y, z) of a frame turned by `q`. */
static inline TaiChiVec3 taichi_axis(TaiChiQuat q, double x, double y, double z) {
  return taichi_rotate(taichi_v3(x, y, z), q);
}

static inline double taichi_clamp(double value, double low, double high) {
  if (value < low) {
    return low;
  }
  if (value > high) {
    return high;
  }
  return value;
}

static inline double taichi_min(double a, double b) {
  return a < b ? a : b;
}

static inline double taichi_max(double a, double b) {
  return a > b ? a : b;
}

static inline double taichi_smoothstep(double u) {
  return u * u * (3.0 - 2.0 * u);
}

/* A smooth step from 0 at `from` to 1 at `to`. */
static inline double taichi_smooth_ramp(double value, double from, double to) {
  double u = taichi_clamp((value - from) / (to - from), 0.0, 1.0);
  return u * u * (3.0 - 2.0 * u);
}

/* As JavaScript's Math.hypot for two values. */
static inline double taichi_hypot(double a, double b) {
  return sqrt(a * a + b * b);
}

TaiChiQuat taichi_normalize_quat(TaiChiQuat q);
TaiChiQuat taichi_slerp(TaiChiQuat a, TaiChiQuat b, double t);
TaiChiQuat taichi_from_basis(TaiChiVec3 x, TaiChiVec3 y, TaiChiVec3 z);

/* Shared with the timeline: how a stepping foot rises and travels. */
double taichi_step_raise(double u);
double taichi_step_travel(double u, int from_floor, int to_floor);
double taichi_step_clearance(double distance);

#define TAICHI_PIVOT_RAISE 0.20943951023931953

#endif
