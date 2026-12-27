'use strict';
const practices = [
  {
    title: 'Sun Salutation',
    clips: [['plank', 'Lunge into plank'], ['sun', 'Full round']],
    chapters: [[0, 'Mountain'], [8, 'Upward salute'], [16, 'Forward fold'], [24, 'Low lunge'],
      [32, 'Plank'], [48, 'Eight-point pose'], [56, 'Cobra'], [64, 'Downward dog'],
      [72, 'Return lunge'], [80, 'Forward fold'], [88, 'Rise'], [96, 'Prayer']],
    timing: 'Making room for the knee',
    motion: 'Watch the front knee as the foot leaves the mat. The hips now rise first, then the toes skim back into plank. The palms stay planted and the transition still takes six seconds.',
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
    clips: [['squat', 'Squats'], ['jacks', 'Jumping jacks'], ['push', 'Push-ups']],
    timing: 'Control the descent',
    motion: 'Squats and push-ups spend more time lowering, then come up faster. Jumping jacks open more gradually. Each repetition keeps its original duration.',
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
let activeChapter;
let poseButtons = [];

function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}
function refresh() {
  if (!Number.isFinite(video.duration)) return;
  seek.value = video.currentTime;
  find('output').value = `${clock(video.currentTime)} / ${clock(Math.round(video.duration))}`;
  const current = [...chapters.children].findLast(button => Number(button.dataset.start) <= video.currentTime);
  if (current !== activeChapter) {
    activeChapter?.removeAttribute('aria-current');
    current?.setAttribute('aria-current', 'true');
    activeChapter = current;
  }
}
function start() {
  video.play().catch(() => updatePlayButton());
}
function toggle() {
  if (video.paused) start();
  else video.pause();
}
function updatePlayButton() {
  play.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  find('#play path').setAttribute('d', video.paused ? 'M6 4L20 12L6 20Z' : 'M6 5H10V19H6Z M14 5H18V19H14Z');
}
function frame(direction) {
  if (!Number.isFinite(video.duration)) return;
  video.pause();
  const index = Math.round(video.currentTime * 30) + direction;
  video.currentTime = Math.max(0, Math.min(index, Math.round(video.duration * 30) - 1)) / 30;
}
function loadClip() {
  video.pause();
  chapters.replaceChildren(...(clip.value === 'sun' ? poseButtons : []));
  video.onloadedmetadata = () => {
    seek.max = video.duration;
    video.currentTime = clip.value === 'sun' ? 10 : 0;
    video.playbackRate = Number(rate.value);
    refresh();
    if (!reducedMotion.matches) start();
  };
  video.src = `${clip.value}.mp4`;
}
function selectPractice(practice, index) {
  tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', i === index));
  find('h1').textContent = practice.title;
  for (const key of ['timing', 'motion', 'surface', 'texture']) find(`#${key}`).textContent = practice[key];
  clip.replaceChildren(...practice.clips.map(([id, title]) => new Option(title, id)));
  clip.hidden = practice.clips.length === 1;
  poseButtons = (practice.chapters || []).map(([startTime, title]) => {
    const button = document.createElement('button');
    button.textContent = title;
    button.dataset.start = startTime;
    button.onclick = () => {
      video.currentTime = startTime;
      if (!reducedMotion.matches) start();
    };
    return button;
  });
  loadClip();
}
for (const view of views) view.onclick = () => {
  find('.stage').dataset.view = view.dataset.view;
  views.forEach(button => button.setAttribute('aria-pressed', button === view));
};
tabs.forEach((tab, i) => tab.onclick = () => selectPractice(practices[i], i));
clip.onchange = loadClip;
play.onclick = video.onclick = toggle;
video.onplay = video.onpause = updatePlayButton;
video.ontimeupdate = video.onseeked = refresh;
rate.onchange = () => video.playbackRate = Number(rate.value);
seek.oninput = () => {
  video.pause();
  video.currentTime = Number(seek.value);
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
selectPractice(practices[0], 0);
