import bathDay from "./content/banners/whm-light-landscape.webp";
import bathFigureDay from "./content/banners/whm-light-character.webp";
import bathNight from "./content/banners/whm-dark-landscape.webp";
import bathFigureNight from "./content/banners/whm-dark-character.webp";
import boxDay from "./content/banners/patterns-light-landscape.webp";
import boxFigureDay from "./content/banners/patterns-light-character.webp";
import boxNight from "./content/banners/patterns-dark-landscape.webp";
import boxFigureNight from "./content/banners/patterns-dark-character.webp";
import lake from "./content/banners/meditation-scene.webp";
import seated from "./content/banners/meditation-figure.webp";
import terrace from "./content/banners/sunsalutation-scene.webp";
import salute from "./content/banners/sunsalutation-figure.webp";
import courtyard from "./content/banners/taichi-scene.webp";
import stance from "./content/banners/taichi-figure.webp";
import islands from "./content/banners/astral_projection-scene.webp";
import spirit from "./content/banners/astral_projection-figure.webp";
import cliffs from "./content/banners/workout-short-scene.webp";
import runner from "./content/banners/workout-short-figure.webp";
import type { Resource } from "ziran";

// Independent figures use their original aspect ratio and a contact point on
// the ground. The bath and breathing guide use registered, full-canvas layers.
export function bannerLayers(index: number, dark: boolean) {
  if (index === 0 || index === 3) {
    const bath = index === 0;
    return {
      scene: bath ? (dark ? bathNight : bathDay) : dark ? boxNight : boxDay,
      figure: bath
        ? dark
          ? bathFigureNight
          : bathFigureDay
        : dark
          ? boxFigureNight
          : boxFigureDay,
      pose: undefined
    };
  }
  const painted = (
    scene: Resource,
    figure: Resource,
    aspect: number,
    height: number,
    feet: number
  ) => ({ scene, figure, pose: { aspect, height, feet } });
  if (index === 1) return painted(lake, seated, 1, 0.55, 0.79);
  if (index === 2) return painted(terrace, salute, 2 / 3, 0.66, 0.77);
  if (index === 4) return painted(courtyard, stance, 1, 0.61, 0.8);
  if (index === 5) return painted(islands, spirit, 2, 0.42, 0.75);
  return painted(cliffs, runner, 2 / 3, 0.65, 0.765);
}
