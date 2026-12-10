import { native, signal, viewport } from "ziran";
import type { ImageHandle } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practices } from "./registry";
import type { PracticeKey } from "./registry";
import { practiceBanner } from "./banners";
import { bannerLayers } from "./banner-layers";

interface BannerFrame {
  sky: ImageHandle;
  steam?: ImageHandle;
  skyHeight: number;
}

const createPainter: () => (
  index: number,
  night: number,
  seconds: number,
  unixTime: number,
  hour: number,
  width: number
) => BannerFrame = native("practice.banner");
const paint = createPainter();
const tick = signal(0);
const motion = signal(true);
let lastPaint = -1;
let lastTime = -1;
let elapsed = 0;

export function homeBannerFrame(
  time: number,
  reducedMotion: boolean,
  android: boolean,
  visible: boolean
): boolean {
  const enabled = visible && !reducedMotion;
  const changed = motion.value !== enabled;
  motion.value = enabled;
  const delta = lastTime < 0 ? 0 : time - lastTime;
  lastTime = time;
  if (!enabled) {
    return changed;
  }
  // Preserve the original phase while hidden or after a clock discontinuity.
  if (delta >= 0 && delta <= 500) {
    elapsed += delta / 1000;
  }
  // Original painting rates: every other desktop motion tick, every third on Android.
  const frame = Math.floor(elapsed * (android ? 10 : 15));
  if (frame === lastPaint) {
    return changed;
  }
  lastPaint = frame;
  tick.value++;
  return true;
}

function bannerIndex(key: PracticeKey): number {
  for (let i = 0; i < practices.length; i++) {
    if (practices[i].key === key) {
      return i;
    }
  }
  return 0;
}

function frameFor(key: PracticeKey, dark: boolean): BannerFrame {
  tick.value;
  const index = bannerIndex(key);
  const unixTime = now();
  const width = Math.max(220, Math.min(960, viewport().width - 64));
  const columns = Math.max(1, Math.floor((width + 12) / 232));
  return paint(
    index,
    dark ? 1 : 0,
    elapsed,
    unixTime,
    Math.max(0, localMinute(unixTime) - 1) / 60,
    (width - (columns - 1) * 12) / columns - 32
  );
}

export function Banner(props: { practice: PracticeKey; dark: () => boolean }) {
  const index = bannerIndex(props.practice);
  const frame = () => frameFor(props.practice, props.dark());
  const layers = () => bannerLayers[index][props.dark() ? 1 : 0];
  return (
    <div className="practice-banner-scene" aria-hidden="true">
      <img
        className="practice-banner"
        id={"practice-banner-" + props.practice}
        style="width:100%;height:auto;aspect-ratio:2;"
        src={practiceBanner(props.practice, props.dark())}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value}
        id={"practice-banner-sky-" + props.practice}
        style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
        src={frame().sky}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value}
        style="width:100%;height:100%;"
        src={layers()[0]}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value}
        style="width:100%;height:100%;"
        src={layers()[1]}
        alt=""
      />
      <img
        className="practice-banner-layer"
        id={"practice-banner-steam-" + props.practice}
        style="left:23.8%;top:10.5%;width:52.4%;height:68%;"
        when={motion.value && frame().steam !== undefined}
        src={frame().steam}
        alt=""
      />
    </div>
  );
}
