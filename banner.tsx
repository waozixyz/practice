import { native, signal, viewport } from "ziran";
import type { ImageHandle, Resource, PointerEvent } from "ziran";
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
let skyRate = 15;
let targetX = 0,
  targetY = 0,
  shiftX = 0,
  shiftY = 0;
let lastSample = -1;

function moveLayers(time: number, delta: number, android: boolean) {
  if (delta > 500 || delta <= 0) {
    targetX = targetY = shiftX = shiftY = 0;
    lastSample = -1;
    return;
  }
  if (android && (lastSample < 0 || time - lastSample >= 30)) {
    const sample = native("window.tilt") as () => { x: number; y: number };
    const tilt = sample();
    targetX = tilt.x;
    targetY = tilt.y;
    lastSample = time;
  }
  // Smooth in elapsed time, independent of display refresh rate.
  const weight = delta / (85 + delta);
  shiftX += (targetX - shiftX) * weight;
  shiftY += (targetY - shiftY) * weight;
}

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
    targetX = targetY = shiftX = shiftY = 0;
    lastSample = -1;
    return changed;
  }
  // Keep the foreground on the display clock. Repainting the much slower
  // sky is independent of the steam and the box breathing marker.
  moveLayers(time, delta, android);
  skyRate = android ? 10 : 15;
  if (activeBanner < 0 || delta <= 0 || delta > 500) {
    return changed;
  }
  const before = phases[activeBanner];
  const after = before + delta / 1000;
  phases[activeBanner] = after;
  if (
    activeBanner === 0 ||
    activeBanner === 3 ||
    Math.floor(before * skyRate) !== Math.floor(after * skyRate)
  ) {
    tick.value++;
  }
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
  const seconds = phases[index];
  return paint(
    index,
    dark ? 1 : 0,
    seconds,
    unixTime,
    Math.max(0, localMinute(unixTime) - 1) / 60,
    width,
    Math.floor(seconds * skyRate) / skyRate
  );
}

function bannerHeight() {
  const screen = viewport();
  const controls = screen.width >= 680 ? 276 : 338;
  return Math.max(150, screen.height - controls - (practiceIsHosted() ? 80 : 0));
}

// Carousel slides deliberately ignore pointer input. Observe the bubbling event
// on the container without taking capture away from swipe navigation.
export function leaveBanner(): boolean {
  targetX = targetY = 0;
  return false;
}

export function hoverBanner(event: PointerEvent): boolean {
  if (event.pointerType !== "mouse" || !motion.value) return false;
  const height = bannerHeight(),
    y = event.clientY - 56;
  if (y < 0 || y > height) return leaveBanner();
  targetX = Math.max(-1, Math.min(1, (2 * event.clientX) / viewport().width - 1));
  targetY = (2 * y) / height - 1;
  return false;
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
  const artHeight = bannerHeight();
  // Overscan the background on every edge. The character is transparent and
  // shares its transform with the animated steam, outline and breath marker.
  const travel = Math.min(16, screen.width * 0.031, artHeight * 0.04);
  const margin = Math.ceil(travel * 0.55) + 1;
  const artWidth = Math.max(screen.width + 2 * margin, (artHeight + margin * 2) * 2);
  const offset = (depth: number, source?: ImageHandle) => {
    if (!props.active || !motion.value) return false;
    return {
      offsetX: Math.round(shiftX * depth * travel),
      offsetY: Math.round(shiftY * depth * travel * 0.58),
      source
    };
  };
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
          onFrame={() => offset(-0.42)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-sky-" + id}
          style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
          src={frame().sky}
          onFrame={() =>
            motion.value && props.active ? offset(-0.18, frame().sky) : false
          }
          alt=""
        />
        <img
          className="practice-banner-layer"
          style="width:100%;height:100%;"
          src={layers[0]}
          onFrame={() => offset(-0.42)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-outline-" + id}
          when={frame().outline !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().outline}
          onFrame={() => offset(0.78)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          style="width:100%;height:100%;"
          src={layers[1]}
          onFrame={() => offset(0.78)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-marker-" + id}
          when={frame().marker !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().marker}
          onFrame={() =>
            motion.value && props.active ? offset(0.78, frame().marker) : false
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
            motion.value && props.active ? offset(0.78, frame().steam) : false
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
