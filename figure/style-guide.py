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

    if male:
        # Warm linen and a midnight sash for Tai Chi, ocean blue for training.
        dyes = [[.82,.71,.52], [.036,.088,.14], [.022,.17,.19],
                [.033,.081,.145], [.026,.32,.42], [.81,.43,.13]]
        hair_material = 13
        dye(2, [.36,.88,.91])
        dye(hair_material, [.165,.083,.058])
    else:
        hair_material = 12
        dye(5, [.18,.97,.82])
        dye(hair_material, [.28,.095,.045])
        # Match the review's linen, jade training outfit and narrow gold trims.
        dyes = [[.88,.77,.58], [.025,.085,.115], [.78,.39,.11], [.035,.205,.18],
                [.025,.085,.115], [.055,.21,.225], [.055,.21,.225], [.018,.35,.315], [.78,.39,.11]]
    for index, color in enumerate(dyes, 14):
        dye(index, color)
    doc['materials'][hair_material]['pbrMetallicRoughness'].pop('baseColorTexture')
    vrm['materialProperties'][hair_material]['textureProperties'].pop('_MainTex', None)
    for mesh in doc['meshes']:
        for part in mesh['primitives']:
            attrs, material = part['attributes'], part['material']
            pos = vectors(attrs['POSITION'])
            x, y, z = pos.T
            if mesh['name'] == 'Face.baked':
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
                    replace_vectors(index, v)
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
                band = np.maximum(0, normal @ [.37,.53,-.76])**9
                strands = np.sin(325*x + 23*y + 70*z)
                shade = .29 + .42*band + .16*np.maximum(normal[:, 1], 0) + .065*strands
            elif material >= 14:
                # The folds follow the bind coordinates through the skin weights.
                u = x + .43*z
                compression = np.exp(-abs(y-.94)*17) + np.exp(-abs(y-.49)*29)
                fold = np.sin(69*y + 9*np.sin(8*u) + 4*z)
                shade = .90 + (.16 if material < 18 else .09)*compression*fold
            else:
                continue
            colors = np.repeat(np.clip(shade, 0, 1)[:, None], 3, axis=1)
            if male and material == 18:
                # Grade the jersey from deep marine at the hem to a lighter
                # shoulder panel. The piping is a separate material.
                rise = np.clip((y-1.03)/.4, 0, 1)[:, None]
                colors *= [.5,.32,.48] + rise * [.5,.68,.52]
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
