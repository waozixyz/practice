import type { HumanoidPose, Quaternion } from "ziran/three/fiber";
import { loadFigure } from "./runners/figure";

const half = Math.PI / 360;

function multiply(a: Quaternion, b: Quaternion): Quaternion {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}

// Specify segment directions in the upright model frame. The VRM expects
// each joint relative to its parent, including bent knees and elbows.
function local(parent: Quaternion, child: Quaternion): Quaternion {
  return multiply([-parent[0], -parent[1], -parent[2], parent[3]], child);
}

function direction(yaw: number, pitch: number, roll: number): Quaternion {
  const y = yaw * half, x = pitch * half, z = roll * half;
  // YXZ Euler order. Compose the axes directly without temporary quaternions.
  const sx = Math.sin(x), cx = Math.cos(x), sy = Math.sin(y), cy = Math.cos(y);
  const sz = Math.sin(z), cz = Math.cos(z);
  return [
    cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz,
    cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz
  ];
}

// Match the four sides of the breathing trail, including both holds.
function boxBreath(t: number) {
  const phase = t % 16;
  if (phase < 4) return -Math.cos(phase * Math.PI / 4);
  if (phase < 8) return 1;
  if (phase < 12) return Math.cos((phase - 8) * Math.PI / 4);
  return -1;
}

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

function poseFor(index: number, custom: boolean, t: number): HumanoidPose {
  const bath = index === 0, seated = index === 1;
  const breath = bath ? Math.sin(t * Math.PI / 2) : index === 3 ? boxBreath(t) : Math.sin(t * 1.18);
  const flow = Math.sin(t * .82);
  const pulse = Math.sin(t * 2.1);
  const lean = bath ? 15 : index === 6 ? -5 + 3 * pulse : 0;
  const twist = index === 4 ? 15 * flow : index === 7 ? 5 * pulse : 0;
  const bend = index === 2 ? 8 * flow : 0;
  const spine = direction(twist, lean + breath * (bath ? 3 : seated ? 4 : 1.8), bend);
  const pose: HumanoidPose = {
    spine, head: direction(twist * .35, bath ? -9 - 2 * breath : -4 - breath, -bend * .4)
  };
  if (bath) pose.chest = direction(0, 2.5 * breath, 0);
  if (seated) {
    // The ribcage follows the spine. Ease the chin down on the inhale so
    // the guide keeps her gaze steady as her shoulders lift and settle.
    pose.chest = direction(0, 3 * Math.sin(t * 1.18 - .18), 0);
    pose.head = direction(0, -4 - 5 * breath, 0);
  }
  const shoulders = seated ? multiply(spine, pose.chest) : spine;
  for (const side of [1, -1]) {
    const name = side === 1 ? "left" : "right";
    // The T-pose's left arm points along -X, forward is -Z.
    function arm(out: number, down: number, reach: number, drop: number) {
      const upper = direction(-side * out, 0, side * down);
      const lower = direction(-side * reach, 0, side * drop);
      // Keep the bath and seated arm directions independent of the spine.
      pose[name + "UpperArm"] = index < 2 ? local(shoulders, upper) : upper;
      pose[name + "LowerArm"] = local(upper, lower);
    }
    function leg(thigh: number, shin: number, turn: number, spread: number) {
      const upper = direction(side * turn, thigh, -side * spread);
      const lower = direction(side * turn, shin, -side * spread);
      pose[name + "UpperLeg"] = upper;
      pose[name + "LowerLeg"] = local(upper, lower);
      pose[name + "Foot"] = local(lower, direction(side * turn, 0, 0));
    }
    if (bath) {
      leg(92, -6, 14, 0);
      // Elbows stay close to the ribs, with forearms reaching into the bath.
      arm(44, 64 - 3 * breath, 102, 25);
      pose[name + "Hand"] = direction(0, side * 24, side * 12);
    } else if (index === 1) {
      const upper = direction(side * 53, 96, 0);
      const lower = direction(side === 1 ? -64 : 82, 90, 0);
      pose[name + "UpperLeg"] = upper;
      pose[name + "LowerLeg"] = local(upper, lower);
      pose[name + "Foot"] = direction(0, -45, 0);
      arm(34, 65 - 2 * breath, 52, 26 + 2 * breath);
      pose[name + "Hand"] = direction(0, 0, -side * 20);
    } else if (index === 2) {
      arm(12, -64 + 7 * breath, 12, -82 + 5 * breath);
    } else if (index === 3) {
      arm(32, 52 - 4 * breath, 159, (side === 1 ? 8 : 23) - 2 * breath);
      pose[name + "Hand"] = direction(-side * 22, side * 76, -side * 9);
    } else if (index === 4) {
      leg(24, -18, 16, 19);
      const sweep = side * flow;
      arm(38 - 8 * sweep, 31 - 9 * sweep, 85 - 13 * sweep, -6 - 25 * sweep);
      pose[name + "Hand"] = direction(0, side * 32, -side * 14);
    } else if (index === 6 && custom) {
      leg(66, -29, 28, 8);
      arm(75, 12 + 9 * pulse, 100, -9 + 10 * pulse);
    } else if (index === 6) {
      if (side === 1) leg(68, -10, 28, 0);
      else {
        leg(-22, -55.3, -28, 0);
        pose.rightFoot = local(direction(28, -55.3, 0), direction(-8, 0, 0));
      }
      if (side === 1) arm(-46, 53 + 9 * pulse, 58, 40 - 12 * pulse);
      else arm(71, 54 - 9 * pulse, 107, -39 + 12 * pulse);
    } else if (index === 7) {
      if (side === 1) {
        leg(97 + 10 * pulse, -18 + 8 * pulse, 22, 0);
        arm(-44, 50 - 10 * pulse, 54, 53 + 9 * pulse);
      } else arm(65, 56 - 12 * pulse, 103, -48 - 10 * pulse);
    }
  }
  return pose;
}

export function BannerPerson(props: { index: number; custom: boolean; seconds: () => number }) {
  const index = props.index;
  const man = index === 0 || index === 3 || index === 4;
  const scale = man ? 0.96 : 1.04;
  // Ground offsets measured from the posed soles (seat and ankles for
  // meditation). The parent supplies any mat or cushion elevation.
  let y = -0.058;
  if (index === 0) y = -0.48;
  if (index === 1) y = -0.871;
  if (index === 3) y = 0;
  if (index === 4) y = -0.091;
  if (index === 6) y = props.custom ? -0.336 : -0.291;
  const offset = (props.custom ? 8 : index) * .17;
  const eyelids = () => index === 0 ? bathBlink(props.seconds()) : blink(props.seconds() + offset);
  const frame = { pose: poseFor(index, props.custom, 0) };
  let shown = 0;
  const model = loadFigure(man ? 1 : 0, index === 4 ? "taichi" : "workout", () => {
    const t = props.seconds();
    if (t !== shown) {
      frame.pose = poseFor(index, props.custom, t);
      shown = t;
    }
    return frame;
  }, eyelids);
  return (
    <group position={[0, y, index === 0 ? -.59 : 0]} rotation={[0, Math.PI, 0]} scale={scale}>
      {model}
    </group>
  );
}

// Lay the same rig on the pillow and relax the floating figure's limbs.
export function RecliningGuide(props: { spirit: boolean }) {
  const floating = props.spirit;
  const pose: HumanoidPose = { head: direction(-24, -4, 0) };
  for (const side of [1, -1]) {
    const name = side === 1 ? "left" : "right";
    const upper = direction(0, 0, side * (floating ? 68 : 77));
    pose[name + "UpperArm"] = upper;
    pose[name + "LowerArm"] = local(upper, direction(0, 0, side * (floating ? 84 : 92)));
    pose[name + "UpperLeg"] = direction(0, 0, -side * 3);
    pose[name + "Foot"] = direction(side * 12, floating ? -22 : -9, 0);
  }
  const frame = { pose };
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
