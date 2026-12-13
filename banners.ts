import sunLight from "./content/banners/sunsalutation-light.webp";
import sunDark from "./content/banners/sunsalutation-dark.webp";
import taiChiLight from "./content/banners/taichi-light.webp";
import taiChiDark from "./content/banners/taichi-dark.webp";
import type { PracticeKey } from "./registry";

// Only these landscapes have transparency below the sky. All other cards
// compose directly from the same layers with or without animation.
export function bannerBase(key: PracticeKey, dark: boolean) {
  if (key === "sunsalutation") return dark ? sunDark : sunLight;
  if (key === "taichi") return dark ? taiChiDark : taiChiLight;
  return undefined;
}
