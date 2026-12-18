import { signal } from "ziran";
import { documents } from "ziran/storage/documents";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import { encodeHex, decodeHex } from "ziran/bytes/hex";
import { startBytes, pollBytes, readBytes, cancel } from "ziran/http/text";
import { beginBytes } from "ziran/zip/zip";
import type { Archive, ByteBuffer } from "ziran/zip/zip";
import { workspace } from "ziran/files/workspace";
import type { FileReader } from "ziran/files/workspace";

// Original released files, in their persisted selection order. Keep their
// attribution, bytes and paths intact; the archive never supplies this list.
export const musicTracks = [
  {
    title: "Deep Meditation",
    file: "Elijah_K/deep-meditation.ogg",
    size: 6893219,
    sha256: "4f24994819f3855507fb2f2d79634ba4ffa7e9d17d7bf6b17dc7e331d9b21bf9"
  },
  {
    title: "Path Of Meditation",
    file: "Elijah_K/path-of-meditation.ogg",
    size: 6361235,
    sha256: "a5cf87dffe5a95bd754d3d780ee000018ccc6fddfe10abee2c8ac70ddbcc0a77"
  },
  {
    title: "Truth Of Silence",
    file: "Elijah_K/truth-of-silence.ogg",
    size: 5645257,
    sha256: "59a9a9c97633a7478dc196ad3bb9ac5b11d83d594a77ad4bb76e4af8df0827ad"
  }
];

const archiveSize = 18671042;
const chunkSize = 32768;
const chunkCount = Math.ceil(archiveSize / chunkSize);
const prefix = "meditation-audio-v1-";
export const musicLibraryStatus = signal("pending");
export const musicLibraryProgress = signal(0);
let storage: DocumentStorage | undefined;
let write: DocumentWrite | undefined;
let buffer: ByteBuffer | undefined;
let archive: Archive | undefined;
let ticket = -1;
let index = 0;
let received = 0;
let validating = 0;
let phase = "idle";
let opening = false;
let requested = false;

function store(): DocumentStorage {
  const current = storage;
  if (current !== undefined) {
    return current;
  }
  const created = documents("practice-music");
  storage = created;
  return created;
}

function name(part: number): string {
  return prefix + String(part);
}

function clear(): void {
  if (ticket >= 0) {
    cancel(ticket);
  }
  ticket = -1;
  buffer?.close();
  buffer = undefined;
  archive?.close();
  archive = undefined;
  opening = false;
  requested = false;
  write = undefined;
}

function failed(): void {
  clear();
  phase = "idle";
  musicLibraryStatus.value = "failed";
}

export function closeMusicArchive(): void {
  if (phase === "idle") {
    buffer?.close();
    buffer = undefined;
    archive?.close();
    archive = undefined;
    opening = false;
    requested = false;
  }
}

export function downloadMusic(): void {
  if (
    phase !== "idle" ||
    musicLibraryStatus.value === "installed" ||
    !store().ready()
  ) {
    return;
  }
  clear();
  index = 0;
  received = 0;
  validating = 0;
  phase = "invalidate";
  write = store().remove(name(-1));
  musicLibraryStatus.value = "downloading";
  musicLibraryProgress.value = 0;
  if (write === undefined) {
    failed();
  }
}

export function cancelMusicDownload(): void {
  if (phase === "idle" || phase === "remove" || phase === "commit") {
    return;
  }
  clear();
  phase = "idle";
  musicLibraryStatus.value = "missing";
}

export function removeMusic(): void {
  if (phase !== "idle" || !store().ready()) {
    return;
  }
  clear();
  phase = "remove";
  index = -1;
  musicLibraryStatus.value = "removing";
}

function verifyTrack(track: number): boolean {
  const item = musicTracks[track];
  if (archive === undefined || item === undefined) {
    return false;
  }
  try {
    return archive.checkEntry(item.file, item.size, item.sha256);
  } catch {
    return false;
  }
}

/** The caller polls across frames. Only the original authenticated track is
    exposed; a missing/corrupt file never substitutes another recording. */
export function musicTrackReader(track: number): FileReader | undefined {
  if (musicLibraryStatus.value !== "installed" || phase !== "idle") {
    return undefined;
  }
  requested = true;
  if (archive === undefined) {
    return undefined;
  }
  const item = musicTracks[track];
  if (item === undefined) {
    return undefined;
  }
  let reader: FileReader | undefined;
  try {
    const files = workspace("practice-music");
    try {
      if (
        archive.extractChecked(item.file, item.size, item.sha256, files.root(), "track")
      ) {
        reader = files.open("track", item.size);
      }
    } finally {
      files.close();
    }
  } catch {
    reader?.close();
    reader = undefined;
  }
  if (reader === undefined) {
    failed();
  }
  return reader;
}

function startDownload(): void {
  buffer = beginBytes(archiveSize);
  const result = startBytes({
    url: "https://innerbreeze.org/web-assets/dl/inbe-meditation-audio-v1.zip",
    headers: [],
    timeout: 120000,
    maxBytes: archiveSize
  });
  if (buffer === undefined || result.state !== "started") {
    if (result.state === "started") {
      cancel(result.id);
    }
    failed();
    return;
  }
  ticket = result.id;
  phase = "download";
}

function readArchive(): void {
  if (!opening) {
    buffer = beginBytes(archiveSize);
    if (buffer === undefined) {
      failed();
      return;
    }
    opening = true;
    index = 0;
  }
  const row = store().read(name(index));
  if (!row.ok) {
    return;
  }
  const bytes = row.missing ? undefined : decodeHex(row.text);
  if (
    bytes === undefined ||
    bytes.length !== Math.min(chunkSize, archiveSize - index * chunkSize) ||
    !buffer?.append(bytes)
  ) {
    failed();
    return;
  }
  index++;
  if (index === chunkCount) {
    archive = buffer?.finish();
    buffer = undefined;
    opening = false;
    if (archive === undefined) {
      failed();
    }
  }
}

export function musicLibraryFrame(): boolean {
  const before = musicLibraryStatus.value;
  if (
    phase === "idle" &&
    before !== "pending" &&
    !(requested && archive === undefined && before === "installed")
  ) {
    return false;
  }
  const data = store();
  if (data.failed()) {
    failed();
    return before !== musicLibraryStatus.value;
  }
  if (!data.ready()) {
    return false;
  }
  if (write !== undefined) {
    if (write.failed() || write.conflict()) {
      failed();
      return true;
    }
    if (!write.done()) {
      return false;
    }
    write = undefined;
    if (phase === "invalidate") {
      startDownload();
    } else if (phase === "commit") {
      clear();
      phase = "idle";
      musicLibraryStatus.value = "installed";
    } else if (phase === "remove") {
      index++;
      if (index === chunkCount) {
        phase = "idle";
        musicLibraryStatus.value = "missing";
      }
    }
  }
  if (phase === "remove") {
    write = data.remove(name(index));
    if (write === undefined) {
      failed();
    }
    return true;
  }
  if (phase === "download" || phase === "read") {
    const result = phase === "read" ? readBytes(ticket) : pollBytes(ticket);
    if (result.state === "pending") {
      return false;
    }
    if (
      result.state === "bytes" &&
      result.status === 200 &&
      result.length === archiveSize
    ) {
      phase = "read";
    } else if (result.state === "chunk") {
      const expected = Math.min(chunkSize, archiveSize - received);
      if (
        result.bytes.length !== expected ||
        result.last !== (received + expected === archiveSize) ||
        !buffer?.append(result.bytes)
      ) {
        failed();
        return true;
      }
      write = data.write(name(index), encodeHex(result.bytes));
      if (write === undefined) {
        failed();
        return true;
      }
      received += expected;
      index++;
      musicLibraryProgress.value = Math.floor((received * 100) / archiveSize);
      if (result.last) {
        ticket = -1;
        archive = buffer?.finish();
        buffer = undefined;
        if (archive === undefined) {
          failed();
          return true;
        }
        phase = "validate";
        musicLibraryStatus.value = "saving";
      }
    } else {
      failed();
      return true;
    }
    return true;
  }
  if (phase === "validate") {
    if (!verifyTrack(validating)) {
      failed();
      return true;
    }
    validating++;
    if (validating === musicTracks.length) {
      write = data.write(name(-1), String(archiveSize));
      phase = "commit";
      if (write === undefined) {
        failed();
      }
    }
    return true;
  }
  if (musicLibraryStatus.value === "pending") {
    const row = data.read(name(-1));
    if (row.ok) {
      musicLibraryStatus.value = row.missing
        ? "missing"
        : row.text === String(archiveSize)
          ? "installed"
          : "failed";
    }
  }
  if (
    phase === "idle" &&
    requested &&
    archive === undefined &&
    musicLibraryStatus.value === "installed"
  ) {
    readArchive();
  }
  return before !== musicLibraryStatus.value;
}
