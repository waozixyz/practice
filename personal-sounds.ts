import { signal } from "ziran";
import {
  loadStream,
  release,
  play,
  stop,
  type LoadedSound,
  type SoundLoad
} from "ziran/audio/audio";
import { audioLibrary, type PlacedTrack, type TrackFile } from "./personal-audio";
import {
  numberSetting,
  practiceSettingsScope,
  setTextSetting,
  textSetting
} from "./settings";

export const cueNames = ["breath_in", "breath_out", "bell"];
export const sounds = audioLibrary(
  "practice-sounds",
  "local_sound_",
  "practice_sound_add",
  1,
  8
);
export const soundRevision = signal(0);
export const soundError = sounds.importError;
export interface PlacedSound extends PlacedTrack {
  scope: string;
  cues: string[];
}
export interface SoundFile extends TrackFile {
  cues: string[];
}

export function soundAvailable(): boolean {
  try {
    // The browser mounts private libraries directly under /ziran/libraries.
    return !sounds.library().root().startsWith("/ziran/libraries/");
  } catch {
    return false;
  }
}

// Keep new slot mappings separate from legacy indices until Breeze has copied files.
function choice(cue: string) {
  return "local_cue_" + cue;
}
export function selectedSound(cue: string): number {
  const slot = Number(textSetting(choice(cue), "0"));
  return slot >= 1 && slot <= 8 && textSetting("local_sound_" + slot, "") ? slot : 0;
}
export function selectSound(cue: string, slot: number) {
  if (
    cueNames.includes(cue) &&
    (slot === 0 || sounds.personalTracks().some((s) => s.slot === slot))
  ) {
    setTextSetting(choice(cue), String(slot));
    soundRevision.value++;
  }
}
export function soundFiles(): SoundFile[] {
  return sounds
    .trackFiles()
    .map((file) => ({
      ...file,
      cues: cueNames.filter((cue) => selectedSound(cue) === file.slot)
    }));
}
export function placeSound(
  title: string,
  size: number,
  taken: number[],
  same: (hash: string) => boolean,
  unpack: (root: string, file: string) => void
): PlacedSound | undefined {
  const scope = practiceSettingsScope();
  if (scope === undefined) return undefined;
  const placed = sounds.placeTrack(title, size, taken, same, unpack);
  return placed ? { ...placed, scope, cues: [] } : undefined;
}
export function dropSounds(items: PlacedSound[]) {
  sounds.dropTracks(items);
}
export function publishSounds(items: PlacedSound[]) {
  if (items.length === 0) return true;
  if (items.some((item) => item.scope !== practiceSettingsScope())) {
    dropSounds(items);
    return false;
  }
  sounds.publishTracks(items);
  for (const item of items) {
    for (const cue of item.cues) {
      if (!textSetting(choice(cue), "")) selectSound(cue, item.slot);
    }
  }
  soundRevision.value++;
  return true;
}

export function checkSound(item: PlacedSound): SoundLoad {
  const reader = item.added
    ? sounds.library().open(item.added, 128 * 1024 * 1024)
    : sounds.personalReader(item.slot);
  if (!reader) throw new Error("Missing sound");
  try {
    return loadStream(reader);
  } finally {
    reader.close();
  }
}

type Clip = { load?: SoundLoad; sound?: LoadedSound };
const clips = new Map<number, Clip>();
const voices = new Map<string, number>();
const waiting = new Map<string, number>();
let owner: string | undefined;

export function stopCustomCues() {
  for (const voice of voices.values()) stop(voice);
  voices.clear();
  waiting.clear();
  for (const clip of clips.values()) {
    clip.load?.cancel();
    if (clip.sound) release(clip.sound);
  }
  clips.clear();
}
function checkOwner() {
  const scope = practiceSettingsScope();
  if (scope !== owner) {
    stopCustomCues();
    owner = scope;
    soundError.value = false;
  }
}
export function removeSound(slot: number) {
  const cues = cueNames.filter((cue) => selectedSound(cue) === slot);
  stopCustomCues();
  if (!sounds.removePersonal(slot)) return false;
  for (const cue of cues) setTextSetting(choice(cue), "");
  soundRevision.value++;
  return true;
}
function prepare(slot: number) {
  if (!slot || clips.has(slot)) return;
  const reader = sounds.personalReader(slot);
  try {
    if (reader) {
      clips.set(slot, { load: loadStream(reader) });
      return;
    }
  } catch {
  } finally {
    reader?.close();
  }
  soundError.value = true;
}
export function prepareCustomCues() {
  checkOwner();
  for (const cue of cueNames) prepare(selectedSound(cue));
}
export function useCustomCue(cue: string, slot = selectedSound(cue)): boolean {
  checkOwner();
  stop(voices.get(cue) ?? 0);
  voices.delete(cue);
  waiting.delete(cue);
  if (!slot) return false;
  prepare(slot);
  const clip = clips.get(slot);
  if (clip?.sound) {
    const voice = play(clip.sound, {
      volume: numberSetting("sound_volume", 100, 0, 100) / 100
    });
    voices.set(cue, voice);
    soundError.value = !voice;
  } else if (clip?.load) waiting.set(cue, slot);
  return true;
}
export function customCueStarted(cue: string): boolean {
  return (voices.get(cue) ?? 0) > 0;
}
export function customCueFrame() {
  if (clips.size === 0) return;
  checkOwner();
  for (const [slot, clip] of clips) {
    if (!clip.load) continue;
    const state = clip.load.poll();
    if (state.state === "pending") continue;
    clip.load = undefined;
    if (state.state === "ready") clip.sound = state.sound;
    else soundError.value = true;
    for (const cue of [...cueNames, "preview"]) {
      if (waiting.get(cue) === slot) useCustomCue(cue, slot);
    }
  }
}
