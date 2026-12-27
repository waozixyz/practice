import { native } from "ziran";
import type { Resource } from "ziran";
import taichiDefault from "./preview/taichi-en-default.bin";
import salutationDefault from "./preview/sunsalutation-en-default.bin";
import workoutDefault from "./preview/workout-default.bin";
import type { PreviewHandle } from "./preview-pack";

// Workout ships all four guide languages. Yoga and Tai Chi download their
// non-default slices through preview-pack.ts as hash-checked handles.
const read: (
  source: Resource | PreviewHandle,
  language: string,
  voice: string,
  key: string
) => number[] | undefined = native("practice.previewVoice");

export function previewClip(
  source: Resource | PreviewHandle,
  language: string,
  voice: string,
  key: string
): number[] | undefined {
  return read(source, language, voice, key);
}

export function previewVoice(
  practice: string,
  language: string,
  voice: string,
  key: string
): number[] | undefined {
  const source = practice === "workout" ? workoutDefault
    : practice === "sunsalutation" ? salutationDefault : taichiDefault;
  return read(source, language, voice, key);
}

export const previewLanguages = [
  "cs",
  "de",
  "en",
  "es",
  "fr",
  "ja",
  "ko",
  "pt",
  "ru",
  "zh"
];
