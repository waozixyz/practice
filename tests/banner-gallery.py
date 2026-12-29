"""Compare left/right terrain angles and day/night output for every card."""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
names = ['whm', 'meditation', 'yoga', 'patterns', 'taichi', 'astral',
         'workout', 'short', 'custom', 'yoga-second']
for width in (960, 390):
    for i, name in enumerate(names):
        height = 700 + 2 * i - (225 if width == 960 else 218)

        def frame(side):
            image = Image.open(out / f'{width}-{2*i}-{side}.png').convert('RGB')
            assert image.size == (width, 700 + 2*i + (side == 'night'))
            return np.asarray(image, dtype=np.int16)[:height]

        left, right, night = map(frame, ('left', 'right', 'night'))
        if name in ('yoga', 'yoga-second'):
            # Both guides use the same scene ID. Check the different shirt
            # lengths at the waist in both themes to catch a stale rig.
            for image in (left, right, night):
                waist = image[int(.44*height):int(.50*height), width//2-13:width//2+13]
                r, g, b = waist.transpose(2, 0, 1)
                skin = ((r > g + 12) & (r > b + 17)).mean()
                assert (skin > .35 if name == 'yoga' else skin < .1), (width, name, skin)
        change = np.abs(left - right).max(axis=2)
        # Sample the contact line and the stone ahead of it. The lake beside
        # the circular platform has independent waves, even at the bottom edge.
        y = int(height * .76)
        half = min(width // 3, int(height * .31))
        floor = change[y:int(height*.92), width//2-half:width//2+half]
        ridge = change[height//4:height//2, 4:-4]
        print(width, name, 'floor', np.percentile(floor, 99.9), 'ridge',
              np.percentile(ridge, 95), 'day/night', round(left.mean() - night.mean(), 1))
        assert floor.max() <= 3, (name, 'foreground moved', floor.max())
        assert np.percentile(ridge, 95) > 4, (name, 'no parallax')
        assert left.mean() > night.mean() + 12, (name, 'missing theme change')
        assert left[y:int(height*.92), width//2-half:width//2+half].std() > 10, (name, 'blank ground')
