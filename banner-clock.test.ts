import { print } from "ziran";
import { bannerDelta, bannerResting, wakeBanner } from "./banner-clock";

function check(time: number, enabled: boolean, delta: number, resting: boolean): void {
  if (bannerDelta(time, enabled) !== delta || bannerResting() !== resting) {
    throw "Unexpected banner state at " + String(time);
  }
}

export function main(): void {
  check(500, true, 0, false);
  check(516, true, 16, false);
  wakeBanner();
  check(1000, true, 484, false);
  check(30999, true, 29999, false);
  check(31000, true, 0, true);
  check(72000, true, 0, true);
  wakeBanner();
  check(72500, true, 0, false);
  check(72516, true, 16, false);
  check(102500, true, 0, true);
  check(102510, false, 0, false);
  check(200000, true, 0, false);
  check(230000, true, 0, true);
  check(1, true, 0, false);
  print("Banner idle and wake passed");
}
