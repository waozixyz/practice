import { native, signal, viewport } from "ziran";
import type { ImageHandle, Resource } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practiceIsHosted } from "./state";
import { practices } from "./registry";
import type { PracticeKey } from "./registry";
import { bannerBase } from "./banners";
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
// Keep the phase of each sky with its native canvas. Remounting a tab or
// changing the selected card can then reuse both paused neighbours.
// The custom workout reuses the running illustration with its own twilight sky.
const customWorkout = bannerLayers.length;
const phases: number[] = [];
for (let index = 0; index <= customWorkout; index++) {
  phases.push(0);
}
let activeBanner = -1;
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
  if (activeBanner >= 0 && lastPaint >= 0) {
    phases[activeBanner] += frame - lastPaint;
  }
  lastPaint = frame;
  tick.value++;
  // The visible image callbacks publish each new handle directly. Only a
  // change in which layers are mounted requires rebuilding the home screen.
  return changed;
}

function bannerIndex(key: PracticeKey): number {
  for (let i = 0; i < practices.length; i++) {
    if (practices[i].key === key) {
      return i;
    }
  }
  return 0;
}

function illustrationFor(key: PracticeKey, short: boolean): number {
  return short ? 7 : bannerIndex(key);
}

// Only the static artwork is needed to prepare a tab. Never advance its painter.
export function appendBannerImages(
  images: Resource[],
  dark: boolean,
  key: PracticeKey,
  short: boolean
): void {
  const base = bannerBase(key, dark);
  if (base !== undefined) {
    images.push(base);
  }
  const layers = bannerLayers[illustrationFor(key, short)][dark ? 1 : 0];
  images.push(layers[0]);
  images.push(layers[1]);
}

function frameFor(index: number, dark: boolean, width: number): BannerFrame {
  const unixTime = now();
  const frame = phases[index];
  return paint(
    index,
    dark ? 1 : 0,
    frame / 30,
    unixTime,
    Math.max(0, localMinute(unixTime) - 1) / 60,
    width,
    Math.floor((frame * skyRate) / 30) / skyRate
  );
}

export function Banner(props: {
  active: boolean;
  practice: PracticeKey;
  dark: () => boolean;
  short: () => boolean;
  id: string;
}) {
  // Each neighbour captures the same layered sky as the active card once.
  // Only the active card advances its painter on subsequent frames.
  const illustration = illustrationFor(props.practice, props.short());
  const index = props.id === "workout-custom" ? customWorkout : illustration;
  if (props.active) {
    activeBanner = index;
  }
  // The animated sky overlaps the opaque landscape. Only these two paintings
  // have translucent pixels below the sky that still need the original base.
  const dark = props.dark();
  const base = bannerBase(props.practice, dark);
  const layers = bannerLayers[illustration][dark ? 1 : 0];
  const id = props.id;
  // The scene and all its layers use one viewport snapshot per layout. Only
  // the paint tick changes between layouts, even during an animated swipe.
  const screen = viewport();
  const controls = screen.width >= 680 ? 276 : 338;
  const artHeight = Math.max(
    150,
    screen.height - controls - (practiceIsHosted() ? 80 : 0)
  );
  const artWidth = Math.max(screen.width, artHeight * 2);
  const height = Math.floor(artWidth / 2);
  const width = Math.min(680, artWidth);
  let lastTick = -1;
  let cached: BannerFrame | undefined;
  const frame = (): BannerFrame => {
    const previous = cached;
    if (previous !== undefined && (!props.active || lastTick === tick.value)) {
      return previous;
    }
    lastTick = tick.value;
    const next = frameFor(index, dark, width);
    cached = next;
    return next;
  };
  return (
    <div
      className="practice-home-art"
      aria-hidden="true"
      style={"height:" + String(artHeight) + "px;"}
    >
      <div
        className="practice-banner-scene"
        style={
          "width:" +
          String(artWidth) +
          "px;height:" +
          String(height) +
          "px;left:" +
          String((screen.width - artWidth) / 2) +
          "px;top:" +
          String((artHeight - height) / 2) +
          "px;"
        }
      >
        <img
          className="practice-banner"
          when={base !== undefined}
          id={"practice-banner-" + id}
          style={"width:100%;height:" + String(height) + "px;"}
          src={base}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-sky-" + id}
          style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
          src={frame().sky}
          onFrame={() => (motion.value && props.active ? frame().sky : false)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          style="width:100%;height:100%;"
          src={layers[0]}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-outline-" + id}
          when={frame().outline !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().outline}
          alt=""
        />
        <img
          className="practice-banner-layer"
          style="width:100%;height:100%;"
          src={layers[1]}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-marker-" + id}
          when={frame().marker !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().marker}
          onFrame={() =>
            motion.value && props.active ? (frame().marker ?? false) : false
          }
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-steam-" + id}
          style="left:23.8%;top:10.5%;width:52.4%;height:68%;"
          when={frame().steam !== undefined}
          src={frame().steam}
          onFrame={() =>
            motion.value && props.active ? (frame().steam ?? false) : false
          }
          alt=""
        />
      </div>
      <div
        className="practice-art-fade"
        style={"top:" + String(artHeight - 120) + "px;"}
      />
    </div>
  );
}
