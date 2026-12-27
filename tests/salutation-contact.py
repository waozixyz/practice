"""Check the rendered VRM hands against the mat, including skin weights.

Run from Practice with python3 tests/salutation-contact.py (NumPy and SciPy).
"""
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation


def hands(model):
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
    body = next(n for n in nodes if 'mesh' in n and doc['meshes'][n['mesh']]['name'] == 'PracticeTrainingBody')
    skin = doc['skins'][body['skin']]
    inverse = array(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    for side, sign in [('leftHand', -1), ('rightHand', 1)]:
        wrist = next(i for i in skin['joints'] if bones.get(i) == side)
        origin = -inverse[skin['joints'].index(wrist), 0, 3]
        for primitive in doc['meshes'][body['mesh']]['primitives']:
            attrs = primitive['attributes']
            xyz = array(attrs['POSITION'])
            forward = sign * (xyz[:, 0] - origin)
            mask = forward > .005
            if mask.any():
                break
        assert mask.sum() > 500
        # Precompute the linear contribution of each bone to the hand surface.
        positions = np.column_stack([xyz[mask], np.ones(mask.sum())])
        ids = array(attrs['JOINTS_0'])[mask]
        weights = array(attrs['WEIGHTS_0'])[mask]
        parts = {}
        for index in np.unique(ids[weights > 0]):
            w = np.sum(weights * (ids == index), axis=1)
            parts[skin['joints'][index]] = inverse[index] @ (positions * w[:, None]).T
        yield side, nodes, parent, bones, wrist, parts, forward[mask]


def check(exe, model, item):
    # From the settled forward fold to the last frame before rising, at 60 Hz.
    with subprocess.Popen([exe, '0', str(item), str(88 * 60), '.5'], stdout=subprocess.PIPE) as proc:
        names = proc.stdout.readline().decode().split()
        frames = np.loadtxt(proc.stdout)[22 * 60:]
        assert proc.wait() == 0 and len(frames) == 66 * 60
    for side, nodes, parent, bones, wrist, parts, distance in hands(model):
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

        position = transform(wrist)[:, :3, 3] * frames[:, 3:4] * [-1, 1, -1] + frames[:, :3]
        drift = np.max(np.linalg.norm(position - position[0], axis=1))
        height = np.zeros((len(frames), len(distance)))
        for i, part in parts.items():
            height += transform(i)[:, 1, :] @ part
        height = height * frames[:, 3:4] + frames[:, 1:2]
        heel = height[:, distance < .065].min(axis=1)
        tips = height[:, distance > .105].min(axis=1)
        print(f'{model} round {1 + item // 2} {side} (mm) drift {drift*1000:.3f}, '
              f'palm {heel.min()*1000:.2f}..{heel.max()*1000:.2f}, '
              f'fingers {tips.min()*1000:.2f}..{tips.max()*1000:.2f}')
        # Allow submillimetre rounding, but never a gap or a sunken hand.
        assert drift < .0001
        assert height.min() > -.0005
        assert np.max(abs(heel)) < .0005 and np.max(abs(tips)) < .0005


with tempfile.TemporaryDirectory() as tmp:
    exe = Path(tmp) / 'sample'
    sources = ['solve', 'timeline', 'vrm', 'workout', 'salutation', 'course']
    subprocess.run(['cc', '-std=c99', '-O2', '-Ifigure', 'docs/movement/poses.c',
                    *(f'figure/{s}.c' for s in sources), '-lm', '-o', exe], check=True)
    for item in range(4):
        check(exe, 'man' if item & 1 else 'woman', item)
