#!/usr/bin/env python3
"""Index the original prepared/assets/taichi-preview directory without reencoding."""
import argparse
from pathlib import Path
import struct


def pack(clips):
    """Group like bytes across clips so APK compression sees adjacent Ogg headers."""
    clips = sorted(clips)
    if len(clips) != 3680 or len({name for name, _ in clips}) != len(clips):
        raise ValueError("Expected the original 3680 unique preview clips")
    width = max(len(name) for name, _ in clips)
    if not 0 < width < 64:
        raise ValueError("Invalid key width")
    headers, lacing, audio = bytearray(), bytearray(), bytearray()
    first_bytes, second_bytes = bytearray(), bytearray()
    offsets = []
    for name, clip in clips:
        if not 0 < len(clip) <= 1048576:
            raise ValueError(f"Invalid preview length: {name!r}")
        offsets.append((name, len(headers), len(lacing), len(audio)))
        pos = 0
        while pos < len(clip):
            table = pos + 27
            if table > len(clip) or clip[pos:pos + 5] != b"OggS\0":
                raise ValueError(f"Invalid Ogg header: {name!r}")
            body = table + clip[table - 1]
            end = body + sum(clip[table:body])
            if end > len(clip):
                raise ValueError(f"Truncated Ogg page: {name!r}")
            headers.extend(clip[pos:table])
            lacing.extend(clip[table:body])
            # In these recordings every segment has a two-byte prefix. Opus
            # packet headers compress well together, unlike the coded samples.
            for size in clip[table:body]:
                if size < 2:
                    raise ValueError(f"Short Ogg segment: {name!r}")
                first_bytes.append(clip[body])
                second_bytes.append(clip[body + 1])
                audio.extend(clip[body + 2:body + size])
                body += size
            pos = end

    # Each key indexes a slice of each column. The next entry's offsets
    # delimit the clip, and the last clip ends at the column boundaries.
    index = bytearray(struct.pack("<4sII", b"PVP3", len(clips), width))
    first_header = len(index) + len(clips) * (width + 12)
    first_table = first_header + len(headers)
    first_body = first_table + 3 * len(lacing)
    for name, h, t, b in offsets:
        index.extend(name.ljust(width, b"\0"))
        index.extend(struct.pack("<III", first_header + h, first_table + t, first_body + b))
    return b"".join((index, headers, lacing, first_bytes, second_bytes, audio))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    args = parser.parse_args()
    clips = []
    for path in args.original.rglob("*.ogg"):
        kind, language, filename = path.relative_to(args.original).parts
        voice = {"voice": "default", "voice-male": "male"}[kind]
        name = f"{language}/{voice}/{Path(filename).stem}".encode("ascii")
        clips.append((name, path.read_bytes()))
    Path(__file__).with_name("taichi-preview.bin").write_bytes(pack(clips))


if __name__ == "__main__":
    main()
