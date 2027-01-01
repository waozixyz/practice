import { DoubleSide, type Vector3 } from "ziran/three/fiber";

// Build once in metres. Local +Z points out of the open side of each room,
// halfway between the two extreme camera headings. Nothing follows the camera.
const floorY = -0.015;
const turn = 2 * Math.PI;
const linear: number[] = [];

function makePlace(index: number) {
  const night = index === 1;
  const garden = index === 2;
  const day = index === 3;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  if (!linear.length) {
    for (let i = 0; i < 256; i++) {
      const c = i / 255;
      linear.push(c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    }
  }
  // Stable placement of leaves, stars, stone facets and water glints.
  let seed = 139;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function vertex(p: Vector3, color: number, light: number) {
    positions.push(p[0], p[1], p[2]);
    colors.push(linear[color >> 16] * light, linear[(color >> 8) & 255] * light, linear[color & 255] * light);
  }
  // The first and opposite edges can carry different light or colour.
  function quad(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
    color: number,
    light = 1,
    end = color,
    endLight = light,
  ) {
    const n = positions.length / 3;
    vertex(a, color, light);
    vertex(b, color, light);
    vertex(c, end, endLight);
    vertex(d, end, endLight);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  function horizontal(
    x: number,
    y: number,
    z: number,
    w: number,
    depth: number,
    color: number,
    light = 1,
    endLight = light,
  ) {
    quad([x, y, z], [x + w, y, z], [x + w, y, z + depth], [x, y, z + depth], color, light, color, endLight);
  }
  function wall(x: number, y: number, z: number, w: number, h: number, color: number, top = color) {
    quad([x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], color, 1, top);
  }
  // Tapered rings for turned wood, ceramics, boulders and leaning stems.
  function ring(
    x: number,
    y: number,
    z: number,
    bottom: number,
    top: number,
    h: number,
    color: number,
    sides = 8,
    lean = 0,
    depth = 1,
  ) {
    for (let i = 0; i < sides; i++) {
      const a = (turn * i) / sides;
      const b = (turn * (i + 1)) / sides;
      const u = Math.cos(a),
        v = Math.cos(b);
      const s = Math.sin(a) * depth,
        t = Math.sin(b) * depth;
      const light = 0.72 + 0.28 * Math.sin(a - 0.35);
      quad(
        [x + u * bottom, y, z + s * bottom],
        [x + v * bottom, y, z + t * bottom],
        [x + lean + v * top, y + h, z + t * top],
        [x + lean + u * top, y + h, z + s * top],
        color,
        light * 0.68,
        color,
        light * 1.15,
      );
    }
  }
  function foliage(x: number, y: number, z: number, radius: number, color: number) {
    ring(x, y - radius * 0.35, z, 0, radius, radius * 0.38, color, 7, 0, 0.76);
    ring(x, y + radius * 0.03, z, radius, 0, radius * 0.46, color, 7, 0, 0.76);
    for (let i = 0; i < 12; i++) {
      const a = turn * random();
      const r = radius * (0.45 + random() * 0.65);
      const px = x + r * Math.cos(a),
        pz = z + r * Math.sin(a);
      const py = y + radius * (random() * 0.52 - 0.15);
      const w = radius * 0.24;
      quad(
        [px - w, py, pz],
        [px, py - w * 0.34, pz + w],
        [px + w, py + w * 0.5, pz],
        [px, py + w * 0.55, pz - w],
        color,
        0.6,
        color,
        1.25 + random(),
      );
    }
  }

  // Wide apron for the shallow orthographic view. Narrow joints and a pool
  // of reflected light run across the planks (large slate slabs in the garden).
  const floor = night ? 0x354d77 : garden ? 0x41736a : 0xefba85;
  const pitch = garden ? 0.82 : 0.24;
  horizontal(-48, floorY - 0.002, -2.65, 96, 80, floor, 0.48);
  for (let row = 0; row < 80 / pitch; row++) {
    const z = -2.65 + row * pitch;
    const light = (0.91 + 0.12 * random()) * (day ? 1 : 0.55 + 0.5 / (1 + z * z * 0.08));
    const width = z > 7 ? 48 : garden ? 1.64 : 3.6;
    const count = Math.ceil((5 + Math.abs(z) * 0.55) / width);
    for (let j = -count; j <= count; j++) {
      const x = (j - (row % 2) * 0.5) * width;
      const shade = light * (0.91 + 0.09 * random());
      // Adjacent slabs meet edge to edge. Subpixel gaps shimmer during a pan.
      const right = x + width,
        front = z + pitch;
      const glow = day ? 0.16 : 0.69;
      const leftLight = shade * (1 + glow / (1 + x * x + z * z * 0.08));
      const rightLight = shade * (1 + glow / (1 + right * right + z * z * 0.08));
      quad(
        [x, floorY, z],
        [x, floorY, front],
        [right, floorY, front],
        [right, floorY, z],
        floor,
        leftLight,
        floor,
        rightLight,
      );
    }
  }

  // Distant atmosphere, then successive ridgelines and a lower water plane.
  wall(
    -18,
    -2,
    -12,
    36,
    3,
    garden ? 0x365955 : night ? 0x7695c1 : 0xffdfb1,
    garden ? 0x173b37 : night ? 0x284779 : 0xffedce,
  );
  wall(
    -18,
    1,
    -12,
    36,
    3.4,
    garden ? 0x173b37 : night ? 0x284779 : 0xffedce,
    garden ? 0x081f22 : night ? 0x09142e : 0x82c8eb,
  );
  wall(-18, 4.4, -12, 36, 14, garden ? 0x081f22 : night ? 0x09142e : 0x82c8eb);
  for (let layer = 0; layer < 3; layer++) {
    const z = -10 + layer * 1.65;
    const tint = garden
      ? [0x284e45, 0x1c3932, 0x112f2d]
      : night
        ? [0x395681, 0x243e66, 0x11294b]
        : [0xa4bcc3, 0x829ca1, 0x6e887e];
    let previous = 0;
    for (let i = 0; i < 80; i++) {
      const x = i * 0.35 - 14;
      const height =
        (garden ? 3.1 : 0.83) -
        0.33 * layer +
        0.36 * Math.sin(x * 1.5 + layer) +
        0.34 * Math.sin(x * 0.73 + layer * 2) +
        random() * 0.21;
      quad(
        [x, -1, z],
        [x + 0.35, -1, z],
        [x + 0.35, height, z - 0.45],
        [x, previous, z - 0.45],
        tint[layer],
        0.48,
        tint[layer],
        0.91 + random() * 0.18,
      );
      previous = height;
      if (!garden && layer === 2 && height > 0.1 && random() > 0.35) {
        const size = day ? 0.09 : 0.024;
        wall(x, height * 0.4, z + 0.03, size * 1.4, size, day ? 0xffe1b8 : 0xffbe69);
      }
    }
  }
  horizontal(-14, -0.29, -11, 28, 8.4, night ? 0x305182 : garden ? 0x285856 : 0x49adbb, 1.35, 0.55);
  for (let i = 0; i < 110; i++) {
    horizontal(
      random() * 16 - 8,
      -0.285,
      -6.6 + random() * 3.8,
      0.08 + random() * 0.36,
      0.024,
      night ? 0x88aada : garden ? 0x548681 : 0xb0e2db,
      0.4 + random() * 0.6,
    );
  }

  if (night) {
    for (let i = 0; i < 150; i++) {
      const size = 0.006 + random() * 0.014;
      wall(random() * 21 - 10.5, 0.7 + random() * 4.4, -11.7, size, size, 0xb6d2fa);
    }
    // A thin crescent cut from two arcs, open to the upper left.
    for (let i = 0; i < 24; i++) {
      const a = (i / 24 - 0.5) * 3.8,
        b = ((i + 1) / 24 - 0.5) * 3.8;
      const r = 0.23;
      function moon(t: number, inset: number): Vector3 {
        const u = r * Math.sin(t),
          v = r * Math.cos(t) - inset * (Math.cos(t) - Math.cos(1.9));
        return [1.1 + 0.8 * u + 0.6 * v, 1.62 + 0.6 * u - 0.8 * v, -11.3];
      }
      quad(moon(a, 0), moon(b, 0), moon(b, 0.055), moon(a, 0.055), 0xfff5d8);
    }
    wall(-8, 2.88, -2.29, 16, 0.24, 0x723921, 0x311d21);
    horizontal(-8, 3.12, -3.2, 16, 4.2, 0x261b24);
    wall(-8, 3.12, 1, 16, 10, 0x261b24, 0x111428);
    for (let i = -9; i <= 9; i++) {
      horizontal(i * 0.64, 3.04, -3.1, 0.09, 4.1, 0x653725);
    }
    for (const side of [-1, 1]) {
      const x = side * 2.62;
      ring(x, floorY, -2.24, 0.15, 0.13, 3, 0x874023, 12);
      for (const y of [0, 0.16, 2.63, 2.81]) {
        ring(x, y, -2.24, 0.19, 0.19, 0.085, 0x3c2524);
        ring(x, y + 0.085, -2.24, 0.19, 0.15, 0.03, 0xc48443);
      }
      ring(x, 2.34, -2.24, 0.077, 0.084, 0.57, 0x9a512b, 6, -side * 0.59);
      const lx = side * 2.04;
      ring(lx, 2.36, -2.05, 0.009, 0.009, 0.58, 0x9c6330, 5);
      ring(lx, 1.79, -2.05, 0.014, 0.006, 0.22, 0xbf4925, 5);
      ring(lx, 1.98, -2.05, 0.095, 0.095, 0.41, 0x723820);
      ring(lx, 2.01, -2.05, 0.096, 0.167, 0.17, 0xffbc49, 12);
      ring(lx, 2.18, -2.05, 0.167, 0.096, 0.18, 0xffcb65, 12);
      for (let i = 0; i < 12; i++) {
        foliage(
          side * (3.2 + random() * 2),
          1.9 + random() * 1.3,
          -3.4 - random(),
          0.32 + random() * 0.4,
          0x233e49,
        );
      }
    }
  }

  if (garden) {
    for (let i = 0; i < 47; i++) {
      const x = random() * 16 - 8,
        z = -6.4 + random() * 1.6;
      const lean = random() * 0.9 - 0.45;
      const radius = 0.035 + random() * 0.047;
      ring(x, -0.3, z, radius, radius * 0.63, 7, 0x34543a, 5, lean);
      for (let j = 1; j <= 6; j++) {
        const y = j * 0.71;
        ring(x + (lean * (y + 0.3)) / 7, y, z, radius * 1.06, radius, 0.035, 0x647343, 5);
      }
    }
    // Split cascade over a rock shelf into the pool behind the terrace.
    for (let i = 0; i < 14; i++) {
      const x = -2.95 + random() * 1.8;
      ring(x, -0.3, -4.52, 0.65, 0, 1.1 + random() * 2.2, 0x294843, 6, 0.18);
    }
    for (let i = 0; i < 17; i++) {
      const x = -2.48 + random() * 0.52;
      const z = -4.02 + random() * 0.15;
      const c = i % 3 === 0 ? 0xb8ded9 : 0x75a6ab;
      quad(
        [x, 2.16, z],
        [x + 0.039, 2.16, z],
        [x + 0.14, 1.06, z + 0.24],
        [x + 0.09, 1.06, z + 0.24],
        c,
        0.42,
        c,
        1,
      );
      quad(
        [x + 0.09, 1.06, z + 0.24],
        [x + 0.14, 1.06, z + 0.24],
        [x + 0.36, -0.28, z + 0.75],
        [x + 0.28, -0.28, z + 0.75],
        c,
        0.45,
        c,
        1.3,
      );
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 23; i++) {
        const x = side * (1.76 + random() * 4.6),
          z = -3.6 + random() * 0.88;
        const r = 0.25 + random() * 0.48;
        ring(x, -0.3, z, r, 0, r * 1.32, 0x485850, 6, 0.13);
        foliage(x, r * 0.9 - 0.21, z, r * 0.78, i % 2 ? 0x426127 : 0x294a32);
      }
      const x = side * 2.6;
      ring(x, floorY, -2.12, 0.18, 0.09, 0.33, 0x595b4d);
      ring(x, 0.31, -2.12, 0.22, 0.17, 0.07, 0x8d8863);
      ring(x, 0.38, -2.12, 0.132, 0.132, 0.21, 0xffd473);
      ring(x, 0.59, -2.12, 0.3, 0.055, 0.19, 0x626953);
      ring(x, 0.78, -2.12, 0.055, 0, 0.11, 0x999579);
      for (const dx of [-0.105, 0.105]) ring(x + dx, 0.38, -2.04, 0.018, 0.018, 0.22, 0x423923, 4);
    }
    ring(3.35, -0.3, -2.92, 0.33, 0.18, 2.13, 0x392729, 8, -0.54);
    ring(2.81, 1.83, -2.92, 0.18, 0.09, 1.42, 0x402b28, 8, 0.59);
    ring(2.81, 1.83, -2.92, 0.14, 0.04, 0.92, 0x412825, 8, -2.1);
    for (let i = 0; i < 45; i++) {
      const x = random() * 6.7 - 1.18;
      foliage(
        x,
        2.76 + random() * 0.83 - 0.54 * Math.sin(x),
        -2.8 - random() * 1.3,
        0.29 + random() * 0.46,
        [0x83202a, 0xae2822, 0xd54a28][i % 3],
      );
    }
  }

  if (day) {
    // A deep plaster arch with a shaded reveal and a sunlit inner lip.
    const span = 2.68;
    function arch(t: number, z: number, rim: number): Vector3 {
      return [(span + rim) * Math.cos(t), 1.78 + (1.41 + rim) * Math.sin(t), z];
    }
    for (let i = 0; i < 32; i++) {
      const a = (Math.PI * i) / 32,
        b = (Math.PI * (i + 1)) / 32;
      const p = arch(a, -2.21, 0.08),
        q = arch(b, -2.21, 0.08);
      quad(p, q, [q[0], 10, -2.21], [p[0], 10, -2.21], 0xf2c999, 1, 0xd79769);
      quad(p, q, arch(b, -2.21, 0), arch(a, -2.21, 0), 0xffe6b6, 1, 0xf4c087);
      quad(arch(a, -2.21, 0), arch(b, -2.21, 0), arch(b, -2.65, 0), arch(a, -2.65, 0), 0xbb815a, 1, 0xffdfab);
    }
    for (const side of [-1, 1]) {
      const x = side * span;
      wall(x, floorY, -2.21, side * 0.08, 1.8, 0xf3ba82, 0xffdda8);
      wall(x + side * 0.08, floorY, -2.21, side * 8, 10, 0xeab684, 0xf9dcb1);
      quad([x, floorY, -2.21], [x, floorY, -2.65], [x, 1.78, -2.65], [x, 1.78, -2.21], 0xd49568, 1, 0xffe0b1);
      // Fluted curtains gathered at each side of the opening.
      for (let i = 0; i < 10; i++) {
        const t = i / 10,
          u = (i + 1) / 10;
        const z = -2.13 + (i % 2) * 0.065,
          back = -4.19 - z;
        const shade = i % 2 ? 0.81 : 1;
        quad(
          [x - side * t * 0.26, 0, z],
          [x - side * u * 0.26, 0, back],
          [x - side * u * 0.18, 0.93, back],
          [x - side * t * 0.18, 0.93, z],
          0xffe6c1,
          shade,
          0xfff5db,
          shade,
        );
        quad(
          [x - side * t * 0.18, 0.93, z],
          [x - side * u * 0.18, 0.93, back],
          [x - side * u * 1.05, 2.96, back],
          [x - side * t * 1.05, 2.96, z],
          0xffefcf,
          shade,
          0xfff8e3,
          shade,
        );
      }
      const pot = side * 2.36;
      ring(pot, floorY, -1.66, 0.15, 0.24, 0.44, 0xcf7847, 12);
      ring(pot, 0.425, -1.66, 0.26, 0.26, 0.082, 0xf2ad70, 12);
      ring(pot, 0.507, -1.66, 0.26, 0, 0.012, 0x784432, 12);
      for (let j = 0; j < 7; j++) {
        const lean = random() * 0.77 - 0.385,
          h = 0.33 + random() * 0.62;
        ring(pot, 0.51, -1.66, 0.017, 0.008, h, 0x786237, 5, lean);
        foliage(pot + lean, 0.51 + h, -1.66, 0.19, j % 2 ? 0x8d974e : 0x687945);
      }
      for (let j = 0; j < 28; j++) {
        const dx = random() * 2.5;
        foliage(
          side * (1.14 + dx),
          3.51 - dx * 0.48 + random() * 0.58,
          -1.95 + random() * 0.24,
          0.14 + random() * 0.23,
          j % 3 ? 0xda4564 : 0x758137,
        );
      }
      for (let j = 0; j < 6; j++) {
        ring(side * (1.72 + j * 0.32), -0.29, -4.22, 0.19, 0, 1.12 + random() * 0.81, 0x507359, 7);
      }
    }
  }

  return (
    <mesh sceneImmutable={true} rotation={[0, (-46 * Math.PI) / 180, 0]}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
        <bufferAttribute attach="index" args={[indices, 1]} />
      </bufferGeometry>
      <meshBasicMaterial vertexColors={true} side={DoubleSide} />
    </mesh>
  );
}

const places: ReturnType<typeof makePlace>[] = [];
export function figurePlace(index: number) {
  if (index !== 1 && index !== 2 && index !== 3) return null;
  if (places[index] === undefined) places[index] = makePlace(index);
  return places[index];
}
