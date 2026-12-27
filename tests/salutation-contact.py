"""Check skinned VRM hand contact and return-lunge clearance.

Run from Practice with python3 tests/salutation-contact.py (NumPy and SciPy).
"""
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation


def surfaces(model):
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
    if model == 'man':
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


def gap(planes, points):
    # A positive distance outside a common hull face proves separation of
    # the two entire vertex sets, including the triangles between vertices.
    return np.max(np.min(points @ planes[:, :3].T, axis=0) + planes[:, 3])


def check(exe, model, item):
    # From the settled forward fold to the last frame before rising, at 60 Hz.
    with subprocess.Popen([exe, '0', str(item), str(88 * 60), '.5'], stdout=subprocess.PIPE) as proc:
        names = proc.stdout.readline().decode().split()
        frames = np.loadtxt(proc.stdout)[22 * 60:]
        assert proc.wait() == 0 and len(frames) == 66 * 60
    nodes, parent, bones, primitives, origins, array, parts_for, dominant = surfaces(model)
    transform = transforms(nodes, parent, bones, names, frames)
    # Last two seconds of downward dog, return lunge (72-80 s), and fold.
    samples = frames[(70 - 22) * 60:]
    world = transforms(nodes, parent, bones, names, samples)
    hip = origins['leftUpperLeg'][1]
    length = hip - origins['leftLowerLeg'][1]
    groups = [[], [], [], [], []]
    for attrs in primitives:
        x, y, _ = array(attrs['POSITION']).T
        depth = (hip - y) / length
        masks = [(y >= hip + .10) & (y <= origins['chest'][1] + .12) & (abs(x) < .15)]
        # The trouser legs overlap in bind space. Use their skin influences.
        joints = dominant(attrs)
        for side in ('left', 'right'):
            leg = np.char.startswith(joints, side)
            masks.extend([leg & (depth >= .3) & (depth < .8),
                          leg & (depth >= .8) & (depth <= 1.2)])
        for group, mask in zip(groups, masks):
            if mask.any():
                pos = sum(world(i)[:, :3, :] @ part for i, part in parts_for(attrs, mask).items())
                group.append(pos.transpose(0, 2, 1))
    torso, *legs = [np.concatenate(group, axis=1) for group in groups]
    gaps = []
    for t, *parts in zip(torso, *legs):
        planes = ConvexHull(t).equations
        gaps.append([max(gap(planes, part), gap(ConvexHull(part).equations, t))
                     for part in parts])
    gaps = np.array(gaps) * samples[:, 3:4] * 1000
    print(f'{model} round {1 + item // 2} left/right thigh and knee clearance (mm) '
          f'at 75 s {gaps[5 * 60].round(1)}, minima {gaps.min(axis=0).round(1)}', flush=True)
    assert gaps.min() > 2, 70 + gaps.min(axis=1).argmin() / 60

    for side, sign in [('leftHand', -1), ('rightHand', 1)]:
        wrist = next(i for i in bones if bones.get(i) == side)
        origin = origins[side][0]
        for attrs in primitives:
            xyz = array(attrs['POSITION'])
            forward = sign * (xyz[:, 0] - origin)
            mask = forward > .005
            if mask.any():
                break
        assert mask.sum() > 500
        # Precompute the linear contribution of each bone to the hand surface.
        parts = parts_for(attrs, mask)
        distance = forward[mask]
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
