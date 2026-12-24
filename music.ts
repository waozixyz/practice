import { signal } from "ziran";
import {
  loadStream,
  play,
  pause,
  resume,
  stop,
  release,
  setVolume,
  isPlaying
} from "ziran/audio/audio";
import type { LoadedSound, SoundLoad } from "ziran/audio/audio";
import { numberSetting, setNumberSetting, practiceSettingsScope, restoreMusicSlot } from "./settings";
import {
  closeMusicArchive,
  musicLibraryStatus,
  musicTrackReader
} from "./music-library";

import {
  firstPersonal,
  lastPersonal,
  personalReader,
  removePersonal
} from "./personal-music";

const practices = [
  "whm",
  "meditation",
  "sunsalutation",
  "patterns",
  "taichi",
  "astral_projection",
  "workout"
];
const keys = ["wim_hof", "meditation", "sun_salutation", "3", "tai_chi", "5", "6"];
export const musicNotice = signal("");
export const musicPreferenceChanged = signal(0);
let selected = -1;
let target = "";
let scope: string | undefined;
let decoding: SoundLoad | undefined;
let sound: LoadedSound | undefined;
let voice = 0;
let held = false;
let attempted = false;
let volume = -1;

// Read the state already resolved by sessionMusic; never re-read preferences
// merely to decide whether the host can wait for its next service poll.
export function musicFramePending(): boolean {
  return (
    target === "" ||
    decoding !== undefined ||
    (voice > 0 && !held) ||
    (selected >= 0 &&
      sound === undefined &&
      !attempted &&
      (selected >= firstPersonal || musicLibraryStatus.value === "installed"))
  );
}

function indexFor(practice: string): number {
  for (let i = 0; i < practices.length; i++) {
    if (practices[i] === practice) {
      return i;
    }
  }
  return -1;
}

export function selectedMusic(practice: string): number {
  const index = indexFor(practice);
  if (index < 0) {
    return -1;
  }
  const mask = numberSetting("practice_music_mask", 2, 0, 127);
  return (mask & (1 << index)) === 0
    ? -1
    : numberSetting(
        "practice_music_track_" + keys[index],
        index === 1 ? 0 : -1,
        -1,
        18
      );
}

// Import changes slot numbers only. Keep the separate music enable mask intact.
export function restoreLegacyMusic(practice: string, track: number): void {
  const index = indexFor(practice);
  if (index >= 0 && (track === -1 || (track >= firstPersonal && track <= lastPersonal))) {
    restoreMusicSlot("practice_music_track_" + keys[index], track);
    musicPreferenceChanged.value++;
  }
}

export function chooseMusic(practice: string, track: number): void {
  const index = indexFor(practice);
  if (index < 0 || track < -1 || track > lastPersonal) {
    return;
  }
  setNumberSetting("practice_music_track_" + keys[index], track, -1, lastPersonal);
  const mask = numberSetting("practice_music_mask", 2, 0, 127);
  setNumberSetting(
    "practice_music_mask",
    track < 0 ? mask & ~(1 << index) : mask | (1 << index),
    0,
    127
  );
  musicPreferenceChanged.value++;
  stopMusic();
}

export function deletePersonalMusic(track: number): void {
  stopMusic();
  if (removePersonal(track)) {
    for (const practice of practices) {
      if (selectedMusic(practice) === track) {
        chooseMusic(practice, -1);
      }
    }
    musicPreferenceChanged.value++;
  }
}

export function stopMusic(): void {
  if (voice > 0) {
    stop(voice);
  }
  voice = 0;
  decoding?.cancel();
  decoding = undefined;
  if (sound !== undefined) {
    release(sound);
  }
  sound = undefined;
  closeMusicArchive();
  selected = -1;
  target = "";
  attempted = false;
  held = false;
  musicNotice.value = "";
}

/** Called by the active runner, including its pause and exit-dialog states. */
export function sessionMusic(
  practice: string,
  active: boolean,
  paused: boolean,
  compact = false
): void {
  syncSessionMusic(practice, active, paused, compact);
}

// Keep the frame loop on fixed-arity calls so ZX can pass arguments in place.
export function syncSessionMusic(
  practice: string,
  active: boolean,
  paused: boolean,
  compact: boolean
): void {
  if (!active) {
    stopMusic();
    return;
  }
  // PiP has no track selector. A selection change calls stopMusic(), which
  // clears target. Active tracks still pump their decoder and playback here.
  if (compact && target === practice && selected < 0) {
    return;
  }
  const next = selectedMusic(practice);
  const currentScope = practiceSettingsScope();
  if (next !== selected || target !== practice || scope !== currentScope) {
    stopMusic();
    selected = next;
    target = practice;
    scope = currentScope;
  }
  if (held !== paused) {
    held = paused;
    if (held) {
      pause(voice);
    } else {
      resume(voice);
    }
  }
  if (selected < 0) {
    return;
  }
  const personal = selected >= firstPersonal;
  if (!personal && musicLibraryStatus.value !== "installed") {
    musicNotice.value =
      musicLibraryStatus.value === "failed"
        ? "practice_music_failed"
        : "practice_music_missing";
    return;
  }
  const nextVolume = numberSetting("music_volume", 50, 0, 100) / 100;
  if (nextVolume !== volume) {
    volume = nextVolume;
    setVolume(voice, volume);
  }
  if (sound === undefined && decoding === undefined && !attempted) {
    const reader = personal ? personalReader(selected) : musicTrackReader(selected);
    if (reader === undefined) {
      if (personal) {
        musicNotice.value = "practice_music_failed";
        attempted = true;
      }
      return;
    }
    try {
      decoding = loadStream(reader);
    } finally {
      reader.close();
    }
    attempted = true;
    closeMusicArchive();
  }
  if (decoding !== undefined) {
    const result = decoding.poll();
    if (result.state === "pending") {
      return;
    }
    decoding = undefined;
    if (result.state === "failed") {
      musicNotice.value = "practice_music_failed";
      return;
    }
    sound = result.sound;
  }
  if (sound !== undefined && voice === 0 && !held) {
    voice = play(sound, { loop: true, volume: nextVolume });
    if (voice === 0) {
      release(sound);
      sound = undefined;
      musicNotice.value = "practice_music_failed";
    } else {
      musicNotice.value = "";
    }
  } else if (sound !== undefined && voice > 0 && !held && !isPlaying(voice)) {
    release(sound);
    sound = undefined;
    voice = 0;
    musicNotice.value = "practice_music_failed";
  }
}
