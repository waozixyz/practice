import { readData, writeData } from "ziran";

// Practice keeps its per-installation settings in the host data store.
// Values are validated on both the write and the read so a corrupted
// store falls back to the default cleanly.

function number(key: string, fallback: number, min: number, max: number): number {
  const value = readData("practice", key, fallback);
  return value >= min && value <= max ? value : fallback;
}

export function numberSetting(
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  return Math.floor(number(key, fallback, min, max));
}

export function setNumberSetting(
  key: string,
  value: number,
  min: number,
  max: number
): void {
  if (value >= min && value <= max) {
    writeData("practice", key, Math.floor(value));
  }
}

export function flagSetting(key: string, fallback: boolean): boolean {
  const value = readData("practice", key, fallback ? 1 : 0);
  return value === 1 || value === 0 ? value === 1 : fallback;
}

export function setFlagSetting(key: string, value: boolean): void {
  writeData("practice", key, value ? 1 : 0);
}

export function textSetting(key: string, fallback: string): string {
  return readData("practice", key, fallback);
}

export function setTextSetting(key: string, value: string): void {
  writeData("practice", key, value);
}
