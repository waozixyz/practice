import { native, type ImageHandle } from "ziran";
import { equippedLook, type SkinLook } from "../skins";
import { bindingFrames } from "./controls";

const createCircle: () => (
  radius: number,
  ticks: number,
  progress: number,
  dark: number,
  edge: number,
  skin: number,
  color: number,
  accent: number,
  placement: number,
  style: number,
  ringColor: number,
  width: number,
  size: number,
  thumbnail: number
) => ImageHandle = native("practice.breath");
const draw = createCircle();

export function BreathCircle(props: {
  size: number;
  look?: SkinLook;
  thumbnail?: boolean;
  value?: () => number;
  valueText?: () => string;
  textSize?: number;
  radius: () => number;
  ticks: () => number;
  progress: () => number;
  dark: () => boolean;
}) {
  const look = props.look ?? equippedLook();
  const thumbnail = props.thumbnail === true;
  const edge = Math.max(96, Math.min(320, 2 * Math.ceil(props.size / 2)));
  function amount() {
    if (look.curve === 2 && !thumbnail) return 0.87;
    const x = Math.max(0, Math.min(1, props.radius()));
    return look.curve === 1 && !thumbnail ? x * x * (3 - 2 * x) : x;
  }
  const fraction = () =>
    look.style === 3 ? 0 : Math.max(0, Math.min(1, props.progress()));
  let radius = amount();
  let ticks = props.ticks();
  let progress = fraction();
  let night = props.dark() ? 1 : 0;
  function image() {
    return draw(
      radius,
      ticks,
      progress,
      night,
      edge,
      look.skin,
      look.color,
      look.accent,
      look.placement,
      look.style,
      look.ringColor,
      look.width,
      look.size,
      thumbnail ? 1 : 0
    );
  }
  // A frame replaces the native image in its slot. A parent binding refresh
  // must read the latest handle, including when the radius is held still.
  let current = image();
  function update(): ImageHandle | false {
    const nextRadius = amount();
    const nextTicks = props.ticks();
    const nextProgress = fraction();
    const nextNight = props.dark() ? 1 : 0;
    if (
      radius === nextRadius &&
      ticks === nextTicks &&
      progress === nextProgress &&
      night === nextNight
    ) {
      return false;
    }
    radius = nextRadius;
    ticks = nextTicks;
    progress = nextProgress;
    night = nextNight;
    current = image();
    return current;
  }
  const art = (
    <img
      className="practice-breath-face"
      width={props.size}
      height={props.size}
      alt=""
      aria-hidden={true}
      src={() => current}
      onFrame={thumbnail ? undefined : update}
    />
  );
  if (thumbnail) return art;
  // Refresh only the label. Rebinding the whole grid would restore the initial
  // image handle after the native painter has already advanced to a new frame.
  const number = props.value ?? (() => 1);
  const text = props.valueText ?? (() => String(number()));
  const font = Math.max(13, (Math.min(props.textSize ?? 34, 40) * props.size) / 300);
  return (
    <div
      className="practice-ring"
      style={"width:" + props.size + "px;height:" + props.size + "px;"}
    >
      {art}
      <span
        className="practice-ring-value"
        onFrame={bindingFrames(number)}
        style={
          "width:100%;color:" +
          (props.dark() ? "#ffffff" : "#102e2b") +
          ";font-size:" +
          font +
          "px;"
        }
      >
        {text}
      </span>
    </div>
  );
}
