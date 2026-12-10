#!/usr/bin/env python3
"""Index the original prepared/assets/taichi-preview directory without reencoding."""
import argparse
from pathlib import Path
import struct


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    args = parser.parse_args()
    clips = []
    for path in args.original.rglob("*.ogg"):
        kind, language, filename = path.relative_to(args.original).parts
        voice = {"voice": "default", "voice-male": "male"}[kind]
        name = f"{language}/{voice}/{Path(filename).stem}".encode("ascii")
        if len(name) >= 64:
            raise ValueError(f"Preview key is too long: {name!r}")
        clips.append((name.ljust(64, b"\0"), path.read_bytes()))
    clips.sort()
    if len(clips) != 3680 or len({name for name, _ in clips}) != len(clips):
        raise ValueError("Expected the original 3680 unique preview clips")
    offset = 8 + len(clips) * 72
    with Path(__file__).with_name("taichi-preview.bin").open("wb") as output:
        output.write(b"PVP1" + struct.pack("<I", len(clips)))
        for name, data in clips:
            output.write(name + struct.pack("<II", offset, len(data)))
            offset += len(data)
        for _, data in clips:
            output.write(data)


if __name__ == "__main__":
    main()
