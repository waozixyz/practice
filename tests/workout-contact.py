"""Exercise the real workout retargeter and check the skinned hair, not just joints."""
import io
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from vrm_skin import surfaces, transforms


def check(exe, kind, item, seconds, fps):
    raw = subprocess.check_output([exe, str(kind), str(item), str(seconds*fps), str(30/fps)])
    labels, raw = raw.split(b'\n', 1)
    names = labels.decode().split()
    frames = np.loadtxt(io.BytesIO(raw), usecols=range(114))
    assert np.isfinite(frames).all()
    # Ignore camera and hair. A held exercise should still show breathing.
    body = frames[:, 10:-16]
    changes = np.flatnonzero(np.any(np.diff(body, axis=0), axis=1)) + 1
    still = np.diff(np.r_[0, changes, len(body)]).max() / fps
    assert still < 2, (kind, item, 'frozen body', still)
    wall = np.array([float(r[7]) if len(r) == 9 and float(r[6]) > 1.7 else -np.inf
                     for row in raw.splitlines() for r in [row.split(maxsplit=114)[114].split()]])
    transform = transforms(nodes, parent, bones, names, frames)
    if kind == 4 and item in (2, 7, 10):
        # Verify the final avatar. Retargeting can introduce a knee bend even
        # when the input leg is straight.
        joints = {name: i for i, name in bones.items()}
        for side in ('left', 'right'):
            hip, knee, ankle = [transform(joints[side+bone])[:, :3, 3]
                                for bone in ('UpperLeg', 'LowerLeg', 'Foot')]
            def unit(v):
                return v / np.linalg.norm(v, axis=1, keepdims=True)
            cosine = np.sum(unit(knee-hip) * unit(ankle-knee), axis=1)
            assert cosine.min() > np.cos(np.radians(6)), (item, side, cosine.min())
    ground = np.full(len(frames), np.inf)
    gap = ground.copy()
    for part in parts:
        for axis, low in [(1, ground), (2, gap)]:
            if axis == 2 and not np.isfinite(wall).any(): continue
            for start in range(0, len(frames), 120):
                sl = slice(start, start+120)
                xyz = sum(transform(i)[sl, axis] @ v for i, v in part.items())
                if axis == 2: xyz *= -1
                low[sl] = np.minimum(low[sl], xyz.min(axis=1)*frames[sl, 3] + frames[sl, axis])
    gap -= wall
    q = frames[:, -16:].reshape(len(frames), 4, 4)
    dot = abs(np.sum(q[1:]*q[:-1], axis=2))
    angles = np.degrees(2*np.arccos(np.minimum(dot, 1)))
    print(kind, item, 'floor mm', round(ground.min()*1000, 1), 'wall mm', round(gap.min()*1000, 1),
          'peak turn', round(angles.max(), 1), 'at', round(np.argmax(angles.max(axis=1))/fps, 2), flush=True)
    assert angles.max() * fps < 960, (kind, item, angles.max())
    return ground.min(), gap.min()


nodes, parent, bones, attrs, _, array, weights, _ = surfaces('woman', 'Hair001')
parts = [weights(a, np.ones(len(array(a['POSITION'])), bool)) for a in attrs]
with tempfile.TemporaryDirectory() as tmp:
    exe = Path(tmp) / 'sample'
    sources = ['solve', 'timeline', 'vrm', 'workout', 'salutation', 'course']
    subprocess.run(['cc', '-std=c99', '-O2', '-Ifigure', 'docs/movement/poses.c',
                    *(f'figure/{s}.c' for s in sources), '-lm', '-o', exe], check=True)
    results = [check(exe, 4, i, 6, 60) for i in range(18)]
    results.extend([check(exe, 3, 0, 480, 30), check(exe, 3, 1, 180, 30)])
    assert min(r[0] for r in results) > 0
    assert 0 < min(r[1] for r in results) < .08
