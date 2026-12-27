import { signal } from "ziran";
import { native } from "ziran";
import { isHex } from "ziran/bytes/hex";
import { parseCatalog, packUrl } from "waozi/grants/grants";
import type { CatalogPack } from "waozi/grants/grants";
import {
  startBytes,
  pollBytes,
  readBytes,
  cancel as cancelTransfer
} from "ziran/http/text";
import { documents } from "ziran/storage/documents";
import type { ByteDocuments, DocumentWrite } from "ziran/storage/documents";
import catalogText from "./preview/catalog.txt";

// Non-default preview slices ship on the package server and download on
// first use into the same durable cache as the paid packs. A slice becomes
// visible only after every chunk and its final marker are durable, and a
// reader re-verifies the bytes against the bundled slice table's hash while
// assembling them in C. The default language and voice never download: those
// bytes ship in the image.
const chunkBytes = 32768;
const packLimit = 33554448;

export const previewCatalog = parseCatalog(catalogText) ?? [];
export const previewChanged = signal(0);
export const previewBusy = signal(false);

export type PreviewStatus =
  | "pending"
  | "missing"
  | "installed"
  | "failed"
  | "downloading";

// One assembled, hash-verified slice held in C until the caller closes it.
export interface PreviewHandle {
  append: (bytes: number[]) => boolean;
  finish: () => boolean;
  part: (offset: number, length: number) => number[] | undefined;
  close: () => void;
  /** The C-side pack state; opaque to TypeScript. */
  readonly previewState: unknown;
}

const begin: (size: number, sha256: string) => PreviewHandle | undefined = native(
  "practice.previewBegin"
);

export function bundledPreview(pack: CatalogPack): boolean {
  return pack.language === "en" && pack.voice === "";
}

export function previewPack(
  packPractice: string,
  language: string,
  voice: string
): CatalogPack | undefined {
  for (let i = 0; i < previewCatalog.length; i++) {
    const pack = previewCatalog[i];
    if (pack.practice === packPractice && pack.language === language && pack.voice === voice) {
      return pack;
    }
  }
  return undefined;
}

let storage: ByteDocuments | undefined;

function cache(): ByteDocuments {
  const current = storage;
  if (current !== undefined) {
    return current;
  }
  const opened = documents("practice-preview");
  storage = opened;
  return opened;
}

function name(pack: CatalogPack, index: number): string {
  return "preview-" + pack.sha256 + "-" + String(index);
}

function valid(pack: CatalogPack): boolean {
  return (
    isHex(pack.sha256, 64) &&
    pack.size > 0 &&
    pack.size <= packLimit &&
    Math.floor(pack.size) === pack.size
  );
}

function markerStatus(
  pack: CatalogPack
): "pending" | "missing" | "installed" | "failed" {
  const store = cache();
  if (store.failed()) {
    return "failed";
  }
  if (!store.ready()) {
    return "pending";
  }
  const row = store.read(name(pack, -1));
  return !row.ok
    ? "pending"
    : row.missing
      ? "missing"
      : row.text === String(pack.size)
        ? "installed"
        : "failed";
}

const statuses: Record<string, PreviewStatus> = {};
let scan = 0;
let requestedMarker: CatalogPack | undefined;

/** One durable marker check per frame; callers never read every slice. */
export function previewStatus(pack: CatalogPack): PreviewStatus {
  previewChanged.value;
  const status = statuses[pack.sha256];
  if (status === undefined) requestedMarker = pack;
  return status ?? "pending";
}

/** Download progress in percent, including making the slice durable. */
export function previewProgress(pack: CatalogPack): number | undefined {
  previewChanged.value;
  return selected?.sha256 === pack.sha256 && progress >= 0 ? progress : undefined;
}

let selected: CatalogPack | undefined;
let transfer = -1;
let response = false;
let finished = false;
let assembled = 0;
let handle: PreviewHandle | undefined;
let write: DocumentWrite | undefined;
let marker: DocumentWrite | undefined;
let persistIndex = 0;
let progress = -1;

function measure(bytes: number, size: number): boolean {
  const percent = size > 0 ? Math.min(99, Math.floor((bytes * 100) / (2 * size))) : 0;
  if (percent === progress) {
    return false;
  }
  progress = percent;
  previewChanged.value++;
  return true;
}

function clearDownload(): void {
  selected = undefined;
  transfer = -1;
  response = false;
  finished = false;
  handle?.close();
  handle = undefined;
  write = undefined;
  marker = undefined;
  persistIndex = 0;
  assembled = 0;
  progress = -1;
  previewBusy.value = false;
}

function failDownload(): void {
  if (selected !== undefined) {
    statuses[selected.sha256] = "failed";
  }
  cancelTransfer(transfer);
  clearDownload();
}

/** Start downloading a slice. The default slices never download. */
export function startPreviewDownload(pack: CatalogPack): void {
  if (previewBusy.value || bundledPreview(pack)) {
    return;
  }
  const url = valid(pack)
    ? packUrl("https://api.waozi.xyz", "api/v2/packages/inbe.practices", pack.sha256)
    : undefined;
  if (url === undefined) {
    statuses[pack.sha256] = "failed";
    previewChanged.value++;
    return;
  }
  selected = pack;
  previewBusy.value = true;
  statuses[pack.sha256] = "downloading";
  const started = startBytes({ url, headers: [], timeout: 120000, maxBytes: pack.size });
  if (started.state !== "started") {
    failDownload();
    return;
  }
  transfer = started.id;
  previewChanged.value++;
}

/** Stop a running download and re-read what is durable. */
export function cancelPreviewDownload(): void {
  if (selected === undefined) {
    return;
  }
  const pack = selected;
  cancelTransfer(transfer);
  const status = markerStatus(pack);
  clearDownload();
  statuses[pack.sha256] = status;
  previewChanged.value++;
}

export type PreviewCacheRead =
  | { state: "pending" | "missing" | "failed" }
  | { state: "ready"; handle: PreviewHandle };

export interface PreviewReadOperation {
  poll: () => PreviewCacheRead;
  cancel: () => void;
}

/** Assemble a cached slice in C and verify it against the slice table. The
    reader owns the handle it returns and closes it when done. */
export function readPreview(pack: CatalogPack): PreviewReadOperation {
  let buffer: PreviewHandle | undefined;
  let length = 0;
  let index = -1;
  let result: PreviewCacheRead = !valid(pack) ? { state: "failed" } : { state: "pending" };
  let handed = false;
  return {
    poll: () => {
      if (result.state !== "pending") {
        handed = result.state === "ready";
        return result;
      }
      const store = cache();
      if (store.failed()) {
        buffer?.close();
        result = { state: "failed" };
        return result;
      }
      if (!store.ready()) {
        return result;
      }
      if (index === -1) {
        const marker = store.read(name(pack, -1));
        if (!marker.ok) {
          return result;
        }
        const expected = String(pack.size);
        if (marker.missing) {
          result = { state: "missing" };
        } else {
          if (marker.text !== expected) {
            buffer?.close();
            result = { state: "failed" };
            return result;
          }
          buffer = begin(pack.size, pack.sha256);
          if (buffer === undefined) {
            result = { state: "failed" };
          } else {
            index = 0;
          }
        }
        return result;
      }
      const row = store.readBytes(name(pack, index));
      if (!row.ok) {
        return result;
      }
      const expected = Math.min(chunkBytes, pack.size - length);
      if (row.missing || row.bytes === undefined || row.bytes.length !== expected) {
        buffer?.close();
        result = { state: "failed" };
        return result;
      }
      if (buffer === undefined || !buffer.append(row.bytes)) {
        buffer?.close();
        result = { state: "failed" };
        return result;
      }
      length += expected;
      index++;
      if (length === pack.size) {
        const whole = buffer.finish();
        if (!whole) {
          buffer.close();
          result = { state: "failed" };
          return result;
        }
        result = { state: "ready", handle: buffer };
        buffer = undefined;
        handed = true;
      }
      return result;
    },
    cancel: () => {
      buffer?.close();
      buffer = undefined;
      if (result.state === "ready" && !handed) {
        result.handle.close();
      }
      result = { state: "failed" };
    }
  };
}

/** Inspect one durable marker per frame and pump the active download. */
export function previewPacksFrame(): boolean {
  let changed = false;
  // Give the current voice priority over unused languages. Skip already
  // resolved entries without touching storage or overwriting a transfer.
  while (scan < previewCatalog.length && statuses[previewCatalog[scan].sha256] !== undefined) {
    scan++;
  }
  const check = requestedMarker ?? previewCatalog[scan];
  requestedMarker = undefined;
  if (check !== undefined && statuses[check.sha256] === undefined) {
    const status = markerStatus(check);
    if (status !== "pending") {
      statuses[check.sha256] = status;
      changed = true;
    }
  }
  const pack = selected;
  if (pack === undefined) {
    return changed;
  }
  if (!response) {
    const result = pollBytes(transfer);
    if (result.state === "pending") {
      return changed;
    }
    if (result.state !== "bytes") {
      failDownload();
      return true;
    }
    response = true;
  }
  if (finished) {
    const store = cache();
    if (store.failed()) {
      failDownload();
      return true;
    }
    if (!store.ready()) {
      return changed;
    }
    if (write === undefined && marker === undefined) {
      const offset = persistIndex * chunkBytes;
      const take = Math.min(chunkBytes, pack.size - offset);
      const chunk = handle?.part(offset, take);
      if (chunk === undefined) {
        failDownload();
        return true;
      }
      write = store.writeBytes(name(pack, persistIndex), chunk);
      if (write === undefined) {
        failDownload();
        return true;
      }
    } else if (write !== undefined) {
      if (write.done()) {
        write = undefined;
        persistIndex++;
        if (persistIndex * chunkBytes >= pack.size) {
          marker = store.write(name(pack, -1), String(pack.size));
          if (marker === undefined) {
            failDownload();
            return true;
          }
        }
      } else if (write.failed() || write.conflict()) {
        failDownload();
        return true;
      }
    } else if (marker !== undefined) {
      if (marker.done()) {
        statuses[pack.sha256] = "installed";
        clearDownload();
        return true;
      }
      if (marker.failed() || marker.conflict()) {
        failDownload();
        return true;
      }
    }
    changed = measure(pack.size + persistIndex * chunkBytes, pack.size) || changed;
    return changed;
  }
  while (true) {
    const result = readBytes(transfer);
    if (result.state === "pending") {
      return measure(assembled, pack.size) || changed;
    }
    if (result.state !== "chunk") {
      failDownload();
      return true;
    }
    if (handle === undefined) {
      handle = begin(pack.size, pack.sha256);
      if (handle === undefined) {
        failDownload();
        return true;
      }
    }
    if (!handle.append(result.bytes) || result.bytes.length > pack.size - assembled) {
      failDownload();
      return true;
    }
    assembled += result.bytes.length;
    if (result.last) {
      break;
    }
  }
  const whole = handle?.finish() ?? false;
  if (!whole) {
    failDownload();
    return true;
  }
  finished = true;
  return true;
}
