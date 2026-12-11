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
  outline?: ImageHandle;
  marker?: ImageHandle;
}

const createPainter: () => (
  index: number,
  night: number,
  seconds: number,
  unixTime: number,
  hour: number,
  width: number,
  skySeconds: number
) => BannerFrame = native("practice.banner");
const paint = createPainter();
const tick = signal(0);
const motion = signal(true);
let lastPaint = -1;
let lastTime = -1;
let elapsed = 0;
let skyRate = 15;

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
  // The breath marker runs at 30 Hz; C skies retain 15 Hz desktop / 10 Hz Android.
  skyRate = android ? 10 : 15;
  const frame = Math.floor(elapsed * 30);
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

function frameFor(key: PracticeKey, dark: boolean, short: boolean): BannerFrame {
  tick.value;
  const index = short ? 7 : bannerIndex(key);
  const unixTime = now();
  return paint(
    index,
    dark ? 1 : 0,
    Math.floor(elapsed * 30) / 30,
    unixTime,
    Math.max(0, localMinute(unixTime) - 1) / 60,
    Math.max(1, Math.min(680, viewport().width)),
    Math.floor(elapsed * skyRate) / skyRate
  );
}

export function Banner(props: {
  practice: PracticeKey;
  dark: () => boolean;
  short: () => boolean;
  id: string;
}) {
  const index = props.short() ? 7 : bannerIndex(props.practice);
  const id = props.id;
  const frame = () => frameFor(props.practice, props.dark(), props.short());
  const layers = () => bannerLayers[index][props.dark() ? 1 : 0];
  const height = () => Math.max(1, Math.floor(viewport().width / 2));
  return (
    <div
      className="practice-banner-scene"
      style={"height:" + String(height()) + "px;"}
      aria-hidden="true"
    >
      <img
        className="practice-banner"
        id={"practice-banner-" + id}
        style={"width:100%;height:" + String(height()) + "px;"}
        src={practiceBanner(props.practice, props.dark())}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value || props.short()}
        id={"practice-banner-sky-" + id}
        style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
        src={frame().sky}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value || props.short()}
        style="width:100%;height:100%;"
        src={layers()[0]}
        alt=""
      />
      <img
        className="practice-banner-layer"
        id={"practice-banner-outline-" + id}
        when={motion.value && frame().outline !== undefined}
        style="width:100%;height:100%;"
        src={frame().outline}
        alt=""
      />
      <img
        className="practice-banner-layer"
        when={motion.value || props.short()}
        style="width:100%;height:100%;"
        src={layers()[1]}
        alt=""
      />
      <img
        className="practice-banner-layer"
        id={"practice-banner-marker-" + id}
        when={motion.value && frame().marker !== undefined}
        style="width:100%;height:100%;"
        src={frame().marker}
        alt=""
      />
      <img
        className="practice-banner-layer"
        id={"practice-banner-steam-" + id}
        style="left:23.8%;top:10.5%;width:52.4%;height:68%;"
        when={motion.value && frame().steam !== undefined}
        src={frame().steam}
        alt=""
      />
    </div>
  );
}
