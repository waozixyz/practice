"""Build the Astral cord and rope as one embedded binary glTF. Run with Python 3."""
import json
import struct
from math import cos, dist, sin, tau
from pathlib import Path


# Coordinates are metres. Each section runs around the long axis.
# Join the sections with indexed triangles and average their normals at the seam.
class Mesh:
    def __init__(self, name):
        self.name = name
        self.parts = {}

    def sweep(self, color, sections, sides):
        vertices, indices = self.parts.setdefault(color, ([], []))
        for row, (x, y, z, height, width) in enumerate(sections):
            start = len(vertices)
            for side in range(sides):
                angle = tau * side / sides
                vertices.append((x, y + height * cos(angle),
                                 z + width * sin(angle)))
                if row:
                    a = start + side
                    b = start + (side + 1) % sides
                    indices.extend((a - sides, b - sides, a, a, b - sides, b))


def thread(braided):
    # Local X runs from the lower to the upper attachment point. Rotate
    # the thread upright in the scene so its length can follow the spirit.
    mesh = Mesh('Rope' if braided else 'Cord')
    if braided:
        for strand, color in enumerate(('ffd67b', 'bc762f', 'fff0af')):
            sections = []
            for i in range(181):
                t = i / 180
                angle = tau * (strand / 3 + 15 * t)
                sections.append((t, .009 * cos(angle), .009 * sin(angle), .009, .009))
            mesh.sweep(color, sections, 6)
    else:
        mesh.sweep('fff3b6', [(i / 36, .026 * sin(tau * i / 36), 0, .005, .005)
                              for i in range(37)], 8)
    return mesh


def normals(vertices, indices):
    result = [[0., 0., 0.] for _ in vertices]
    for start in range(0, len(indices), 3):
        triangle = indices[start:start + 3]
        a, b, c = (vertices[i] for i in triangle)
        u, v = ([p[i] - a[i] for i in range(3)] for p in (b, c))
        for i in triangle:
            for axis in range(3):
                j, k = (axis + 1) % 3, (axis + 2) % 3
                result[i][axis] += u[j] * v[k] - u[k] * v[j]
    for n in result:
        length = dist(n, (0, 0, 0))
        yield [v / length for v in n] if length else [0., 1., 0.]


def write_glb():
    binary = bytearray()
    views, accessors, materials, meshes = [], [], [], []

    def attribute(rows, indexed=False):
        offset = len(binary)
        for row in rows:
            binary.extend(struct.pack('<H', row) if indexed else struct.pack('<3f', *row))
        views.append(dict(buffer=0, byteOffset=offset, byteLength=len(binary) - offset))
        accessor = dict(bufferView=len(views) - 1, count=len(rows),
                        componentType=5123 if indexed else 5126,
                        type='SCALAR' if indexed else 'VEC3')
        if not indexed:
            accessor.update(min=list(map(min, zip(*rows))), max=list(map(max, zip(*rows))))
        accessors.append(accessor)
        binary.extend(b'\0' * (-len(binary) % 4))
        return len(accessors) - 1

    for figure in (thread(False), thread(True)):
        parts = []
        for color, (vertices, indices) in figure.parts.items():
            rgb = [(channel / 255) ** 2.2 for channel in bytes.fromhex(color)]
            materials.append(dict(pbrMetallicRoughness=dict(baseColorFactor=rgb + [1], metallicFactor=0)))
            attributes = dict(POSITION=attribute(vertices), NORMAL=attribute(list(normals(vertices, indices))))
            parts.append(dict(attributes=attributes, indices=attribute(indices, True), material=len(materials) - 1))
        meshes.append(dict(name=figure.name, primitives=parts))
    document = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(meshes))))],
                    nodes=[dict(mesh=i) for i in range(len(meshes))], meshes=meshes,
                    materials=materials,
                    buffers=[dict(byteLength=len(binary))], bufferViews=views, accessors=accessors)
    header = json.dumps(document, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    data = struct.pack('<4sII', b'glTF', 2, 28 + len(header) + len(binary))
    data += struct.pack('<I4s', len(header), b'JSON') + header
    data += struct.pack('<I4s', len(binary), b'BIN\0') + binary
    Path(__file__).with_suffix('.bin').write_bytes(data)


if __name__ == '__main__':
    write_glb()
