#!/usr/bin/env python3
"""Build the packaged VRMs with the exact texture set sampled by SkinnedModel.

Their body image is the 1024 pixel one beside this file. The 2048 pixel original looks
the same up to a figure 2500 pixels tall and takes four times the memory."""
import argparse
from functools import lru_cache
import io
import json
from pathlib import Path
import struct
import zlib


def compact_png(image):
    """Recompress the consecutive IDAT chunks without changing filters or pixels."""
    if image[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Expected a PNG texture')
    pos = 8
    parts = []
    while pos < len(image):
        length, kind = struct.unpack_from('>I4s', image, pos)
        if kind != b'IDAT' and parts:
            break
        end = pos + 8 + length
        if kind == b'IDAT':
            if not parts:
                start = pos
            if zlib.crc32(image[pos + 4:end]) != struct.unpack_from('>I', image, end)[0]:
                raise ValueError('Invalid PNG texture checksum')
            parts.append(image[pos + 8:end])
        pos = end + 4
    if not parts or pos >= len(image):
        raise ValueError('Missing PNG texture data or end chunk')
    compressed = zlib.compress(zlib.decompress(b''.join(parts)), 9)
    if len(compressed) + 12 >= pos - start:
        return image
    chunk = b'IDAT' + compressed
    return b''.join((image[:start], struct.pack('>I', len(compressed)), chunk,
                     struct.pack('>I', zlib.crc32(chunk)), image[pos:]))


def unique_records(records, indices):
    # Include the complete descriptor, including any stride, bounds and sparse data.
    seen, remap, result = {}, {}, []
    for i in indices:
        key = json.dumps(records[i], sort_keys=True, separators=(',', ':'))
        if key not in seen:
            seen[key] = len(result)
            result.append(records[i])
        remap[i] = seen[key]
    return result, remap


def prune_accessors(doc):
    """Drop geometry left behind when the guide meshes were restyled."""
    # Additional extensions may carry their own accessor references.
    if set(doc.get('extensionsUsed', [])) - {'VRM', 'KHR_materials_unlit', 'EXT_texture_webp'}:
        raise ValueError('Review accessor references for new guide extensions')
    refs = []
    for mesh in doc['meshes']:
        for primitive in mesh['primitives']:
            if 'indices' in primitive:
                refs.append((primitive, 'indices'))
            for attrs in [primitive['attributes'], *primitive.get('targets', [])]:
                refs.extend((attrs, key) for key in attrs)
    for skin in doc.get('skins', []):
        if 'inverseBindMatrices' in skin:
            refs.append((skin, 'inverseBindMatrices'))
    for animation in doc.get('animations', []):
        for sampler in animation['samplers']:
            refs.extend(((sampler, 'input'), (sampler, 'output')))
    used = sorted({obj[key] for obj, key in refs})
    doc['accessors'], remap = unique_records(doc['accessors'], used)
    for obj, key in refs:
        obj[key] = remap[obj[key]]


@lru_cache(maxsize=16)
def lossless_webp(content):
    from PIL import Image
    with Image.open(io.BytesIO(content)) as image:
        if image.format != 'PNG' or image.mode != 'RGBA' or content[24] != 8:
            raise ValueError('Expected 8-bit RGBA guide texture')
        output = io.BytesIO()
        image.save(output, 'WEBP', lossless=True, exact=True, method=6, quality=100)
        output.seek(0)
        with Image.open(output) as check:
            if check.size != image.size or check.convert('RGBA').tobytes() != image.tobytes():
                raise ValueError('WebP encoder did not preserve all guide pixels')
        return output.getvalue()


def compact(source, body, webp=False):
    magic, version, length, size, kind = struct.unpack_from('<4sIII4s', source)
    if (magic, version, length, kind) != (b'glTF', 2, len(source), b'JSON'):
        raise ValueError('Expected a GLB 2 model')
    doc = json.loads(source[20:20 + size])
    data = memoryview(source)[28 + size:]
    if len(doc['buffers']) != 1 or doc['buffers'][0]['byteLength'] != len(data):
        raise ValueError('Expected a single embedded model buffer')
    vrm = doc['extensions']['VRM']
    vrm['meta']['texture'] = -1
    used = {p['material'] for m in doc['meshes'] for p in m['primitives']}
    # Preserve material indices, vertex attributes, animation and skinning.
    # The renderer samples only the base colour of drawable primitives.
    textures = {}
    for i, material in enumerate(doc['materials']):
        for key in ('normalTexture', 'emissiveTexture', 'occlusionTexture'):
            material.pop(key, None)
        pbr = material.get('pbrMetallicRoughness', {})
        pbr.pop('metallicRoughnessTexture', None)
        if i not in used:
            pbr.pop('baseColorTexture', None)
        if 'baseColorTexture' in pbr:
            ref = pbr['baseColorTexture']
            ref['index'] = textures.setdefault(ref['index'], len(textures))
    for material in vrm['materialProperties']:
        material['textureProperties'] = {key: textures[value] for key, value in
                                         material['textureProperties'].items() if value in textures}
    doc['textures'] = [doc['textures'][i] for i in textures]
    images = {}
    for texture in doc['textures']:
        texture['source'] = images.setdefault(texture['source'], len(images))
    doc['images'] = [doc['images'][i] for i in images]

    prune_accessors(doc)
    if webp:
        for key in ('extensionsUsed', 'extensionsRequired'):
            doc.setdefault(key, []).append('EXT_texture_webp')
        for image in doc['images']:
            image['mimeType'] = 'image/webp'
        for texture in doc['textures']:
            texture.setdefault('extensions', {})['EXT_texture_webp'] = {
                'source': texture.pop('source')}
    # Remap every binary reference including sparse morph target accessors.
    views = {}
    def remap(obj):
        if isinstance(obj, dict):
            for key, value in obj.items():
                if key == 'bufferView':
                    obj[key] = views.setdefault(value, len(views))
                else:
                    remap(value)
        elif isinstance(obj, list):
            for item in obj:
                remap(item)
    remap(doc)
    packed = bytearray()
    doc['bufferViews'] = [doc['bufferViews'][i] for i in views]
    pictures = {image['bufferView'] for image in doc['images']}
    contents = []
    replaced = 0
    for i, view in enumerate(doc['bufferViews']):
        offset = view.get('byteOffset', 0)
        content = data[offset:offset + view['byteLength']]
        if i in pictures and struct.unpack_from('>II', content, 16) == (2048, 2048):
            content = body
            replaced += 1
        if i in pictures:
            content = lossless_webp(content) if webp else compact_png(content)
        # Keep each view's stride and target. Identical immutable bytes can
        # share an aligned offset even when the accessors differ.
        contents.append(content)
        view['byteLength'] = len(content)
    # Keep similarly sized morph targets inside the same Deflate window.
    offsets = {}
    for content in sorted(set(contents), key=lambda item: (len(item), bytes(item))):
        offsets[content] = len(packed)
        packed.extend(content)
        packed.extend(bytes(-len(packed) % 4))
    for view, content in zip(doc['bufferViews'], contents):
        view['byteOffset'] = offsets[content]
    # Once identical bytes share offsets, their descriptors can also coincide.
    table = doc['bufferViews']
    doc['bufferViews'], views = unique_records(table, range(len(table)))
    remap(doc)
    prune_accessors(doc)
    if replaced != 1:
        raise ValueError('Expected one large body image')
    doc['buffers'][0]['byteLength'] = len(packed)
    metadata = json.dumps(doc, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(metadata) + len(packed), len(metadata), b'JSON')
            + metadata + struct.pack('<I4s', len(packed), b'BIN\0') + packed)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--webp', action='store_true', help='Use lossless EXT_texture_webp')
    args = parser.parse_args()
    if args.source.resolve() == args.output.resolve():
        parser.error('Use a separate Android staging directory')
    args.output.mkdir(parents=True, exist_ok=True)
    for filename in ('woman.vrm', 'man.vrm'):
        body = Path(__file__).with_name(Path(filename).stem + '-body.png').read_bytes()
        (args.output / filename).write_bytes(compact((args.source / filename).read_bytes(), body, args.webp))
