"""Author the Movement review's guide as portable, skinned glTF geometry.

Run once on the dressed rig, never during a build. Keep the full animation
skeleton and texture sources. The standard renderer lights the posed normals.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'docs/movement'))
from lotus import comb


def fit_blink(doc, data):
    # Match the eyelid travel to the enlarged sockets. Recess the new iris
    # and catchlights under the skin when the upper and lower lids meet.
    for group in doc['extensions']['VRM']['blendShapeMaster']['blendShapeGroups']:
        if group['name'] != 'Blink':
            continue
        for bind in group['binds']:
            for part in doc['meshes'][bind['mesh']]['primitives']:
                target = part['targets'][bind['index']]['POSITION']
                a = doc['accessors'][target]
                offset = doc['bufferViews'][a['bufferView']]['byteOffset'] + a.get('byteOffset', 0)
                delta = np.frombuffer(data, '<f4', a['count']*3, offset).reshape(-1, 3)
                material = doc['materials'][part['material']]['name']
                if 'EyeIris' in material or 'EyeHighlight' in material:
                    delta[:, 2] += .006
                else:
                    delta[:, 1] *= 1.22
                a.update(min=delta.min(axis=0).tolist(), max=delta.max(axis=0).tolist())


def style(source):
    digest = hashlib.sha256(source).hexdigest()
    male = digest == '7a97368120e8d7e049d7af3e49bb1a09cc3378715b2746771ec7ac06c470e645'
    if not male and digest != 'baa0cf0aed15dcc4c7a066c776921687814a4b32646239809585550f00ff52d0':
        raise ValueError('Expected an unstyled guide from refine-rig.py')
    size = struct.unpack_from('<I', source, 12)[0]
    doc = json.loads(source[20:20+size])
    blob = source[28+size:]
    data = bytearray(blob)
    vrm = doc['extensions']['VRM']

    def offset(index):
        a = doc['accessors'][index]
        return doc['bufferViews'][a['bufferView']]['byteOffset'] + a.get('byteOffset', 0)

    def vectors(index):
        a = doc['accessors'][index]
        assert a['type'] == 'VEC3' and a['componentType'] == 5126
        return np.frombuffer(blob, '<f4', a['count']*3, offset(index)).reshape(-1, 3)

    def replace_vectors(index, v):
        doc['accessors'][index].update(min=v.min(axis=0).tolist(), max=v.max(axis=0).tolist())
        start = offset(index)
        data[start:start+v.nbytes] = v.tobytes()

    def attribute(values, kind='VEC3', integer=False):
        content = np.ascontiguousarray(values, '<u2' if integer else '<f4').tobytes()
        view = len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(data), byteLength=len(content)))
        data.extend(content)
        data.extend(bytes(-len(data) % 4))
        doc['accessors'].append(dict(bufferView=view, type=kind, componentType=5123 if integer else 5126,
                                     count=len(values), min=values.min(axis=0).reshape(-1).tolist(),
                                     max=values.max(axis=0).reshape(-1).tolist()))
        return len(doc['accessors']) - 1

    def dye(index, rgb):
        color = [*rgb, 1]
        pbr = doc['materials'][index]['pbrMetallicRoughness']
        pbr['baseColorFactor'] = color
        vrm['materialProperties'][index]['vectorProperties'].update(_Color=color, _ShadeColor=color)

    def read(index):
        a = doc['accessors'][index]
        width = {'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'SCALAR': 1}[a['type']]
        dtype = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(blob, dtype, a['count']*width, offset(index)).reshape(-1, width)

    def pigment(index):
        # Use linear vertex pigments in place of the source material's map.
        doc['materials'][index]['pbrMetallicRoughness'].pop('baseColorTexture', None)
        vrm['materialProperties'][index]['textureProperties'].pop('_MainTex', None)
        dye(index, [1, 1, 1])

    def eyes(part, glints):
        # Sample the original curved eye surface and its expression deltas at
        # concentric rings. Both eyes catch the same light from screen left.
        attrs = part['attributes']
        old = vectors(attrs['POSITION'])
        xy, rgb, faces = [], [], []
        ink = np.array([.006, .009, .025])
        gem = np.array([.045, .63, 1.] if male else [.035, .93, .64])
        cx, cy = (.043, 1.603) if male else (.0415, 1.481)
        for side in (-1, 1):
            def disc(dx, dy, rx, ry, rings, count):
                start = len(xy)
                xy.append((side*cx+dx, cy+dy))
                rgb.append(rings[0][1])
                for row, (radius, color) in enumerate(rings[1:]):
                    base = len(xy)
                    for j in range(count):
                        theta = -2*np.pi*j/count
                        u, v = np.cos(theta), np.sin(theta)
                        xy.append((side*cx+dx+rx*u*radius, cy+dy+ry*v*radius))
                        if color is None:
                            # A dark upper lid shadow, radial fibres and an aqua lower crescent.
                            light = (.16 + .78*max(0, .22-v)) * (.86+.14*np.cos(13*theta))
                            rgb.append(ink + gem*light*(1 if radius > .6 else .52))
                        else:
                            rgb.append(color)
                        a, b = base+j, base+(j+1)%count
                        if row:
                            faces.extend([(a-count, a, b), (a-count, b, b-count)])
                        else:
                            faces.append((start, a, b))
            if glints:
                disc(.005, .005, .0037, .0033, [(0, [1]*3), (1, [1]*3)], 12)
                disc(-.006, -.005, .0019, .0016, [(0, [1]*3), (1, [.64,1,1])], 10)
            else:
                disc(0, 0, .0155, .0165, [(0, ink), (.39, ink), (.46, None),
                     (.73, None), (.83, None), (.91, ink), (1, ink)], 32)
        xy = np.array(xy)
        dist = np.sum((xy[:, None]-old[:, :2])**2, axis=2)
        nearest = dist.argmin(axis=1)
        weights = 1/(dist+1e-8)**2
        weights[np.sign(xy[:, :1]) != np.sign(old[:, 0])] = 0
        weights /= weights.sum(axis=1, keepdims=True)
        # Fit the depth continuously so small reflections sit above the iris.
        def surface(points):
            u, v = abs(points[:, 0])-cx, points[:, 1]-cy
            return np.c_[np.ones(len(u)), u, v, u*u, v*v, u*v]
        depth = surface(xy) @ np.linalg.lstsq(surface(old), old[:, 2], rcond=None)[0]
        normal = weights @ vectors(attrs['NORMAL'])
        normal /= np.linalg.norm(normal, axis=1, keepdims=True)
        attrs.update(POSITION=attribute(np.c_[xy, depth-(.001 if glints else .0004)]),
                     NORMAL=attribute(normal), COLOR_0=attribute(np.clip(rgb, 0, 1)),
                     TEXCOORD_0=attribute(weights @ read(attrs['TEXCOORD_0']), 'VEC2'),
                     JOINTS_0=attribute(read(attrs['JOINTS_0'])[nearest], 'VEC4', True),
                     WEIGHTS_0=attribute(read(attrs['WEIGHTS_0'])[nearest], 'VEC4'))
        for target in part['targets']:
            for key, index in target.items():
                target[key] = attribute(weights @ vectors(index))
        part['indices'] = attribute(np.array(faces).ravel(), 'SCALAR', True)
        pigment(part['material'])

    def tailor(part, seam, cuts, palette, shade):
        # Cut triangles on seam lines. Each side gets its own colour, but the
        # same interpolated skin weights, so the piping cannot lift off the cloth.
        attrs = part['attributes']
        src = {k: read(i) for k, i in attrs.items()}
        ids, weights = src['JOINTS_0'], src['WEIGHTS_0']
        points, triangles, cache = [], [], {}
        for tri in read(part['indices']).reshape(-1, 3):
            values = seam[tri]
            for band in range(np.searchsorted(cuts, values.min()), np.searchsorted(cuts, values.max())+1):
                polygon = []
                for a, b in zip(tri, np.roll(tri, -1)):
                    u, v = seam[a], seam[b]
                    if np.searchsorted(cuts, u) == band:
                        polygon.append((a, a, 0.))
                    for line in sorted(cuts[max(0, band-1):band+1], reverse=bool(v < u)):
                        if min(u, v) < line <= max(u, v):
                            i, j = sorted((a, b))
                            polygon.append((i, j, (line-seam[i])/(seam[j]-seam[i])))
                face = []
                for i, j, t in polygon:
                    key = (band, i, j, t)
                    if key not in cache:
                        cache[key] = len(points)
                        points.append(key)
                    face.append(cache[key])
                triangles.extend((face[0], face[k-1], face[k]) for k in range(2, len(face)))
        band, i, j, t = map(np.array, zip(*points))
        def blend(a):
            return (1-t[:, None])*a[i] + t[:, None]*a[j]
        normal = blend(src['NORMAL'])
        normal /= np.maximum(1e-8, np.linalg.norm(normal, axis=1, keepdims=True))
        skin = np.zeros((len(ids), int(ids.max())+1))
        np.add.at(skin, (np.arange(len(ids))[:, None], ids), weights)
        skin = blend(skin)
        joints = np.argsort(-skin, axis=1)[:, :4]
        influence = np.take_along_axis(skin, joints, axis=1)
        influence /= influence.sum(axis=1, keepdims=True)
        attrs.update(POSITION=attribute(blend(src['POSITION'])), NORMAL=attribute(normal),
                     TEXCOORD_0=attribute(blend(src['TEXCOORD_0']), 'VEC2'),
                     COLOR_0=attribute(np.array(palette)[band]*blend(shade[:, None])),
                     JOINTS_0=attribute(joints, 'VEC4', True), WEIGHTS_0=attribute(influence, 'VEC4'))
        part['indices'] = attribute(np.array(triangles).ravel(), 'SCALAR', True)
        pigment(part['material'])

    if male:
        # Warm linen and a midnight sash for Tai Chi, ocean blue for training.
        dyes = [[.82,.71,.52], [.036,.088,.14], [.022,.17,.19],
                [.033,.081,.145], [.026,.32,.42], [.81,.43,.13]]
        hair_material = 13

    else:
        hair_material = 12

        # Match the review's linen, jade training outfit and narrow gold trims.
        dyes = [[.88,.77,.58], [.025,.085,.115], [.78,.39,.11], [.035,.205,.18],
                [.025,.085,.115], [.055,.21,.225], [.055,.21,.225], [.018,.35,.315], [.78,.39,.11]]
    for index, color in enumerate(dyes, 14):
        dye(index, color)
    pigment(hair_material)
    for i in ([6, 7] if male else [2, 3]):
        dye(i, [.026, .012, .026])
    for mesh in doc['meshes']:
        for part in mesh['primitives']:
            attrs, material = part['attributes'], part['material']
            pos = vectors(attrs['POSITION'])
            x, y, z = pos.T
            if mesh['name'] == 'Face.baked':
                iris = 2 if male else 5
                if material in (iris, iris+1):
                    eyes(part, material == iris+1)
                    continue
                # Use the authored expression channels, preserving all morph targets.
                targets = dict(zip(part['extras']['targetNames'], part['targets']))
                for key in ('POSITION', 'NORMAL'):
                    index = attrs[key]
                    v = vectors(index).copy()
                    for suffix, amount in [('MTH_Up', .56), ('BRW_Fun', .19)]:
                        target = next(t for label, t in targets.items() if label.endswith(suffix))
                        v += amount * vectors(target[key])
                    if key == 'NORMAL':
                        v /= np.maximum(1e-6, np.linalg.norm(v, axis=1, keepdims=True))
                    if key == 'POSITION':
                        # Open the sockets and lash line together, fading out before the nose.
                        cy = 1.603 if male else 1.481
                        falloff = np.clip((.060-abs(y-cy))/.029, 0, 1) * np.clip((-z-.028)/.03, 0, 1)
                        falloff *= np.clip((abs(x)-.006)/.014, 0, 1)
                        v[:, 1] += .22*(y-cy)*falloff
                    replace_vectors(index, v)
                if material == (5 if male else 7):
                    blush = np.exp(-((abs(x)-.055)/.024)**2-((y-cy+.036)/.016)**2)
                    attrs['COLOR_0'] = attribute(1-blush[:, None]*[0, .14, .10])
            if material == hair_material:
                if male:
                    # Sweep only the front locks away from the eyes. The roots
                    # and the silhouette behind the ears stay on the same rig.
                    fringe = np.clip((-z-.055)/.04, 0, 1) * np.clip((.106-abs(x))/.057, 0, 1)
                    lift = fringe * np.maximum(1.695-y, 0) * .42
                    pos = pos.copy()
                    pos[:, 0] -= .32*lift
                    pos[:, 1] += lift
                    pos[:, 2] -= .18*lift
                    replace_vectors(attrs['POSITION'], pos)
                normal = vectors(attrs['NORMAL'])
                x, y, z = pos.T
                root = 1.71 if male else 1.576
                arc = y-root + .55*x*x + .12*z + .004*np.sin(87*x+13*z)
                shine = np.exp(-(arc/.017)**2) + .36*np.exp(-((arc+.034)/.008)**2)
                lock = .5+.5*np.sin(255*x+66*z+18*y+2*np.sin(36*y))
                lit = np.clip(normal @ [.32,.68,-.66], 0, 1)
                base = [.113,.055,.052] if male else [.23,.067,.036]
                copper = [.29,.166,.088] if male else [.52,.245,.103]
                colors = (.28+.48*lit+.36*lock)[:, None]*base
                colors += (shine*(.18+.82*lock)*(.32+.68*lit)+.19*lit**8)[:, None]*copper
                attrs['COLOR_0'] = attribute(colors)
                continue
            elif material >= 14:
                # The folds follow the bind coordinates through the skin weights.
                u = x + .43*z
                compression = np.exp(-abs(y-.94)*17) + np.exp(-abs(y-.49)*29)
                fold = np.sin(69*y + 9*np.sin(8*u) + 4*z)
                shade = .90 + (.16 if material < 18 else .09)*compression*fold
            else:
                continue
            colors = np.repeat(np.clip(shade, 0, 1)[:, None], 3, axis=1)
            gold = [.94,.51,.14]
            midnight = [.013,.045,.083]
            jade = [.018,.32,.28]
            if material == (18 if male else 21):
                # Double chevron yoke, with a narrow gold welt and a darker inset.
                seam = y - .49*np.minimum(abs(x), .145) - (1.303 if male else 1.196)
                ocean = [.023,.29,.45]
                gleam = [.11,.64,.78] if male else [.11,.70,.55]
                body = ocean if male else jade
                rise = np.clip((y-(1.03 if male else 1.14))/.27, 0, 1)
                tailor(part, seam, [-.025,-.019,0,.008,.033],
                       [body, gleam, midnight, gold, body, midnight], shade*(.5+.5*rise))
                continue
            if material == 16:
                if y.max() > 1.2:
                    # The two crossed facings are paired strips of vertices.
                    seam = np.arange(len(x)) % 2
                    tailor(part, seam, [.17,.32,.83], [gold, midnight, jade, gold], shade)
                else:
                    seam = y-(1.06 if male else 1.006)
                    tailor(part, seam, [-.018,-.012,.012,.018],
                           [midnight, gold, jade, gold, midnight], shade)
                continue
            if material == 14:
                tailor(part, abs(x), [.48,.49,.51,.525,.536],
                       [dyes[0], gold, midnight, jade, gold, midnight], shade)
                continue
            attrs['COLOR_0'] = attribute(colors)

    if not male:
        # Use the exact five petals from the review and attach them to the head,
        # independent of the four ponytail joints that respond to gravity.
        hair = next(n for n in doc['nodes'] if n['name'] == 'Hair001')
        head = next(b['node'] for b in vrm['humanoid']['humanBones'] if b['bone'] == 'head')
        vertices, indices = comb(doc['skins'][hair['skin']]['joints'].index(head))
        border = np.clip((np.linalg.norm(vertices[:, 6:8], axis=1)-.53)/.2, 0, 1)[:, None]
        colors = (1-border)*[.035,.40,.34] + border*[1.,.55,.14]
        attrs = dict(POSITION=attribute(vertices[:, :3]), NORMAL=attribute(vertices[:, 3:6]),
                     TEXCOORD_0=attribute(vertices[:, 6:8], 'VEC2'), COLOR_0=attribute(colors),
                     JOINTS_0=attribute(vertices[:, 8:12], 'VEC4', True), WEIGHTS_0=attribute(vertices[:, 12:], 'VEC4'))
        doc['materials'].append(dict(name='Practice_Lotus', doubleSided=True,
                                     pbrMetallicRoughness=dict(baseColorFactor=[1,1,1,1], metallicFactor=0, roughnessFactor=.45)))
        vrm['materialProperties'].append(dict(vrm['materialProperties'][-1], name='Practice_Lotus', vectorProperties={}))
        dye(23, [1,1,1])
        doc['meshes'].append(dict(name='Lotus', primitives=[dict(attributes=attrs, material=23, mode=4,
                                                                indices=attribute(indices.ravel(), 'SCALAR', True))]))
        doc['scenes'][0]['nodes'].append(len(doc['nodes']))
        doc['nodes'].append(dict(name='Lotus', mesh=len(doc['meshes'])-1, skin=hair['skin']))
    fit_blink(doc, data)
    doc['buffers'][0]['byteLength'] = len(data)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(data), len(meta), b'JSON')
            + meta + struct.pack('<I4s', len(data), b'BIN\0') + data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path)
    args = parser.parse_args()
    args.model.write_bytes(style(args.model.read_bytes()))
