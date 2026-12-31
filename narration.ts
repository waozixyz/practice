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
  downloadPack,
  packBusy,
  markPackUnreadable,
  packAllowed,
  packStatus,
  packsChanged
} from "./packs";
import { readCachedPack } from "./pack-cache";
import type { PackReadOperation } from "./pack-cache";
import {
  practiceSettingsScope,
  flagSetting,
  numberSetting,
  textSetting
} from "./settings";
import { previewClip, previewVoice } from "./content/preview";
import {
  previewBusy,
  previewPack,
  previewStatus,
  readPreview,
  startPreviewDownload
} from "./content/preview-pack";
import type { PreviewHandle, PreviewReadOperation } from "./content/preview-pack";

let locale = 0;
let selected: CatalogPack | undefined;
let archive: PackArchive | undefined;
let reading: PackReadOperation | undefined;
let decoding: { poll: () => LoadResult; cancel: () => void } | undefined;
let sound: LoadedSound | undefined;
let voice = 0;
let appliedVolume = 0;
let requested = "";
let held = false;
let observed = -1;
let allotted = 0;
let breathKey = "";
let bundledPractice = "";
let previewLanguage = "";
let previewChoice = "";
let sliceHandle: PreviewHandle | undefined;
let sliceFor: CatalogPack | undefined;
let sliceReading: PreviewReadOperation | undefined;
let sliceWaiting: CatalogPack | undefined;
let sliceKey = "";
export const narrationNotice = signal("");

export function narrationFramePending(): boolean {
  return (
    reading !== undefined ||
    decoding !== undefined ||
    voice > 0 ||
    sliceReading !== undefined ||
    sliceWaiting !== undefined
  );
}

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

// Resolve just the current language on a change. The pack manager allows one
// transfer at a time, and failed transfers stay available for manual retry.
let voiceLanguage = "";
let voices: CatalogPack[] = [];
let nextVoiceCheck = 0;

export function prepareNarration(language: number, time: number): boolean {
  const code = languageCodes[language] ?? "";
  if (code !== voiceLanguage) {
    voiceLanguage = code;
    voices = [];
    for (const pack of catalog) {
      if (code !== "" && pack.language === code &&
          pack.practice !== "sunsalutation" && pack.practice !== "workout") {
        voices.push(pack);
      }
    }
    nextVoiceCheck = 0;
  }
  if (packBusy.value || time < nextVoiceCheck || voices.length === 0) {
    return false;
  }
  nextVoiceCheck = time + 1000;
  if (
    practiceSettingsScope() === undefined ||
    !flagSetting("voice_narration_enabled", true)
  ) {
    return false;
  }
  for (const pack of voices) {
    if (
      packStatus(pack) === "missing" &&
      packAllowed(pack) &&
      pack.voice === textSetting("voice_" + pack.practice, "")
    ) {
      downloadPack(pack);
      return true;
    }
  }
  return false;
}

function stopClip(): void {
  if (voice !== 0) stop(voice);
  voice = 0;
  decoding?.cancel();
  decoding = undefined;
  if (sound !== undefined) {
    release(sound);
  }
  sound = undefined;
}

function closeArchive(): void {
  reading?.cancel();
  reading = undefined;
  selected = undefined;
  archive?.close();
  archive = undefined;
}

export function stopNarration(): void {
  stopClip();
  closeArchive();
  requested = "";
  held = false;
  bundledPractice = "";
  previewLanguage = "";
  previewChoice = "";
  sliceReading?.cancel();
  sliceReading = undefined;
  sliceWaiting = undefined;
  sliceHandle?.close();
  sliceHandle = undefined;
  sliceFor = undefined;
  sliceKey = "";
  narrationNotice.value = "";
}

export function pauseNarration(): void {
  if (held) return;
  held = true;
  if (voice !== 0) pause(voice);
}

export function resumeNarration(): void {
  if (!held) return;
  held = false;
  if (voice !== 0) resume(voice);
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

/** One cue from an assembled downloaded slice, in C. */
function decodeSlice(): void {
  if (sliceHandle === undefined || sliceKey === "") {
    return;
  }
  const clip = previewClip(sliceHandle, previewLanguage, previewChoice, sliceKey);
  sliceKey = "";
  if (clip === undefined) {
    narrationNotice.value = "practice_voice_missing";
    return;
  }
  decoding = load(clip);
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
  // Never finish the previous voice read using the new cue’s pack and key.
  sliceReading?.cancel();
  sliceReading = undefined;
  sliceWaiting = undefined;
  sliceKey = "";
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
  if (practice === "workout" || practice === "sunsalutation" || (practice === "taichi" && freeTaiChiItem)) {
    const language = languageCodes[locale] ?? "";
    const choice = textSetting("voice_" + practice, "");
    const bundled = practice === "workout" || (language === "en" && choice === "");
    if (bundled) {
      const clip = previewVoice(practice, language, choice, key);
      if (clip !== undefined) {
        closeArchive();
        bundledPractice = practice;
        previewLanguage = language;
        previewChoice = choice;
        allotted = seconds;
        breathKey = shortBreath;
        narrationNotice.value = "";
        decoding = load(clip);
        return;
      }
    } else {
      const pack = previewPack(practice, language, choice);
      if (pack !== undefined) {
        closeArchive();
        bundledPractice = practice;
        previewLanguage = language;
        previewChoice = choice;
        allotted = seconds;
        breathKey = shortBreath;
        sliceKey = key;
        if (sliceHandle !== undefined && sliceFor?.sha256 === pack.sha256) {
          narrationNotice.value = "";
          decodeSlice();
          return;
        }
        const status = previewStatus(pack);
        if (status === "installed") {
          sliceReading = readPreview(pack);
          narrationNotice.value = "";
          return;
        }
        if (status === "missing" && !previewBusy.value) {
          startPreviewDownload(pack);
        }
        narrationNotice.value = "";
        sliceWaiting = pack;
        return;
      }
    }
    if (practice === "workout" || practice === "sunsalutation") {
      // Keep the exercise heading clear for languages without a guide.
      const unselected = practice === "workout" && textSetting("voice_workout", "unset") === "unset";
      narrationNotice.value = unselected ? "" : "practice_voice_missing";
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
    sliceReading === undefined &&
    sliceHandle === undefined &&
    sliceWaiting === undefined &&
    previewLanguage === ""
  ) {
    return false;
  }
  const volume = numberSetting("sound_volume", 100, 0, 100) / 100;
  if (voice !== 0 && appliedVolume !== volume) {
    appliedVolume = volume;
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
  // The cache scan or another download may still have been pending at Start.
  // Retry only a missing slice. A failed transfer needs an explicit retry.
  if (sliceWaiting !== undefined) {
    const pack = sliceWaiting;
    const status = previewStatus(pack);
    if (status === "failed") {
      stopNarration();
      narrationNotice.value = "practice_pack_failed";
      return true;
    }
    if (status === "missing" && !previewBusy.value) {
      startPreviewDownload(pack);
    } else if (status === "installed") {
      sliceWaiting = undefined;
      sliceReading = readPreview(pack);
      narrationNotice.value = "";
    }
  }
  if (sliceReading !== undefined) {
    const result = sliceReading.poll();
    if (result.state === "pending") {
      return false;
    }
    sliceReading = undefined;
    if (result.state === "ready") {
      sliceHandle?.close();
      sliceHandle = result.handle;
      sliceFor = previewPack(bundledPractice, previewLanguage, previewChoice);
      decodeSlice();
    } else {
      stopNarration();
      narrationNotice.value = "practice_pack_failed";
      return true;
    }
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
      appliedVolume = volume;
      if (voice === 0) {
        narrationNotice.value = "practice_voice_failed";
        release(sound);
        sound = undefined;
      } else {
        if (held) pause(voice);
        // Playback has no visual state. Only an error needs a new notice.
        return false;
      }
    }
    return true;
  }
  if (voice !== 0 && !held && !isPlaying(voice)) {
    stopClip();
  }
  return false;
}
