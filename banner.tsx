import { native, signal, viewport } from "ziran";
import type { ImageHandle, Resource } from "ziran";
import { now, localMinute } from "ziran/time/time";
import { practiceIsHosted } from "./state";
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
// Keep the phase of each sky with its native canvas. Remounting a tab or
// changing the selected card can then reuse both paused neighbours.
const phases: number[] = [];
for (let index = 0; index < bannerLayers.length; index++) {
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

function needsBase(key: PracticeKey): boolean {
  return key === "sunsalutation" || key === "taichi";
}

// Tabs can skip over the next mounted slide. Offer only the artwork for
// their landing cards in the current theme, without advancing a painter.
export function bannerPreloads(dark: boolean, currentKind: number): Resource[] {
  const images: Resource[] = [];
  const seen = [false, false, false, false];
  for (let i = 0; i < practices.length; i++) {
    const entry = practices[i];
    if (entry.kind === currentKind || seen[entry.kind - 1]) {
      continue;
    }
    seen[entry.kind - 1] = true;
    if (needsBase(entry.key)) {
      images.push(practiceBanner(entry.key, dark));
    }
    const layers = bannerLayers[i][dark ? 1 : 0];
    images.push(layers[0]);
    images.push(layers[1]);
  }
  return images;
}

// Crop the complete painting as one unit. The vapour, stars, marker and
// foreground all share the same 2:1 coordinate space.
function artHeight(): number {
  const screen = viewport();
  const controls = screen.width >= 680 ? 276 : 338;
  return Math.max(150, screen.height - controls - (practiceIsHosted() ? 80 : 0));
}

function artWidth(): number {
  return Math.max(viewport().width, artHeight() * 2);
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
  const index = props.short() ? 7 : bannerIndex(props.practice);
  if (props.active) {
    activeBanner = index;
  }
  // The animated sky overlaps the opaque landscape. Only these two paintings
  // have translucent pixels below the sky that still need the original base.
  const base = needsBase(props.practice);
  const id = props.id;
  let lastTick = -1;
  let width = 0;
  let night = false;
  let cached: BannerFrame | undefined;
  const frame = (): BannerFrame => {
    const size = Math.min(680, artWidth());
    const previous = cached;
    if (
      previous !== undefined &&
      (!props.active || lastTick === tick.value) &&
      width === size &&
      night === props.dark()
    ) {
      return previous;
    }
    lastTick = tick.value;
    width = size;
    night = props.dark();
    const next = frameFor(index, night, width);
    cached = next;
    return next;
  };
  const layers = () => bannerLayers[index][props.dark() ? 1 : 0];
  const height = () => Math.floor(artWidth() / 2);
  return (
    <div
      className="practice-home-art"
      aria-hidden="true"
      style={"height:" + String(artHeight()) + "px;"}
    >
      <div
        className="practice-banner-scene"
        style={
          "width:" +
          String(artWidth()) +
          "px;height:" +
          String(height()) +
          "px;left:" +
          String((viewport().width - artWidth()) / 2) +
          "px;top:" +
          String((artHeight() - height()) / 2) +
          "px;"
        }
      >
        <img
          className="practice-banner"
          when={base || (!motion.value && !props.short())}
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
          onFrame={() => (props.active ? frame().sky : false)}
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
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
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
          style="left:31.25%;top:12.5%;width:37.5%;height:75%;"
          src={frame().marker}
          onFrame={() => (props.active ? (frame().marker ?? false) : false)}
          alt=""
        />
        <img
          className="practice-banner-layer"
          id={"practice-banner-steam-" + id}
          style="left:23.8%;top:10.5%;width:52.4%;height:68%;"
          when={motion.value && frame().steam !== undefined}
          src={frame().steam}
          onFrame={() => (props.active ? (frame().steam ?? false) : false)}
          alt=""
        />
      </div>
      <div
        className="practice-art-fade"
        style={"top:" + String(artHeight() - 120) + "px;"}
      />
    </div>
  );
}
