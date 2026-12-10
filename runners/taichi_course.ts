import { decodeBase64Url } from "ziran/bytes/base64url";
import { decodeUtf8 } from "ziran/text/utf8";
import courseText from "../taichi/course.txt";

// The Tai Chi course exactly as the course studio exported it (course.tch,
// layout TCH2), carried as unpadded base64url text. Playback reads the
// string table, every key's time, words and reading time, and the outline
// of modules, lessons, items and their movement marks. The key poses'
// channels and the painted characters are stepped over.

const courseBytesMax = 1048576;
const channelCount = 49;
const rigFieldCount = 26;
const imagePointCount = 16;
const imageValueCount = 4;

const stringCapacity = 1024;
const keyCapacity = 2048;
const keySetCapacity = 64;
const characterCapacity = 4;
const imageCapacity = 64;
const moduleCapacity = 8;
const lessonCapacity = 32;
export const itemCapacity = 160;
const markCapacity = 1024;

export const sourceForm = 0;
export const sourceKeySet = 1;
export const sourceLocked = 2;
export const kindLesson = 1;

export interface CourseKey {
  t: number;
  cue: number;
  read: number;
}

export interface KeySet {
  first: number;
  count: number;
}

export interface CourseMark {
  title: number;
  start: number;
  end: number;
}

export interface CourseItem {
  id: number;
  title: number;
  version: number;
  kind: number;
  source: number;
  stepWords: boolean;
  first: number;
  last: number;
  scale: number;
  hold: number;
  duration: number;
  markFirst: number;
  markCount: number;
}

export interface CourseLesson {
  title: number;
  subtitle: number;
  summary: number;
  itemFirst: number;
  itemCount: number;
}

export interface CourseModule {
  title: number;
  lessonFirst: number;
  lessonCount: number;
}

export interface Course {
  strings: string[];
  keys: CourseKey[];
  keySets: KeySet[];
  modules: CourseModule[];
  lessons: CourseLesson[];
  items: CourseItem[];
  marks: CourseMark[];
}

interface Reader {
  bytes: number[];
  at: number;
  failed: boolean;
}

// Each read moves past its field; reading past the end marks the reader
// failed and returns -1.
function take(reader: Reader, size: number): number {
  const at = reader.at;
  if (reader.failed || at + size > reader.bytes.length) {
    reader.failed = true;
    return -1;
  }
  reader.at = at + size;
  return at;
}

function readU8(reader: Reader): number {
  const at = take(reader, 1);
  return at < 0 ? 0 : reader.bytes[at];
}

function readU16(reader: Reader): number {
  const at = take(reader, 2);
  return at < 0 ? 0 : reader.bytes[at] + reader.bytes[at + 1] * 256;
}

function readS32(reader: Reader): number {
  const at = take(reader, 4);
  if (at < 0) {
    return 0;
  }
  const bytes = reader.bytes;
  const value =
    bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536 + bytes[at + 3] * 16777216;
  return value >= 2147483648 ? value - 4294967296 : value;
}

// A little-endian IEEE single, widened exactly. The course never stores
// infinities or NaN, so those mark the reader failed.
function readF32(reader: Reader): number {
  const at = take(reader, 4);
  if (at < 0) {
    return 0;
  }
  const bytes = reader.bytes;
  const high = bytes[at + 3];
  const sign = high >= 128 ? -1 : 1;
  const exponent = (high % 128) * 2 + Math.floor(bytes[at + 2] / 128);
  const mantissa = (bytes[at + 2] % 128) * 65536 + bytes[at + 1] * 256 + bytes[at];
  if (exponent === 255) {
    reader.failed = true;
    return 0;
  }
  if (exponent === 0) {
    return sign * mantissa * Math.pow(2, -149);
  }
  return sign * (1 + mantissa / 8388608) * Math.pow(2, exponent - 127);
}

function skip(reader: Reader, size: number): void {
  take(reader, size);
}

function readCount(reader: Reader, capacity: number): number {
  const count = readS32(reader);
  if (count < 0 || count > capacity) {
    reader.failed = true;
    return 0;
  }
  return count;
}

function readStringIndex(reader: Reader, course: Course): number {
  const index = readS32(reader);
  if (index < -1 || index >= course.strings.length) {
    reader.failed = true;
    return -1;
  }
  return index;
}

function readStrings(reader: Reader, course: Course): void {
  const count = readCount(reader, stringCapacity);
  for (let index = 0; index < count && !reader.failed; index++) {
    const length = readU16(reader);
    const at = take(reader, length);
    if (at < 0) {
      return;
    }
    const bytes: number[] = [];
    for (let byte = 0; byte < length; byte++) {
      bytes.push(reader.bytes[at + byte]);
    }
    const text = decodeUtf8(bytes);
    if (text === undefined) {
      reader.failed = true;
      return;
    }
    course.strings.push(text);
  }
}

function readKeySets(reader: Reader, course: Course): void {
  const sets = readCount(reader, keySetCapacity);
  for (let set = 0; set < sets && !reader.failed; set++) {
    const count = readCount(reader, keyCapacity - course.keys.length);
    if (reader.failed || count < 2) {
      reader.failed = true;
      return;
    }
    course.keySets.push({ first: course.keys.length, count: count });
    for (let index = 0; index < count; index++) {
      const t = readF32(reader);
      const cue = readStringIndex(reader, course);
      const read = readF32(reader);
      // The gaze kind, three padding bytes, the gaze yaw and pitch, then
      // the pose channels.
      skip(reader, 4 + 8 + channelCount * 4);
      course.keys.push({ t: t, cue: cue, read: read });
    }
  }
}

function skipCharacters(reader: Reader, course: Course): void {
  const characters = readCount(reader, characterCapacity);
  let images = 0;
  for (let index = 0; index < characters && !reader.failed; index++) {
    readStringIndex(reader, course);
    readStringIndex(reader, course);
    skip(reader, rigFieldCount * 4);
    const count = readCount(reader, imageCapacity - images);
    images += count;
    for (let image = 0; image < count && !reader.failed; image++) {
      readStringIndex(reader, course);
      readStringIndex(reader, course);
      skip(reader, 8 + imagePointCount * 4 + imageValueCount * 4);
    }
  }
}

export function itemSourceValid(course: Course, item: CourseItem): boolean {
  if (item.source === sourceLocked) {
    return (
      item.first === -1 &&
      item.last === -1 &&
      item.duration === 0 &&
      item.markCount === 0
    );
  }
  if (item.source === sourceKeySet) {
    return item.first >= 0 && item.first < course.keySets.length;
  }
  if (item.source !== sourceForm || course.keySets.length < 1) {
    return false;
  }
  return (
    item.first >= 0 &&
    item.last > item.first &&
    item.last < course.keySets[0].count &&
    item.scale > 0 &&
    item.hold >= 0
  );
}

function readItem(reader: Reader, course: Course): void {
  const id = readStringIndex(reader, course);
  const title = readStringIndex(reader, course);
  const version = readStringIndex(reader, course);
  const kind = readU8(reader);
  // The camera view and the mirror flag belong to the figure.
  skip(reader, 2);
  const source = readU8(reader);
  const stepWords = readU8(reader) !== 0;
  const first = readS32(reader);
  const last = readS32(reader);
  const scale = readF32(reader);
  const hold = readF32(reader);
  const duration = readF32(reader);
  const marks = readCount(reader, markCapacity - course.marks.length);
  const item: CourseItem = {
    id: id,
    title: title,
    version: version,
    kind: kind,
    source: source,
    stepWords: stepWords,
    first: first,
    last: last,
    scale: scale,
    hold: hold,
    duration: duration,
    markFirst: course.marks.length,
    markCount: marks
  };
  for (let mark = 0; mark < marks && !reader.failed; mark++) {
    const markTitle = readStringIndex(reader, course);
    const start = readF32(reader);
    const end = readF32(reader);
    course.marks.push({ title: markTitle, start: start, end: end });
  }
  if (!itemSourceValid(course, item)) {
    reader.failed = true;
  }
  course.items.push(item);
}

function readOutline(reader: Reader, course: Course): void {
  const modules = readCount(reader, moduleCapacity);
  for (let module = 0; module < modules && !reader.failed; module++) {
    const title = readStringIndex(reader, course);
    const lessons = readCount(reader, lessonCapacity - course.lessons.length);
    course.modules.push({
      title: title,
      lessonFirst: course.lessons.length,
      lessonCount: lessons
    });
    for (let lesson = 0; lesson < lessons && !reader.failed; lesson++) {
      const lessonTitle = readStringIndex(reader, course);
      const subtitle = readStringIndex(reader, course);
      const summary = readStringIndex(reader, course);
      const items = readCount(reader, itemCapacity - course.items.length);
      course.lessons.push({
        title: lessonTitle,
        subtitle: subtitle,
        summary: summary,
        itemFirst: course.items.length,
        itemCount: items
      });
      for (let item = 0; item < items && !reader.failed; item++) {
        readItem(reader, course);
      }
    }
  }
}

// Reads course.tch; a file that is cut short or does not match the layout
// gives no course.
export function parseCourse(bytes: number[]): Course | undefined {
  if (
    bytes.length < 4 ||
    bytes[0] !== 84 ||
    bytes[1] !== 67 ||
    bytes[2] !== 72 ||
    bytes[3] !== 50
  ) {
    return undefined;
  }
  const course: Course = {
    strings: [],
    keys: [],
    keySets: [],
    modules: [],
    lessons: [],
    items: [],
    marks: []
  };
  const reader: Reader = { bytes: bytes, at: 4, failed: false };
  readStrings(reader, course);
  readKeySets(reader, course);
  skipCharacters(reader, course);
  readOutline(reader, course);
  if (reader.failed || reader.at !== bytes.length) {
    return undefined;
  }
  return course;
}

let loaded: Course | undefined;
let attempted = false;

/** The bundled course, read once; undefined when it cannot be read. */
export function taiChiCourse(): Course | undefined {
  if (!attempted) {
    attempted = true;
    const bytes = decodeBase64Url(courseText, courseBytesMax);
    loaded = bytes === undefined ? undefined : parseCourse(bytes);
  }
  return loaded;
}

/** Text from the course's string table; empty for no string. */
export function courseString(course: Course, index: number): string {
  return index >= 0 && index < course.strings.length ? course.strings[index] : "";
}
