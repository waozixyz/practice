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
  dropTracks,
  placeTrack,
  publishTracks,
  type PlacedTrack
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
  /** Tracks that did not fit into the 16 places. */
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
        const backup: PracticeBackup = {
          rows: saved,
          ...backupChoices(),
          music: tracks.map(({ slot, title, file, size }) => ({
            slot,
            title,
            file,
            size
          }))
        };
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
      return backup?.music.every(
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
    const placed: PlacedTrack[] = [];
    const slots = new Map<number, number>();
    let receipt: LinkReceipt | undefined;
    let state: "working" | "done" | "failed" = "working";

    function fail(): "failed" {
      state = "failed";
      added.sessions = added.workouts = added.tracks = added.skipped = 0;
      dropTracks(placed);
      return "failed";
    }
    function advance(): "working" | "done" | "failed" {
      if (!rows.current()) {
        return fail();
      }
      const track = waiting.shift();
      if (source !== undefined && track !== undefined) {
        const entry = source.folder + track.file;
        const place = placeTrack(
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
      publishTracks(placed);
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
      const tracks = backupTracks();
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
