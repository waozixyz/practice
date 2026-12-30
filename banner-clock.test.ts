import { print } from "ziran";
import { bannerDelta, bannerDue } from "./banner-clock";

function check(time: number, enabled: boolean, delta: number): void {
  if (bannerDelta(time, enabled) !== delta) {
    throw "Unexpected banner step at " + String(time);
  }
}

export function main(): void {
  let drawn = -1;
  let updates = 0;
  for (let time = 0; time < 1000; time++) {
    if (time >= bannerDue(time, drawn, false)) {
      drawn = time;
      updates++;
    }
  }
  if (updates !== 12 || bannerDue(930, drawn, true) !== 930 || bannerDue(5, drawn, false) !== 5) {
    throw "Unexpected idle, interactive or reset cadence";
  }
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
