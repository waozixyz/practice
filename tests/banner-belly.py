"""Check the skinned abdominal surface on both training outfits."""
import numpy as np
from vrm_skin import surfaces, transforms

for model, lower, upper in [('woman', .952, 1.126), ('man', 1.003, 1.231)]:
    nodes, parent, bones, primitives, _, array, parts, _ = surfaces(model)
    # The C pose test verifies the same eight-degree travel and stationary rig.
    angles = np.radians(np.arange(0, -9, -1)) / 2
    frames = np.zeros((len(angles), 14))
    frames[:, 10], frames[:, 13] = np.sin(angles), np.cos(angles)
    transform = transforms(nodes, parent, bones, ['Abdomen'], frames)
    moved, peak = 0, 0
    for attrs in primitives:
        vertices = array(attrs['POSITION'])
        skin = parts(attrs, np.ones(len(vertices), dtype=bool))
        joint = next(i for i, name in bones.items() if name == 'Abdomen')
        if joint not in skin:
            continue
        # A stationary parent lets us isolate this joint's displacement even
        # when the same vertex has three other influences.
        points = transform(joint) @ skin[joint]
        delta = points[:, :3] - points[0, :3]
        active = np.abs(delta[-1, 2]) > 1e-8
        x, y, z = vertices[active].T
        assert np.all((lower < y) & (y < upper) & (z < -.025) & (abs(x) < .15))
        assert np.all(np.diff(delta[:, 2], axis=0) <= 1e-9)
        assert np.abs(delta[:, 1]).max() < .008
        assert np.allclose(array(attrs['WEIGHTS_0']).sum(axis=1), 1, atol=1e-5)
        moved += active.sum()
        peak = max(peak, -delta[-1, 2].min())
    assert moved >= 80 and .012 < peak < .020, (model, moved, peak)
    print(f'PASS {model}: {moved} abdominal vertices, {1000*peak:.1f} mm forward, chest fixed')
