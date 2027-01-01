// Only a save that takes a second shows a message:
// ziran run saving-message.test.ts
import { print } from "ziran";
import { savingFrame, savingSlowly, writeStatus } from "./state";

function expect(condition: boolean, message: string): void {
  if (!condition) throw message;
}

export function main(): void {
  for (const start of [5000, 90000]) {
    writeStatus.value = "unavailable";
    expect(!savingFrame(start) && !savingSlowly.value, "a new save is silent");
    expect(!savingFrame(start + 900) && !savingSlowly.value, "a short save is silent");
    expect(savingFrame(start + 1000) && savingSlowly.value, "a long save is shown");
    expect(!savingFrame(start + 1100) && savingSlowly.value, "and stays shown");
    writeStatus.value = "ok";
    expect(savingFrame(start + 1200) && !savingSlowly.value, "a finished save is not shown");
  }
  print("PASS message of a long save");
}
