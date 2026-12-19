// Pair only completed clicks on the breathing stage. The platform's click
// count also depends on distance and saturates at three during rapid retries.
let firstTap = -1;

export function resetHoldTaps(): void {
  firstTap = -1;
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
