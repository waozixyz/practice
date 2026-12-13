import type { Resource } from "ziran";
import { native } from "ziran";
import type { FigureFrame } from "./figure";
import { decodeBase64Url } from "ziran/bytes/base64url";
import { beginBytes } from "ziran/zip/zip";
import { openPack } from "waozi/grants/grants";
import type { CatalogPack } from "waozi/grants/grants";
import { catalog, packAllowed, packStatus } from "../packs";
import { readCachedPack } from "../pack-cache";
import type { PackReadOperation } from "../pack-cache";
import previewText from "../taichi/course.txt";

// The Tai Chi course exactly as the course studio exported it (course.tch,
// layout TCH2), carried as unpadded base64url text. The practice's C natives
// read it once and keep the playing item's timeline and figure; this entry
// is their typed interface and the outline the course screens show.

const courseBytesMax = 1048576;

export const itemCapacity = 160;
export const kindLesson = 1;

export interface CourseModule {
  title: number;
  lessonFirst: number;
  lessonCount: number;
}

export interface CourseLesson {
  title: number;
  subtitle: number;
  summary: number;
  itemFirst: number;
  itemCount: number;
}

export interface CourseItem {
  id: number;
  title: number;
  version: number;
  kind: number;
  source: number;
  stepWords: boolean;
  duration: number;
  markFirst: number;
  markCount: number;
}

export interface CourseMark {
  title: number;
  start: number;
  end: number;
}

export interface CourseCharacter {
  id: string;
  name: number;
  male: boolean;
}

export interface Course {
  strings: string[];
  modules: CourseModule[];
  lessons: CourseLesson[];
  items: CourseItem[];
  marks: CourseMark[];
  characters: CourseCharacter[];
}

export interface TaiChiCourse {
  outline: () => Course;
  /** Builds the item's timeline; its duration, or -1 when it cannot play. */
  play: (item: number, owned: boolean) => number;
  /** Foundations and the first three form lessons are the free preview. */
  free: (item: number) => boolean;
  /** The string of the step words at a time of the playing item, or -1. */
  cue: (time: number) => number;
  /** The start of the cued step after or before a time, for the skips. */
  nextStep: (time: number, forward: boolean) => number;
  /** The playing item's figure pose and camera at a time, for an
      orthographic canvas of this width and height; undefined when nothing
      plays. */
  vrmFrame: (
    time: number,
    character: number,
    view: number,
    width: number,
    height: number
  ) => FigureFrame | undefined;
}

const load = native("practice.taiChiLoad") as (
  bytes: number[]
) => TaiChiCourse | undefined;

let course: TaiChiCourse | undefined;
let outline: Course | undefined;
let attempted = false;

/** The released preview contains the full outline and only the free timelines. */
export function taiChiCourse(): TaiChiCourse | undefined {
  if (!attempted) {
    attempted = true;
    const bytes = decodeBase64Url(previewText.trim(), courseBytesMax);
    course = bytes === undefined ? undefined : load(bytes);
    outline = course === undefined ? undefined : course.outline();
  }
  return course;
}

function findCoursePack(): CatalogPack | undefined {
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (pack.practice === "taichi" && pack.language === "") {
      return pack;
    }
  }
  return undefined;
}

const paidPack = findCoursePack();

export function taiChiCoursePack(): CatalogPack | undefined {
  return paidPack;
}

export function readTaiChiCourse(): PackReadOperation | undefined {
  const pack = paidPack;
  return pack !== undefined && packAllowed(pack) && packStatus(pack) === "installed"
    ? readCachedPack(pack)
    : undefined;
}

export function openTaiChiCourse(bytes: number[] | Resource): TaiChiCourse | undefined {
  const pack = paidPack;
  if (pack === undefined || !packAllowed(pack)) {
    return undefined;
  }
  const archive = openPack(bytes, pack.size, pack.sha256);
  if (archive === undefined) {
    return undefined;
  }
  const zipBytes = archive.file("assets/practices/taichi/course.zip");
  archive.close();
  if (zipBytes === undefined || zipBytes.length === 0) {
    return undefined;
  }
  const buffer = beginBytes(zipBytes.length);
  if (buffer === undefined) {
    return undefined;
  }
  if (!buffer.append(zipBytes)) {
    buffer.close();
    return undefined;
  }
  const zip = buffer.finish();
  if (zip === undefined) {
    return undefined;
  }
  try {
    const bytes = zip.readBytes("course.tch", courseBytesMax);
    return bytes.length === 0 ? undefined : load(bytes);
  } catch {
    return undefined;
  } finally {
    zip.close();
  }
}

/** The bundled course's outline; undefined when it cannot be read. */
export function taiChiOutline(): Course | undefined {
  taiChiCourse();
  return outline;
}

/** Text from the course's string table; empty for no string. */
export function courseString(outline: Course, index: number): string {
  return index >= 0 && index < outline.strings.length ? outline.strings[index] : "";
}
