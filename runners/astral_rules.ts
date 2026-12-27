import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import catalogueText from "../astral/catalogue.txt";
import elevatorText from "../astral/sessions/bruce_elevator_trance.txt";
import foundationText from "../astral/sessions/bruce_foundation_touch.txt";
import currentText from "../astral/sessions/bruce_full_body_current.txt";
import rollOutText from "../astral/sessions/bruce_roll_out_exit.txt";
import ropeText from "../astral/sessions/bruce_rope_exit.txt";
import spinText from "../astral/sessions/bruce_spin_loosening.txt";

// Astral projection's bounded sessions and their catalogue, read with the
// original rules: six practices, each a timed list of guide lines that
// starts at zero and ends after its final quiet period. Playback keeps the
// lesson position apart from the time practised, so seeking never counts
// as practice.

const cueCapacity = 32;
const textMaximum = 8192;

export interface AstralCue {
  second: number;
  key: string;
}

export interface AstralCourse {
  duration: number;
  cues: AstralCue[];
}

export interface AstralPractice {
  id: string;
  duration: number;
  titleKey: string;
  descriptionKey: string;
  guideKey: string;
}

const sessionTexts: Record<string, string> = {
  bruce_foundation_touch: foundationText,
  bruce_full_body_current: currentText,
  bruce_elevator_trance: elevatorText,
  bruce_spin_loosening: spinText,
  bruce_rope_exit: ropeText,
  bruce_roll_out_exit: rollOutText
};

function whole(value: unknown, maximum: number): number {
  if (
    typeof value !== "number" ||
    Math.floor(value) !== value ||
    value < 0 ||
    value > maximum
  ) {
    return -1;
  }
  return value;
}

function lowerWord(value: string, digits: boolean): boolean {
  if (value.length === 0 || value.length >= 64) {
    return false;
  }
  for (let at = 0; at < value.length; at++) {
    const code = value.charCodeAt(at);
    const letter = code >= 97 && code <= 122;
    const digit = code >= 48 && code <= 57;
    if (!letter && code !== 95 && !(digits && digit)) {
      return false;
    }
  }
  return true;
}

function parsed(text: string): unknown {
  if (text.length > textMaximum) {
    return undefined;
  }
  const result = parseJson(text);
  return result.ok ? result.value : undefined;
}

/** A session: schema 1, at least a minute, 2 to 32 cues starting at zero
    in rising order, each with its own astral_text_ key. */
export function parseCourse(text: string): AstralCourse | undefined {
  const value = parsed(text);
  if (!isObject(value) || value.schema !== 1) {
    return undefined;
  }
  const duration = whole(value.duration, 3600);
  const rows = value.cues;
  if (
    duration < 60 ||
    !Array.isArray(rows) ||
    rows.length < 2 ||
    rows.length > cueCapacity
  ) {
    return undefined;
  }
  const cues: AstralCue[] = [];
  let previous = -1;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!isObject(row) || typeof row.key !== "string") {
      return undefined;
    }
    const second = whole(row.second, duration - 1);
    const key = row.key;
    if (
      second <= previous ||
      (index === 0 && second !== 0) ||
      key.length <= 12 ||
      key.slice(0, 12) !== "astral_text_" ||
      !lowerWord(key, true)
    ) {
      return undefined;
    }
    for (let earlier = 0; earlier < cues.length; earlier++) {
      if (cues[earlier].key === key) {
        return undefined;
      }
    }
    cues.push({ second: second, key: key });
    previous = second;
  }
  return { duration: duration, cues: cues };
}

/** The six practices of the catalogue, or undefined when it is not
    exactly that. */
export function parseCatalogue(text: string): AstralPractice[] | undefined {
  const value = parsed(text);
  if (!isObject(value) || value.schema !== 1 || !Array.isArray(value.practices)) {
    return undefined;
  }
  const rows = value.practices;
  if (rows.length !== 6) {
    return undefined;
  }
  const practices: AstralPractice[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!isObject(row)) {
      return undefined;
    }
    const id = row.id;
    const titleKey = row.title_key;
    const descriptionKey = row.description_key;
    const guideKey = row.guide_key;
    const duration = whole(row.duration, 3600);
    if (
      typeof id !== "string" ||
      typeof titleKey !== "string" ||
      typeof descriptionKey !== "string" ||
      typeof guideKey !== "string" ||
      !lowerWord(id, true) ||
      !lowerWord(titleKey, true) ||
      !lowerWord(descriptionKey, true) ||
      !lowerWord(guideKey, true) ||
      duration < 60
    ) {
      return undefined;
    }
    for (let earlier = 0; earlier < practices.length; earlier++) {
      if (practices[earlier].id === id) {
        return undefined;
      }
    }
    practices.push({
      id: id,
      duration: duration,
      titleKey: titleKey,
      descriptionKey: descriptionKey,
      guideKey: guideKey
    });
  }
  return practices;
}

export function astralCatalogue(): AstralPractice[] | undefined {
  return parseCatalogue(catalogueText);
}

/** The practice's session, which must last exactly the catalogue's
    duration. */
export function astralCourse(practice: AstralPractice): AstralCourse | undefined {
  const text = sessionTexts[practice.id];
  if (text === undefined) {
    return undefined;
  }
  const course = parseCourse(text);
  return course !== undefined && course.duration === practice.duration
    ? course
    : undefined;
}

/** The cue playing at a whole second. */
export function cueAt(course: AstralCourse, elapsed: number): number {
  let index = 0;
  while (index + 1 < course.cues.length && course.cues[index + 1].second <= elapsed) {
    index++;
  }
  return index;
}

export interface AstralPlayback {
  // Milliseconds into the lesson, and milliseconds practised.
  position: number;
  practised: number;
}

/** Plays `milliseconds` on, stopping at the lesson's end; only the time
    actually played counts as practised. */
export function advancePlayback(
  playback: AstralPlayback,
  milliseconds: number,
  duration: number
): void {
  if (milliseconds <= 0) {
    return;
  }
  const end = duration * 1000;
  // Native frames often span a fractional number of milliseconds. Rounding
  // each delta down costs over a minute in a 40-minute lesson at 60 Hz.
  const next = Math.min(end, playback.position + milliseconds);
  playback.practised += next - playback.position;
  playback.position = next;
}

/** Moves the lesson position to a whole second within the lesson. */
export function seekPlayback(
  playback: AstralPlayback,
  second: number,
  duration: number
): void {
  const bounded = second < 0 ? 0 : second > duration ? duration : Math.floor(second);
  playback.position = bounded * 1000;
}

function twoDigits(value: number): string {
  return value < 10 ? "0" + value : "" + value;
}

/** "m:ss" for whole seconds. */
export function clockText(seconds: number): string {
  return Math.floor(seconds / 60) + ":" + twoDigits(seconds % 60);
}
