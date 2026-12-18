#!/usr/bin/env python3
"""Split the indexed preview packs into one file per language and voice.

Reads content/taichi-preview.bin (PVP4) and content/salutation-voices.bin
(PVO1), writes content/preview/<practice>-<language>-<voice>.bin slices plus
content/preview/catalog.txt with the sha256 and size of every slice. Every
clip extracted from a slice is checked byte-identical against the clip
extracted from the original pack before anything is written. The originals
leave the tree once the split lands; rerun against a copy from history with
--from.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

HEADER = 12
PREFIX = 136
STREAM = 14
ENTRY = 12  # PVP4 entry payload after the name: page, table and body offsets.
ROOT = Path(__file__).resolve().parent
LANGUAGES = ["cs", "de", "en", "es", "fr", "ja", "ko", "pt", "ru", "zh"]
VOICES = ("default", "male")


class PackError(ValueError):
    pass


def u32(data, at):
    return struct.unpack_from("<I", data, at)[0]


def data_name(data, at, width):
    return data[at : at + width].rstrip(b"\0").decode("ascii")


class Pvp4:
    """The PVP4 column layout, parsed the way content/preview.c reads it."""

    def __init__(self, data):
        if len(data) < HEADER or data[:4] != b"PVP4":
            raise PackError("Expected a PVP4 pack")
        self.data = data
        self.entries = u32(data, 4)
        self.width = u32(data, 8)
        stride = self.width + ENTRY
        self.stride = stride
        self.template_at = HEADER + self.entries * stride
        self.streams_at = self.template_at + PREFIX
        self.start = self.streams_at + self.entries * STREAM
        if (
            not 0 < self.width < 64
            or self.entries == 0
            or len(data) < self.start
            or self.entries > (len(data) - HEADER) // (stride + STREAM)
        ):
            raise PackError("Invalid PVP4 header")
        template = data[self.template_at : self.template_at + PREFIX]
        if template[28:36] != b"OpusHead" or template[75:83] != b"OpusTags":
            raise PackError("Expected the shared Opus header template")
        first = HEADER + self.width
        pages_at, tables_at, bodies_at = (
            u32(data, first),
            u32(data, first + 4),
            u32(data, first + 8),
        )
        segments = (bodies_at - tables_at) // 4
        if (
            pages_at != self.start
            or tables_at < pages_at
            or bodies_at < tables_at
            or (bodies_at - tables_at) % 4
            or bodies_at - tables_at != 4 * segments
            or bodies_at > len(data)
        ):
            raise PackError("Invalid PVP4 columns")
        self.pages_at = pages_at
        self.tables_at = tables_at
        self.bodies_at = bodies_at
        self.segments = segments
        # The reader's table_end: the lacing column ends one byte per segment
        # in; the three byte columns follow, and audio starts at bodies_at.
        self.table_end = tables_at + segments

    def name(self, slot):
        at = HEADER + slot * self.stride
        return data_name(self.data, at, self.width)

    def offsets(self, slot):
        at = HEADER + slot * self.stride + self.width
        starts = (
            u32(self.data, at),
            u32(self.data, at + 4),
            u32(self.data, at + 8),
        )
        ends = (
            (self.tables_at, self.table_end, len(self.data))
            if slot + 1 == self.entries
            else (
                u32(self.data, at + self.stride),
                u32(self.data, at + self.stride + 4),
                u32(self.data, at + self.stride + 8),
            )
        )
        return starts + ends

    def stream(self, slot):
        at = self.streams_at + slot * STREAM
        return self.data[at : at + STREAM]

    def clip(self, slot):
        """One restored Ogg recording, assembled exactly like the C reader."""
        h, t, b, h_end, t_end, b_end = self.offsets(slot)
        if (
            h < self.start
            or h >= h_end
            or h_end > self.tables_at
            or t < self.tables_at
            or t > t_end
            or t_end > self.table_end
            or b < self.bodies_at
            or b > b_end
            or b_end > len(self.data)
            or (h_end - h) % 8
        ):
            raise PackError("Broken clip ranges")
        stream = self.stream(slot)
        out = bytearray(self.data[self.template_at : self.template_at + PREFIX])
        out[14:18] = stream[0:4]
        out[22:26] = stream[4:8]
        out[44:46] = stream[8:10]
        out[61:65] = stream[0:4]
        out[69:73] = stream[10:14]
        page_count = (h_end - h) // 8
        table = t
        body = b
        for page in range(page_count):
            at = h + page * 8
            count = self.data[at + 7]
            if count > t_end - table:
                raise PackError("Broken page table")
            header = bytearray(27)
            header[0:4] = b"OggS"
            header[5] = 4 if page + 1 == page_count else 0
            header[6:9] = self.data[at : at + 3]
            header[14:18] = stream[0:4]
            sequence = page + 2
            header[18] = sequence & 0xFF
            header[19] = (sequence >> 8) & 0xFF
            header[22:27] = self.data[at + 3 : at + 8]
            header[27 : 27 + count] = self.data[table : table + count]
            out += header
            for index in range(count):
                size = self.data[table + index]
                if not 3 <= size < 255:
                    raise PackError("Invalid segment size")
                out.append(self.data[table + index + self.segments])
                out.append(self.data[table + index + 2 * self.segments])
                out += self.data[body : body + size - 3]
                out.append(self.data[table + index + 3 * self.segments])
                body += size - 3
            table += count
        if body != b_end or table != t_end:
            raise PackError("Broken clip columns")
        return bytes(out)


class Pvo1:
    def __init__(self, data):
        if len(data) < HEADER or data[:4] != b"PVO1":
            raise PackError("Expected a PVO1 pack")
        self.data = data
        self.entries = u32(data, 4)
        self.width = u32(data, 8)
        self.stride = self.width + 8
        self.table = HEADER + self.entries * self.stride
        if not 0 < self.width < 64 or self.entries == 0 or len(data) < self.table:
            raise PackError("Invalid PVO1 header")

    def name(self, slot):
        return data_name(self.data, HEADER + slot * self.stride, self.width)

    def clip(self, slot):
        at = HEADER + slot * self.stride + self.width
        start, length = u32(self.data, at), u32(self.data, at + 4)
        if (
            start < self.table
            or not 0 < length <= 1048576
            or start > len(self.data)
            or start + length > len(self.data)
        ):
            raise PackError("Invalid PVO1 clip range")
        return self.data[start : start + length]


def build_pvp4_slice(pack, slots):
    """A PVP4 pack holding exactly the given slots, in ascending name order."""
    count = len(slots)
    width = pack.width
    stride = width + ENTRY
    pieces, meta = [], []
    for slot in slots:
        h, t, b, h_end, t_end, b_end = pack.offsets(slot)
        meta.append((pack.name(slot), pack.stream(slot), h_end - h, t_end - t, b_end - b))
        columns = []
        for offset in range(3):
            # The first/second/last byte columns sit between the lacing
            # column and audio, each one byte per segment, in lacing order.
            at = pack.table_end + (t - pack.tables_at) + offset * pack.segments
            columns.append(pack.data[at : at + (t_end - t)])
        pieces.append(
            (
                pack.data[h:h_end],
                pack.data[t:t_end],
                pack.data[b:b_end],
                columns,
            )
        )
    pages = b"".join(piece[0] for piece in pieces)
    lacing = b"".join(piece[1] for piece in pieces)
    audio = b"".join(piece[2] for piece in pieces)
    byte_columns = b"".join(
        piece[3][column] for column in range(3) for piece in pieces
    )
    if len(byte_columns) != 3 * len(lacing):
        raise PackError("Broken byte columns")

    index_length = HEADER + count * stride
    template_at = index_length
    streams_at = template_at + PREFIX
    pages_at = streams_at + count * STREAM
    tables_at = pages_at + len(pages)
    bodies_at = tables_at + 4 * len(lacing)

    out = bytearray(struct.pack("<4sII", b"PVP4", count, width))
    out += bytes(count * stride)
    out += pack.data[pack.template_at : pack.template_at + PREFIX]
    out += b"".join(entry[1] for entry in meta)
    out += pages
    out += lacing
    out += byte_columns
    out += audio

    running = [0, 0, 0]
    for position, entry in enumerate(meta):
        at = HEADER + position * stride
        out[at : at + width] = entry[0].ljust(width, "\0").encode("ascii")
        struct.pack_into(
            "<III",
            out,
            at + width,
            pages_at + running[0],
            tables_at + running[1],
            bodies_at + running[2],
        )
        running[0] += entry[2]
        running[1] += entry[3]
        running[2] += entry[4]
    return bytes(out)


def build_pvo1_slice(pack, slots):
    count = len(slots)
    width = pack.width
    index_length = HEADER + count * (width + 8)
    out = bytearray(struct.pack("<4sII", b"PVO1", count, width))
    audio = bytearray()
    for slot in slots:
        clip = pack.clip(slot)
        out += pack.name(slot).ljust(width, "\0").encode("ascii")
        out += struct.pack("<II", index_length + len(audio), len(clip))
        audio += clip
    out += audio
    return bytes(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="source", type=Path, default=ROOT)
    parser.add_argument("--out", dest="out", type=Path, default=ROOT / "preview")
    args = parser.parse_args()
    taichi = Pvp4((args.source / "taichi-preview.bin").read_bytes())
    salutation = Pvo1((args.source / "salutation-voices.bin").read_bytes())

    def group_by_slice(pack):
        groups = {}
        for slot in range(pack.entries):
            language, voice, _ = slice_key(pack.name(slot))
            groups.setdefault((language, voice), []).append(slot)
        return groups

    taichi_groups = group_by_slice(taichi)
    salutation_groups = group_by_slice(salutation)
    expected = {(language, voice) for language in LANGUAGES for voice in VOICES}
    if set(taichi_groups) != expected or set(salutation_groups) != expected:
        raise PackError("Expected both voices in all ten languages")
    if {len(slots) for slots in taichi_groups.values()} != {
        taichi.entries // (len(LANGUAGES) * len(VOICES))
    } or {len(slots) for slots in salutation_groups.values()} != {
        salutation.entries // (len(LANGUAGES) * len(VOICES))
    }:
        raise PackError("Expected equal clip counts per language and voice")

    written = []
    args.out.mkdir(parents=True, exist_ok=True)
    for practice, pack, groups, build in (
        ("taichi", taichi, taichi_groups, build_pvp4_slice),
        ("sunsalutation", salutation, salutation_groups, build_pvo1_slice),
    ):
        for key in sorted(groups):
            language, voice = key
            slots = sorted(groups[key])
            original_clips = [pack.clip(slot) for slot in slots]
            slice_bytes = build(pack, slots)
            slice_pack = (Pvp4 if practice == "taichi" else Pvo1)(slice_bytes)
            if slice_pack.entries != len(slots):
                raise PackError("Slice entry count changed")
            for position, slot in enumerate(slots):
                if (
                    slice_pack.name(position) != pack.name(slot)
                    or slice_pack.clip(position) != original_clips[position]
                ):
                    raise PackError(f"Slice clip changed: {pack.name(slot)!r}")
            path = args.out / f"{practice}-{language}-{voice}.bin"
            path.write_bytes(slice_bytes)
            written.append(
                {
                    "practice": practice,
                    "language": language,
                    **({"voice": voice} if voice and voice != "default" else {}),
                    "sha256": hashlib.sha256(slice_bytes).hexdigest(),
                    "size": len(slice_bytes),
                }
            )
    rows = sorted(written, key=lambda row: (row["practice"], row["language"], row.get("voice", "")))
    table = {"schema": 1, "packs": rows}
    (args.out / "catalog.txt").write_text(json.dumps(table) + "\n")
    total = sum(row["size"] for row in rows)
    print(f"{len(rows)} slices, {total} bytes total")
    for row in rows:
        print(f"{row['practice']:>14} {row['language']} {row.get('voice', 'default'):>7} "
              f"{row['size']:>9}  {row['sha256'][:12]}")


def slice_key(name):
    parts = name.split("/")
    if len(parts) != 3 or parts[0] not in LANGUAGES or parts[1] not in VOICES:
        raise PackError(f"Unexpected clip name: {name!r}")
    return parts


if __name__ == "__main__":
    main()
