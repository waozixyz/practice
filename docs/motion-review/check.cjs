const assert = require('node:assert/strict');
const fs = require('node:fs');
const createArt = require('../../build/motion-review/paint.js');

createArt().then(art => {
  const edge = 260;
  const plate = Buffer.alloc(3 * edge * edge * 6 * 3);
  function render(side, skin, fraction) {
    const size = side && skin !== 5 ? 512 : 320;
    const address = art._render(side, skin, fraction, 16, 0.25);
    assert(address);
    return Buffer.from(art.HEAPU8.subarray(address, address + size * size * 4));
  }
  for (let skin = 0; skin < 6; skin++) {
    const full = render(1, skin, 1);
    assert.notDeepEqual(full, render(1, skin, 0));
    if (skin === 5) assert.deepEqual(full, render(0, skin, 1));
    for (let row = 0; row < 3; row++) {
      const size = row === 0 || skin === 5 ? 320 : 512;
      const image = render(row > 0, skin, row === 2 ? 0 : 1);
      for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) {
        const from = 4 * (Math.floor(y * size / edge) * size + Math.floor(x * size / edge));
        const to = 3 * ((row * edge + y) * edge * 6 + skin * edge + x);
        const alpha = image[from + 3] / 255;
        for (let c = 0; c < 3; c++) plate[to + c] = image[from + c] * alpha + [14, 23, 34][c] * (1 - alpha);
      }
    }
    assert.deepEqual(full, render(1, skin, 1));
    const start = performance.now();
    for (let i = 0; i < 31; i++) {
      const p = i / 30;
      art._render(0, skin, p, 30, p);
      art._render(1, skin, p, 30, p);
    }
    console.log(skin, ((performance.now() - start) / 31).toFixed(2), 'ms per pair');
  }
  fs.writeFileSync('build/motion-review/frames.ppm', Buffer.concat([Buffer.from(`P6\n${edge*6} ${edge*3}\n255\n`), plate]));
});

const vm = require('node:vm');
const scripts = fs.readFileSync('docs/motion-review/review.js', 'utf8');
const {sample, presets} = vm.runInNewContext(scripts + '\n;({sample, presets})');
for (const parts of presets) {
  const total = parts.reduce((sum, x) => sum + x, 0);
  let previous = sample(parts, 0);
  for (let tick = 1; tick <= Math.round(total * 60); tick++) {
    const state = sample(parts, Math.min(total, tick / 60));
    assert(state.progress >= previous.progress && state.progress <= 1);
    assert(Math.abs(state.amount - previous.amount) < .011);
    assert(state.value >= 0 && state.value < 30);
    previous = state;
  }
}
assert.equal(sample(presets[1], 4).phase, 'Hold');
assert.equal(sample(presets[1], 8).phase, 'Exhale');
assert.equal(sample(presets[3], 4.79).value, 0);
assert.equal(sample(presets[3], 4.8).value, 1);
