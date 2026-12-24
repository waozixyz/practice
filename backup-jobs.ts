import {
  checkSound as libraryCheckSound,
  dropSounds as libraryDropSounds,
  placeSound as libraryPlaceSound,
  publishSounds as libraryPublishSounds,
  soundFiles as librarySoundFiles,
  type PlacedSound as StagedSound
} from "./personal-sounds";
import { release, type SoundLoad } from "ziran/audio/audio";
import { format } from "ziran/csv/csv";
import type { LinkReceipt } from "ziran/app/links";
import {
  readPracticeBackup,
  sessionTable,
  writePracticeBackup,
  type BackupTrack,
  type PracticeBackup,
  type RowPlan
} from "./backup";
import { addBackupChoices, backupChoices, backupTracks } from "./backup-settings";
import {
  dropTracks as libraryDropTracks,
  placeTrack as libraryPlaceTrack,
  publishTracks as libraryPublishTracks,
  type PlacedTrack as StagedTrack
} from "./personal-music";
import { sessionCollection } from "./sessions";
import type { PracticeRows } from "./runtime";

/** What this needs of a Writer and an Archive of ziran/zip. */
export interface BackupWriter {
  write: (root: string, name: string, entry: string) => void;
  writestr: (entry: string, data: string) => void;
}
export interface BackupArchive {
  entries: () => { name: string; size: number }[];
  readText: (entry: string, maxBytes: number) => string;
  checkEntry: (entry: string, size: number, sha256: string) => boolean;
  extract: (entry: string, root: string, name: string) => void;
}

/** Call it once per frame until it says something else than "working". */
export type BackupStep = () => "working" | "done" | "failed";

export interface PracticeAdded {
  sessions: number;
  workouts: number;
  tracks: number;
  /** Audio files that did not fit in the music or cue library. */
  skipped: number;
}

export interface PracticeBackupAccess {
  current: () => boolean;
  count: () => {
    sessions: number;
    workouts: number;
    tracks: number;
    trackBytes: number;
  };
  /** Adds Practice's files under FOLDER, a name that ends in "/". */
  write: (zip: BackupWriter, folder: string, music: boolean) => BackupStep;
  /** Undefined for damaged files. */
  read: (archive: BackupArchive, folder: string) => PracticeBackup | undefined;
  /** What an import would do here. */
  plan: (backup: PracticeBackup) => RowPlan | undefined;
  /** All or nothing. RESTORE also brings back what was deleted here since. STOP gives up
      until the sessions are being saved. */
  add: (
    backup: PracticeBackup,
    options: { restore: boolean; music?: { archive: BackupArchive; folder: string } }
  ) => { step: BackupStep; stop: () => void; added: PracticeAdded };
}

const textLimit = 32 * 1024 * 1024;

export function createPracticeBackup(rows: PracticeRows): PracticeBackupAccess {
  function write(zip: BackupWriter, folder: string, music: boolean): BackupStep {
    let state: "working" | "done" | "failed" = "working";
    let tracks: ReturnType<typeof backupTracks> | undefined;
    let next = 0;
    return () => {
      if (state !== "working") {
        return state;
      }
      if (!rows.current()) {
        state = "failed";
        return state;
      }
      if (tracks === undefined) {
        const saved = rows.read();
        if (saved === undefined) {
          state = "failed";
          return state;
        }
        tracks = music ? backupTracks() : [];
        const sounds = music ? librarySoundFiles() : [];
        const backup: PracticeBackup = {
          sounds: sounds.map(({ slot, title, size, cues }) => ({
            slot,
            title,
            size,
            cues,
            file: "sounds/" + slot
          })),
          rows: saved,
          ...backupChoices(),
          music: tracks.map(({ slot, title, file, size }) => ({
            slot,
            title,
            file,
            size
          }))
        };
        for (const from of sounds) {
          tracks.push({
            slot: from.slot,
            title: from.title,
            size: from.size,
            file: "sounds/" + from.slot,
            from
          });
        }
        for (const file of writePracticeBackup(backup)) {
          zip.writestr(folder + file.name, file.text);
        }
        zip.writestr(folder + "sessions.csv", format(sessionTable(saved), ",") + "\n");
      } else if (next < tracks.length) {
        const track = tracks[next++];
        zip.write(track.from.root, track.from.file, folder + track.file);
      } else {
        state = "done";
      }
      return state;
    };
  }

  function read(archive: BackupArchive, folder: string): PracticeBackup | undefined {
    const sizes = new Map(archive.entries().map((entry) => [entry.name, entry.size]));
    try {
      const backup = readPracticeBackup((name) =>
        sizes.has(folder + name)
          ? archive.readText(folder + name, textLimit)
          : undefined
      );
      return backup &&
        [...backup.music, ...(backup.sounds ?? [])].every(
          (track) => sizes.get(folder + track.file) === track.size
        )
        ? backup
        : undefined;
    } catch {
      return undefined;
    }
  }

  function add(
    backup: PracticeBackup,
    options: { restore: boolean; music?: { archive: BackupArchive; folder: string } }
  ) {
    const added: PracticeAdded = { sessions: 0, workouts: 0, tracks: 0, skipped: 0 };
    const source = options.music;
    const waiting: BackupTrack[] = source === undefined ? [] : [...backup.music];
    const placed: StagedTrack[] = [];
    const cues = source ? [...(backup.sounds ?? [])] : [];
    const staged: StagedSound[] = [];
    let checking: SoundLoad | undefined;
    const slots = new Map<number, number>();
    let receipt: LinkReceipt | undefined;
    let state: "working" | "done" | "failed" = "working";

    function fail(): "failed" {
      state = "failed";
      added.sessions = added.workouts = added.tracks = added.skipped = 0;
      checking?.cancel();
      libraryDropSounds(staged);
      libraryDropTracks(placed);
      return "failed";
    }
    function advance(): "working" | "done" | "failed" {
      if (!rows.current()) {
        return fail();
      }
      const track = waiting.shift();
      if (source !== undefined && track !== undefined) {
        const entry = source.folder + track.file;
        const place = libraryPlaceTrack(
          track.title,
          track.size,
          placed.map((item) => item.slot),
          (sha256) => source.archive.checkEntry(entry, track.size, sha256),
          (root, file) => source.archive.extract(entry, root, file)
        );
        if (place === undefined) {
          added.skipped++;
        } else {
          placed.push(place);
          slots.set(track.slot, place.slot);
          added.tracks += place.added === undefined ? 0 : 1;
        }
        return "working";
      }
      if (checking) {
        const result = checking.poll();
        if (result.state === "pending") return "working";
        checking = undefined;
        if (result.state !== "ready") return fail();
        release(result.sound);
      }
      const cue = cues.shift();
      if (source && cue) {
        const entry = source.folder + cue.file;
        const item = libraryPlaceSound(
          cue.title,
          cue.size,
          staged.map((s) => s.slot),
          (hash) => source.archive.checkEntry(entry, cue.size, hash),
          (root, file) => source.archive.extract(entry, root, file)
        );
        if (item) {
          item.cues = cue.cues;
          staged.push(item);
          checking = libraryCheckSound(item);
          if (item.added) added.tracks++;
        } else added.skipped++;
        return "working";
      }
      if (receipt === undefined) {
        const result = rows.add(backup.rows, options.restore);
        if (
          result.receipt.status === "unavailable" &&
          result.receipt.poll === undefined
        ) {
          // Another save is on its way; this one waits for it.
          return "working";
        }
        receipt = result.receipt;
        added.sessions =
          result.plan.added +
          result.plan.updated +
          (options.restore ? result.plan.deleted : 0);
      }
      const settled = receipt.poll === undefined ? receipt : receipt.poll();
      if (settled === undefined) {
        return "working";
      }
      if (settled.status === "conflict") {
        // Something else was saved in between: look again and merge anew.
        receipt = undefined;
        return "working";
      }
      if (settled.status !== "ok") {
        return fail();
      }
      if (!libraryPublishSounds(staged)) return fail();
      libraryPublishTracks(placed);
      added.workouts = addBackupChoices(backup, slots);
      state = "done";
      return "done";
    }
    return {
      added,
      stop: () => {
        if (state === "working" && receipt === undefined) {
          fail();
        }
      },
      step: () => {
        if (state !== "working") {
          return state;
        }
        try {
          return advance();
        } catch {
          return fail();
        }
      }
    };
  }

  return {
    current: rows.current,
    count: () => {
      const tracks = [...backupTracks(), ...librarySoundFiles()];
      return {
        sessions: (rows.read() ?? []).filter(
          (row) => row.collection === sessionCollection
        ).length,
        workouts: backupChoices().workouts.length,
        tracks: tracks.length,
        trackBytes: tracks.reduce((sum, track) => sum + track.size, 0)
      };
    },
    write,
    read,
    plan: (backup) => rows.plan(backup.rows),
    add
  };
}
export const checkSound = libraryCheckSound;
export const dropSounds = libraryDropSounds;
export const placeSound = libraryPlaceSound;
export const publishSounds = libraryPublishSounds;
export const soundFiles = librarySoundFiles;
export const dropTracks = libraryDropTracks;
export const placeTrack = libraryPlaceTrack;
export const publishTracks = libraryPublishTracks;
export { trackFiles } from "./personal-music";
export type { SoundFile, PlacedSound } from "./personal-sounds";
export type { TrackFile, PlacedTrack } from "./personal-music";
