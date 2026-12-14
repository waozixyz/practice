#!/usr/bin/env python3
"""Index original Tai Chi or Sun Salutation recordings without reencoding."""
import argparse
from pathlib import Path
import struct


# All preview recordings start with the same two complete Ogg pages apart
# from the stream serial, two checksums and the signed Opus output gain.
PREFIX = 136


def split_prefix(clip):
    header = bytearray(clip[:PREFIX])
    if (
        len(clip) <= PREFIX
        or header[:5] != b"OggS\0"
        or header[28:36] != b"OpusHead"
        or header[47:52] != b"OggS\0"
        or header[75:83] != b"OpusTags"
        or header[14:18] != header[61:65]
    ):
        raise ValueError("Expected the two original Opus header pages")
    fields = header[14:18] + header[22:26] + header[44:46] + header[69:73]
    header[14:18] = header[61:65] = header[22:26] = header[69:73] = bytes(4)
    header[44:46] = bytes(2)
    return header, fields


def pack(clips):
    """Keep every original byte recoverable without decompressing other clips."""
    clips = sorted(clips)
    if len(clips) != 3680 or len({name for name, _ in clips}) != len(clips):
        raise ValueError("Expected the original 3680 unique preview clips")
    width = max(len(name) for name, _ in clips)
    if not 0 < width < 64:
        raise ValueError("Invalid key width")
    template, _ = split_prefix(clips[0][1])
    streams, pages, lacing, audio = bytearray(), bytearray(), bytearray(), bytearray()
    first_bytes, second_bytes, last_bytes = bytearray(), bytearray(), bytearray()
    offsets = []
    for name, clip in clips:
        header, fields = split_prefix(clip)
        if header != template or len(clip) > 1048576:
            raise ValueError(f"Unexpected recording header or size: {name!r}")
        streams.extend(fields)
        offsets.append((name, len(pages), len(lacing), len(audio)))
        pos, sequence = PREFIX, 2
        while pos < len(clip):
            table = pos + 27
            if table > len(clip) or clip[pos:pos + 5] != b"OggS\0":
                raise ValueError(f"Invalid Ogg header: {name!r}")
            body = table + clip[table - 1]
            end = body + sum(clip[table:body])
            flags, granule, serial, number = struct.unpack_from("<BQ4sI", clip, pos + 5)
            if (
                end > len(clip)
                or serial != fields[:4]
                or number != sequence
                or flags != (4 if end == len(clip) else 0)
                or granule >= 1 << 24
            ):
                raise ValueError(f"Unexpected Ogg page: {name!r}")
            # The position, checksum and packet count vary on each page. The
            # sequence, serial and end flag follow from the selected clip.
            pages.extend(clip[pos + 6:pos + 9])
            pages.extend(clip[pos + 22:table])
            lacing.extend(clip[table:body])
            for size in clip[table:body]:
                if not 3 <= size < 255:
                    raise ValueError(f"Unexpected Opus packet length: {name!r}")
                first_bytes.append(clip[body])
                second_bytes.append(clip[body + 1])
                last_bytes.append(clip[body + size - 1])
                audio.extend(clip[body + 2:body + size - 1])
                body += size
            pos = end
            sequence += 1

    index = bytearray(struct.pack("<4sII", b"PVP4", len(clips), width))
    first_page = len(index) + len(clips) * (width + 12) + PREFIX + len(streams)
    first_table = first_page + len(pages)
    first_body = first_table + 4 * len(lacing)
    for name, h, t, b in offsets:
        index.extend(name.ljust(width, b"\0"))
        index.extend(struct.pack("<III", first_page + h, first_table + t, first_body + b))
    columns = (pages, lacing, first_bytes, second_bytes, last_bytes, audio)
    return b"".join((index, template, streams, *columns))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("--salutation", action="store_true")
    args = parser.parse_args()
    clips = []
    for path in args.original.glob("voice*/*/*.ogg"):
        if path.parent.parent.name not in ("voice", "voice-male"):
            continue
        kind, language, filename = path.relative_to(args.original).parts
        voice = {"voice": "default", "voice-male": "male"}[kind]
        name = f"{language}/{voice}/{Path(filename).stem}".encode("ascii")
        clips.append((name, path.read_bytes()))
    if args.salutation:
        filenames = {name.split(b"/")[-1] for name, _ in clips}
        if len(filenames) != 20 or not all(k.startswith(b"sun_salutation_voice_") for k in filenames):
            raise ValueError("Expected the 20 Sun Salutation cues")
        # Two different Opus encoders and header lengths. Store these short
        # recordings verbatim, using a sorted key/offset/length index.
        languages = "cs de en es fr ja ko pt ru zh".split()
        expected = {f"{lang}/{voice}/".encode() + key for lang in languages
                    for voice in ("default", "male") for key in filenames}
        if len(clips) != len(expected) or {name for name, _ in clips} != expected:
            raise ValueError("Expected both voices in all ten languages")
        width = max(map(len, expected))
        index = bytearray(struct.pack("<4sII", b"PVO1", len(clips), width))
        audio = bytearray()
        start = len(index) + len(clips) * (width + 8)
        for name, clip in sorted(clips):
            if clip[28:36] != b"OpusHead" or len(clip) > 1048576:
                raise ValueError(f"Invalid Opus recording {name!r}")
            index.extend(name.ljust(width, b"\0"))
            index.extend(struct.pack("<II", start + len(audio), len(clip)))
            audio.extend(clip)
        Path(__file__).with_name("salutation-voices.bin").write_bytes(index + audio)
    else:
        Path(__file__).with_name("taichi-preview.bin").write_bytes(pack(clips))


if __name__ == "__main__":
    main()
