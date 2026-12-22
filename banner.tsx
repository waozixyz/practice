import { native, signal, viewport } from "ziran";
import type { ImageHandle, Resource, PointerEvent } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practiceIsHosted } from "./state";
import { practices } from "./registry";
import type { PracticeKey } from "./registry";
import { bannerBase } from "./banners";
import { bannerLayers } from "./banner-layers";
import lakeDay from "./content/banners/workout-lake-day.webp";
import lakeNight from "./content/banners/workout-lake-night.webp";
import coast from "./content/banners/workout-coast.webp";
import squat from "./content/banners/workout-squat.webp";
import lunge from "./content/banners/workout-lunge.webp";

interface BannerFrame {
  sky: ImageHandle;
  disc?: ImageHandle;
  discLeft: number;
  discTop: number;
  discSize: number;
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

const phases: number[] = [];
for (let index = 0; index < bannerLayers.length; index++) {
  phases.push(0);
}
let activeBanner = -1;
let skyRate = 15;
let targetX = 0;
let filteredX = 0;
let shiftX = 0;

// Follow pointer input only. The banner never needs device motion sensors.
function moveLayers(delta: number) {
  if (delta <= 0) {
    return;
  }
  // Two low-pass stages ease into reversals. Duplicate ticks and suspended
  // tabs must never jump to centre or fast-forward across the whole scene.
  const elapsed = Math.min(40, delta);
  const weight = elapsed / (105 + elapsed);
  filteredX += (targetX - filteredX) * weight;
  shiftX += (filteredX - shiftX) * weight;
  if (Math.abs(shiftX - targetX) < 0.0001 && Math.abs(filteredX - targetX) < 0.0001) {
    shiftX = filteredX = targetX;
  }
}

/** Whether the scenery moves and needs every frame. */
export function homeBannerMoving(): boolean {
  return motion.value;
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
    targetX = filteredX = shiftX = 0;
    return changed;
  }
  // Keep the foreground on the display clock. Repainting the much slower
  // sky is independent of the steam and the box breathing marker.
  moveLayers(delta);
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
  id: string
): void {
  if (id === "workout" || id === "workout-custom") {
    images.push(id === "workout-custom" ? coast : dark ? lakeNight : lakeDay);
    images.push(id === "workout-custom" ? squat : lunge);
    return;
  }
  const base = bannerBase(key, dark);
  if (base !== undefined) {
    images.push(base);
  }
  const layers =
    bannerLayers[illustrationFor(key, id === "workout-short")][dark ? 1 : 0];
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

export function bannerHeight() {
  const screen = viewport();
  const controls = screen.width >= 680 ? 210 : 218;
  return Math.max(242, screen.height - controls - (practiceIsHosted() ? 80 : 0));
}

// Carousel slides deliberately ignore pointer input. Observe the bubbling event
// on the container without taking capture away from swipe navigation.
export function leaveBanner(): boolean {
  targetX = 0;
  return false;
}

export function hoverBanner(event: PointerEvent): boolean {
  if (event.pointerType !== "mouse" || !motion.value) {
    return false;
  }
  const height = bannerHeight(),
    y = event.clientY;
  if (y < 0 || y > height) {
    return leaveBanner();
  }
  targetX = Math.max(-1, Math.min(1, (2 * event.clientX) / viewport().width - 1));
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
  const index = illustration;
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
  // Only horizontal overscan is needed. Keep subpixel positions through to
  // the compositor and move every contact point at the same depth.
  const travel = Math.min(12, screen.width * 0.018);
  const margin = Math.ceil(travel) + 1;
  const artWidth = Math.max(screen.width + 2 * margin, artHeight * 2);
  const height = Math.floor(artWidth / 2);
  const width = Math.min(896, artWidth);
  const foreground = 1;
  const ridge = 0.32;
  const trees = 0.63;
  const sky = 0.08;
  const offset = (depth: number, source?: ImageHandle) => {
    if (!props.active) {
      return false;
    }
    return { offsetX: motion.value ? shiftX * depth * travel : 0, offsetY: 0, source };
  };
  if (id === "workout" || id === "workout-custom") {
    const custom = id === "workout-custom";
    // All three paintings put the ground just below 70%. Scale the
    // athlete independently so her feet stay on it even on portrait displays.
    const sceneWidth = Math.max(screen.width + 2 * margin, artHeight * 1.3);
    const size = Math.min(artHeight * 0.655, screen.width * 0.81, artHeight - 100);
    const left = (screen.width - size) / 2;
    const top = artHeight * 0.865 - size;
    return (
      <div
        className="practice-home-art"
        aria-hidden="true"
        style={"height:" + artHeight + "px;"}
      >
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-scene-" + id}
          style={
            "width:" +
            sceneWidth +
            "px;height:100%;left:" +
            (screen.width - sceneWidth) / 2 +
            "px;"
          }
          src={custom ? coast : dark ? lakeNight : lakeDay}
          onFrame={() => offset(ridge)}
          alt=""
        />
        <div
          className="practice-banner-layer"
          style={
            "width:" +
            size +
            "px;height:" +
            size +
            "px;left:" +
            left +
            "px;top:" +
            top +
            "px;"
          }
        >
          <div
            className={
              custom ? "practice-shadow practice-squat-shadow" : "practice-shadow"
            }
          />
          <img
            draggable="false"
            className="practice-banner-layer"
            id={"practice-banner-person-" + id}
            style="width:100%;height:100%;"
            src={custom ? squat : lunge}
            alt=""
          />
        </div>
        <div className="practice-art-fade" style={"top:" + (artHeight - 100) + "px;"} />
      </div>
    );
  }
  // The painted scenery is a single transparent texture. Sample it through
  // adjoining windows at its original scale, with boundaries in water or
  // on the paths behind the figure. Share the same rounded edges on all hosts.
  const plane = (
    name: string,
    depth: number,
    top: number,
    bottom: number,
    left: number,
    right: number
  ) => {
    const x = Math.round(left * artWidth),
      y = Math.round(top * height);
    const w = Math.round(right * artWidth) - x,
      h = Math.round(bottom * height) - y;
    return (
      <div
        className="practice-banner-window"
        style={"left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px;"}
      >
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-" + name + "-" + id}
          style={
            "left:" +
            -x +
            "px;top:" +
            -y +
            "px;width:" +
            artWidth +
            "px;height:" +
            height +
            "px;"
          }
          src={layers[0]}
          onFrame={() => offset(depth)}
          alt=""
        />
      </div>
    );
  };
  // Coordinates follow the different shoreline/terrace in each painting.
  const horizon = [0.39, 0.445, 0.53, 0.74, 0.45, 0.43, 0.57, 0.55][illustration];
  const ground = [0.49, 0.64, 0.68, 0.86, 0.585, 0.655, 0.736, 0.645][illustration];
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
  const lightLeft = frame().discLeft * artWidth;
  const lightTop = frame().discTop * height;
  const lightSize = frame().discSize * artWidth;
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
          draggable="false"
          className="practice-banner"
          when={base !== undefined}
          id={"practice-banner-" + id}
          style={"width:100%;height:" + String(height) + "px;"}
          src={base}
          onFrame={() => offset(foreground)}
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-sky-" + id}
          style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
          src={frame().sky}
          onFrame={() =>
            motion.value && props.active ? offset(sky, frame().sky) : false
          }
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          when={frame().disc !== undefined}
          id={"practice-banner-disc-" + id}
          style={
            "left:" +
            lightLeft +
            "px;top:" +
            lightTop +
            "px;width:" +
            lightSize +
            "px;height:" +
            lightSize +
            "px;"
          }
          src={frame().disc}
          onFrame={() => {
            if (!props.active || !motion.value) {
              return false;
            }
            const next = frame();
            return {
              offsetX: shiftX * sky * travel + (next.discLeft * artWidth - lightLeft),
              offsetY: next.discTop * height - lightTop,
              source: next.disc
            };
          }}
          alt=""
        />
        {illustration === 0 ? (
          <div className="practice-banner-layer" style="width:100%;height:100%;">
            {plane("west", trees, 0, horizon, 0, 0.145)}
            {plane("ridge", ridge, 0, horizon, 0.145, 0.546)}
            {plane("east", trees, 0, horizon, 0.546, 1)}
          </div>
        ) : (
          plane("ridge", ridge, 0, horizon, 0, 1)
        )}
        {plane("shore", trees, horizon, ground, 0, 1)}
        {plane("ground", foreground, ground, 1, 0, 1)}
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-outline-" + id}
          when={frame().outline !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().outline}
          onFrame={() => offset(foreground)}
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          style="width:100%;height:100%;"
          id={"practice-banner-person-" + id}
          src={layers[1]}
          onFrame={() => offset(foreground)}
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-marker-" + id}
          when={frame().marker !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().marker}
          onFrame={() =>
            motion.value && props.active ? offset(foreground, frame().marker) : false
          }
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-steam-" + id}
          style="left:23.8%;top:10.5%;width:52.4%;height:68%;"
          when={frame().steam !== undefined}
          src={frame().steam}
          onFrame={() =>
            motion.value && props.active ? offset(foreground, frame().steam) : false
          }
          alt=""
        />
      </div>
      <div
        className="practice-art-fade"
        style={"top:" + String(artHeight - 100) + "px;"}
      />
    </div>
  );
}
