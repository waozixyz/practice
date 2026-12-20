// Pair only completed clicks on the breathing stage. The platform's click
// count also depends on distance and saturates at three during rapid retries.
let firstTap = -1;
let contactTime = -1;
let contactX = 0;
let contactY = 0;

export function resetHoldTaps(): void {
  firstTap = -1;
  contactTime = -1;
}

// Capture the whole contact: a pan that returns to its starting point, a
// cancelled contact or a long press must also discard an earlier first tap.
export function holdPointerStart(
  time: number,
  x: number,
  y: number,
  enabled: boolean,
  waiting: boolean
): void {
  if (!enabled || !waiting || contactTime >= 0) {
    resetHoldTaps();
    return;
  }
  contactTime = time;
  contactX = x;
  contactY = y;
}

export function holdPointerMove(x: number, y: number): void {
  if (
    contactTime >= 0 &&
    (Math.abs(x - contactX) > 12 || Math.abs(y - contactY) > 12)
  ) {
    resetHoldTaps();
  }
}

export function holdPointerEnd(
  time: number,
  x: number,
  y: number,
  enabled: boolean,
  waiting: boolean
): boolean {
  holdPointerMove(x, y);
  const duration = time - contactTime;
  if (contactTime < 0 || duration < 0 || duration > 500) {
    resetHoldTaps();
    return false;
  }
  contactTime = -1;
  return holdTap(time, enabled, waiting);
}

export function holdTap(time: number, enabled: boolean, waiting: boolean): boolean {
  if (!enabled || !waiting) {
    resetHoldTaps();
    return false;
  }
  const gap = time - firstTap;
  if (firstTap < 0 || gap < 0 || gap > 500) {
    firstTap = time;
    return false;
  }
  // Ignore contact bounce without moving the start of the pair.
  if (gap < 50) {
    return false;
  }
  resetHoldTaps();
  return true;
}
