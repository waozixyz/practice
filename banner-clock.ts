// Keep animation time separate from the frame clock, so scenery that was
// hidden never applies a long interval to its phase or parallax filters.
let previous = -1;

export function bannerDelta(time: number, enabled: boolean): number {
  const delta = previous < 0 ? 0 : time - previous;
  previous = enabled ? time : -1;
  return enabled && delta > 0 ? delta : 0;
}

// Decorative breathing and clouds can advance at 12 Hz. A pointer gesture,
// tilt or a new clock must be able to draw on the very next host frame.
export function bannerDue(time: number, drawn: number, interactive: boolean): number {
  if (interactive || drawn < 0 || time < drawn) return time;
  return drawn + 1000 / 12;
}
