import { bundledPack } from "./content/bundled";
import { documents } from "ziran/storage/documents";
import type { ByteDocuments, DocumentWrite } from "ziran/storage/documents";
import { isHex } from "ziran/bytes/hex";
import { openPack, packBuffer } from "waozi/grants/grants";
import type { CatalogPack, PackArchive, PackBuffer } from "waozi/grants/grants";

// A pack is visible only after every chunk and its final marker are durable.
// Partial downloads never replace an installed pack. All bytes are checked
// against the bundled catalog again when read from device storage.
const chunkBytes = 32768;
let storage: ByteDocuments | undefined;

function cache(): ByteDocuments {
  const current = storage;
  if (current !== undefined) {
    return current;
  }
  const opened = documents("practice-packs");
  storage = opened;
  return opened;
}

function name(pack: CatalogPack, index: number): string {
  return "pack-" + pack.sha256 + "-" + String(index);
}

function valid(pack: CatalogPack): boolean {
  return (
    isHex(pack.sha256, 64) &&
    pack.size > 0 &&
    pack.size <= 33554448 &&
    Math.floor(pack.size) === pack.size
  );
}

/** A ready pack is an opened archive. The reader owns it and closes it. */
export type PackCacheRead =
  | { state: "pending" | "missing" | "failed" }
  | { state: "ready"; archive: PackArchive };

export interface PackReadOperation {
  poll: () => PackCacheRead;
  cancel: () => void;
}

/** A marker is written only after authenticated chunks are durable. Reads of
    the actual content still verify every byte before exposing any file. */
export function cachedPackStatus(
  pack: CatalogPack
): "pending" | "missing" | "installed" | "failed" {
  if (!valid(pack)) {
    return "failed";
  }
  if (bundledPack(pack) !== undefined) {
    return "installed";
  }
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

export function readCachedPack(pack: CatalogPack): PackReadOperation {
  let buffer: PackBuffer | undefined;
  let length = 0;
  let index = -1;
  const resource = bundledPack(pack);
  const bundled =
    resource === undefined ? undefined : openPack(resource, pack.size, pack.sha256);
  let result: PackCacheRead = !valid(pack)
    ? { state: "failed" }
    : resource === undefined
      ? { state: "pending" }
      : bundled === undefined
        ? { state: "failed" }
        : { state: "ready", archive: bundled };
  // The archive belongs to the caller from the first poll that returns it.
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
        const marker = store.read(name(pack, index));
        if (!marker.ok) {
          return result;
        }
        if (marker.missing) {
          result = { state: "missing" };
          return result;
        }
        if (marker.text !== String(pack.size)) {
          result = { state: "failed" };
        } else {
          buffer = packBuffer(pack.size, pack.sha256);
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
      if (row.missing) {
        buffer?.close();
        result = { state: "failed" };
        return result;
      }
      const chunk = row.bytes;
      const expected = Math.min(chunkBytes, pack.size - length);
      if (
        chunk === undefined ||
        chunk.length !== expected ||
        buffer === undefined ||
        !buffer.append(chunk)
      ) {
        buffer?.close();
        result = { state: "failed" };
        return result;
      }
      length += chunk.length;
      index++;
      if (length === pack.size) {
        const archive = buffer.archive();
        buffer = undefined;
        result =
          archive === undefined ? { state: "failed" } : { state: "ready", archive };
        handed = archive !== undefined;
      }
      return result;
    },
    cancel: () => {
      buffer?.close();
      buffer = undefined;
      if (result.state === "ready" && !handed) {
        result.archive.close();
      }
      result = { state: "failed" };
    }
  };
}

export type PackCacheWrite = "pending" | "done" | "failed";

export interface PackWriteOperation {
  poll: () => PackCacheWrite;
  /** Bytes of the pack already durable, for progress against its size. */
  written: () => number;
  cancel: () => void;
}

/** Persist a downloaded archive, which this operation closes, or remove a
    pack by passing undefined. */
export function writeCachedPack(
  pack: CatalogPack,
  downloaded?: PackArchive
): PackWriteOperation {
  const remove = downloaded === undefined;
  let state: PackCacheWrite = "failed";
  let archive = downloaded;
  if (valid(pack) && bundledPack(pack) === undefined) {
    state = "pending";
  } else {
    archive?.close();
    archive = undefined;
  }
  let index = remove ? -1 : 0;
  let write: DocumentWrite | undefined;
  const chunks = Math.ceil(pack.size / chunkBytes);
  return {
    poll: () => {
      if (state !== "pending") {
        return state;
      }
      const store = cache();
      if (store.failed()) {
        archive?.close();
        state = "failed";
        return state;
      }
      if (!store.ready()) {
        return state;
      }
      if (write !== undefined) {
        if (write.failed() || write.conflict()) {
          archive?.close();
          state = "failed";
          return state;
        }
        if (!write.done()) {
          return state;
        }
        write = undefined;
        if ((!remove && index === -1) || (remove && index === chunks - 1)) {
          state = "done";
          archive?.close();
          archive = undefined;
          return state;
        }
        index = index + 1 === chunks ? -1 : index + 1;
      }
      if (remove) {
        write = store.remove(name(pack, index));
      } else if (index === -1) {
        write = store.write(name(pack, index), String(pack.size));
      } else if (archive !== undefined) {
        const offset = index * chunkBytes;
        const chunk = archive.part(offset, Math.min(chunkBytes, pack.size - offset));
        if (chunk === undefined) {
          archive.close();
          state = "failed";
          return state;
        }
        write = store.writeBytes(name(pack, index), chunk);
      }
      if (write === undefined) {
        archive?.close();
        state = "failed";
      }
      return state;
    },
    written: () => (index < 0 ? pack.size : Math.min(pack.size, index * chunkBytes)),
    cancel: () => {
      archive?.close();
      archive = undefined;
      state = "failed";
    }
  };
}
