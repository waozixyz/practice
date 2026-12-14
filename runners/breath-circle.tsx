import { native, type ImageHandle } from "ziran";

const createCircle: () => (
  radius: number,
  ticks: number,
  progress: number,
  dark: number,
  edge: number,
  counter: number,
  textSize: number
) => ImageHandle = native("practice.breath");
const draw = createCircle();

// The preview and the running session are mutually exclusive. Change only the
// image handle between count changes, leaving the surrounding controls mounted.
export function BreathCircle(props: {
  size: number;
  value?: () => number;
  textSize?: number;
  radius: () => number;
  ticks: () => number;
  progress: () => number;
  dark: () => boolean;
}) {
  // Use an even pixel grid for the symmetric scanlines. Small PiP windows
  // should not allocate and upload a full-size 320px bitmap on every frame.
  const edge = Math.max(96, Math.min(320, 2 * Math.ceil(props.size / 2)));
  let value = props.value === undefined ? -1 : props.value();
  const textSize = props.textSize ?? 0;
  let radius = Math.max(0, Math.min(1, props.radius()));
  let ticks = props.ticks();
  let progress = Math.max(0, Math.min(1, props.progress()));
  let night = props.dark() ? 1 : 0;
  function update(): ImageHandle | false {
    const nextValue = props.value === undefined ? -1 : props.value();
    const nextRadius = Math.max(0, Math.min(1, props.radius()));
    const nextTicks = props.ticks();
    const nextProgress = Math.max(0, Math.min(1, props.progress()));
    const nextNight = props.dark() ? 1 : 0;
    if (
      value === nextValue &&
      radius === nextRadius &&
      ticks === nextTicks &&
      progress === nextProgress &&
      night === nextNight
    ) {
      return false;
    }
    value = nextValue;
    radius = nextRadius;
    ticks = nextTicks;
    progress = nextProgress;
    night = nextNight;
    return draw(radius, ticks, progress, night, edge, value, textSize);
  }
  return (
    <img
      className="practice-breath-face"
      width={props.size}
      height={props.size}
      alt=""
      aria-hidden={true}
      src={draw(radius, ticks, progress, night, edge, value, textSize)}
      onFrame={update}
    />
  );
}
