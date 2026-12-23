import { signal } from "ziran";
import { loadStream, release, type SoundLoad } from "ziran/audio/audio";
import { encodeHex } from "ziran/bytes/hex";
import { createSha256, sha256 } from "ziran/crypto/sha256";
import { importStream, poll, cancel } from "ziran/files/transfer";
import { fileLibrary, type FileReader, type Workspace } from "ziran/files/workspace";
import { practiceSettingsScope, textSetting, setTextSetting } from "./settings";
import { t } from "./locale";

// Slots 0..2 are the original Elijah_K recordings. Preserve imported indices
// when another track is removed, including references in other practices.
export const firstPersonal = 3;
export const lastPersonal = 18;
const limit = 128 * 1024 * 1024;
export const importingMusic = signal(false);
export const importError = signal(false);
let files: Workspace | undefined;
let pending:
  | {
      scope: string;
      practice: string;
      slot: number;
      file: string;
      id: number;
      label: string;
      check?: SoundLoad;
    }
  | undefined;

function library(): Workspace {
  const current = files;
  if (current !== undefined) {
    return current;
  }
  const created = fileLibrary("practice-music");
  files = created;
  return created;
}

function removeFile(name: string): void {
  try {
    library().remove(name);
  } catch {
    // It isn't there.
  }
}

function fileName(scope: string, slot: number): string {
  return sha256(scope) + "-" + String(slot);
}

function key(slot: number): string {
  return "local_track_" + String(slot);
}

export function personalTracks(): { slot: number; label: string }[] {
  const rows: { slot: number; label: string }[] = [];
  for (let slot = firstPersonal; slot <= lastPersonal; slot++) {
    const label = textSetting(key(slot), "");
    if (label) {
      rows.push({ slot, label });
    }
  }
  return rows;
}

export function personalReader(slot: number): FileReader | undefined {
  const scope = practiceSettingsScope();
  if (scope === undefined || !textSetting(key(slot), "")) {
    return undefined;
  }
  try {
    return library().open(fileName(scope, slot), limit);
  } catch {
    return undefined;
  }
}

export function beginMusicImport(practice: string, locale: number) {
  const scope = practiceSettingsScope();
  if (pending !== undefined || scope === undefined) {
    return;
  }
  let slot = firstPersonal;
  while (slot <= lastPersonal && textSetting(key(slot), "")) {
    slot++;
  }
  if (slot > lastPersonal) {
    return;
  }
  importError.value = false;
  try {
    const file = fileName(scope, slot);
    const result = importStream(
      {
        title: t(locale, "practice_music_add"),
        confirm: t(locale, "ok_button"),
        cancel: t(locale, "cancel_button"),
        types: [
          "audio/mpeg",
          "audio/flac",
          "audio/wav",
          "audio/x-wav",
          "audio/ogg",
          "audio/opus",
          "application/ogg"
        ]
      },
      library().root(),
      file,
      limit
    );
    if (result.state === "started") {
      pending = { scope, practice, slot, file, id: result.id, label: "" };
      importingMusic.value = true;
      return;
    }
  } catch {}
  importError.value = true;
}

export function cancelMusicImport() {
  const job = pending;
  pending = undefined;
  importingMusic.value = false;
  importError.value = false;
  if (job === undefined) {
    return;
  }
  if (job.id >= 0) {
    cancel(job.id);
  }
  job.check?.cancel();
  if (job.label) {
    try {
      library().remove(job.file);
    } catch {
      importError.value = true;
    }
  }
}

// Only publish the slot once the decoder accepts the selected file. A cancelled
// picker or an unsupported recording leaves the previous selection intact.
export function musicImportFrame(practice: string): number {
  const job = pending;
  if (job === undefined) {
    return -1;
  }
  if (job.scope !== practiceSettingsScope() || job.practice !== practice) {
    cancelMusicImport();
    return -1;
  }
  try {
    const validation = job.check;
    if (validation === undefined) {
      const result = poll(job.id);
      if (result.state === "pending") {
        return -1;
      }
      job.id = -1;
      if (result.state !== "done") {
        cancelMusicImport();
        importError.value = result.state !== "cancelled";
        return -1;
      }
      job.label = result.name;
      const reader = library().open(job.file, limit);
      try {
        job.check = loadStream(reader);
      } finally {
        reader.close();
      }
      return -1;
    }
    const state = validation.poll();
    if (state.state === "pending") {
      return -1;
    }
    job.check = undefined;
    if (state.state === "ready") {
      release(state.sound);
      setTextSetting(key(job.slot), job.label);
      pending = undefined;
      importingMusic.value = false;
      return job.slot;
    }
  } catch {}
  cancelMusicImport();
  importError.value = true;
  return -1;
}

export function removePersonal(slot: number): boolean {
  const scope = practiceSettingsScope();
  if (
    scope === undefined ||
    pending !== undefined ||
    slot < firstPersonal ||
    slot > lastPersonal
  ) {
    return false;
  }
  try {
    library().remove(fileName(scope, slot));
    setTextSetting(key(slot), "");
    importError.value = false;
    return true;
  } catch {
    importError.value = true;
    return false;
  }
}

export interface TrackFile {
  slot: number;
  title: string;
  root: string;
  file: string;
  size: number;
}

/** The own tracks as files, for a backup. */
export function trackFiles(): TrackFile[] {
  const scope = practiceSettingsScope();
  const tracks = scope === undefined ? [] : personalTracks();
  if (scope === undefined || tracks.length === 0) {
    return [];
  }
  const sizes = new Map(
    library()
      .list()
      .map((file) => [file.name, file.size])
  );
  const found: TrackFile[] = [];
  for (const track of tracks) {
    const file = fileName(scope, track.slot);
    const size = sizes.get(file);
    if (size !== undefined) {
      found.push({
        slot: track.slot,
        title: track.label,
        root: library().root(),
        file,
        size
      });
    }
  }
  return found;
}

function digest(file: string): string {
  const reader = library().open(file, limit);
  const hash = createSha256();
  try {
    let offset = 0;
    for (;;) {
      const bytes = reader.read(offset, 65536);
      if (bytes.length === 0) {
        return encodeHex(hash.finish());
      }
      hash.update(bytes);
      offset += bytes.length;
    }
  } finally {
    hash.close();
    reader.close();
  }
}

export interface PlacedTrack {
  slot: number;
  title: string;
  /** The file that is new here. It shows up once publishTracks names it. */
  added?: string;
}

/** Lays a track of a backup into a free slot outside of TAKEN. SAME tells whether the
    backup holds the file with this SHA-256. Undefined when all slots are full. */
export function placeTrack(
  title: string,
  size: number,
  taken: number[],
  same: (sha256: string) => boolean,
  unpack: (root: string, file: string) => void
): PlacedTrack | undefined {
  const scope = practiceSettingsScope();
  if (scope === undefined || size > limit) {
    return undefined;
  }
  for (const track of trackFiles()) {
    if (track.title === title && track.size === size && same(digest(track.file))) {
      return { slot: track.slot, title };
    }
  }
  for (let slot = firstPersonal; slot <= lastPersonal; slot++) {
    if (
      !textSetting(key(slot), "") &&
      !taken.includes(slot) &&
      pending?.slot !== slot
    ) {
      const file = fileName(scope, slot);
      // An import that ended half-way can have left a file without a title.
      removeFile(file);
      unpack(library().root(), file);
      return { slot, title, added: file };
    }
  }
  return undefined;
}

export function publishTracks(tracks: PlacedTrack[]): void {
  for (const track of tracks) {
    if (track.added !== undefined) {
      setTextSetting(key(track.slot), track.title);
    }
  }
}

export function dropTracks(tracks: PlacedTrack[]): void {
  for (const track of tracks) {
    if (track.added !== undefined) {
      removeFile(track.added);
    }
  }
}
