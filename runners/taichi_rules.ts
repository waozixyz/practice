import {
  itemCapacity,
  kindLesson,
  itemSourceValid,
  sourceKeySet,
  sourceLocked,
  type Course,
  type CourseItem,
  type CourseKey
} from "./taichi_course";

// Tai Chi playback timing, as the original course timeline keeps it: an
// item's keys start at zero and stretch by its scale, a pause follows
// every key that ends a cued step, and an item taught step by step slows
// each step until its words can be read. The words on screen, the movement
// names, the step skips and the lesson progress follow the original rules.

const timelineCapacity = 512;
// A step this much short of its reading time is long enough.
const readingSlack = 0.001;
// Lesson progress is saved as hexadecimal digits, four items per digit.
const progressDigits = 40;

export interface TimelineKey {
  t: number;
  cue: number;
  read: number;
  // A copy that pauses on the key before it, after a cued step.
  held: boolean;
}

export interface Timeline {
  keys: TimelineKey[];
  start: number;
  duration: number;
}

function push(keys: TimelineKey[], key: CourseKey, t: number, held: boolean): boolean {
  if (keys.length >= timelineCapacity) {
    return false;
  }
  keys.push({ t: t, cue: held ? -1 : key.cue, read: held ? 0 : key.read, held: held });
  return true;
}

// The key whose segment starts showing the words of cued key `index`: the
// key before it, or one earlier when that key is a lead-in (no words of its
// own and not a pause).
function cueStart(keys: TimelineKey[], index: number): number {
  const lead = index - 1;
  if (lead >= 1 && keys[lead].cue < 0 && !keys[lead].held) {
    return lead - 1;
  }
  return lead;
}

// Slows every cued step whose words would not stay on screen for their
// reading time, until they do. Pauses after a step count as reading time.
function slowForReading(keys: TimelineKey[]): void {
  const count = keys.length;
  let index = 1;
  while (index < count && keys[index].cue < 0) {
    index++;
  }
  while (index < count) {
    let next = index + 1;
    while (next < count && keys[next].cue < 0) {
      next++;
    }
    const start = cueStart(keys, index);
    let end = count - 1;
    if (next < count) {
      end = cueStart(keys, next);
    }
    const shown = keys[end].t - keys[start].t;
    const motion = keys[index].t - keys[start].t;
    const need = keys[index].read;
    if (shown < need - readingSlack && motion > 0) {
      const stretch = (need - shown) / motion;
      const origin = keys[start].t;
      for (let later = start + 1; later <= count - 1; later++) {
        if (later <= index) {
          keys[later].t += (keys[later].t - origin) * stretch;
        } else {
          keys[later].t += need - shown;
        }
      }
    }
    index = next;
  }
}

/** The item's timeline, or undefined for a locked or invalid item. */
export function timelineFor(course: Course, item: CourseItem): Timeline | undefined {
  if (item.source === sourceLocked || !itemSourceValid(course, item)) {
    return undefined;
  }
  let first = 0;
  let last = 0;
  if (item.source === sourceKeySet) {
    const set = course.keySets[item.first];
    first = set.first;
    last = set.first + set.count - 1;
  } else {
    const set = course.keySets[0];
    first = set.first + item.first;
    last = set.first + item.last;
  }
  const keys: TimelineKey[] = [];
  const origin = course.keys[first].t;
  let shift = 0;
  for (let index = first; index <= last; index++) {
    const key = course.keys[index];
    const t = (key.t - origin) * item.scale + shift;
    if (!push(keys, key, t, false)) {
      return undefined;
    }
    if (item.hold > 0 && key.cue >= 0 && index !== last) {
      shift += item.hold;
      if (!push(keys, key, t + item.hold, true)) {
        return undefined;
      }
    }
  }
  if (item.stepWords) {
    slowForReading(keys);
  }
  if (keys.length < 2) {
    return undefined;
  }
  const start = keys[0].t;
  return { keys: keys, start: start, duration: keys[keys.length - 1].t - start };
}

// The segment playing at `time` (from the timeline's start).
function segmentAt(timeline: Timeline, time: number): number {
  const keys = timeline.keys;
  const at = timeline.start + time;
  if (at <= keys[0].t) {
    return 0;
  }
  if (at >= keys[keys.length - 1].t) {
    return keys.length - 2;
  }
  let low = 0;
  let high = keys.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (keys[middle].t <= at) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The words for the step being played at `time`: those of the key the
    motion is heading to, else past a lead-in key the one after's, else
    the last words shown. The first key's own words never show. */
export function timelineCue(timeline: Timeline, time: number): number {
  const keys = timeline.keys;
  const segment = segmentAt(timeline, time);
  const next = segment + 1;
  if (keys[next].cue >= 0) {
    return keys[next].cue;
  }
  if (!keys[next].held && next + 1 < keys.length && keys[next + 1].cue >= 0) {
    return keys[next + 1].cue;
  }
  for (let index = segment; index >= 1; index--) {
    if (keys[index].cue >= 0) {
      return keys[index].cue;
    }
  }
  return -1;
}

/** The movement named at `time`: the one playing, between movements the
    next one, and after the last movement the last. */
export function movementTitle(course: Course, item: CourseItem, time: number): number {
  let title = -1;
  for (let index = item.markFirst; index < item.markFirst + item.markCount; index++) {
    const mark = course.marks[index];
    title = mark.title;
    if (time < mark.end) {
      return title;
    }
  }
  return title;
}

/** The words on screen: the current step's in an item taught step by
    step, else the movement's name. */
export function cueAt(
  course: Course,
  item: CourseItem,
  timeline: Timeline,
  time: number
): number {
  return item.stepWords
    ? timelineCue(timeline, time)
    : movementTitle(course, item, time);
}

/** Above the words: the movement playing in a step-by-step item of
    several, else the item's version. */
export function subtitleAt(course: Course, item: CourseItem, time: number): number {
  if (item.stepWords && item.markCount > 1) {
    for (let index = item.markFirst; index < item.markFirst + item.markCount; index++) {
      const mark = course.marks[index];
      if (time >= mark.start && time < mark.end) {
        return mark.title;
      }
    }
  }
  return item.version;
}

/** The start of the cued step after or before `time`, for the skips. */
export function nextStepTime(
  timeline: Timeline,
  time: number,
  forward: boolean
): number {
  const keys = timeline.keys;
  const origin = timeline.start;
  if (forward) {
    for (let index = 1; index < keys.length; index++) {
      const t = keys[index - 1].t - origin;
      if (keys[index].cue >= 0 && t > time + 0.05) {
        return t;
      }
    }
    return timeline.duration;
  }
  let best = 0;
  for (let index = 1; index < keys.length; index++) {
    const t = keys[index - 1].t - origin;
    if (keys[index].cue >= 0 && t < time - 1) {
      best = t;
    }
  }
  return best;
}

export interface Playback {
  time: number;
  // Seconds of practice in this session, for its record.
  practised: number;
}

/** Move playback on; steps of a second or more (a stalled frame) are not
    counted. True once the item has played to its end. */
export function advance(
  playback: Playback,
  timeline: Timeline,
  seconds: number
): boolean {
  if (seconds > 0 && seconds < 1) {
    playback.time += seconds;
    playback.practised += seconds;
  }
  if (playback.time >= timeline.duration) {
    playback.time = timeline.duration;
    return true;
  }
  return false;
}

export function seek(playback: Playback, timeline: Timeline, time: number): void {
  playback.time = time < 0 ? 0 : time > timeline.duration ? timeline.duration : time;
}

/** The item suggested next: the one last chosen, else the first not yet
    done. */
export function itemToPlay(course: Course, done: boolean[], chosen: number): number {
  if (chosen >= 0 && chosen < course.items.length) {
    return chosen;
  }
  for (let index = 0; index < course.items.length; index++) {
    if (!done[index]) {
      return index;
    }
  }
  return 0;
}

/** Practised lessons out of all lessons, counting each lesson by its first
    item when that item is a whole lesson. */
export function lessonProgress(course: Course, done: boolean[]): number[] {
  let practised = 0;
  let lessons = 0;
  for (let index = 0; index < course.lessons.length; index++) {
    const item = course.lessons[index].itemFirst;
    if (course.items[item].kind === kindLesson) {
      lessons++;
      if (done[item]) {
        practised++;
      }
    }
  }
  return [practised, lessons];
}

const hexDigits = "0123456789abcdef";

/** The done items as hexadecimal digits, item 0 in the lowest bit of the
    first digit. */
export function progressText(done: boolean[]): string {
  let text = "";
  for (let digit = 0; digit < progressDigits; digit++) {
    let value = 0;
    let bit = 1;
    for (let offset = 0; offset < 4; offset++) {
      const item = digit * 4 + offset;
      if (item < itemCapacity && done[item]) {
        value += bit;
      }
      bit *= 2;
    }
    text += hexDigits[value];
  }
  return text;
}

function hexValue(digit: string): number {
  for (let index = 0; index < 16; index++) {
    if (hexDigits[index] === digit) {
      return index;
    }
  }
  return 0;
}

export function readProgress(text: string): boolean[] {
  const done: boolean[] = [];
  for (let item = 0; item < itemCapacity; item++) {
    done.push(false);
  }
  for (let digit = 0; digit < text.length && digit < progressDigits; digit++) {
    let value = hexValue(text[digit]);
    for (let offset = 0; offset < 4; offset++) {
      const item = digit * 4 + offset;
      if (item < itemCapacity) {
        done[item] = value % 2 === 1;
      }
      value = Math.floor(value / 2);
    }
  }
  return done;
}
