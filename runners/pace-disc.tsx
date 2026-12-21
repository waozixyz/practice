import { native, type ImageHandle } from "ziran";

const createDisc: () => (radius: number, dark: number, edge: number) => ImageHandle =
  native("practice.pace");
const draw = createDisc();

// The patterns pacer. Only the image changes between frames, so breathing
// never rebuilds or lays out the surrounding screen.
export function PaceDisc(props: {
  size: number;
  radius: () => number;
  dark: () => boolean;
}) {
  const edge = Math.max(96, Math.min(320, 2 * Math.ceil(props.size / 2)));
  let radius = Math.max(0, Math.min(1, props.radius()));
  let night = props.dark() ? 1 : 0;
  function update(): ImageHandle | false {
    const nextRadius = Math.max(0, Math.min(1, props.radius()));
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
