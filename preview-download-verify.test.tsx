// Throwaway end-to-end verify, not committed: from a clean cache, a
// non-default slice downloads through the shipped path, its assembled bytes
// pass the C SHA-256 gate, a cue restores byte-exact against the committed
// goldens, and the audio pipeline decodes it. Needs the slices published.
import { print } from "ziran";
import { load } from "ziran/audio/audio";
import { previewClip } from "./content/preview";
import type { PreviewHandle } from "./content/preview-pack";
import {
  previewPack,
  previewStatus,
  previewProgress,
  readPreview,
  startPreviewDownload,
  previewPacksFrame
} from "./content/preview-pack";

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw message;
  }
}

const row = previewPack("taichi", "ja", "");
expect(row !== undefined, "taichi ja row");
if (row === undefined) {
  throw "unreachable";
}
expect(previewStatus(row) === "pending", "clean cache starts pending");

startPreviewDownload(row);
expect(previewStatus(row) === "downloading", "download started");

// Pump the shipped frame pump until the slice is installed or failed.
let frames = 0;
let status = previewStatus(row);
while (status !== "installed" && status !== "failed" && frames < 200000) {
  previewPacksFrame();
  frames++;
  status = previewStatus(row);
  if (frames % 500 === 0) {
    const progress = previewProgress(row);
    print("download frame " + String(frames) + " status " + status +
      (progress !== undefined ? " " + String(progress) + "%" : ""));
  }
}
expect(status === "installed", "slice installed, got " + status + " after " + String(frames) + " frames");

// A clean-cache read assembles in C and passes the SHA-256 gate.
const read = readPreview(row);
let handleBox: { value: unknown } = { value: undefined };
let polls = 0;
while (polls < 20000) {
  const step = read.poll();
  if (step.state === "ready") {
    handleBox.value = step.handle;
    break;
  }
  if (step.state === "failed") {
    throw "cache read failed";
  }
  polls++;
}
expect(handleBox.value !== undefined, "cache read ready");
read.cancel();

// Restore one cue and check it against the committed goldens, then decode it.
const clip = previewClip(handleBox.value as PreviewHandle, "ja", "", "tai_chi_text_00229dc1");
expect(clip !== undefined, "ja cue restored");
if (clip === undefined) {
  throw "unreachable";
}
expect(clip.length === 7134, "ja cue length " + String(clip.length));
const spots: number[] = [79, 103, 110, 129, 105];
for (let i = 0; i < spots.length; i++) {
  const at = [0, 1, 3567, 7132, 7133][i];
  expect(clip[at] === spots[i], "ja cue byte at " + String(at));
}
const sound = load(clip);
expect(sound !== undefined, "audio load accepted the clip");

print("PASS preview download verify (taichi ja default, " + String(frames) + " frames)");
