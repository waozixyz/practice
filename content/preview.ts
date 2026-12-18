import { native } from "ziran";
import type { Resource } from "ziran";
import taichiDefault from "./preview/taichi-en-default.bin";
import salutationDefault from "./preview/sunsalutation-en-default.bin";
import type { PreviewHandle } from "./preview-pack";

// Only the default language and voice ship in the image. Every other slice
// downloads on first use through content/preview-pack.ts and arrives here as
// an assembled, hash-checked handle instead of a bundled resource.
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
  return read(
    practice === "sunsalutation" ? salutationDefault : taichiDefault,
    language,
    voice,
    key
  );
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
