import type { Resource } from "ziran";
import type { CatalogPack } from "waozi/grants/grants";
import whm from "./bundled/whm.bin";
import meditation from "./bundled/meditation.bin";
import patterns from "./bundled/patterns.bin";
import astral_projection from "./bundled/astral_projection.bin";
import workout from "./bundled/workout.bin";

// Only the free, language-independent archives below 1 MB ship here. A catalog
// update must replace the exact archive before it can be marked installed.
export function bundledPack(pack: CatalogPack): Resource | undefined {
  if (pack.product !== "" || pack.language !== "" || pack.size >= 1000000) {
    return undefined;
  }
  if (
    pack.sha256 === "2ceaab48f07117a8e49bfc7ca9bc3738e4ddb309c0027f8037b2a821408eac20"
  ) {
    return whm;
  }
  if (
    pack.sha256 === "097523c928cd195ea9c2dd18396a290cdad3bdc2195c49d2c459145d794a8062"
  ) {
    return meditation;
  }
  if (
    pack.sha256 === "831fa98961a4d73a2a2837ad88bfb0c0bceb21eb6dc5090f725fdf8d9ed20881"
  ) {
    return patterns;
  }
  if (
    pack.sha256 === "d1dafe244406cebd635ee29efcbf22906b8524e94f960e0d6aaa9a3d25992af8"
  ) {
    return astral_projection;
  }
  if (
    pack.sha256 === "88e63a3900820afb6035b59dd9dd458023fd777f99cccbb86bb4615b02ef53fb"
  ) {
    return workout;
  }
  return undefined;
}
