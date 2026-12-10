// The original Practice catalog: every activity the home offers, with the
// legacy activity ids and kind labels. AVAILABLE marks what this build
// already ports; the rest stay listed with their not-in-build note.

export const kindMeditation = 1;
export const kindYoga = 2;
export const kindMartialArts = 3;
export const kindWorkout = 4;

export type PracticeKey =
  | "whm"
  | "meditation"
  | "sunsalutation"
  | "patterns"
  | "taichi"
  | "astral_projection"
  | "workout";

export interface PracticeEntry {
  key: PracticeKey;
  activity: number;
  kind: number;
  available: boolean;
}

export const practices: PracticeEntry[] = [
  { key: "whm", activity: 0, kind: kindMeditation, available: true },
  { key: "meditation", activity: 1, kind: kindMeditation, available: true },
  { key: "sunsalutation", activity: 2, kind: kindYoga, available: false },
  { key: "patterns", activity: 3, kind: kindMeditation, available: true },
  { key: "taichi", activity: 4, kind: kindMartialArts, available: false },
  { key: "astral_projection", activity: 5, kind: kindMeditation, available: false },
  { key: "workout", activity: 6, kind: kindWorkout, available: false }
];

export function practiceFor(key: string): PracticeEntry | undefined {
  for (let i = 0; i < practices.length; i++) {
    if (practices[i].key === key) {
      return practices[i];
    }
  }
  return undefined;
}
