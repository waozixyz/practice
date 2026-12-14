#!/usr/bin/env python3
"""Refine the skinning of the original dressed Practice VRMs."""
import argparse
import hashlib
import json
from pathlib import Path
import struct

# World-space bind centres along the lock, from the tie towards the tip.
CENTRES = [(0, 1.626, .171), (0, 1.560, .196), (0, 1.475, .204), (0, 1.393, .221)]


def rig(source):
    if hashlib.sha256(source).hexdigest() != '769a7d17869008830278c4b9339d94e00a7cde847eb12a76933e98ae4fe28496':
        raise ValueError('Expected the original dressed Practice woman.vrm')
    size = struct.unpack_from('<I', source, 12)[0]
    doc = json.loads(source[20:20 + size])
    data = bytearray(source[28 + size:])
    nodes = doc['nodes']
    head = next(b['node'] for b in doc['extensions']['VRM']['humanoid']['humanBones'] if b['bone'] == 'head')
    hair = next(n for n in nodes if n['name'] == 'Hair001')
    skin = doc['skins'][hair['skin']]
    joints = skin['joints']

    def offset(index):
        a = doc['accessors'][index]
        return doc['bufferViews'][a['bufferView']]['byteOffset'] + a.get('byteOffset', 0)

    matrices = skin['inverseBindMatrices']
    start = offset(matrices)
    transforms = data[start:start + 64 * len(joints)]
    parent = head
    base = [-n for n in struct.unpack_from('<3f', transforms, 64 * joints.index(head) + 48)]
    first = len(joints)
    for i, centre in enumerate(CENTRES):
        node = len(nodes)
        nodes[parent].setdefault('children', []).append(node)
        nodes.append({'name': f'Ponytail{i}', 'translation': [p - q for p, q in zip(centre, base)]})
        joints.append(node)
        x, y, z = centre
        transforms.extend(struct.pack('<16f', 1,0,0,0, 0,1,0,0, 0,0,1,0, -x,-y,-z,1))
        parent, base = node, centre
    view = doc['bufferViews'][doc['accessors'][matrices]['bufferView']]
    view.update(byteOffset=len(data), byteLength=len(transforms))
    doc['accessors'][matrices]['count'] = len(joints)
    data.extend(transforms)
    doc['buffers'][0]['byteLength'] = len(data)
    for p in doc['meshes'][hair['mesh']]['primitives'][-3:]:
        a = p['attributes']
        xyz, ids, weights = (offset(a[key]) for key in ('POSITION', 'JOINTS_0', 'WEIGHTS_0'))
        joint = struct.Struct({5121:'<4B', 5123:'<4H'}[doc['accessors'][a['JOINTS_0']]['componentType']])
        assert doc['accessors'][a['WEIGHTS_0']]['componentType'] == 5126
        for v in range(doc['accessors'][a['POSITION']]['count']):
            _, y, z = struct.unpack_from('<3f', data, xyz + 12 * v)
            # Blend across the tie by depth and each subsequent bend by height.
            # Coincident vertices on each lock get exactly the same weights.
            root = min(1, max(0, (z - .123) / .065))
            remaining = root
            influences = [(joints.index(head), 1 - root)]
            for i, (_, level, _) in enumerate(CENTRES[1:]):
                t = min(1, max(0, .5 + (level - y) / .082))
                influences.append((first + i, remaining * (1 - t)))
                remaining *= t
            influences.append((first + 3, remaining))
            influences.sort(key=lambda pair: -pair[1])
            assert influences[4][1] == 0
            joint.pack_into(data, ids + joint.size * v, *(i for i, _ in influences[:4]))
            struct.pack_into('<4f', data, weights + v * 16, *(w for _, w in influences[:4]))
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(data), len(meta), b'JSON')
            + meta + struct.pack('<I4s', len(data), b'BIN\0') + data)


def trousers(source):
    """Blend the crotch seam into the thighs, keeping the waistband fixed."""
    if hashlib.sha256(source).hexdigest() != 'bca20c02c97132fac67afe6e94015e12b85602576ac77a05bf59d746745c3086':
        raise ValueError('Expected the original dressed Practice man.vrm')
    size = struct.unpack_from('<I', source, 12)[0]
    doc = json.loads(source[20:20 + size])
    output = bytearray(source)
    nodes = doc['nodes']
    pants = next(n for n in nodes if n['name'] == 'PracticeTrainingTrousers')
    skin = doc['skins'][pants['skin']]
    names = [nodes[i]['name'] for i in skin['joints']]
    hips, left, right = (names.index('J_Bip_' + name) for name in ('C_Hips', 'L_UpperLeg', 'R_UpperLeg'))
    a = doc['meshes'][pants['mesh']]['primitives'][0]['attributes']

    def offset(key):
        acc = doc['accessors'][a[key]]
        return 28 + size + doc['bufferViews'][acc['bufferView']]['byteOffset'] + acc.get('byteOffset', 0)

    def smooth(t):
        t = min(1, max(0, t))
        return t*t*(3 - 2*t)

    xyz, ids, weights = (offset(key) for key in ('POSITION', 'JOINTS_0', 'WEIGHTS_0'))
    joint = struct.Struct({5121:'<4B', 5123:'<4H'}[doc['accessors'][a['JOINTS_0']]['componentType']])
    for v in range(doc['accessors'][a['POSITION']]['count']):
        x, y, z = struct.unpack_from('<3f', source, xyz + 12*v)
        if not .73 < y < 1.003:
            continue
        # The original central seam was entirely bound to the pelvis. Grade
        # it by height and depth so it follows both legs through a deep fold.
        blend = smooth((y - .73) / .10) * smooth((1.003 - y) / .055)
        leg = smooth((1.0 - y - .30*z) / .19)
        side = smooth((.065 - x) / .13)
        prior = dict()
        for k, w in zip(joint.unpack_from(source, ids + joint.size*v),
                        struct.unpack_from('<4f', source, weights + 16*v)):
            prior[k] = prior.get(k, 0) + w * (1 - blend)
        for k, w in ((hips, 1 - leg), (left, leg * side), (right, leg * (1 - side))):
            prior[k] = prior.get(k, 0) + w * blend
        influences = sorted(prior.items(), key=lambda pair: -pair[1])[:4]
        influences += [(0, 0)] * (4 - len(influences))
        total = sum(w for _, w in influences)
        joint.pack_into(output, ids + joint.size*v, *(k for k, _ in influences))
        struct.pack_into('<4f', output, weights + 16*v, *(w / total for _, w in influences))
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('original', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name, refine in (("woman.vrm", rig), ("man.vrm", trousers)):
        (args.output / name).write_bytes(refine((args.original / name).read_bytes()))
