import type { HumanoidPose, Quaternion } from "ziran/three/fiber";
import { loadFigure, type FigureFrame } from "./runners/figure";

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
  const y = yaw  *  half, x = pitch  *  half, z = roll  *  half;
  return multiply([0, Math.sin(y), 0, Math.cos(y)], multiply(
    [Math.sin(x), 0, 0, Math.cos(x)], [0, 0, Math.sin(z), Math.cos(z)]
  ));
}

function poseFor(index: number, custom: boolean): HumanoidPose {
  const pose: HumanoidPose = {};
  for (const side of [1, -1]) {
    const name = side === 1 ? "left" : "right";
    // The T-pose's left arm points along -X, forward is -Z.
    function arm(out: number, down: number, reach: number, drop: number) {
      const upper = direction(-side * out, 0, side * down);
      const lower = direction(-side * reach, 0, side * drop);
      pose[name + "UpperArm"] = upper;
      pose[name + "LowerArm"] = local(upper, lower);
    }
    function leg(thigh: number, shin: number, turn: number, spread: number) {
      const upper = direction(side * turn, thigh, -side * spread);
      const lower = direction(side * turn, shin, -side * spread);
      pose[name + "UpperLeg"] = upper;
      pose[name + "LowerLeg"] = local(upper, lower);
      pose[name + "Foot"] = local(lower, direction(side * turn, 0, 0));
    }
    if (index === 0) {
      leg(92, -6, 14, 0);
      arm(10, 37, 54, -4);
    } else if (index === 1) {
      const upper = direction(side * 53, 96, 0);
      const lower = direction(side === 1 ? -64 : 82, 90, 0);
      pose[name + "UpperLeg"] = upper;
      pose[name + "LowerLeg"] = local(upper, lower);
      pose[name + "Foot"] = direction(0, -45, 0);
      arm(34, 65, 52, 26);
      pose[name + "Hand"] = direction(0, 0, -side * 20);
    } else if (index === 2) {
      arm(12, -64, 12, -82);
    } else if (index === 3) {
      arm(32, 52, 159, side === 1 ? 8 : 23);
      pose[name + "Hand"] = direction(-side * 22, side * 76, -side * 9);
    } else if (index === 4) {
      leg(24, -18, 16, 19);
      if (side === 1) arm(31, 24, 78, -29);
      else arm(44, 39, 91, 18);
    } else if (index === 6 && custom) {
      leg(66, -29, 28, 8);
      arm(75, 12, 100, -9);
    } else if (index === 6) {
      if (side === 1) leg(68, -10, 28, 0);
      else {
        leg(-22, -55.3, -28, 0);
        pose.rightFoot = local(direction(28, -55.3, 0), direction(-8, 0, 0));
      }
      if (side === 1) arm(-46, 53, 58, 40);
      else arm(71, 54, 107, -39);
    } else if (index === 7) {
      if (side === 1) {
        leg(102, -18, 22, 0);
        arm(-44, 50, 54, 53);
      } else arm(65, 56, 103, -48);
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
  if (index === 0) y = -0.384;
  if (index === 1) y = -0.871;
  if (index === 3) y = 0;
  if (index === 4) y = -0.091;
  if (index === 6) y = props.custom ? -0.336 : -0.291;
  const frame: FigureFrame = {
    position: [0, y, 0], rotation: [0, Math.PI, 0], scale: [scale, scale, scale],
    camera: { position: [0, 1.8, 6], lookAt: [0, 0.8, 0], zoom: 1 },
    pose: poseFor(index, props.custom)
  };
  const model = loadFigure(man ? 1 : 0, index === 4 ? "taichi" : "workout", () => {
    frame.pose.head = direction(0, -3 - Math.sin(props.seconds() * 1.5), 0);
    return frame;
  });
  return <group position={frame.position} rotation={frame.rotation} scale={frame.scale}>{model}</group>;
}
