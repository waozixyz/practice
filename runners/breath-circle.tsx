import { native, type ImageHandle } from "ziran";

const createCircle: () => (
  radius: number,
  ticks: number,
  progress: number,
  dark: number
) => ImageHandle = native("practice.breath");
const draw = createCircle();

// The preview and the running session are mutually exclusive. Change only the
// image handle between count changes, leaving the surrounding controls mounted.
export function BreathCircle(props: {
  size: number;
  radius: () => number;
  ticks: () => number;
  progress: () => number;
  dark: () => boolean;
}) {
  let radius = -1,
    ticks = -1,
    progress = -1,
    night = -1;
  function render() {
    radius = Math.max(0, Math.min(1, props.radius()));
    ticks = props.ticks();
    progress = Math.max(0, Math.min(1, props.progress()));
    night = props.dark() ? 1 : 0;
    return draw(radius, ticks, progress, night);
  }
  return (
    <img
      className="practice-breath-face"
      width={props.size}
      height={props.size}
      alt=""
      aria-hidden={true}
      src={render()}
      onFrame={() =>
        radius === props.radius() &&
        ticks === props.ticks() &&
        progress === props.progress() &&
        night === (props.dark() ? 1 : 0)
          ? false
          : render()
      }
    />
  );
}
