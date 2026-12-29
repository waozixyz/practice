"""Evaluate the shipped workout and yoga skin weights with the C poses."""
import json
import struct

import numpy as np
from scipy.spatial.transform import Rotation


def surfaces(model, mesh='PracticeTrainingBody'):
    with open(f'assets/figure/{model}.vrm', 'rb') as stream:
        stream.seek(12)
        length, _ = struct.unpack('<II', stream.read(8))
        doc = json.loads(stream.read(length))
        stream.seek(8, 1)
        data = stream.read()

    def array(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        width = {'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        dtype = np.dtype({5121: 'u1', 5123: '<u2', 5126: '<f4'}[a['componentType']])
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = view.get('byteStride', width * dtype.itemsize)
        return np.ndarray((a['count'], width), dtype, data, start, (stride, dtype.itemsize))

    nodes = doc['nodes']
    parent = {child: i for i, n in enumerate(nodes) for child in n.get('children', [])}
    bones = {b['node']: b['bone'] for b in doc['extensions']['VRM']['humanoid']['humanBones']}
    bones.update({i: n['name'] for i, n in enumerate(nodes) if n.get('name', '').startswith(('Ponytail', 'Abdomen'))})
    body = next(n for n in nodes if 'mesh' in n and n.get('name') == mesh)
    skin = doc['skins'][body['skin']]
    inverse = array(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    def parts(attrs, mask):
        xyz = array(attrs['POSITION'])
        positions = np.column_stack([xyz[mask], np.ones(mask.sum())])
        ids = array(attrs['JOINTS_0'])[mask]
        weights = array(attrs['WEIGHTS_0'])[mask]
        parts = {}
        for index in np.unique(ids[weights > 0]):
            w = np.sum(weights * (ids == index), axis=1)
            parts[skin['joints'][index]] = inverse[index] @ (positions * w[:, None]).T
        return parts

    primitives = [p['attributes'] for p in doc['meshes'][body['mesh']]['primitives']]
    if model == 'man' and mesh == 'PracticeTrainingBody':
        trousers = next(m for m in doc['meshes'] if m['name'] == 'PracticeTrainingTrousers')
        primitives.extend(p['attributes'] for p in trousers['primitives'])
    origins = {bones[j]: -inverse[i, :3, 3] for i, j in enumerate(skin['joints']) if j in bones}

    def dominant(attrs):
        ids = array(attrs["JOINTS_0"])
        joints = ids[np.arange(len(ids)), array(attrs["WEIGHTS_0"]).argmax(axis=1)]
        return np.array([bones.get(skin["joints"][i], "") for i in joints])

    return nodes, parent, bones, primitives, origins, array, parts, dominant


def transforms(nodes, parent, bones, names, frames):
    world = {}

    def transform(i):
        if i not in world:
            local = np.tile(np.eye(4), (len(frames), 1, 1))
            local[:, :3, 3] = nodes[i].get('translation', [0, 0, 0])
            if bones.get(i) in names:
                start = 10 + 4 * names.index(bones[i])
                local[:, :3, :3] = Rotation.from_quat(frames[:, start:start+4]).as_matrix()
            if i in parent:
                local = transform(parent[i]) @ local
            world[i] = local
        return world[i]

    return transform
