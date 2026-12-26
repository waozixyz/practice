import { minimumDiscScale } from "./pattern-face";
import { native, type ImageHandle } from "ziran";

const createDisc: () => (radius: number, dark: number, edge: number) => ImageHandle =
  native("practice.pace");
const draw = createDisc();

// The patterns pacer. Only the image changes between frames, so breathing
// never rebuilds or lays out the surrounding screen.
export function PaceDisc(props: {
  size: number;
  compact?: boolean;
  radius: () => number;
  dark: () => boolean;
}) {
  const edge = Math.max(96, Math.min(320, 2 * Math.ceil(props.size / 2)));
  // The native painter maps 0..1 to half..full diameter.
  const floor = 2 * minimumDiscScale(props.size, props.compact === true) - 1;
  const amount = () => floor + (1 - floor) * Math.max(0, Math.min(1, props.radius()));
  let radius = amount();
  let night = props.dark() ? 1 : 0;
  function update(): ImageHandle | false {
    const nextRadius = amount();
    const nextNight = props.dark() ? 1 : 0;
    if (radius === nextRadius && night === nextNight) return false;
    radius = nextRadius;
    night = nextNight;
    return draw(radius, night, edge);
  }
  return (
    <img
      className="practice-pace-disc"
      width={props.size}
      height={props.size}
      alt=""
      aria-hidden={true}
      src={draw(radius, night, edge)}
      onFrame={update}
    />
  );
}
