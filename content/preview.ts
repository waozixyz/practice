import { native } from "ziran";
import type { Resource } from "ziran";
import salutation from "./salutation-voices.bin";
import voices from "./taichi-preview.bin";

const read: (
  resource: Resource,
  language: string,
  voice: string,
  key: string
) => number[] | undefined = native("practice.previewVoice");

export function previewVoice(
  practice: string,
  language: string,
  voice: string,
  key: string
): number[] | undefined {
  return read(practice === "sunsalutation" ? salutation : voices, language, voice, key);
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
