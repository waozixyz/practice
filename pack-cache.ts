import type { Resource } from "ziran";
import { bundledPack } from "./content/bundled";
import { documents } from "ziran/storage/documents";
import type { DocumentWrite, DocumentStorage } from "ziran/storage/documents";
import { decodeHex, encodeHex, isHex } from "ziran/bytes/hex";
import { openPack, packBuffer } from "waozi/grants/grants";
import type { CatalogPack, PackArchive, PackBuffer } from "waozi/grants/grants";

// A pack is visible only after every chunk and its final marker are durable.
// Partial downloads never replace an installed pack. All bytes are checked
// against the bundled catalog again when read from device storage.
const chunkBytes = 32768;
let storage: DocumentStorage | undefined;

function cache(): DocumentStorage {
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

export type PackCacheRead =
  | { state: "pending" | "missing" | "failed" }
  | { state: "ready"; bytes: number[] | Resource };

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
  let result: PackCacheRead = !valid(pack)
    ? { state: "failed" }
    : resource === undefined
      ? { state: "pending" }
      : { state: "ready", bytes: resource };
  return {
    poll: () => {
      if (result.state !== "pending") {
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
      const row = store.read(name(pack, index));
      if (!row.ok) {
        return result;
      }
      if (row.missing) {
        buffer?.close();
        result = { state: index === -1 ? "missing" : "failed" };
        return result;
      }
      if (index === -1) {
        if (row.text !== String(pack.size)) {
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
      const chunk = decodeHex(row.text);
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
        const bytes = buffer.finish();
        buffer = undefined;
        result = bytes === undefined ? { state: "failed" } : { state: "ready", bytes };
      }
      return result;
    },
    cancel: () => {
      buffer?.close();
      buffer = undefined;
      result = { state: "failed" };
    }
  };
}

export type PackCacheWrite = "pending" | "done" | "failed";

export interface PackWriteOperation {
  poll: () => PackCacheWrite;
  cancel: () => void;
}

/** Persist authenticated bytes, or remove a pack by passing undefined. */
export function writeCachedPack(
  pack: CatalogPack,
  bytes?: number[]
): PackWriteOperation {
  const remove = bytes === undefined;
  let state: PackCacheWrite = "failed";
  let archive: PackArchive | undefined;
  if (valid(pack) && bundledPack(pack) === undefined) {
    if (bytes === undefined) {
      state = "pending";
    } else {
      archive = openPack(bytes, pack.size, pack.sha256);
      if (archive !== undefined) {
        state = "pending";
      }
    }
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
        write = store.write(name(pack, index), encodeHex(chunk));
      }
      if (write === undefined) {
        archive?.close();
        state = "failed";
      }
      return state;
    },
    cancel: () => {
      archive?.close();
      archive = undefined;
      state = "failed";
    }
  };
}
