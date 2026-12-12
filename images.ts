import type { ImageHandle } from "ziran";
import {
  beginImage,
  appendRecordImage,
  finishImage,
  pollImage,
  cancelImage
} from "ziran/graphics/image";
import { digestSha256 } from "ziran/crypto/sha256";
import { encodeHex } from "ziran/bytes/hex";
import { openPack } from "waozi/grants/grants";
import type { CatalogPack, PackArchive } from "waozi/grants/grants";
import { catalog, packAllowed, packStatus } from "./packs";
import { readCachedPack } from "./pack-cache";
import type { PackReadOperation } from "./pack-cache";

export type PracticeImageStatus = "pending" | "ready" | "missing" | "failed";

export interface PracticeImages {
  request: (path: string, tag?: number) => void;
  frame: () => boolean;
  source: () => ImageHandle | undefined;
  incoming: () => ImageHandle | undefined;
  tag: () => number;
  incomingTag: () => number;
  status: () => PracticeImageStatus;
  close: () => void;
}

const active: PracticeImages[] = [];

export function stopPracticeImages(): void {
  for (let i = 0; i < active.length; i++) {
    active[i].close();
  }
}

export function contentPack(practice: string): CatalogPack | undefined {
  for (let i = 0; i < catalog.length; i++) {
    const pack = catalog[i];
    if (pack.practice === practice && pack.language === "") {
      return pack;
    }
  }
  return undefined;
}

/** One authenticated archive and two 512-pixel decoded frames. The displayed
    frame stays visible while the replacement image is being decoded. */
export function practiceImages(practice: string): PracticeImages {
  const pack = contentPack(practice);
  let archive: PackArchive | undefined;
  let reading: PackReadOperation | undefined;
  let shown: ImageHandle | undefined;
  let pending: ImageHandle | undefined;
  let wanted = "",
    shownPath = "",
    pendingPath = "",
    failedPath = "";
  let wantedTag = 0,
    shownTag = 0,
    pendingTag = 0;
  let state: PracticeImageStatus = "missing";
  let dirty = false;
  let installed = false;

  function close(): void {
    reading?.cancel();
    reading = undefined;
    archive?.close();
    archive = undefined;
    if (shown !== undefined) {
      cancelImage(shown);
    }
    if (pending !== undefined) {
      cancelImage(pending);
    }
    shown = pending = undefined;
    shownPath = pendingPath = wanted = failedPath = "";
    state = "missing";
    dirty = true;
  }

  function prepare(): void {
    if (
      archive === undefined ||
      wanted === "" ||
      pending !== undefined ||
      wanted === shownPath ||
      wanted === failedPath
    ) {
      return;
    }
    const bytes = archive.file(wanted);
    const hash = bytes === undefined ? undefined : digestSha256(bytes);
    const mime =
      wanted.slice(-4) === ".png"
        ? "image/png"
        : wanted.slice(-5) === ".webp"
          ? "image/webp"
          : "";
    const image =
      bytes !== undefined && hash !== undefined && mime !== ""
        ? beginImage(mime, bytes.length, encodeHex(hash), "record", 512)
        : undefined;
    let uploaded = false;
    if (image !== undefined && bytes !== undefined) {
      const encoded = encodeHex(bytes);
      uploaded = true;
      for (let offset = 0; offset < encoded.length; offset += 65536) {
        if (!appendRecordImage(image, encoded.slice(offset, offset + 65536))) {
          uploaded = false;
          break;
        }
      }
    }
    if (image === undefined || !uploaded || !finishImage(image)) {
      if (image !== undefined) {
        cancelImage(image);
      }
      failedPath = wanted;
      state = "failed";
      dirty = true;
      return;
    }
    pending = image;
    pendingPath = wanted;
    pendingTag = wantedTag;
    state = "pending";
    dirty = true;
  }

  function request(path: string, tag = 0): void {
    wantedTag = tag;
    if (shownPath === path) {
      shownTag = tag;
    }
    if (pendingPath === path) {
      pendingTag = tag;
    }
    if (path === wanted) {
      return;
    }
    wanted = path;
    dirty = true;
    if (pack === undefined || !packAllowed(pack) || packStatus(pack) !== "installed") {
      state = "missing";
      return;
    }
    if (archive === undefined && reading === undefined) {
      reading = readCachedPack(pack);
      state = "pending";
    }
    prepare();
  }

  function frame(): boolean {
    const available =
      pack !== undefined && packAllowed(pack) && packStatus(pack) === "installed";
    if (available && !installed) {
      failedPath = "";
    }
    installed = available;
    if (
      wanted !== "" &&
      (pack === undefined || !packAllowed(pack) || packStatus(pack) !== "installed")
    ) {
      if (
        shown !== undefined ||
        pending !== undefined ||
        reading !== undefined ||
        archive !== undefined
      ) {
        close();
      }
      state = "missing";
    }
    if (
      available &&
      pack !== undefined &&
      wanted !== "" &&
      reading === undefined &&
      archive === undefined &&
      wanted !== failedPath
    ) {
      reading = readCachedPack(pack);
      state = "pending";
      dirty = true;
    }
    if (reading !== undefined && pack !== undefined) {
      // Each document read is bounded. Advance several already available
      // chunks per display frame without waiting on a pending storage read.
      for (let i = 0; i < 8 && reading !== undefined; i++) {
        const result = reading.poll();
        if (result.state === "pending") {
          continue;
        }
        reading = undefined;
        if (result.state !== "ready") {
          state = result.state === "missing" ? "missing" : "failed";
          failedPath = wanted;
          dirty = true;
          break;
        }
        archive = openPack(result.bytes, pack.size, pack.sha256);
        if (archive === undefined) {
          state = "failed";
          failedPath = wanted;
          dirty = true;
        } else {
          prepare();
        }
      }
    }
    if (pending !== undefined) {
      const status = pollImage(pending);
      if (status === "ready") {
        if (shown !== undefined) {
          cancelImage(shown);
        }
        shown = pending;
        shownPath = pendingPath;
        shownTag = pendingTag;
        pending = undefined;
        state = "ready";
        dirty = true;
      } else if (status === "failed") {
        cancelImage(pending);
        pending = undefined;
        failedPath = pendingPath;
        state = "failed";
        dirty = true;
      }
    }
    prepare();
    const changed = dirty;
    dirty = false;
    return changed;
  }

  const controller = {
    request,
    frame,
    source: () => shown,
    incoming: () => pending,
    tag: () => shownTag,
    incomingTag: () => pendingTag,
    status: () => state,
    close
  };
  active.push(controller);
  return controller;
}
