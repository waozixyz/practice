import { bannerDelta, bannerResting, wakeBanner } from "./banner-clock";
import { native, signal, viewport } from "ziran";
import type { Element, Resource, PointerEvent } from "ziran";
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

import { Canvas, type CameraProps } from "ziran/three/fiber";
import { Atmosphere } from "./banner-atmosphere";
import { Terrain } from "./banner-terrain";
import { BannerEffects } from "./banner-effects";

const motion = signal(true);
let lastTime = -1;
let activeBanner = -1;
const phases: number[] = [];
for (let i = 0; i <= practices.length; i++) phases.push(0);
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
  if (bannerResting() || time < swipeUntil) return changed;
  moveLayers(delta, time, android);
  if (activeBanner >= 0 && delta > 0 && delta <= 500) phases[activeBanner] += delta / 1000;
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

// Only the static artwork is needed to prepare a tab. Its shaders run when it becomes visible.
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
  active: boolean;
  practice: PracticeKey;
  dark: () => boolean;
  short: () => boolean;
  id: string;
}) {
  const index = illustrationFor(props.practice, props.short());
  const dark = props.dark();
  if (props.active) activeBanner = index;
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
  const { index, dark, width, height } = entry;
  const custom = id === "workout-custom";
  const layers = bannerLayers(index, dark);
  const landscape = index !== 6 ? layers.scene : custom ? coast : dark ? lakeNight : lakeDay;
  const figure = index !== 6 ? layers.figure : custom ? squat : lunge;
  const pose = index === 6 ? { aspect: 1, feet: 0.865, height: 0.655 } : layers.pose;
  // The bath and breathing guide are crops of a 2:1 composition. Scale their
  // effects in exactly the same coordinates as the cutouts on narrow screens.
  const boardH = index === 0 ? Math.min(height, width * 0.94) : height;
  const boardW = pose ? width : 2 * boardH;
  let left: number, top: number, w: number, h: number;
  if (pose) {
    let feet = height * pose.feet;
    const limit = index === 2 ? feet - Math.max(100, 56 + (height - 56) * 0.17)
      : index === 6 ? height - 100 : height;
    h = Math.min(height * pose.height, width * (index === 6 ? 0.81 : 0.86) / pose.aspect, limit);
    w = h * pose.aspect;
    if (index === 5) feet = (height + 1.23 * h) / 2;
    left = (width - w) / 2;
    top = feet - h;
  } else {
    const crop = index === 0 ? [0.2936, 0.4453, 0.4837, 0.4909]
      : dark ? [0.4219, 0.3646, 0.1491, 0.6354] : [0.4036, 0.2565, 0.1908, 0.7435];
    left = boardW * crop[0];
    top = boardH * crop[1];
    w = boardW * crop[2];
    h = boardH * crop[3];
  }
  // Clear the cropped treetop in portrait and leave sky above the Yoga ridge.
  const inset = index === 2 && width + 32 < height * 1.1 ? 0.17 * height : 0;
  const body = index === 5 ? h * 0.56 : h;
  const seconds = () => motion.value ? phases[index] : 0;
  let shown = -1;
  // The camera tracks a point on the floor. Offsetting its frustum by the
  // same distance cancels travel at z=0 for the ground, shadow and subject.
  const camera = (): CameraProps => {
    const pan = entry.active && motion.value ? -shiftX * Math.min(12, width * 0.024) : 0;
    return {
      position: [pan, 0, height], lookAt: [pan, 0, 0],
      fov: 2 * Math.atan(0.5) * 180 / Math.PI, near: 1, far: height * 6,
      view: { fullWidth: width, fullHeight: height, width, height, offsetX: -pan, offsetY: 0 }
    };
  };
  return (
    <div className="practice-home-art" aria-hidden="true" style={"height:" + height + "px;"}>
      <Canvas id={"practice-banner-" + id} flat camera={camera}
        style={"width:100%;height:" + height + "px;pointer-events:none;"}
        onFrame={() => {
          if (!entry.active || !homeBannerMoving()) return false;
          const tick = Math.floor(seconds() * 30);
          if (shown === tick) return false;
          shown = tick;
          return { scene: true as const };
        }}
      >
        <group position={[0, 0, -3 * height]} scale={4}>
          <Atmosphere index={index} dark={dark} width={width + 32} height={height}
            seconds={seconds} hour={Math.max(0, localMinute(now()) - 1) / 60} />
        </group>
        <group position={[0, -inset / 2, 0]}>
          <Terrain index={index} custom={custom} dark={dark} texture={landscape}
            width={Math.max(width + 32, height * (index === 6 ? 1.6 : 2))}
            height={height - inset} distance={height} seconds={seconds} />
        </group>
        <group position={[0, -(height - boardH) * 0.4, 0]}>
          <mesh position={[left + w / 2 - boardW / 2, boardH / 2 - (top + h - body / 2), 0]}
            renderOrder={5}>
            <planeGeometry args={[w, body]} />
            <meshBasicMaterial map={figure} transparent depthWrite={false} />
          </mesh>
          <BannerEffects index={index} dark={dark} width={boardW} height={boardH}
            left={left} top={top} figureWidth={w} figureHeight={h} seconds={seconds} />
        </group>
      </Canvas>
      <div className="practice-art-fade" style={"top:" + (height - 100) + "px;"} />
    </div>
  );
}
