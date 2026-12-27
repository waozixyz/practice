'use strict';
const practices = [
  {
    title: 'Sun Salutation',
    clips: [['return', 'Return lunge · 1:15'], ['plank', 'Lunge into plank'], ['sun', 'Full round']],
    chapters: [[0, 'Mountain'], [8, 'Upward salute'], [16, 'Forward fold'], [24, 'Low lunge'],
      [32, 'Plank'], [48, 'Eight-point pose'], [56, 'Cobra'], [64, 'Downward dog'],
      [72, 'Return lunge'], [80, 'Forward fold'], [88, 'Rise'], [96, 'Prayer']],
    timing: 'Room for the returning knee',
    motion: 'At 1:15 the knee now travels beside the ribs as the foot steps forward. Compare the palms in the plank replay, too. Both stay on the mat.',
    surface: 'Light across the mat',
    texture: 'The jade top catches light along the shoulders. Look for the shadows beneath the hands as they settle onto the woven mat.'
  },
  {
    title: 'Tai Chi',
    clips: [['horse', 'Parting the Wild Horse’s Mane'], ['crane', 'White Crane Spreads Its Wings']],
    timing: 'Follow the weight shift',
    motion: 'Watch the hips lead the turn and the wrists finish it. The hands follow by two frames, with a small settling motion in the ponytail.',
    surface: 'Linen in motion',
    texture: 'A fine weave follows the sleeves. Warm light along the wrap and a darker sash help separate the arms from the torso.'
  },
  {
    title: 'Workouts',
    clips: [['push', 'Push-ups'], ['move-4-1', 'Wall sit'], ['move-4-7', 'Forearm plank'],
            ['move-4-11', 'Side plank'], ['move-4-3', 'Crunches'], ['squat', 'Squats'], ['jacks', 'Jumping jacks']],
    timing: 'Balance and contact',
    motion: 'Watch the shoulders, hips and ankles move together in push-ups. Compare the ponytail in Wall sit and Crunches.',
    surface: 'A clearer silhouette',
    texture: 'A narrow band separates the top and leggings. Soft shadows under the feet and palms make it easier to see when they touch the floor.'
  },
  {
    title: 'Character',
    clips: [['portrait', 'Portrait']],
    timing: 'A quieter expression',
    motion: 'A slight smile, relaxed brows and brief blinks bring the face to life while she holds the prayer pose.',
    surface: 'Chestnut, jade and gold',
    texture: 'Softer light warms the skin. A five-petal lotus comb picks up the jade of the eyes and the gold trim on the outfit.'
  }
];
const find = selector => document.querySelector(selector);
const video = find('video');
const clip = find('#clip');
const play = find('#play');
const seek = find('#seek');
const rate = find('#rate');
const chapters = find('#chapters');
const tabs = [...document.querySelectorAll('nav button')];
const views = [...document.querySelectorAll('button[data-view]')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const library = find('#library');
const canvas = find('canvas');
const entries = window.motionLibrary.clips;
let motion, activeChapter, draw, request, lastTime, ticket = 0;
let seconds = 0, playing = false, lastFrame = -1;

function clock(s) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
function time() { return motion ? seconds : video.currentTime; }
function duration() { return motion ? motion.frames / 30 : video.duration; }
function refresh() {
  if (!Number.isFinite(duration())) return;
  seek.max = duration();
  seek.value = time();
  find('output').value = `${clock(time())} / ${clock(Math.round(duration()))}`;
  const chapter = [...chapters.children].findLast(button => Number(button.dataset.start) <= time());
  if (chapter !== activeChapter) {
    activeChapter?.removeAttribute('aria-current');
    chapter?.setAttribute('aria-current', 'true');
    activeChapter = chapter;
  }
  const index = Math.min(Math.floor(seconds * 30 + 1e-6), (motion?.frames || 1)-1);
  if (draw && index !== lastFrame) {
    draw(index);
    lastFrame = index;
  }
}
function tick(now) {
  if (!playing || !motion) return;
  seconds = (seconds + (now-lastTime) * Number(rate.value) / 1000) % duration();
  lastTime = now;
  refresh();
  request = requestAnimationFrame(tick);
}
function updatePlayButton() {
  const paused = motion ? !playing : video.paused;
  play.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  find('#play path').setAttribute('d', paused ? 'M6 4L20 12L6 20Z' : 'M6 5H10V19H6Z M14 5H18V19H14Z');
}
function start() {
  if (!motion) return video.play().catch(updatePlayButton);
  if (!draw || playing) return;
  playing = true;
  lastTime = performance.now();
  request = requestAnimationFrame(tick);
  updatePlayButton();
}
function pause() {
  video.pause();
  playing = false;
  cancelAnimationFrame(request);
  updatePlayButton();
}
function toggle() { if (motion ? playing : !video.paused) pause(); else start(); }
function jump(value) {
  if (motion) seconds = value;
  else video.currentTime = value;
  refresh();
}
function frame(direction) {
  if (!Number.isFinite(duration())) return;
  pause();
  const index = Math.round(time() * 30) + direction;
  jump(Math.max(0, Math.min(index, Math.round(duration() * 30) - 1)) / 30);
}
async function loadClip() {
  const id = ++ticket;
  pause();
  video.onloadedmetadata = video.onerror = null;
  const entry = entries.find(entry => entry.key === clip.value);
  motion = entry?.video ? null : entry;
  canvas.hidden = !motion;
  video.hidden = !!motion;
  draw = null;
  lastFrame = -1;
  seconds = 0;
  let startAt = entry?.start || 0;
  const marks = entry?.chapters || (clip.value === 'sun' ? practices[0].chapters : []);
  chapters.replaceChildren(...marks.map(([at, title]) => {
    const button = document.createElement('button');
    button.textContent = title;
    button.dataset.start = at;
    button.onclick = () => {
      startAt = at;
      jump(at);
      if (!reducedMotion.matches) start();
    };
    return button;
  }));
  if (motion) {
    video.removeAttribute('src');
    video.load();
    refresh();
    canvas.style.visibility = 'hidden';
    try {
      const loaded = await window.loadMotion(canvas, motion);
      if (id !== ticket) return;
      draw = loaded;
      canvas.style.visibility = '';
      refresh();
    } catch(error) {
      if (id === ticket) find('output').value = error.message;
      return;
    }
    if (!reducedMotion.matches) start();
  } else {
    video.onloadedmetadata = () => {
      if (id !== ticket) return;
      video.playbackRate = Number(rate.value);
      video.currentTime = startAt;
      refresh();
      if (!reducedMotion.matches) start();
    };
    video.onerror = () => {
      if (id === ticket) find('output').value = `Could not open ${clip.selectedOptions[0].text}`;
    };
    video.src = entry?.video || `${clip.value}.mp4`;
  }
}
function options(list) {
  clip.replaceChildren(...list.map(([id,title]) => new Option(title,id)));
  clip.hidden = list.length === 1;
  loadClip();
}
function selectPractice(practice, index) {
  tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', i === index));
  find('h1').textContent = practice.title;
  for (const key of ['timing','motion','surface','texture']) find(`#${key}`).textContent = practice[key];
  library.replaceChildren();
  if (index === 1 || index === 2) {
    const list = entries.filter(entry=>entry.tai === (index === 1));
    const groups = ['Highlights', ...new Set(list.map(entry=>entry.group))];
    const initial = index === 2 ? 'Routines' : 'Highlights';
    function openGroup(group) {
      for (const b of library.children) b.setAttribute('aria-pressed', b.textContent === group);
      find('#motion').textContent = group === 'Routines'
        ? 'Choose an exercise below the player to jump to its first rep. Choose Setup to watch from the beginning.'
        : practice.motion;
      options(group === 'Highlights' ? practice.clips :
        list.filter(entry => entry.group === group).map(e => [e.key, e.title]));
    }
    for (const group of groups) {
      const button = document.createElement('button');
      button.textContent = group;
      button.onclick = () => openGroup(group);
      library.append(button);
    }
    openGroup(initial);
    return;
  }
  options(practice.clips);
}
for (const view of views) view.onclick = () => {
  find('.stage').dataset.view = view.dataset.view;
  views.forEach(button => button.setAttribute('aria-pressed', button === view));
};
tabs.forEach((tab, i) => tab.onclick = () => selectPractice(practices[i], i));
clip.onchange = loadClip;
play.onclick = video.onclick = canvas.onclick = toggle;
video.onplay = video.onpause = updatePlayButton;
video.ontimeupdate = video.onseeked = refresh;
rate.onchange = () => video.playbackRate = Number(rate.value);
seek.oninput = () => {
  pause();
  jump(Number(seek.value));
};
find('#back').onclick = () => frame(-1);
find('#next').onclick = () => frame(1);
find('#wide').onclick = () => document.fullscreenElement ? document.exitFullscreen() : find('#focus').requestFullscreen();
document.onkeydown = event => {
  if (event.target.matches('input, select, button') || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'Space') toggle();
  else if (event.code === 'ArrowLeft') frame(-1);
  else if (event.code === 'ArrowRight') frame(1);
  else return;
  event.preventDefault();
};
selectPractice(practices[2], 2);
