'use strict';
const skins = [
  ['Lotus', '#82ebdb', '#103035', 'The current petals have a smooth two-tone finish. Fine veins, curled rims and deeper shadows separate the three layers.', 'Look at the tips as the flower opens. The outer petals lift first, then the inner folds catch up. The center stays clear for the number.'],
  ['Tidal', '#94cfff', '#122440', 'The current ribbons turn as a pair. The new strands bend individually, gathering into bright blue crests and spreading into translucent violet sheets.', 'Slow playback to half speed and follow one crest. The two sheets flow in opposite directions and settle together at the end of the inhale.'],
  ['Ember', '#ffb978', '#341e1a', 'The current sparks form two circles. A warmer core, tapered trails and a softer outer glow give the embers depth.', 'Follow a spark through the turn. The outer sparks drift farther than the core, then return along the same paths without a fresh burst of particles.'],
  ['Orbit', '#c4afff', '#211d3c', 'The current paths overlap at similar brightness. The new paths brighten as they come forward, with small points of light moving along them.', 'Watch the near and far arcs. Their tilt changes with the breath, and the points slow as the circle reaches its widest position.'],
  ['Bloom', '#ffadbd', '#331f2b', 'The current seeds are flat ovals. Each new seed has a curved tip, a rose-colored shadow and a peach edge.', 'Follow the spiral from the middle outward. The outer seeds twist a little farther as the flower opens. The inner seeds leave space for the count.'],
  ['Classic', '#80e8d8', '#102e36', 'Keep the original dark blue fill. It gives the turquoise timer a clearer edge than the brighter glass treatment.', 'The original disc, motion and integrated ring are identical on both sides.']
];

// Mirror skin-preview.ts. The first five Wim Hof breaths use level three,
// followed by the same five-breath ramp to level six as the default session.
const wim = [];
for (let breath = 0; breath < 30; breath++) {
  const half = (144 - Math.round(36 * Math.min(1, Math.max(0, (breath - 4) / 5)))) / 60;
  wim.push(half, half);
}
const presets = [[5, 0, 5, 0], [4, 4, 4, 4], [4, 7, 8, 0], wim];
function sample(parts, elapsed) {
  const total = parts.reduce((sum, value) => sum + value, 0);
  let left = Math.min(elapsed, total - 1e-8), i = 0;
  while (i < parts.length - 1 && left >= parts[i]) left -= parts[i++];
  const f = left / parts[i], counting = parts === wim;
  const phase = counting ? (i % 2) * 2 : i;
  return {
    amount: [f, 1, 1 - f, 0][phase],
    phase: ['Inhale', 'Hold', 'Exhale', 'Hold'][phase],
    value: counting ? Math.floor(i / 2) : Math.ceil(parts[i] - left),
    ticks: counting ? 30 : total,
    progress: counting ? (i + f) / parts.length : elapsed / total
  };
}

async function start() {
  const art = await PracticeArt();
  const find = selector => document.querySelector(selector);
  const nav = find('nav'), slider = find('#time'), play = find('#play');
  const mode = find('#mode'), speed = find('#speed'), zoom = find('#zoom');
  const panes = Array.from(document.querySelectorAll('article'), (el, side) => {
    const canvas = el.querySelector('canvas'), n = canvas.width;
    const address = art._render(side, 0, 1, 10, 0);
    if (!address) throw Error('Practice could not allocate the preview');
    const data = new Uint8ClampedArray(art.HEAPU8.buffer, address, n * n * 4);
    return {ctx: canvas.getContext('2d'), image: new ImageData(data, n, n),
      number: el.querySelector('strong'), label: el.querySelector('.phase')};
  });
  let skin = 0, elapsed = 3.8, previous, pending;
  let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw() {
    const state = sample(presets[mode.selectedIndex], elapsed);
    panes.forEach(({ctx, image, number, label}, side) => {
      art._render(side, skin, state.amount, state.ticks, state.progress);
      ctx.putImageData(skin === 5 ? panes[0].image : image, 0, 0);
      if (number.textContent !== String(state.value)) number.textContent = state.value;
      if (label.textContent !== state.phase) label.textContent = state.phase;
    });
    slider.value = elapsed;
    find('output').textContent = `${elapsed.toFixed(1)} / ${Number(slider.max).toFixed(1)} s`;
  }
  function select(index) {
    skin = index;
    panes[1].ctx.canvas.width = panes[1].ctx.canvas.height = index === 5 ? 320 : 512;
    const [name, color, glow, material, motion] = skins[index];
    document.body.style.setProperty('--accent', color);
    document.body.style.setProperty('--glow', glow);
    find('article+article small').textContent = index === 5 ? 'Original retained' : 'Proposed artwork';
    find('#name').textContent = name;
    find('#material').textContent = material;
    find('#motion').textContent = motion;
    Array.from(nav.children).forEach((el, i) => el.setAttribute('aria-pressed', i === index));
    draw();
  }
  skins.forEach(([name], i) => {
    const button = document.createElement('button'), icon = document.createElement('canvas');
    button.className = 'skin';
    const side = i === 5 ? 0 : 1;
    icon.width = icon.height = panes[side].image.width;
    art._render(side, i, 1, 0, 0);
    icon.getContext('2d').putImageData(panes[side].image, 0, 0);
    button.append(icon, name);
    button.onclick = () => select(i);
    nav.append(button);
  });
  function frame(now) {
    if (previous !== undefined) {
      elapsed = (elapsed + (now - previous) * Number(speed.value) / 1000) % Number(slider.max);
      draw();
    }
    previous = now;
    pending = requestAnimationFrame(frame);
  }
  function playback(active) {
    running = active;
    previous = undefined;
    cancelAnimationFrame(pending);
    play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none"><path d="' +
      (running ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3l15 9-15 9z') + '"/></svg>';
    play.setAttribute('aria-label', running ? 'Pause' : 'Play');
    if (running && !document.hidden) pending = requestAnimationFrame(frame);
  }
  play.onclick = () => playback(!running);
  document.addEventListener('visibilitychange', () => playback(running));
  slider.oninput = () => { playback(false); elapsed = Number(slider.value); draw(); };
  mode.onchange = () => {
    slider.max = presets[mode.selectedIndex].reduce((sum, part) => sum + part, 0);
    elapsed = 0;
    draw();
  };
  find('#reset').onclick = () => { elapsed = 0; draw(); };
  zoom.onclick = () => {
    const large = document.body.classList.toggle('closeup');
    zoom.setAttribute('aria-pressed', large);
    zoom.lastChild.textContent = large ? ' Standard size' : ' Enlarge';
  };
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,select,button') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space') playback(!running);
    else if (['ArrowRight', 'ArrowLeft'].includes(e.code)) {
      slider.value = elapsed + (e.code === 'ArrowRight' ? 1 : -1) / 30;
      slider.oninput();
    } else return;
    e.preventDefault();
  });
  select(0);
  playback(running);
}
if (typeof document !== 'undefined') start();
