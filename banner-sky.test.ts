import { native, print } from "ziran";

type Sky = { __ziranImage: number; mime: string };
const create: () => (
  index: number,
  night: number,
  seconds: number,
  unixTime: number,
  hour: number,
  width: number,
  skySeconds: number
) => { sky: Sky } = native("practice.banner");

export function main(): void {
  const paint = create();
  const frame = (index: number, night: number, time: number) =>
    paint(index, night, time, 1700000000000, 12, 768, time).sky;
  for (const index of [0, 1, 2, 3, 4, 5, 7]) {
    const neighbour = frame(index === 0 ? 1 : 0, 0, 0);
    const paused = neighbour.__ziranImage;
    // The mounted src survives animation, a pause and a theme switch.
    const mounted = frame(index, 0, 0);
    for (const night of [0, 1]) {
      const before = mounted.__ziranImage;
      const current = frame(index, night, 0.125);
      if (current.mime !== "image/x-ziran-fragment" || current.__ziranImage === before)
        throw "Sky did not repaint";
      if (mounted.__ziranImage !== current.__ziranImage) throw "Stale banner sky";
      const published = current.__ziranImage;
      if (frame(index, night, 0.125).__ziranImage !== published)
        throw "Paused banner repainted";
      if (neighbour.__ziranImage !== paused) throw "Neighbour sky changed";
    }
  }
  print("Retained banner skies passed");
}
