"""Compare real left/right camera positions and day/night output for every card."""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
names = ['whm', 'meditation', 'yoga', 'patterns', 'taichi', 'astral',
         'workout', 'short', 'custom']
for width in (960, 390):
    for i, name in enumerate(names):
        height = 700 + 2 * i - (210 if width == 960 else 218)

        def frame(side):
            image = Image.open(out / f'{width}-{2*i}-{side}.png').convert('RGB')
            assert image.size == (width, 700 + 2*i + (side == 'night'))
            return np.asarray(image, dtype=np.int16)[:height]

        left, right, night = map(frame, ('left', 'right', 'night'))
        change = np.abs(left - right).max(axis=2)
        # Include the bottom edge of the subject and the entire ground below it.
        y = int(height * [0.78, 0.68, 0.70, 0.88, 0.64, 0.63, 0.74, 0.62, 0.74][i])
        floor = change[y:-4, 4:-4]
        ridge = change[height//4:height*2//5, 4:-4]
        print(width, name, 'floor', np.percentile(floor, 99.9), 'ridge',
              np.percentile(ridge, 95), 'day/night', round(left.mean() - night.mean(), 1))
        assert floor.max() <= 3, (name, 'foreground moved', floor.max())
        assert np.percentile(ridge, 95) > 4, (name, 'no parallax')
        assert left.mean() > night.mean() + 12, (name, 'missing theme change')
        assert left[y:].std() > 10, (name, 'blank ground')
