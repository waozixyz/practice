import { exerciseNames } from "./runners/workout_rules";
import { print } from "ziran";
import { native } from "ziran";
import jaSlice from "./content/preview/taichi-ja-default.bin";
import { previewClip, previewVoice } from "./content/preview";
import { bundledPreview, previewCatalog, previewPack } from "./content/preview-pack";
import type { PreviewHandle } from "./content/preview-pack";

const begin: (size: number, sha256: string) => PreviewHandle | undefined = native(
  "practice.previewBegin"
);

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw message;
  }
}

function bytesAt(clip: number[] | undefined, indexes: number[], message: string): number[] {
  expect(clip !== undefined, message + " is missing");
  if (clip === undefined) {
    return [];
  }
  const found: number[] = [];
  for (let i = 0; i < indexes.length; i++) {
    expect(clip.length > indexes[i], message + " byte " + String(indexes[i]));
    found.push(clip[indexes[i]]);
  }
  return found;
}

function same(a: number[] | undefined, b: number[], message: string): void {
  expect(a !== undefined, message + " is missing");
  if (a === undefined) {
    return;
  }
  expect(a.length === b.length, message + " length " + String(a.length));
  for (let i = 0; i < b.length; i++) {
    expect(a[i] === b[i], message + " byte " + String(i));
  }
}

const cues = ["start", "jumping_jacks", "go", "switch", "count_1", "count_2", "count_3"];
for (let i = 1; i < exerciseNames.length; i++) cues.push("next_" + exerciseNames[i]);
for (const lang of ["de", "en", "es", "ja"]) {
  for (const cue of cues) {
    const clip = previewVoice("workout", lang, "", "workout_say_" + cue);
    same(bytesAt(clip, [0, 1, 2, 3], cue), [79, 103, 103, 83], lang + " " + cue);
  }
}
expect(previewVoice("workout", "fr", "", "workout_say_go") === undefined, "unavailable workout language");

// Golden values captured from the released packs at split time. The C reader
// must answer the same bytes from the embedded default slice, from a whole
// downloaded slice, and from a handle assembled through the download path.
const enTaichi = {
  key: "tai_chi_text_00229dc1",
  length: 6648,
  spots: [79, 103, 32, 42, 160]
};
const jaTaichi = {
  length: 7134,
  spots: [79, 103, 110, 129, 105]
};
const salutation = {
  key: "sun_salutation_voice_breathe_in",
  length: 2971,
  spots: [79, 103, 50, 97, 218]
};

// 1. The embedded default slices answer the default language and voice.
const enClip = previewVoice("taichi", "en", "", enTaichi.key);
expect(enClip !== undefined, "embedded en taichi clip");
if (enClip !== undefined) {
  expect(enClip.length === enTaichi.length, "embedded en taichi length");
  const found = bytesAt(enClip, [0, 1, 3324, 6646, 6647], "embedded en taichi");
  expect(
    found[0] === enTaichi.spots[0] &&
      found[1] === enTaichi.spots[1] &&
      found[2] === enTaichi.spots[2] &&
      found[3] === enTaichi.spots[3] &&
      found[4] === enTaichi.spots[4],
    "embedded en taichi bytes"
  );
}

const salClip = previewVoice("sunsalutation", "en", "", salutation.key);
expect(salClip !== undefined, "embedded salutation clip");
if (salClip !== undefined) {
  expect(salClip.length === salutation.length, "embedded salutation length");
  const found = bytesAt(salClip, [0, 1, 1485, 2969, 2970], "embedded salutation");
  expect(
    found[0] === salutation.spots[0] &&
      found[1] === salutation.spots[1] &&
      found[2] === salutation.spots[2] &&
      found[3] === salutation.spots[3] &&
      found[4] === salutation.spots[4],
    "embedded salutation bytes"
  );
}

expect(previewVoice("taichi", "en", "", "missing_cue") === undefined, "unexpected en clip");
expect(
  previewVoice("sunsalutation", "en", "male", salutation.key) === undefined,
  "male voice must not answer from the default slice"
);

// 2. A whole downloaded slice reads like the original through the C reader.
const jaClip = previewClip(jaSlice, "ja", "", enTaichi.key);
expect(jaClip !== undefined, "ja slice clip");
if (jaClip !== undefined) {
  expect(jaClip.length === jaTaichi.length, "ja slice clip length");
  const found = bytesAt(jaClip, [0, 1, 3567, 7132, 7133], "ja slice clip");
  expect(found[2] === jaTaichi.spots[2] && found[3] === jaTaichi.spots[3], "ja slice bytes");
  expect(enClip !== undefined, "en clip for contrast");
  if (enClip !== undefined) {
    expect(enClip.length !== jaClip.length, "languages must differ");
  }
}
expect(
  previewClip(jaSlice, "en", "", enTaichi.key) === undefined,
  "the ja slice must not answer en cues"
);

// 3. The slice table carries every slice with its expected hash and size.
expect(previewCatalog.length === 40, "slice table rows");
const jaPack = previewPack("taichi", "ja", "");
expect(jaPack !== undefined, "taichi ja slice row");
if (jaPack !== undefined) {
  expect(
    jaPack.sha256 ===
      "d17ac0067fb4d71d1d939e8584db02c80847e68a0dee8ece7ebd8e5ae607ad6d" &&
      jaPack.size === 1283721,
    "taichi ja slice row values"
  );
}
const bundledRow = previewPack("sunsalutation", "en", "");
expect(bundledRow !== undefined, "bundled default row");
if (bundledRow !== undefined) {
  expect(bundledPreview(bundledRow), "the default row counts as bundled");
}

// 4. Handles assembled through the download path: byte-exact construction is
// proven by the C-side SHA-256 check on finish().
function u32(value: number): number[] {
  return [
    value & 255,
    (value >> 8) & 255,
    (value >> 16) & 255,
    (value >>> 24) & 255
  ];
}
const width = 20;
const clip1 = [
  13, 20, 27, 34, 41, 48, 55, 62, 69, 76, 83, 90, 97, 104, 111, 118, 125, 132,
  139, 146, 153, 160, 167, 174
];
const clip2 = [
  29, 40, 51, 62, 73, 84, 95, 106, 117, 128, 139, 150, 161, 172, 183, 194, 205,
  216, 227, 238, 249, 4, 15, 26
];
const name1 = "xx/default/k1";
const name2 = "xx/default/k2";
const indexAt = 12 + 2 * (width + 8);
const pack: number[] = [];
const magic = [0x50, 0x56, 0x4f, 0x31];
for (let i = 0; i < 4; i++) {
  pack.push(magic[i]);
}
for (let i = 0; i < 4; i++) {
  pack.push(u32(2)[i]);
}
for (let i = 0; i < 4; i++) {
  pack.push(u32(width)[i]);
}
function entry(name: string, start: number, length: number): void {
  for (let i = 0; i < width; i++) {
    if (i < name.length) {
      pack.push(name.charCodeAt(i));
    } else {
      pack.push(0);
    }
  }
  const startBytes = u32(start);
  const lengthBytes = u32(length);
  for (let i = 0; i < 4; i++) {
    pack.push(startBytes[i]);
  }
  for (let i = 0; i < 4; i++) {
    pack.push(lengthBytes[i]);
  }
}
entry(name1, indexAt, clip1.length);
entry(name2, indexAt + clip1.length, clip2.length);
for (let i = 0; i < clip1.length; i++) {
  pack.push(clip1[i]);
}
for (let i = 0; i < clip2.length; i++) {
  pack.push(clip2[i]);
}

const whole = begin(
  pack.length,
  "b9413de2bae2f6c81ec9d49b7c7f2656c02473c0c68acb1aad9a28b48ce6787c"
);
expect(whole !== undefined, "handle refused");
if (whole !== undefined) {
  const head = pack.slice(0, 7);
  const tail = pack.slice(7);
  expect(whole.append(head), "append head");
  expect(whole.append(tail), "append tail");
  expect(whole.finish(), "assembled pack failed its SHA-256 check");
  const part = whole.part(0, 8);
  expect(part !== undefined && part.length === 8 && part[0] === 0x50, "part head bytes");
  expect(whole.part(109, 8) === undefined, "part out of range");
  const k1 = previewClip(whole, "xx", "", "k1");
  same(k1, clip1, "synthetic clip k1");
  const k2 = previewClip(whole, "xx", "", "k2");
  same(k2, clip2, "synthetic clip k2");
  expect(previewClip(whole, "xx", "", "k3") === undefined, "unexpected synthetic clip");
  expect(whole.append([1]) === false, "append past the end must fail");
  expect(previewClip(whole, "xx", "", "k1") === undefined, "cleared handle must not answer");
  whole.close();
}

const broken = begin(
  pack.length,
  "0000000000000000000000000000000000000000000000000000000000000000"
);
expect(broken !== undefined, "broken handle refused");
if (broken !== undefined) {
  broken.append(pack);
  expect(broken.finish() === false, "a wrong hash must fail");
  expect(previewClip(broken, "xx", "", "k1") === undefined, "failed handle must not answer");
  broken.close();
}

print("PASS preview slices");
