import { bannerDelta, bannerResting, wakeBanner } from "./banner-clock";
import { native, signal, viewport } from "ziran";
import type { Element, ImageHandle, Resource, PointerEvent } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practiceIsHosted } from "./state";
import { practices } from "./registry";
import type { PracticeKey } from "./registry";
import astralSpirit from "./content/banners/astral_projection-spirit.webp";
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
  cord?: ImageHandle;
  lift: number;
  drift: number;
  skyHeight: number;
  outline?: ImageHandle;
  marker?: ImageHandle;
}

interface BannerPainter {
  (): ImageHandle;
  (
    index: number,
    night: number,
    seconds: number,
    unixTime: number,
    hour: number,
    width: number,
    skySeconds: number
  ): BannerFrame;
}
const createPainter: () => BannerPainter = native("practice.banner");
const paint = createPainter();
// A single retained alpha mask lets contact shadows share the floor translation.
const shadow = paint();
// Only the active painting advances. Switching slides must not dirty a paused sky.
const ticks: number[] = [];
const motion = signal(true);
let lastTime = -1;
// Keep the phase of each sky with its native canvas. Remounting a tab or
// changing the selected card can then reuse both paused neighbours.

const phases: number[] = [];
for (let index = 0; index <= practices.length; index++) {
  phases.push(0);
  ticks.push(0);
}
let activeBanner = -1;
let pendingSky: { index: number; dark: boolean } | undefined;
// Only the slow cloud drift and star shimmer use this clock. The cord,
// steam and marker keep their own 30 Hz cadence.
const skyRate = 8;
interface Snapshot {
  dark: boolean;
  width: number;
  moving: boolean;
  frame: BannerFrame;
}
const snapshots: (Snapshot | undefined)[] = [];
for (let i = 0; i < phases.length; i++) snapshots.push(undefined);
let targetX = 0;
let filteredX = 0;
let shiftX = 0;

let swipeUntil = -1;
let lastTilt = -1;
let tiltX = 0;

// The Android host calibrates gravity in screen coordinates and releases the
// sensor when the home view stops sampling. Ignore tiny changes at rest.
function moveLayers(delta: number, time: number, android: boolean) {
  if (delta <= 0) {
    return;
  }
  if (android && (lastTilt < 0 || time - lastTilt >= 45)) {
    const sample = native("window.tilt") as () => { x: number; y: number };
    const x = sample().x;
    if (Math.abs(x - tiltX) > 0.025) tiltX = Math.max(-1, Math.min(1, x));
    lastTilt = time;
  }
  const target = android ? tiltX : targetX;
  // Two low-pass stages ease into reversals. Duplicate ticks and suspended
  // tabs must never jump to centre or fast-forward across the whole scene.
  const elapsed = Math.min(40, delta);
  const weight = elapsed / (110 + elapsed);
  filteredX += (target - filteredX) * weight;
  shiftX += (filteredX - shiftX) * weight;
  if (Math.abs(shiftX - target) < 0.0001 && Math.abs(filteredX - target) < 0.0001) {
    shiftX = filteredX = target;
  }
}

/** Whether the scenery moves and needs every frame. */
export function homeBannerMoving(): boolean {
  return motion.value && !bannerResting();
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
  const delta = bannerDelta(time, enabled);
  lastTime = time;
  if (!enabled) {
    swipeUntil = lastTilt = -1;
    tiltX = targetX = filteredX = shiftX = 0;
    return changed;
  }
  // Slide the retained images while dragging. Avoid sensor round trips and
  // fresh sky, steam and marker textures until the swipe has settled.
  if (bannerResting() || time < swipeUntil) return changed;
  moveLayers(delta, time, android);
  if (activeBanner === 6) return changed;
  if (activeBanner < 0 || delta <= 0 || delta > 500) {
    return changed;
  }
  const before = phases[activeBanner];
  const after = before + delta / 1000;
  phases[activeBanner] = after;
  if (
    ((activeBanner === 0 || activeBanner === 3 || activeBanner === 5) &&
      Math.floor(before * 30) !== Math.floor(after * 30)) ||
    Math.floor(before * skyRate) !== Math.floor(after * skyRate)
  ) {
    ticks[activeBanner]++;
  } else if (pendingSky && !changed) {
    // The first rotation mounts the fourth card. Prepare its paused painter
    // on a frame where the visible sky and marker are already up to date.
    const { index, dark } = pendingSky;
    pendingSky = undefined;
    const width = Math.min(
      896,
      sceneWidth(viewport().width, bannerHeight(index === 2), index)
    );
    const saved = snapshots[index];
    if (!saved || saved.dark !== dark || saved.width !== width || !saved.moving) {
      snapshots[index] = {
        dark,
        width,
        moving: true,
        frame: frameFor(index, dark, width)
      };
    }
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
  const layers = bannerLayers(illustrationFor(key, id === "workout-short"), dark);
  images.push(layers.scene);
  images.push(layers.figure);
  if (key === "astral_projection") images.push(astralSpirit);
}

function frameFor(index: number, dark: boolean, width: number): BannerFrame {
  const unixTime = now();
  const seconds = phases[index];
  return paint(
    index,
    dark ? 1 : 0,
    index === 5 && !motion.value ? 0 : seconds,
    unixTime,
    Math.max(0, localMinute(unixTime) - 1) / 60,
    width,
    Math.floor(seconds * skyRate) / skyRate
  );
}

export function bannerHeight(yoga = false) {
  const screen = viewport();
  const controls = screen.width >= 680 ? 210 : 218;
  const hosted = practiceIsHosted();
  const extra = hosted && yoga ? (screen.width >= 680 ? 12 : 36) : 0;
  return Math.max(242, screen.height - controls - (hosted ? 80 : 0) + extra);
}

// Carousel slides deliberately ignore pointer input. Observe the bubbling event
// on the container without taking capture away from swipe navigation.
export function leaveBanner(): boolean {
  targetX = 0;
  return false;
}

export function hoverBanner(event: PointerEvent): boolean {
  wakeBanner();
  if (!motion.value) {
    return false;
  }
  if (event.pointerType === "touch") {
    swipeUntil = lastTime + 180;
    return false;
  }
  const height = bannerHeight(activeBanner === 2),
    y = event.clientY;
  if (y < 0 || y > height) {
    return leaveBanner();
  }
  targetX = Math.max(-1, Math.min(1, (2 * event.clientX) / viewport().width - 1));
  return false;
}

function sceneWidth(width: number, height: number, index: number) {
  // Registered breathing layers share a 2:1 canvas. Independent landscapes
  // cover their own viewport so the sky and figure keep their framing.
  const aspect = index === 0 || index === 3 ? 2 : 0;
  const margin = Math.ceil(Math.min(8, width * 0.015)) + 1;
  return Math.max(width + 2 * margin, Math.ceil(height * aspect));
}

// A card keeps one set of layer elements and callbacks while it rotates
// between the centre and either neighbour. Only its animation ownership moves.
interface Scene {
  index: number;
  dark: boolean;
  width: number;
  height: number;
  moving: boolean;
  active: boolean;
  node?: Element;
}
const scenes: Record<string, Scene> = {};

export function Banner(props: {
  opposite?: PracticeKey;
  active: boolean;
  practice: PracticeKey;
  dark: () => boolean;
  short: () => boolean;
  id: string;
}) {
  // Each neighbour captures the same layered sky as the active card once.
  // Only the active card advances its painter on subsequent frames.
  const index = illustrationFor(props.practice, props.short());
  const dark = props.dark();
  if (props.active) {
    activeBanner = index;
    pendingSky =
      props.opposite === undefined
        ? undefined
        : { index: bannerIndex(props.opposite), dark };
  }
  const id = props.id;
  const width = viewport().width;
  const height = bannerHeight(index === 2);
  const prior = scenes[id];
  if (
    prior &&
    prior.node &&
    prior.index === index &&
    prior.dark === dark &&
    prior.width === width &&
    prior.height === height &&
    prior.moving === motion.value
  ) {
    prior.active = props.active;
    return prior.node;
  }
  const entry: Scene = {
    index,
    dark,
    width,
    height,
    active: props.active,
    moving: motion.value
  };
  const node = buildScene(id, entry);
  (node as unknown as { nativeMemo: number[] }).nativeMemo = [];
  entry.node = node;
  scenes[id] = entry;
  return node;
}

function buildScene(id: string, entry: Scene) {
  const { index, dark, height: artHeight } = entry;
  const illustration = index;
  const layers = bannerLayers(illustration, dark);
  const pose = illustration === 6 ? undefined : layers.pose;
  // Only horizontal overscan is needed. Keep subpixel positions through to
  // the compositor and move every contact point at the same depth.
  const travel = Math.min(8, entry.width * 0.015);
  const workout = id === "workout" || id === "workout-custom";
  const artWidth = sceneWidth(entry.width, artHeight, index);
  const height = workout || pose ? artHeight : Math.floor(artWidth / 2);
  const width = Math.min(896, artWidth);
  // The viewer tracks the foreground. Distant light moves least, the
  // landscape crosses it faster, and the guide stays with its shadow.
  const sky = -0.18;
  const terrain = -0.85;
  const pan = () => shiftX * travel;
  // Every mounted callback contributes to the host deadline, including both
  // retained neighbours. Keep their last painted offsets while resting.
  const sleep = (time: number) => ({ nextFrame: time + 1000 });
  const offset = (depth: number, source?: ImageHandle) => {
    if (!entry.active) {
      return false;
    }
    return { offsetX: motion.value ? pan() * depth : 0, offsetY: 0, source };
  };
  const scene = workout
    ? id === "workout-custom"
      ? coast
      : dark
        ? lakeNight
        : lakeDay
    : layers.scene;
  // Each landscape is one continuous painting. Translate the whole texture
  // inside the overscan, never neighbouring crops of the same mountain.
  const yoga = illustration === 2;
  const aspect = workout ? 1536 / 961 : 2;
  // The upper-left tree is cut by the top of the source. Reveal it only
  // once the painting reaches the top edge. Otherwise crop to the clear 79%.
  const minimumWidth = yoga
    ? Math.max(height * 1.62, Math.min(artWidth / 0.79, height * 2))
    : height * aspect;
  const landscapeWidth = Math.ceil(Math.max(artWidth, minimumWidth));
  const landscapeHeight = landscapeWidth / aspect;
  const landscapeLeft = yoga
    ? Math.max(artWidth - landscapeWidth, (artWidth - landscapeWidth) / 2 - landscapeWidth * 0.105)
    : (artWidth - landscapeWidth) / 2;
  // Crop around the ridge on wide screens. Bottom alignment hides the sky.
  const extraHeight = landscapeHeight - height;
  const landscapeTop = yoga
    ? -Math.max(extraHeight, 0) * 0.16 - Math.min(extraHeight, 0)
    : -extraHeight * (workout ? 0.72 : 0.35);
  const landscape = (
    <img
      draggable="false"
      className="practice-banner-layer"
      id={"practice-banner-scene-" + id}
      style={"left:" + landscapeLeft + "px;top:" + landscapeTop + "px;width:" +
        landscapeWidth + "px;height:" + landscapeHeight + "px;object-fit:cover;"}
      src={scene}
      onFrame={(time) => homeBannerMoving() && entry.active ? offset(terrain) : sleep(time)}
      alt=""
    />
  );
  if (workout) {
    const custom = id === "workout-custom";
    const size = Math.min(artHeight * 0.655, entry.width * 0.81, artHeight - 100);
    const left = (entry.width - size) / 2;
    const top = artHeight * 0.865 - size;
    return (
      <div
        className="practice-home-art"
        aria-hidden="true"
        style={"height:" + artHeight + "px;"}
      >
        <div
          className="practice-banner-layer"
          style={
            "height:100%;width:" +
            artWidth +
            "px;left:" +
            (entry.width - artWidth) / 2 +
            "px;"
          }
        >
          {landscape}
        </div>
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
          <img
            src={shadow}
            alt=""
            draggable="false"
            id={"practice-banner-shadow-" + id}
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
  let feet = pose ? height * pose.feet : height;
  if (yoga) {
    // Keep the mat on the terrace as more of the painting comes into view.
    feet = Math.max(feet, Math.min(height * 0.93, landscapeTop + landscapeHeight * 0.67));
  }
  const headroom = yoga ? Math.max(100, 56 + (height - 56) * 0.17) : 0;
  const figureHeight = pose
    ? Math.min(height * pose.height, (entry.width * 0.86) / pose.aspect, yoga ? feet - headroom : height)
    : height;
  // The Astral spirit starts 23% above the figure box. Centre the combined
  // 1.23-height pair, including when a narrow screen limits its width.
  if (illustration === 5) feet = (height + 1.23 * figureHeight) / 2;
  const figureWidth = pose ? figureHeight * pose.aspect : artWidth;
  const figureLeft = (artWidth - figureWidth) / 2;
  // Cropped breathing sprites retain the original full-canvas registration
  // without decoding and compositing the transparent margins on every slide.
  const personStyle =
    illustration === 0
      ? "left:29.36%;top:44.53%;width:48.37%;height:49.09%;"
      : illustration === 3
        ? dark
          ? "left:42.19%;top:36.46%;width:14.91%;height:63.54%;"
          : "left:40.36%;top:25.65%;width:19.08%;height:74.35%;"
        : "left:" +
          figureLeft +
          "px;top:" +
          (feet - figureHeight * (illustration === 5 ? 0.56 : 1)) +
          "px;width:" +
          figureWidth +
          "px;height:" +
          figureHeight * (illustration === 5 ? 0.56 : 1) +
          "px;";
  const contact = feet - figureHeight * (illustration === 4 ? 0.055 : 0.012);
  let lastTick = -1;
  // On carousel rotation reuse the exact last published texture for each
  // slide. Its phase can be ahead of the last paint by a fractional tick.
  const snapshot = snapshots[index];
  let cached =
    snapshot &&
    snapshot.width === width &&
    snapshot.dark === dark &&
    snapshot.moving === motion.value
      ? snapshot.frame
      : undefined;
  if (cached) lastTick = ticks[index];
  const frame = (): BannerFrame => {
    const previous = cached;
    if (previous !== undefined && (!entry.active || lastTick === ticks[index])) {
      return previous;
    }
    lastTick = ticks[index];
    const next = frameFor(index, dark, width);
    snapshots[index] = { dark, width, moving: motion.value, frame: next };
    // A host rebuild takes precedence over onFrame source updates. Retire the
    // native subtree with its old image IDs when publishing new pixels.
    entry.node = undefined;
    cached = next;
    return next;
  };
  // The painter describes a square disc on a 2:1 reference canvas.
  const lightSize = frame().discSize * 2 * height;
  const lightLeft = (frame().discLeft + frame().discSize / 2) * artWidth - lightSize / 2;
  const lightTop = frame().discTop * height;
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
          String((entry.width - artWidth) / 2) +
          "px;top:" +
          String((artHeight - height) / 2) +
          "px;"
        }
      >
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-sky-" + id}
          style={"width:100%;height:" + String(frame().skyHeight * 100) + "%;"}
          src={frame().sky}
          onFrame={(time) =>
            homeBannerMoving() && entry.active ? offset(sky, frame().sky) : sleep(time)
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
          onFrame={(time) => {
            if (!entry.active || !homeBannerMoving()) {
              return sleep(time);
            }
            const next = frame();
            return {
              offsetX: pan() * sky + ((next.discLeft + next.discSize / 2) * artWidth - lightSize / 2 - lightLeft),
              offsetY: next.discTop * height - lightTop,
              source: next.disc
            };
          }}
          alt=""
        />
        {pose ? (
          <div className="practice-banner-layer" style="width:100%;height:100%;">
            {landscape}
            {dark ? <div className="practice-night-shade" /> : undefined}
            <img
              src={shadow}
              alt=""
              draggable="false"
              id={"practice-banner-shadow-" + id}
              className="practice-shadow"
              style={
                "left:" +
                figureLeft +
                "px;top:" +
                (contact - figureHeight * 0.035) +
                "px;width:" +
                figureWidth +
                "px;height:" +
                figureHeight * 0.07 +
                "px;"
              }
            />
          </div>
        ) : (
          landscape
        )}
        {illustration === 5 ? (
          <div
            className="practice-banner-layer"
            style={
              "left:" +
              figureLeft +
              "px;top:" +
              (feet - figureHeight) +
              "px;width:" +
              figureWidth +
              "px;height:" +
              figureHeight +
              "px;"
            }
          >
            <img
              className="practice-banner-layer"
              draggable="false"
              alt=""
              id="practice-astral-cord"
              style="left:29%;top:-10%;width:20%;height:110%;"
              src={frame().cord}
              onFrame={(time) =>
                entry.active && homeBannerMoving()
                  ? { source: frame().cord, offsetX: 0, offsetY: 0 }
                  : sleep(time)
              }
            />
            <img
              className="practice-banner-layer"
              draggable="false"
              alt=""
              id="practice-astral-spirit"
              style="left:0;top:-23%;width:100%;height:54%;"
              src={astralSpirit}
              onFrame={(time) =>
                entry.active && homeBannerMoving()
                  ? {
                      offsetX: frame().drift * figureWidth,
                      offsetY: frame().lift * figureHeight
                    }
                  : sleep(time)
              }
            />
          </div>
        ) : undefined}
        <img
          draggable="false"
          className="practice-banner-layer"
          style={personStyle}
          id={"practice-banner-person-" + id}
          src={layers.figure}
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-outline-" + id}
          when={frame().outline !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().outline}
          alt=""
        />
        <img
          draggable="false"
          className="practice-banner-layer"
          id={"practice-banner-marker-" + id}
          when={frame().marker !== undefined}
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().marker}
          onFrame={(time) =>
            homeBannerMoving() && entry.active ? offset(0, frame().marker) : sleep(time)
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
          onFrame={(time) =>
            homeBannerMoving() && entry.active ? offset(0, frame().steam) : sleep(time)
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
