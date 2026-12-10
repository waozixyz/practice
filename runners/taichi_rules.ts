import {
  kindLesson,
  itemCapacity,
  type Course,
  type CourseItem
} from "./taichi_course";

// Tai Chi playback rules that follow the course's outline: the words on
// screen for an item that names its movements, the subtitle above them,
// the playback clock, the suggested item and the lesson progress, as the
// original practice keeps them. The timeline itself lives in the practice's
// C natives.

// Lesson progress is saved as hexadecimal digits, four items per digit.
const progressDigits = 40;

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

export interface Playback {
  time: number;
  // Seconds of practice in this session, for its record.
  practised: number;
  duration: number;
}

/** Move playback on; steps of a second or more (a stalled frame) are not
    counted. True once the item has played to its end. */
export function advance(playback: Playback, seconds: number): boolean {
  if (seconds > 0 && seconds < 1) {
    playback.time += seconds;
    playback.practised += seconds;
  }
  if (playback.time >= playback.duration) {
    playback.time = playback.duration;
    return true;
  }
  return false;
}

export function seek(playback: Playback, time: number): void {
  playback.time = time < 0 ? 0 : time > playback.duration ? playback.duration : time;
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
