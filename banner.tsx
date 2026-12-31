import { bannerDelta, bannerDue } from "./banner-clock";
import { native, signal, viewport } from "ziran";
import type { Element, PointerEvent, Resource } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practiceIsHosted } from "./state";
import { practices } from "./registry";
import type { PracticeKey } from "./registry";
import { Canvas } from "ziran/three/fiber";
import { astralModel, Daybed } from "./runners/astral_scene";
import { Equipment, Platform } from "./banner-stage";
import { Water } from "./banner-water";
import { Landscape } from "./banner-landscape";
import { BannerPerson } from "./banner-people";
import { Atmosphere } from "./banner-atmosphere";
import { BannerEffects } from "./banner-effects";

const motion = signal(true);
let suspended = false;
let paceScenery = false;
let activeBanner = -1;
let stillActive = false;
const phases: number[] = [];
for (let i = 0; i <= practices.length; i++) phases.push(0);
let targetX = 0;
let filteredX = 0;
let shiftX = 0;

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
  // A mouse can cross the entire window in one gesture. Limit its travel
  // to one fifth of the physical tilt range and ease direction changes.
  const target = android ? tiltX : targetX * .2;
  // Two low-pass stages ease into reversals. Duplicate ticks and suspended
  // tabs must never jump to centre or fast-forward across the whole scene.
  const elapsed = Math.min(40, delta);
  const weight = elapsed / ((android ? 110 : 165) + elapsed);
  filteredX += (target - filteredX) * weight;
  shiftX += (filteredX - shiftX) * weight;
  if (Math.abs(shiftX - target) < 0.0001 && Math.abs(filteredX - target) < 0.0001) {
    shiftX = filteredX = target;
  }
}

/** Whether the scenery is advancing. */
export function homeBannerMoving(): boolean {
  return !stillActive && motion.value && !suspended;
}

export function homeBannerFrame(
  time: number,
  reducedMotion: boolean,
  android: boolean,
  visible: boolean,
  background = false,
  desktopIdle = false
): boolean {
  // Keep the mounted scene and its phase. Toggling reduced motion here would
  // rebuild every cached layer on hide and again on restore.
  paceScenery = desktopIdle;
  suspended = background;
  if (suspended) {
    bannerDelta(time, false);
    return false;
  }
  const enabled = visible && !reducedMotion && !stillActive;
  const changed = motion.value !== enabled;
  motion.value = enabled;
  const delta = bannerDelta(time, enabled);
  if (!enabled) {
    lastTilt = -1;
    tiltX = targetX = filteredX = shiftX = 0;
    return changed;
  }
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

export function bannerHeight(yoga = false) {
  const screen = viewport();
  const controls = screen.width >= 680 ? 225 : 218;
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
  if (!motion.value) {
    return false;
  }
  // Native paging already suspends scene callbacks until the snap completes.
  // A single-card tab still needs to breathe while a finger moves over it.
  if (event.pointerType === "touch") return false;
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
  still?: Resource;
  yogaCharacter: number;
  android: boolean;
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
  still?: Resource;
  yogaCharacter?: number;
  android?: boolean;
  active: boolean;
  practice: PracticeKey;
  dark: () => boolean;
  short: () => boolean;
  id: string;
}) {
  const index = illustrationFor(props.practice, props.short());
  const dark = props.dark();
  if (props.active) {
    activeBanner = index;
    stillActive = !!props.still;
  }
  const id = props.id;
  const width = viewport().width;
  const height = bannerHeight(index === 2);
  const yogaCharacter = index === 2 && props.yogaCharacter === 1 ? 1 : 0;
  const prior = scenes[id];
  if (
    prior &&
    prior.node &&
    prior.index === index &&
    prior.still === props.still &&
    prior.yogaCharacter === yogaCharacter &&
    prior.android === !!props.android &&
    prior.dark === dark &&
    prior.width === width &&
    prior.height === height &&
    prior.moving === motion.value
  ) {
    prior.active = props.active;
    return prior.node;
  }
  const entry: Scene = {
    still: props.still,
    yogaCharacter,
    android: !!props.android,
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

function AstralGuide(props: { seconds: () => number }) {
  const lift = () => 0.66 + 0.05 * Math.sin(props.seconds() * 0.72);
  return (
    <group position={[0, .215, 0]} rotation={[0, -.12, 0]}>
      <Daybed />
      {astralModel("Rest")}
      <group position={[0, lift(), 0]} rotation={[0, 0, -.05]}>
        {astralModel("Spirit")}
      </group>
      <group position={[-.21, .16, 0]} rotation={[0, 0, Math.PI / 2]}
        scale={[lift(), 1, 1]}>
        {astralModel("Cord")}
      </group>
    </group>
  );
}

function buildScene(id: string, entry: Scene) {
  const { index, dark, width, height } = entry;
  if (entry.still) {
    const diameter = Math.round(Math.min(width * 0.78, height * 0.65));
    return (
      <div className="practice-home-art practice-still" aria-hidden="true" style={"height:" + height + "px;"}>
        <div className="practice-still-halo" style={"width:" + diameter + "px;height:" + diameter + "px;"} />
        <img id={"practice-still-" + id} src={entry.still} alt="" />
      </div>
    );
  }
  const custom = id === "workout-custom";
  const seconds = () => motion.value ? phases[index] : 0;
  let shown = -1;
  let drawn = -1;
  const angle = () => entry.active && motion.value ? shiftX * .046 : 0;
  // Frame shorter poses with their equipment and shadows. The pivot is the
  // shared point of contact, so a larger seated guide stays on the cushion.
  const size = [1.2, 1.51, 1, 1.51, 1, 1.09, 1.08, 1][index];
  const extent = index === 5 ? 2.48 : index === 0 ? 2.16 : index === 1 || index === 3 ? 1.77 : 1.48;
  const span = Math.max(index === 2 ? 3.08 : 2.58, extent * height / width);
  // Keep immutable subtrees by identity, including when this card moves
  // between carousel slots. A theme or size change creates a new scene.
  const platform = Platform({index, custom, dark});
  const landscape = Landscape({index, custom, dark});
  const equipment = Equipment({index, dark, seconds});
  // Construct the rig once per card. Its pose and eyelids read the live clock.
  const guide = index === 5 ? AstralGuide({seconds}) : BannerPerson({index, custom, seconds, yogaCharacter: entry.yogaCharacter});
  // The translucent second figure needs an extra depth pass. Keep the
  // surrounding text and controls at display resolution on every card.
  const phoneDpr = index === 5 ? .875 : 1;
  // The camera and near geometry share a single stationary frame. Turn only
  // the distant environment around the platform when the viewer leans.
  return (
    <div className="practice-home-art" aria-hidden="true" style={"height:" + height + "px;"}>
      <Canvas id={"practice-banner-" + id} flat dpr={entry.android ? phoneDpr : undefined}
        gl={entry.android ? {antialias: false} : undefined}
        camera={{position: [0, 1.42, 6], lookAt: [0, index === 2 ? .98 : .8, 0],
          fov: 2 * Math.atan(span / 12) * 180 / Math.PI, near: .1, far: 56}}
        style={"width:100%;height:" + height + "px;pointer-events:none;"}
        onFrame={(time) => {
          if (!entry.active || !homeBannerMoving()) {
            drawn = -1;
            return { nextFrame: time + 1000 };
          }
          const interactive = !paceScenery || shiftX !== targetX * .2;
          const due = bannerDue(time, drawn, interactive);
          if (time < due) return { nextFrame: due };
          const tick = seconds();
          if (shown === tick) return false;
          shown = tick;
          drawn = time;
          return interactive
            ? { scene: true as const }
            : { scene: true as const, nextFrame: bannerDue(time, drawn, false) };
        }}
      >
        <ambientLight intensity={dark ? 1.03 : 1.21} color={dark ? "#acbfff" : "#e2efff"} />
        <directionalLight position={[-3,4,4]} color={dark ? "#ffdfc5" : "#fff1df"}
          intensity={dark ? 1.34 : 1.78} />
        <directionalLight position={[3,2,-4]} color={dark ? "#8be7ff" : "#ffd399"} intensity={1.4} />
        <Atmosphere index={custom ? 8 : index} dark={dark} width={width} height={height}
          seconds={seconds} hour={Math.max(0, localMinute(now()) - 1) / 60} />
        <group rotation={[0, angle(), 0]}>
          {landscape}
        </group>
        <Water index={index} dark={dark} seconds={seconds} />
        {platform}
        <group scale={size}>
          {equipment}
          <BannerEffects aspect={width / height} index={index} dark={dark} seconds={seconds} />
          {index === 5 ? guide : (
            <group position={[0, index === 1 || index === 3 ? .13 : index === 2 ? .015 : 0, 0]}>
              {guide}
            </group>
          )}
        </group>
      </Canvas>
      <div className="practice-art-fade" style={"top:" + (height - 100) + "px;"} />
    </div>
  );
}
