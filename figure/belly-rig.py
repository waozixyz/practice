#!/usr/bin/env python3
"""Add the abdominal control to the two styled Practice VRMs in place."""
import hashlib
import json
from pathlib import Path
import struct
import sys

# Bind-space centre, vertical radius and parent with the most abdominal weight.
GUIDES = {
    '1e5b443b0f5790d36d487c242a0e66582e97ea166ea8edfbe0cb59bb2dc3c8d1': (1.039, .087, 'spine'),
    '9983d3bd9105405ebd6d1434cba3575d5a0a93b0b982d258e4bbd2dacfad79d0': (1.117, .114, 'hips'),
}


def rig(path):
    source = path.read_bytes()
    centre, height, parent = GUIDES[hashlib.sha256(source).hexdigest()]
    size = struct.unpack_from('<I', source, 12)[0]
    doc = json.loads(source[20:20 + size])
    data = bytearray(source[28 + size:])
    nodes = doc['nodes']
    body = next(n for n in nodes if n['name'] == 'PracticeTrainingBody')
    skin = doc['skins'][body['skin']]
    joints = skin['joints']
    bones = doc['extensions']['VRM']['humanoid']['humanBones']
    base = next(b['node'] for b in bones if b['bone'] == parent)
    anchor = joints.index(base)

    def offset(index):
        accessor = doc['accessors'][index]
        view = doc['bufferViews'][accessor['bufferView']]
        return view.get('byteOffset', 0) + accessor.get('byteOffset', 0)

    # A low pivot in front of the torso lets the surface lift a little as it
    # rounds forward. The joint has no descendants, so it cannot tilt the ribs.
    pivot = (0, centre - .21, -.178)
    matrices = skin['inverseBindMatrices']
    start = offset(matrices)
    transforms = data[start:start + 64 * len(joints)]
    inverse = struct.unpack_from('<3f', transforms, 64 * anchor + 48)
    belly = len(joints)
    joints.append(len(nodes))
    nodes[base].setdefault('children', []).append(len(nodes))
    nodes.append(dict(name='Abdomen', translation=[p + i for p, i in zip(pivot, inverse)]))
    x, y, z = pivot
    transforms.extend(struct.pack('<16f', 1,0,0,0, 0,1,0,0, 0,0,1,0, -x,-y,-z,1))
    accessor = doc['accessors'][matrices]
    accessor['count'] = len(joints)
    doc['bufferViews'][accessor['bufferView']].update(byteOffset=len(data), byteLength=len(transforms))
    data.extend(transforms)
    doc['buffers'][0]['byteLength'] = len(data)

    for mesh in doc['meshes']:
        if mesh['name'] not in ('PracticeTrainingBody', 'PracticeTrainingTrousers'):
            continue
        for part in mesh['primitives']:
            a = part['attributes']
            xyz, ids, weights = (offset(a[key]) for key in ('POSITION', 'JOINTS_0', 'WEIGHTS_0'))
            indices = doc['accessors'][a['JOINTS_0']]
            joint = struct.Struct({5121: '<4B', 5123: '<4H'}[indices['componentType']])
            for v in range(indices['count']):
                x, y, z = struct.unpack_from('<3f', data, xyz + 12 * v)
                # Smooth falloff to zero at the waist, ribs and sides. Both
                # layers of the waistband follow the same abdominal surface.
                r2 = (x / .149)**2 + ((y - centre) / height)**2
                if r2 >= 1 or z >= -.025:
                    continue
                amount = .57 * (1 - r2)**2 * min(1, (-z - .025) / .046)
                ji = ids + joint.size * v
                wi = weights + 16 * v
                bones = list(joint.unpack_from(data, ji))
                w = list(struct.unpack_from('<4f', data, wi))
                if anchor not in bones:
                    continue
                donor = bones.index(anchor)
                # Split the parent influence. A four-weight vertex folds its
                # weakest contribution into the parent to free one slot.
                slot = min((i for i in range(4) if i != donor), key=w.__getitem__)
                amount = min(amount, w[donor])
                if amount <= 0:
                    continue
                w[donor] += w[slot] - amount
                bones[slot], w[slot] = belly, amount
                joint.pack_into(data, ji, *bones)
                struct.pack_into('<4f', data, wi, *w)
            for index, fmt in ((a['JOINTS_0'], joint), (a['WEIGHTS_0'], struct.Struct('<4f'))):
                attr = doc['accessors'][index]
                if 'max' in attr:
                    start = offset(index)
                    values = fmt.iter_unpack(data[start:start + fmt.size * attr['count']])
                    columns = list(zip(*values))
                    attr.update(min=list(map(min, columns)), max=list(map(max, columns)))
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    with path.open('wb') as out:
        out.write(struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(data), len(meta), b'JSON'))
        out.write(meta)
        out.write(struct.pack('<I4s', len(data), b'BIN\0'))
        out.write(data)


if __name__ == '__main__':
    for name in sys.argv[1:]:
        rig(Path(name))
