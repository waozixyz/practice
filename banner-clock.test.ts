import { print } from "ziran";
import { bannerDelta } from "./banner-clock";

function check(time: number, enabled: boolean, delta: number): void {
  if (bannerDelta(time, enabled) !== delta) {
    throw "Unexpected banner step at " + String(time);
  }
}

export function main(): void {
  check(500, true, 0);
  check(516, true, 16);
  // The scenery keeps moving for as long as Home is visible.
  for (let time = 532; time <= 600004; time += 16) {
    check(time, true, 16);
  }
  check(600020, false, 0);
  check(700000, true, 0);
  check(700016, true, 16);
  check(1, true, 0);
  check(17, true, 16);
  print("Banner keeps moving while visible");
}
