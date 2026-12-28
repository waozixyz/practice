"""Build the two Astral figures as one embedded binary glTF. Run with Python 3."""
import json
import struct
from math import cos, dist, pi, sin, tau
from pathlib import Path


# Coordinates are metres. Each section runs around the long axis.
# Join the sections with indexed triangles and average their normals at the seam.
class Mesh:
    def __init__(self, name):
        self.name = name
        self.parts = {}

    def sweep(self, color, sections, sides=16, folds=0):
        # Subdivide the long panels so that fabric curves over the knees.
        if folds:
            smooth = [sections[0]]
            for a, b in zip(sections, sections[1:]):
                for t in (.25, .5, .75, 1):
                    smooth.append(tuple(v + (w - v) * (t if i == 0 else t*t*(3-2*t))
                                        for i, (v, w) in enumerate(zip(a, b))))
            sections = smooth
        vertices, indices = self.parts.setdefault(color, ([], []))
        for row, (x, y, z, height, width) in enumerate(sections):
            start = len(vertices)
            for side in range(sides):
                angle = tau * side / sides
                ripple = folds * cos(8 * angle + 3 * sin(8 * x))
                vertices.append((x, y + (height + ripple) * cos(angle),
                                 z + (width + ripple) * sin(angle)))
                if row:
                    a = start + side
                    b = start + (side + 1) % sides
                    indices.extend((a - sides, b - sides, a, a, b - sides, b))

    def oval(self, color, x, y, z, length, height, width):
        self.sweep(color, [(x - length * cos(i * pi / 10), y, z,
                            height * sin(i * pi / 10), width * sin(i * pi / 10))
                           for i in range(11)], 12)


def model(floating):
    figure = Mesh('Spirit' if floating else 'Rest')
    sweep, oval = figure.sweep, figure.oval
    skin, silk, hair, trim, shade = (
        ('acfdf1', '49e5de', '238eaa', 'fff7bc', '206788') if floating else
        ('ffd1ad', '64419a', '241635', 'ffd876', '492451'))
    glint = '8bfaf1' if floating else '93537c'
    lining = '2368a6' if floating else '35205f'
    # Wrap dress with a turned collar, a sash and a fluted hem.
    sweep(silk, [(-.566, .121, 0, .045, .07), (-.53, .115, 0, .098, .166),
                 (-.465, .112, 0, .112, .176), (-.405, .12, 0, .127, .166),
                 (-.335, .116, 0, .109, .15), (-.24, .115, 0, .081, .126),
                 (-.16, .116, 0, .089, .139), (-.05, .113, 0, .114, .176),
                 (.04, .104, 0, .105, .18), (.19, .093, 0, .092, .164),
                 (.38, .096, 0, .091, .14), (.48, .083, 0, .079, .141),
                 (.61, .068, 0, .068, .153), (.73, .057, 0, .059, .166),
                 (.735, .057, 0, .01, .03)], 40, .009)
    for x, y, h, w, band in [(-.526, .115, .105, .173, .016),
                              (-.267, .115, .099, .143, .05),
                              (.688, .063, .074, .176, .009),
                              (.714, .061, .074, .18, .016)]:
        sweep(trim, [(x, y, 0, h, w), (x + band, y, 0, h, w)], 32)
    # The split overdress follows the skirt profile. A gold piping line
    # lies on each folded edge rather than crossing the open hem.
    skirt = [(-.22,.114,.099,.143), (-.05,.113,.127,.19), (.04,.104,.119,.193),
             (.19,.093,.106,.178), (.38,.096,.105,.154), (.48,.083,.093,.155),
             (.61,.068,.081,.167), (.684,.063,.073,.178)]
    for side in (-1, 1):
        for angle, color, radius in ((.81, lining, .018), (.69, trim, .0045)):
            edge = []
            for x, y, h, w in skirt:
                bend = angle + .34 * x + .09 * sin(x * 10)
                edge.append((x, y + h*cos(bend), side*w*sin(bend), radius, radius))
            sweep(color, edge, 8)
    sweep(lining, [(-.258,.115,0,.101,.145), (-.228,.115,0,.101,.145)], 32)
    # A cabochon at the sash and a tucked petal clasp above each ear.
    oval(trim, -.243,.222,0,.031,.012,.038)
    oval(glint, -.243,.232,0,.019,.009,.024)
    oval(skin, -.576, .133, 0, .1, .054, .061)
    # A slightly raised chin, brow, nose, lips and closed lids in profile.
    sweep(skin, [(-.842, .163, 0, 0, 0), (-.81, .17, 0, .069, .063),
                 (-.772, .175, 0, .092, .084), (-.717, .174, 0, .094, .085),
                 (-.688, .179, 0, .082, .078), (-.651, .187, 0, .068, .066),
                 (-.616, .207, 0, .041, .042), (-.61, .21, 0, 0, 0)])
    sweep(skin, [(-.709, .26, 0, 0, 0), (-.678, .264, 0, .022, .014),
                 (-.668, .252, 0, .012, .015), (-.659, .25, 0, 0, 0)], 10)
    oval(trim if floating else 'bf526a', -.645, .255, 0, .009, .006, .022)
    sweep(hair, [(-.891, .153, 0, 0, 0), (-.865, .16, 0, .077, .07),
                 (-.811, .163, 0, .105, .099), (-.77, .161, 0, .114, .105),
                 (-.749, .152, 0, .121, .098), (-.728, .134, 0, .082, .092),
                 (-.706, .13, 0, .032, .053), (-.678, .104, 0, 0, 0)], 24)
    for side in (-1, 1):
        oval(hair, -.7, .247, side * .043, .004, .012, .02)
        oval(hair, -.718, .252, side * .048, .004, .008, .02)
        oval(skin, -.718, .161, side * .081, .021, .014, .01)
        oval(trim, -.702, .151, side * .09, .008, .009, .007)
        for petal in range(5):
            angle = tau * petal / 5
            oval(trim, -.768+.019*cos(angle), .193+.019*sin(angle), side*.104,
                 .012, .012, .006)
        oval(glint, -.768, .193, side*.111, .012, .012, .007)
        # Short tapered fringe over the temple, with a narrow lit edge.
        for lock in range(3):
            fringe = []
            for i in range(12):
                t = i / 11
                width = .018 * (1-t*t)
                fringe.append((-.843 + t*(.129-.015*lock),
                               .23 + .043*sin(pi*t) - .021*lock - .037*t*t,
                               side*(.026+.052*t+.013*lock), width, .83*width))
            sweep(hair if lock != 1 else shade, fringe, 8)
        # Long locks settle on the pillow or stream behind the hovering head.
        for strand in range(4):
            sections = []
            for i in range(12):
                t = i / 11
                radius = .032 * (1 - t ** 3)
                sections.append((-.855 + (.36 - .03 * strand) * t,
                                 .176 - (.068 + .027 * strand) * sin(t * pi / 2)
                                 + .013 * sin(11 * t + strand) - (.06 * t if floating else 0),
                                 side * (.058 + .015 * strand + .033 * t), radius, radius))
            sweep(hair if strand % 2 == 0 else shade, sections, 8)
            if strand == 3:
                sweep(glint, [(x, y+.009, z+side*r*.94, r*.14, r*.12)
                              for x, y, z, r, _ in sections], 6)
        # Relaxed arms with flared cuffs. Hands and feet are separate forms.
        z = side * .205
        sweep(silk, [(-.54, .113, .72 * z, 0, 0), (-.501, .114, .78 * z, .065, .063),
                     (-.429, .096, .86 * z, .064, .062), (-.32, .072, z, .063, .059),
                     (-.248, .056, z, .055, .054), (-.24, .056, z, .02, .02)])
        sweep(lining, [(-.314, .071, z, .066, .061), (-.271, .061, z, .061, .059)])
        sweep(trim, [(-.316, .071, z, .067, .062), (-.309, .07, z, .067, .062)])
        sweep(trim, [(-.27, .061, z, .061, .059), (-.254, .058, z, .06, .058)])
        sweep(skin, [(-.26, .053, z, .042, .044), (-.186, .049, z, .041, .04),
                     (-.044, .031, z, .024, .026), (.018, .026, z, .021, .039),
                     (.087, .025, z, .012, .032), (.109, .03, z, 0, 0)])
        oval(skin, .019, .043, z + side * .034, .039, .012, .012)
        for finger in range(4):
            oval(skin, .088 - .005 * abs(finger - 1), .031, z + .016 * (finger - 1.5),
                 .037 - .005 * abs(finger - 1), .009, .008)
        oval(skin, .742, .048, side * .082, .099, .047, .041)
        sweep(skin, [(.774, .053, side * .082, 0, 0), (.813, .078, side * .082, .069, .035),
                     (.838, .12, side * .082, .071, .041), (.865, .16, side * .082, .042, .04),
                     (.878, .181, side * .082, 0, 0)])
    return figure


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

    for figure in (model(False), model(True), thread(False), thread(True)):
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
