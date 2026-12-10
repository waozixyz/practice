import whmLight from "./content/banners/whm-light.webp";
import whmDark from "./content/banners/whm-dark.webp";
import meditationLight from "./content/banners/meditation-light.webp";
import meditationDark from "./content/banners/meditation-dark.webp";
import sunLight from "./content/banners/sunsalutation-light.webp";
import sunDark from "./content/banners/sunsalutation-dark.webp";
import patternsLight from "./content/banners/patterns-light.webp";
import patternsDark from "./content/banners/patterns-dark.webp";
import taiChiLight from "./content/banners/taichi-light.webp";
import taiChiDark from "./content/banners/taichi-dark.webp";
import astralLight from "./content/banners/astral_projection-light.webp";
import astralDark from "./content/banners/astral_projection-dark.webp";
import workoutLight from "./content/banners/workout-light.webp";
import workoutDark from "./content/banners/workout-dark.webp";
import type { PracticeKey } from "./registry";

const banners = {
  whm: [whmLight, whmDark],
  meditation: [meditationLight, meditationDark],
  sunsalutation: [sunLight, sunDark],
  patterns: [patternsLight, patternsDark],
  taichi: [taiChiLight, taiChiDark],
  astral_projection: [astralLight, astralDark],
  workout: [workoutLight, workoutDark]
};

export function practiceBanner(key: PracticeKey, dark: boolean) {
  return banners[key][dark ? 1 : 0];
}
