import { signal } from "ziran";
import { languageCodes } from "ziran/i18n/languages";
import {
  load,
  play,
  stop,
  pause,
  resume,
  release,
  isPlaying,
  duration,
  setVolume
} from "ziran/audio/audio";
import type { LoadedSound, LoadResult } from "ziran/audio/audio";
import type { CatalogPack, PackArchive } from "waozi/grants/grants";
import {
  catalog,
  markPackUnreadable,
  packAllowed,
  packStatus,
  packsChanged
} from "./packs";
import { readCachedPack } from "./pack-cache";
import type { PackReadOperation } from "./pack-cache";
import { flagSetting, numberSetting, textSetting } from "./settings";
import { previewVoice } from "./content/preview";

let locale = 0;
let selected: CatalogPack | undefined;
let archive: PackArchive | undefined;
let reading: PackReadOperation | undefined;
let decoding: { poll: () => LoadResult; cancel: () => void } | undefined;
let sound: LoadedSound | undefined;
let voice = 0;
let requested = "";
let held = false;
let observed = -1;
let allotted = 0;
let breathKey = "";
let bundledPractice = "";
let previewLanguage = "";
let previewChoice = "";
export const narrationNotice = signal("");

export function narrationPack(practice: string): CatalogPack | undefined {
  const language = languageCodes[locale] ?? "";
  const preferredVoice = textSetting("voice_" + practice, "");
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (
      pack.practice === practice &&
      pack.language !== "" &&
      pack.language === language &&
      pack.voice === preferredVoice
    ) {
      return pack;
    }
  }
  return undefined;
}

function stopClip(): void {
  stop(voice);
  voice = 0;
  decoding?.cancel();
  decoding = undefined;
  if (sound !== undefined) {
    release(sound);
  }
  sound = undefined;
}

export function stopNarration(): void {
  stopClip();
  reading?.cancel();
  reading = undefined;
  selected = undefined;
  archive?.close();
  archive = undefined;
  requested = "";
  held = false;
  bundledPractice = "";
  previewLanguage = "";
  previewChoice = "";
  narrationNotice.value = "";
}

export function pauseNarration(): void {
  held = true;
  pause(voice);
}

export function resumeNarration(): void {
  held = false;
  resume(voice);
}

function decode(): void {
  if (selected === undefined || archive === undefined || requested === "") {
    return;
  }
  const path =
    "assets/practices/" +
    selected.practice +
    (selected.voice === "male" ? "/voice-male/" : "/voice/") +
    selected.language +
    "/" +
    requested +
    ".ogg";
  const bytes = archive.file(path);
  requested = "";
  if (bytes === undefined) {
    narrationNotice.value = "practice_voice_missing";
    return;
  }
  decoding = load(bytes);
}

/** Replaces the previous guide line, as the released voice player does. */
export function say(
  practice: string,
  key: string,
  seconds = 0,
  shortBreath = "",
  freeTaiChiItem = false
): void {
  stopClip();
  requested = "";
  if (!flagSetting("voice_narration_enabled", true)) {
    return;
  }
  // Cue keys come from the bundled courses, never a path supplied by a pack.
  if (
    key.length === 0 ||
    key.length > 128 ||
    key.includes("/") ||
    key.includes(".") ||
    key.includes("\\")
  ) {
    narrationNotice.value = "practice_pack_failed";
    return;
  }
  if (practice === "sunsalutation" || (practice === "taichi" && freeTaiChiItem)) {
    const language = languageCodes[locale] ?? "";
    const choice = textSetting("voice_" + practice, "");
    const clip = previewVoice(practice, language, choice, key);
    if (clip !== undefined) {
      reading?.cancel();
      reading = undefined;
      selected = undefined;
      archive?.close();
      archive = undefined;
      bundledPractice = practice;
      previewLanguage = language;
      previewChoice = choice;
      allotted = seconds;
      breathKey = shortBreath;
      narrationNotice.value = "";
      decoding = load(clip);
      return;
    }
    if (practice === "sunsalutation") {
      narrationNotice.value = "practice_voice_missing";
      return;
    }
  }
  bundledPractice = "";
  previewLanguage = "";
  previewChoice = "";
  const pack = narrationPack(practice);
  if (pack === undefined || !packAllowed(pack) || packStatus(pack) !== "installed") {
    narrationNotice.value = "practice_voice_missing";
    return;
  }
  narrationNotice.value = "";
  requested = key;
  allotted = seconds;
  breathKey = shortBreath;
  if (selected?.sha256 !== pack.sha256) {
    reading?.cancel();
    archive?.close();
    archive = undefined;
    selected = pack;
    reading = readCachedPack(pack);
  }
  decode();
}

export function narrationFrame(language: number): boolean {
  locale = language;
  if (
    voice === 0 &&
    decoding === undefined &&
    reading === undefined &&
    selected === undefined &&
    previewLanguage === ""
  ) {
    return false;
  }
  const volume = numberSetting("sound_volume", 100, 0, 100) / 100;
  if (voice !== 0) {
    setVolume(voice, volume);
  }
  if (
    previewLanguage !== "" &&
    (previewLanguage !== (languageCodes[locale] ?? "") ||
      previewChoice !== textSetting("voice_" + bundledPractice, "") ||
      !flagSetting("voice_narration_enabled", true))
  ) {
    stopNarration();
    return true;
  }
  if (
    selected !== undefined &&
    (!packAllowed(selected) ||
      narrationPack(selected.practice)?.sha256 !== selected.sha256 ||
      !flagSetting("voice_narration_enabled", true))
  ) {
    stopNarration();
    return true;
  }
  if (observed !== packsChanged.value) {
    observed = packsChanged.value;
    if (selected !== undefined && packStatus(selected) !== "installed") {
      stopNarration();
      return true;
    }
  }
  if (reading !== undefined) {
    const result = reading.poll();
    if (result.state === "pending") {
      return false;
    }
    reading = undefined;
    const pack = selected;
    if (result.state === "ready" && pack === undefined) {
      result.archive.close();
    }
    archive =
      result.state === "ready" && pack !== undefined ? result.archive : undefined;
    if (archive === undefined) {
      if (pack !== undefined) {
        markPackUnreadable(pack);
      }
      stopNarration();
      narrationNotice.value = "practice_pack_failed";
      return true;
    }
    decode();
  }
  if (decoding !== undefined) {
    const result = decoding.poll();
    if (result.state === "pending") {
      return false;
    }
    decoding = undefined;
    if (result.state === "failed") {
      narrationNotice.value = "practice_voice_failed";
    } else {
      if (allotted > 0 && breathKey !== "" && duration(result.sound) > allotted) {
        release(result.sound);
        if (bundledPractice !== "") {
          say(bundledPractice, breathKey);
        } else {
          requested = breathKey;
          breathKey = "";
          decode();
        }
        return true;
      }
      sound = result.sound;
      voice = play(sound, { volume });
      if (voice === 0) {
        narrationNotice.value = "practice_voice_failed";
        release(sound);
        sound = undefined;
      } else if (held) {
        pause(voice);
      }
    }
    return true;
  }
  if (voice !== 0 && !held && !isPlaying(voice)) {
    stopClip();
  }
  return false;
}
