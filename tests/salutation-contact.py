"""Check skinned VRM hand contact and leg clearance in both lunges.

Run from Practice with python3 tests/salutation-contact.py (NumPy and SciPy).
"""
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial import ConvexHull
from vrm_skin import surfaces, transforms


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
    # Include the approach to each lunge and the entire step out of it.
    # In particular the stepping thigh used to cross the torso at 34 s.
    times = np.r_[22*60:39*60, 70*60:88*60]
    samples = frames[times - 22*60]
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
    for label, selected in [('step back', times < 39*60), ('return', times >= 70*60)]:
        clearance = gaps[selected].min(axis=1)
        worst = times[selected][clearance.argmin()] / 60
        print(model, item // 2 + 1, label, 'thigh and knee clearance (mm)',
              gaps[selected].min(axis=0).round(1), 'closest at', worst, flush=True)
        assert clearance.min() > 2, (model, item, label, worst)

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
