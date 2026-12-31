import { parseJson } from "ziran";
import { copyObject, isObject } from "ziran/json/json";
import { orderedIndices } from "ziran/records/order";
import type { RemoteWrite } from "ziran/sync/inbox";
import { formatUtc } from "ziran/time/utc";
import {
  achievementAlertsKey,
  awardPrefix,
  earlierPracticeAward,
  newAchievementAlerts,
  newPracticeAward,
  practiceAwardsCollection,
  readAchievementAlerts,
  readPracticeAward
} from "./award-records";
import { readSession, sessionCollection } from "./sessions";

// Everything Practice puts into a backup and takes out of one. Breeze packs the files.

const lastSecond = 253402300799;
const names = [
  "wim_hof",
  "meditation",
  "sun_salutation",
  "patterns",
  "tai_chi",
  "astral_projection",
  "workout"
];

/** Settings a person makes. Own music and workouts have their own places. */
export const backupSettings = [
  "astral_practice",
  "breathing_skins_v1",
  "simple_banners_v1",
  "breathing_stars_v1",
  "exercise_type",
  "meditation_bell",
  "meditation_custom_minutes",
  "meditation_custom_mode",
  "meditation_extend",
  "meditation_minutes",
  "meditation_overtime",
  "music_volume",
  "patterns_custom_0",
  "patterns_custom_1",
  "patterns_custom_2",
  "patterns_custom_3",
  "patterns_hold_cue",
  "patterns_minutes",
  "patterns_preset",
  "patterns_timer_box",
  "patterns_timer_478",
  "patterns_timer_coherent",
  "patterns_timer_extended",
  "patterns_timer_custom",
  "picture_in_picture",
  "play_in_background",
  "show_playback_controls",
  "sound_volume",
  "sun_background",
  "sun_character",
  "sun_end",
  "sun_rounds",
  "sun_start",
  "taichi_background",
  "taichi_character",
  "taichi_item",
  "taichi_progress",
  "taichi_view",
  "voice_narration_enabled",
  "voice_whm",
  "voice_meditation",
  "voice_sunsalutation",
  "voice_patterns",
  "voice_taichi",
  "voice_astral_projection",
  "voice_workout",
  "whm_breaths",
  "whm_double_tap",
  "whm_in_out",
  "whm_pause",
  "whm_progressive",
  "whm_reminder",
  "whm_rounds",
  "whm_speed",
  "whm_start_speed",
  "workout_background",
  "workout_character",
  "workout_routine"
];
export const musicMask = "practice_music_mask";
/** The chosen track of each practice, in the order of the bits of the mask. */
export const musicChoices = [
  "wim_hof",
  "meditation",
  "sun_salutation",
  "3",
  "tai_chi",
  "5",
  "6"
].map((key) => "practice_music_track_" + key);

export interface BackupTrack {
  slot: number;
  title: string;
  /** The file inside Practice's folder of the backup. */
  file: string;
  size: number;
}

export interface BackupSound extends BackupTrack {
  cues: string[];
}

export interface PracticeBackup {
  rows: RemoteWrite[];
  settings: Record<string, string>;
  home: string[];
  workouts: string[];
  music: BackupTrack[];
  sounds?: BackupSound[];
}

export interface RowPlan {
  /** Entries that are not here yet. */
  added: number;
  /** Entries whose version in the backup is newer. */
  updated: number;
  /** Entries that were deleted here since. */
  deleted: number;
}

export interface RowMerge extends RowPlan {
  rows: Record<string, RemoteWrite>;
  awards: Record<string, RemoteWrite>;
  outgoing: RemoteWrite[];
}

function restamped(row: RemoteWrite, stamp: number): RemoteWrite | undefined {
  const parsed = parseJson(row.document);
  if (!parsed.ok || !isObject(parsed.value)) {
    return undefined;
  }
  const document = copyObject(parsed.value);
  document.updated_at = formatUtc(stamp * 1000);
  return {
    collection: row.collection,
    id: row.id,
    document: JSON.stringify(document),
    updated_at: stamp * 1000,
    deleted_at: 0
  };
}

/** Checked live rows of a backup onto the rows that are here. The newer version of an
    entry wins. What was deleted here since comes back only with RESTORE, as a change of
    now. An award keeps its earliest day. */
export function mergeBackupRows(
  hereRows: Record<string, RemoteWrite>,
  hereAwards: Record<string, RemoteWrite>,
  incoming: RemoteWrite[],
  restore: boolean,
  now: number
): RowMerge | undefined {
  const rows = copyObject(hereRows) as Record<string, RemoteWrite>;
  const awards = copyObject(hereAwards) as Record<string, RemoteWrite>;
  const outgoing: RemoteWrite[] = [];
  let added = 0,
    updated = 0,
    deleted = 0;
  for (const row of incoming) {
    const key = "$" + row.id;
    if (row.collection === practiceAwardsCollection) {
      const previous = awards[key];
      if (row.id !== achievementAlertsKey) {
        const award = readPracticeAward(row.id, row.document);
        const existing =
          previous === undefined
            ? undefined
            : readPracticeAward(row.id, previous.document);
        if (
          award === undefined ||
          (existing !== undefined && !earlierPracticeAward(award, existing))
        ) {
          continue;
        }
      } else if (previous !== undefined && previous.updated_at >= row.updated_at) {
        continue;
      }
      awards[key] = row;
      outgoing.push(row);
      continue;
    }
    const previous = rows[key];
    if (previous === undefined) {
      added++;
    } else if (previous.updated_at < row.updated_at) {
      updated++;
    } else {
      if (previous.deleted_at === 0) {
        continue;
      }
      deleted++;
      if (!restore) {
        continue;
      }
      const stamp = Math.max(now, Math.floor(previous.updated_at / 1000) + 1);
      const again = stamp > lastSecond ? undefined : restamped(row, stamp);
      if (again === undefined) {
        return undefined;
      }
      rows[key] = again;
      outgoing.push(again);
      continue;
    }
    rows[key] = row;
    outgoing.push(row);
  }
  return { added, updated, deleted, rows, awards, outgoing };
}

function pretty(value: Record<string, unknown>): string {
  return JSON.stringify(value, undefined, 2) + "\n";
}

function byTime(rows: RemoteWrite[]): RemoteWrite[] {
  const keys = rows.map((row) => {
    const session = readSession(row.id, row.document);
    return session === undefined
      ? ""
      : String(session.local_date) +
          String(1000000000000 + session.started_at) +
          "\0" +
          row.id;
  });
  return orderedIndices(keys).map((index) => rows[index]);
}

/** The files of Practice's folder, except for the tracks themselves. */
export function writePracticeBackup(
  backup: PracticeBackup
): { name: string; text: string }[] {
  const sessions: unknown[] = [];
  const awards: unknown[] = [];
  let notices: unknown;
  for (const row of byTime(
    backup.rows.filter((row) => row.collection === sessionCollection)
  )) {
    const session = parseJson(row.document).value;
    sessions.push({
      id: row.id,
      practice: isObject(session) ? (names[Number(session.activity)] ?? "") : "",
      updated_at: row.updated_at,
      session
    });
  }
  for (const row of backup.rows) {
    if (row.collection !== practiceAwardsCollection) {
      continue;
    }
    if (row.id === achievementAlertsKey) {
      notices = {
        on: readAchievementAlerts(row.document) === true,
        updated_at: row.updated_at
      };
      continue;
    }
    const award = readPracticeAward(row.id, row.document);
    if (award !== undefined) {
      awards.push({
        id: row.id.slice(awardPrefix.length),
        earned: award.earned,
        day: award.day,
        updated_at: row.updated_at
      });
    }
  }
  const files = [
    { name: "sessions.json", text: pretty({ version: 1, sessions }) },
    { name: "awards.json", text: pretty({ version: 1, awards, notices }) },
    {
      name: "settings.json",
      text: pretty({
        version: 1,
        settings: backup.settings,
        home: backup.home,
        workouts: backup.workouts.map((plan) => ({ name: plan.split("\n")[1], plan }))
      })
    }
  ];
  if (backup.sounds?.length) {
    files.push({
      name: "sounds.json",
      text: pretty({ version: 1, sounds: backup.sounds })
    });
  }
  if (backup.music.length > 0) {
    files.push({
      name: "music.json",
      text: pretty({ version: 1, tracks: backup.music })
    });
  }
  return files;
}

/** The sessions as in the CSV of earlier versions. Text that a spreadsheet would run as
    a formula gets an apostrophe. */
export function sessionTable(rows: RemoteWrite[]): string[][] {
  const table = [
    ["date", "practice", "source", "rounds", "total_hold_seconds", "meditation_seconds"]
  ];
  for (const row of byTime(
    rows.filter((row) => row.collection === sessionCollection)
  )) {
    const session = readSession(row.id, row.document);
    if (session !== undefined) {
      const source = session.source ?? "";
      table.push([
        String(session.local_date),
        names[session.activity] ?? "other",
        "=+-@\t\r".includes(source.charAt(0)) && source !== "" ? "'" + source : source,
        String(session.rounds.length),
        String(session.rounds.reduce((sum, seconds) => sum + seconds, 0)),
        String(session.activity === 1 ? session.details.duration_seconds : 0)
      ]);
    }
  }
  return table;
}

function integer(value: unknown, most: number): value is number {
  return (
    typeof value === "number" &&
    value >= 0 &&
    value <= most &&
    Math.floor(value) === value
  );
}

function entries(text: string | undefined, name: string): unknown[] | undefined {
  if (text === undefined) {
    return [];
  }
  const parsed = parseJson(text);
  const root = parsed.ok ? parsed.value : undefined;
  const list = isObject(root) && root.version === 1 ? root[name] : undefined;
  return Array.isArray(list) ? list : undefined;
}

/** Checks the files of a backup. Undefined for a damaged one; what this version doesn't
    know is left out. */
export function readPracticeBackup(
  file: (name: string) => string | undefined
): PracticeBackup | undefined {
  const sessions = entries(file("sessions.json"), "sessions");
  const awards = entries(file("awards.json"), "awards");
  const settingsText = file("settings.json");
  const workouts = entries(settingsText, "workouts");
  const sounds = entries(file("sounds.json"), "sounds");
  const tracks = entries(file("music.json"), "tracks");
  if (
    sessions === undefined ||
    awards === undefined ||
    workouts === undefined ||
    sounds === undefined ||
    sounds.length > 8 ||
    tracks === undefined
  ) {
    return undefined;
  }
  const backup: PracticeBackup = {
    rows: [],
    settings: {},
    home: [],
    workouts: [],
    music: []
  };
  const seen = new Set<string>();
  for (const entry of sessions) {
    if (
      !isObject(entry) ||
      typeof entry.id !== "string" ||
      !integer(entry.updated_at, lastSecond * 1000 + 999) ||
      entry.updated_at === 0 ||
      !isObject(entry.session) ||
      seen.has(entry.id)
    ) {
      return undefined;
    }
    const document = JSON.stringify(entry.session);
    if (readSession(entry.id, document) === undefined) {
      return undefined;
    }
    seen.add(entry.id);
    backup.rows.push({
      collection: sessionCollection,
      id: entry.id,
      document,
      updated_at: entry.updated_at,
      deleted_at: 0
    });
  }
  for (const entry of awards) {
    if (
      !isObject(entry) ||
      typeof entry.id !== "string" ||
      !integer(entry.earned, lastSecond) ||
      !integer(entry.day, 99991231) ||
      !integer(entry.updated_at, lastSecond * 1000 + 999)
    ) {
      return undefined;
    }
    // An award of a later version is not known here.
    const row = newPracticeAward(
      entry.id,
      entry.earned,
      entry.day,
      Math.floor(entry.updated_at / 1000)
    );
    if (row !== undefined && !seen.has(row.id)) {
      seen.add(row.id);
      backup.rows.push(row);
    }
  }
  const awardsRoot = parseJson(file("awards.json") ?? "{}").value;
  const notices = isObject(awardsRoot) ? awardsRoot.notices : undefined;
  if (isObject(notices) && integer(notices.updated_at, lastSecond * 1000)) {
    const stamp = Math.floor(notices.updated_at / 1000);
    if (stamp > 0) {
      backup.rows.push(newAchievementAlerts(notices.on === true, stamp));
    }
  }
  const root = settingsText === undefined ? undefined : parseJson(settingsText).value;
  if (isObject(root) && isObject(root.settings)) {
    for (const key of [...backupSettings, musicMask, ...musicChoices]) {
      const value = root.settings[key];
      if (typeof value === "string" && value !== "" && value.length <= 4096) {
        backup.settings[key] = value;
      }
    }
  }
  if (isObject(root) && Array.isArray(root.home) && root.home.length === 5) {
    backup.home = root.home.map((id) => (typeof id === "string" ? id : ""));
  }
  for (const entry of workouts) {
    if (!isObject(entry) || typeof entry.plan !== "string") {
      return undefined;
    }
    backup.workouts.push(entry.plan);
  }
  const soundSlots = new Set<number>();
  const assigned = new Set<string>();
  const soundRows: BackupSound[] = [];
  for (const entry of sounds) {
    if (
      !isObject(entry) ||
      !integer(entry.slot, 8) ||
      entry.slot < 1 ||
      soundSlots.has(entry.slot) ||
      !Array.isArray(entry.cues) ||
      typeof entry.title !== "string" ||
      !entry.title ||
      entry.title.length > 1024 ||
      entry.file !== "sounds/" + String(entry.slot) ||
      !integer(entry.size, 128 * 1024 * 1024) ||
      !entry.size
    )
      return undefined;
    soundSlots.add(entry.slot);
    const cues: string[] = [];
    for (const cue of entry.cues) {
      if (
        typeof cue !== "string" ||
        !["breath_in", "breath_out", "bell"].includes(cue) ||
        assigned.has(cue)
      )
        return undefined;
      assigned.add(cue);
      cues.push(cue);
    }
    soundRows.push({
      slot: entry.slot,
      title: entry.title,
      file: String(entry.file),
      size: entry.size,
      cues
    });
  }
  backup.sounds = soundRows;
  for (const entry of tracks) {
    if (
      !isObject(entry) ||
      !integer(entry.slot, 1000) ||
      typeof entry.title !== "string" ||
      entry.title === "" ||
      entry.title.length > 1024 ||
      typeof entry.file !== "string" ||
      !integer(entry.size, 2147483647)
    ) {
      return undefined;
    }
    backup.music.push({
      slot: entry.slot,
      title: entry.title,
      file: entry.file,
      size: entry.size
    });
  }
  return backup;
}
