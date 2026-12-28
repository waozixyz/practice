import { native } from "ziran";
import type { HumanoidPose } from "ziran/three/fiber";
import { loadFigure } from "./runners/figure";

const poseFor: (card: number, time: number) => HumanoidPose = native("practice.bannerPose");

// Mostly resting, with a slow look up on every third breath. The cosine
// settles at both ends so that the eyelids never snap between expressions.
function bathBlink(t: number) {
  const phase = t % 12;
  if (phase < 7.5 || phase >= 11) return 1;
  if (phase < 8.5) return .5 + .5 * Math.cos((phase - 7.5) * Math.PI);
  if (phase < 10) return 0;
  return .5 - .5 * Math.cos((phase - 10) * Math.PI);
}

// Vary the gaps between blinks. Close quickly, then ease the lids open
// a little more slowly. Use scene time so paused guides stay still.
function blink(t: number) {
  const phase = t % 16.7;
  let age = phase - 2.4;
  if (phase >= 14.8) age = phase - 14.8;
  else if (phase >= 9.5) age = phase - 9.5;
  else if (phase >= 6.4) age = phase - 6.4;
  if (age < 0 || age >= .32) return 0;
  if (age < .1) return .5 - .5 * Math.cos(Math.PI * age / .1);
  if (age < .16) return 1;
  return .5 + .5 * Math.cos(Math.PI * (age - .16) / .16);
}

export function BannerPerson(props: { index: number; yogaCharacter?: number; custom: boolean; seconds: () => number }) {
  const index = props.index;
  const man = index === 0 || index === 3 || index === 4 || (index === 2 && props.yogaCharacter === 1);
  const scale = man && index !== 3 ? 0.96 : 1.04;
  // Ground offsets measured from the posed soles (seat and ankles for
  // meditation). The parent supplies any mat or cushion elevation.
  let y = -0.058;
  if (index === 0) y = -0.48;
  if (index === 1 || index === 3) y = -0.871;
  if (index === 4) y = -0.091;
  if (index === 6) y = props.custom ? -0.336 : -0.291;
  const card = props.custom && index === 6 ? 8 : index;
  const offset = card * .17;
  const eyelids = () => index === 0 ? bathBlink(props.seconds()) : blink(props.seconds() + offset);
  const frame = { pose: poseFor(card, 0) };
  let shown = 0;
  const wardrobe = index === 4 ? "taichi" : index === 2 ? "salutation" : "workout";
  const model = loadFigure(man ? 1 : 0, wardrobe, () => {
    const t = props.seconds();
    if (t !== shown) {
      frame.pose = poseFor(card, t);
      shown = t;
    }
    return frame;
  }, index === 3 ? 1 : eyelids);
  return (
    <group position={[0, y, index === 0 ? -.59 : 0]} rotation={[0, Math.PI, 0]} scale={scale}>
      {model}
    </group>
  );
}

// Lay the same rig on the pillow and relax the floating figure's limbs.
export function RecliningGuide(props: { spirit: boolean }) {
  const floating = props.spirit;
  const frame = { pose: poseFor(floating ? 9 : 5, 0) };
  const guide = loadFigure(0, floating ? "taichi" : "workout", () => frame, 1, floating ? .64 : 1);
  return (
    <group>
      <group position={[.87, .12, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <group rotation={[0, 0, Math.PI / 2]}>{guide}</group>
      </group>
      {floating && <pointLight position={[-.48, .3, .33]} color="#6aeaff" intensity={.54} distance={.85} />}
      {floating && <pointLight position={[.36, .27, .32]} color="#91dfff" intensity={.38} distance={.8} />}
    </group>
  );
}
