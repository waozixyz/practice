// Keep animation time separate from the frame clock, so scenery that was
// hidden never applies a long interval to its phase or parallax filters.
let previous = -1;

export function bannerDelta(time: number, enabled: boolean): number {
  const delta = previous < 0 ? 0 : time - previous;
  previous = enabled ? time : -1;
  return enabled && delta > 0 ? delta : 0;
}
