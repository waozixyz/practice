import { flagSetting, numberSetting } from "./settings";
import { patternSeconds } from "./runners/pattern-phases";
import {
  breathSessionInit,
  effectiveHalfTicks,
  defaultSpeedLevel,
  defaultMaxBreaths,
  defaultProgressiveStartSpeed
} from "./runners/breath";

// Silent preview. Read the runner settings once, never from the animation loop.
export function previewClock(pattern: boolean) {
  const parts: number[] = [];
  if (pattern) {
    const preset = numberSetting("patterns_preset", 0, 0, 4);
    const custom = [0, 1, 2, 3].map((i) => numberSetting("patterns_custom_" + i, 4, 0, 60));
    for (let i = 0; i < 4; i++)
      parts.push(Math.max(i % 2 === 0 ? 1 : 0, patternSeconds(preset, custom, i)));
  } else {
    const s = breathSessionInit();
    s.speedLevel = numberSetting("whm_speed", defaultSpeedLevel, 1, 8);
    s.progressiveStartSpeed = numberSetting(
      "whm_start_speed",
      defaultProgressiveStartSpeed,
      1,
      8
    );
    s.progressiveSpeed = flagSetting("whm_progressive", true) ? 1 : 0;
    s.maxBreaths = numberSetting("whm_breaths", defaultMaxBreaths, 15, 80);
    for (s.count = 0; s.count < s.maxBreaths; s.count++) {
      const half = effectiveHalfTicks(s) / 60;
      parts.push(half, half);
    }
  }
  const total = parts.reduce((sum, part) => sum + part, 0);
  let at = 0,
    elapsed = 0,
    last = -1,
    progress = 0,
    radius = 0;
  function step(time: number, paused: boolean) {
    if (last >= 0 && time >= last && !paused && time - last < 1000)
      elapsed += (time - last) / 1000;
    last = time;
    while (elapsed >= parts[at]) {
      elapsed -= parts[at];
      at = (at + 1) % parts.length;
    }
    const f = elapsed / parts[at];
    if (pattern) {
      radius = at === 0 ? f : at === 1 ? 1 : at === 2 ? 1 - f : 0;
      let passed = elapsed;
      for (let i = 0; i < at; i++) passed += parts[i];
      progress = passed / total;
    } else {
      radius = at % 2 === 0 ? f : 1 - f;
      progress = (at + f) / parts.length;
    }
  }
  return {
    step,
    radius: () => radius,
    ticks: () => (pattern ? total : parts.length / 2),
    progress: () => progress,
    seconds: () => Math.ceil(parts[at] - elapsed),
    value: () => (pattern ? Math.ceil(parts[at] - elapsed) : 1 + Math.floor(at / 2))
  };
}
