import { bundledPack } from "./content/bundled";
import { signal } from "ziran";
import { now } from "ziran/time/time";
import { grantReusable, parseCatalog, packUrl } from "waozi/grants/grants";
import type { CatalogPack } from "waozi/grants/grants";
import { startPackDownload } from "waozi/grants/node";
import type { PackDownloadOperation, UnlockOperation } from "waozi/grants/node";
import { cachedPackStatus, writeCachedPack } from "./pack-cache";
import type { PackWriteOperation } from "./pack-cache";
import catalogText from "./content/catalog.txt";

// The released catalog is bundled with the app. The server supplies content
// only; it cannot replace these expected hashes, sizes or product names.
export const catalog = parseCatalog(catalogText) ?? [];
export type PackStatus =
  "pending" | "missing" | "installed" | "failed" | "downloading" | "removing";
export const packsChanged = signal(0);
export const packBusy = signal(false);

const statuses: Record<string, PackStatus> = {};
let scan = 0;
let selected: CatalogPack | undefined;
let grant: UnlockOperation | undefined;
let download: PackDownloadOperation | undefined;
let persist: PackWriteOperation | undefined;
let context: { key: string; current: () => boolean } | undefined;
// The last grant, reused for the next paid pack of the same account while it
// still has more than a minute left, and dropped when the node refuses it.
let reusable:
  | { key: string; grant: string; expiresAt: number; origin: string }
  | undefined;
let removing = false;
let host:
  | {
      owned: () => boolean;
      context: () => { key: string; current: () => boolean } | undefined;
      grant: () => UnlockOperation | undefined;
    }
  | undefined;

export function connectPackHost(value: {
  owned: () => boolean;
  context: () => { key: string; current: () => boolean } | undefined;
  grant: () => UnlockOperation | undefined;
}): void {
  host = value;
}

function mark(pack: CatalogPack, status: PackStatus): void {
  if (statuses[pack.sha256] !== status) {
    statuses[pack.sha256] = status;
    packsChanged.value++;
  }
}

function markCached(pack: CatalogPack, status: string): void {
  if (status === "installed") {
    mark(pack, "installed");
  } else if (status === "missing") {
    mark(pack, "missing");
  } else if (status === "failed") {
    mark(pack, "failed");
  } else {
    mark(pack, "pending");
  }
}

let progress = -1;

/** Progress of one download, including making the pack available offline. */
export function packProgress(pack: CatalogPack): number | undefined {
  packsChanged.value;
  return selected?.sha256 === pack.sha256 && !removing && progress >= 0
    ? progress
    : undefined;
}

// Each byte is received once and written to the offline cache once. Count
// both passes together and wait for the durable marker before showing Start.
function measure(bytes: number, size: number): boolean {
  const percent = size > 0 ? Math.min(99, Math.floor((bytes * 100) / (2 * size))) : 0;
  if (percent === progress) {
    return false;
  }
  progress = percent;
  packsChanged.value++;
  return true;
}

export function packStatus(pack: CatalogPack): PackStatus {
  packsChanged.value;
  return (
    statuses[pack.sha256] ?? (bundledPack(pack) === undefined ? "pending" : "installed")
  );
}

/** The completion marker exists, but a consumer could not verify the content. */
export function markPackUnreadable(pack: CatalogPack): void {
  if (packStatus(pack) === "installed") {
    mark(pack, "failed");
  }
}

export function packAllowed(pack: CatalogPack): boolean {
  return (
    pack.product === "" ||
    (pack.product === "inbe.practice.taichi" &&
      host !== undefined &&
      host.owned() &&
      host.context()?.current() === true)
  );
}

function clear(): void {
  grant = undefined;
  download = undefined;
  persist = undefined;
  selected = undefined;
  context = undefined;
  progress = -1;
  packBusy.value = false;
}

function fail(): void {
  if (selected !== undefined) {
    mark(selected, "failed");
  }
  grant?.cancel();
  download?.cancel();
  persist?.cancel();
  clear();
}

// A paid pack comes from the node that issued its grant.
function fetch(pack: CatalogPack, granted?: { grant: string; origin: string }): void {
  const url =
    granted === undefined
      ? packUrl("https://api.waozi.xyz", "api/v2/packages/inbe.practices", pack.sha256)
      : packUrl(granted.origin, "api/v2/packages/inbe.practices", pack.sha256, granted.grant);
  if (url === undefined) {
    fail();
    return;
  }
  download = startPackDownload(url, pack.size, pack.sha256);
}

function listed(pack: CatalogPack): boolean {
  for (let i = 0; i < catalog.length; i++) {
    const expected = catalog[i];
    if (
      expected.sha256 === pack.sha256 &&
      expected.size === pack.size &&
      expected.practice === pack.practice &&
      expected.language === pack.language &&
      expected.voice === pack.voice &&
      expected.product === pack.product
    ) {
      return true;
    }
  }
  return false;
}

/** A download never buys. Paid bytes require the current owner's grant. */
export function downloadPack(pack: CatalogPack): void {
  if (
    packBusy.value ||
    !packAllowed(pack) ||
    !listed(pack) ||
    bundledPack(pack) !== undefined
  ) {
    return;
  }
  selected = pack;
  removing = false;
  packBusy.value = true;
  mark(pack, "downloading");
  if (pack.product === "") {
    fetch(pack);
  } else {
    context = host?.context();
    if (
      context !== undefined &&
      reusable !== undefined &&
      reusable.key === context.key &&
      grantReusable(reusable.expiresAt, now())
    ) {
      fetch(pack, reusable);
      return;
    }
    reusable = undefined;
    grant = context === undefined ? undefined : host?.grant();
    if (grant === undefined) {
      fail();
    }
  }
}

export function removePack(pack: CatalogPack): void {
  if (packBusy.value || !listed(pack) || bundledPack(pack) !== undefined) {
    return;
  }
  selected = pack;
  removing = true;
  packBusy.value = true;
  mark(pack, "removing");
  persist = writeCachedPack(pack);
}

export function cancelPackDownload(): void {
  if (selected !== undefined && persist === undefined) {
    const pack = selected;
    grant?.cancel();
    download?.cancel();
    clear();
    markCached(pack, cachedPackStatus(pack));
  }
}

export function packsFrame(): boolean {
  let changed = false;
  // Inspect one durable marker per frame; opening the home never reads every
  // large archive into memory. Content is checked when a consumer opens it.
  if (scan < catalog.length) {
    const pack = catalog[scan];
    const status = cachedPackStatus(pack);
    if (status !== "pending") {
      if (selected?.sha256 !== pack.sha256) {
        markCached(pack, status);
      }
      scan++;
      changed = true;
    }
  }
  const pack = selected;
  if (pack === undefined) {
    return changed;
  }
  if (
    !removing &&
    pack.product !== "" &&
    (!packAllowed(pack) || context === undefined || !context.current())
  ) {
    fail();
    return true;
  }
  if (grant !== undefined) {
    const result = grant.poll();
    if (result.state === "pending") {
      return changed;
    }
    grant = undefined;
    if (result.state !== "granted" || result.expiresAt <= now() || context === undefined) {
      fail();
      return true;
    }
    reusable = {
      key: context.key,
      grant: result.grant,
      expiresAt: result.expiresAt,
      origin: result.origin
    };
    fetch(pack, reusable);
    changed = true;
  }
  if (download !== undefined) {
    const result = download.poll();
    if (result.state === "pending") {
      return measure(download.received(), pack.size) || changed;
    }
    download = undefined;
    if (result.state === "failed") {
      if (result.reason === "HTTP 403") {
        reusable = undefined;
      }
      fail();
      return true;
    }
    persist = writeCachedPack(pack, result.archive);
    changed = true;
  }
  if (persist !== undefined) {
    const result = persist.poll();
    if (result === "failed") {
      fail();
      return true;
    }
    if (
      result === "pending" &&
      !removing &&
      measure(pack.size + persist.written(), pack.size)
    ) {
      changed = true;
    }
    if (result === "done") {
      mark(pack, removing ? "missing" : "installed");
      clear();
      return true;
    }
  }
  return changed;
}
