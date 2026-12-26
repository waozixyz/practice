// Keep animation time separate from the frame clock so waking cannot advance
// a paused sky or apply a long interval to the parallax filters.
let since = -1;
let previous = -1;
let resting = false;

export function wakeBanner(): boolean {
  if (resting) previous = -1;
  since = -1;
  resting = false;
  return false;
}

export function bannerResting(): boolean {
  return resting;
}

export function bannerDelta(time: number, enabled: boolean): number {
  const delta = previous < 0 ? 0 : time - previous;
  previous = time;
  if (!enabled) {
    wakeBanner();
    previous = -1;
    return 0;
  }
  if (delta < 0) {
    since = time;
    resting = false;
    return 0;
  }
  if (since < 0) since = time;
  resting = time - since >= 30000;
  return resting ? 0 : delta;
}
