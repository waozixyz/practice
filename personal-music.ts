import { audioLibrary } from "./personal-audio";
export type { TrackFile, PlacedTrack } from "./personal-audio";

// Slots 0..2 are the original Elijah_K recordings. Preserve imported indices
// when another track is removed, including references in other practices.
export const firstPersonal = 3;
export const lastPersonal = 18;
const music = audioLibrary(
  "practice-music",
  "local_track_",
  "practice_music_add",
  firstPersonal,
  lastPersonal
);
export const importingMusic = music.importingMusic;
export const importError = music.importError;
export const personalTracks = music.personalTracks;
export const personalReader = music.personalReader;
export const beginMusicImport = music.beginMusicImport;
export const cancelMusicImport = music.cancelMusicImport;
export const musicImportFrame = music.musicImportFrame;
export const removePersonal = music.removePersonal;
export const trackFiles = music.trackFiles;
export const placeTrack = music.placeTrack;
export const publishTracks = music.publishTracks;
export const dropTracks = music.dropTracks;
