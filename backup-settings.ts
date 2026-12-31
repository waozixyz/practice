import {
  backupSettings,
  musicChoices,
  musicMask,
  type BackupTrack,
  type PracticeBackup
} from "./backup";
import { addHomeBackup, homeBackup } from "./home";
import { musicPreferenceChanged } from "./music";
import { trackFiles, type TrackFile } from "./personal-music";
import { decodePlan, planSlots } from "./runners/workout_rules";
import { savedWorkouts, workoutKey } from "./runners/workout_plans";
import {
  appearanceKey,
  walletKey,
  importWallet,
  readSkinSetting,
  saveSkinSetting
} from "./skins";
import { setTextSetting, textSetting } from "./settings";

/** The own tracks and their names inside the backup. */
export function backupTracks(): (BackupTrack & { from: TrackFile })[] {
  return trackFiles().map((from) => {
    const name = from.title
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_")
      .slice(-100);
    const number = String(from.slot).padStart(2, "0");
    return {
      slot: from.slot,
      title: from.title,
      file: "music/" + number + " " + name,
      size: from.size,
      from
    };
  });
}

export function backupChoices(): Pick<
  PracticeBackup,
  "settings" | "home" | "workouts"
> {
  const settings: Record<string, string> = {};
  for (const key of [...backupSettings, musicMask, ...musicChoices]) {
    const value =
      key === appearanceKey || key === "simple_banners_v1" || key === walletKey
        ? readSkinSetting(key)
        : textSetting(key, "");
    if (value !== "") {
      settings[key] = value;
    }
  }
  return {
    settings,
    home: homeBackup(),
    workouts: savedWorkouts().map((workout) =>
      textSetting(workoutKey(workout.slot), "")
    )
  };
}

/** Fills what nobody has chosen here yet and adds the workouts that are missing. SLOTS
    tells where the tracks of the backup are now. Returns the number of new workouts. */
export function addBackupChoices(
  backup: PracticeBackup,
  slots: Map<number, number>
): number {
  for (const key of backupSettings) {
    const value = backup.settings[key];
    if (key === walletKey && value !== undefined) {
      importWallet(value);
    } else if (key === appearanceKey || key === "simple_banners_v1") {
      if (value !== undefined && readSkinSetting(key) === "")
        saveSkinSetting(key, value);
    } else if (value !== undefined && textSetting(key, "") === "") {
      setTextSetting(key, value);
    }
  }
  if (
    backup.settings[musicMask] !== undefined &&
    [musicMask, ...musicChoices].every((key) => textSetting(key, "") === "")
  ) {
    let mask = Number(backup.settings[musicMask]) & 127;
    musicChoices.forEach((key, index) => {
      const chosen = Number(backup.settings[key] ?? "-1");
      const track = chosen >= 0 && chosen <= 2 ? chosen : slots.get(chosen);
      if (track !== undefined) {
        setTextSetting(key, String(track));
      } else if (backup.settings[key] !== undefined) {
        // The track did not come along, so this practice stays without music.
        mask &= ~(1 << index);
      }
    });
    setTextSetting(musicMask, String(mask));
    musicPreferenceChanged.value++;
  }
  addHomeBackup(backup.home);
  const here = new Set(backupChoices().workouts);
  let added = 0;
  for (const plan of backup.workouts) {
    let slot = 0;
    while (slot < planSlots && textSetting(workoutKey(slot), "") !== "") {
      slot++;
    }
    if (slot < planSlots && !here.has(plan) && decodePlan(plan) !== undefined) {
      here.add(plan);
      setTextSetting(workoutKey(slot), plan);
      added++;
    }
  }
  return added;
}
