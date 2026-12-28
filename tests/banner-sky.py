"""Inspect composited Sun Salutation pixels captured by banner-sky.sh."""
from pathlib import Path
import sys

import numpy as np
from PIL import Image


def check(path, width, height, night):
    image = Image.open(path).convert('RGB')
    assert image.size == (width, height), (path, image.size)
    # Stay above the mountain ridge. Exclude the path of the moving sun/moon
    # from small highlight detection, including the tips of a crescent.
    sky = np.asarray(image.convert('L'), dtype=float)[4:120, 4:-4]
    if width == 390:
        left, right = sky[:, :100], sky[:, 208:315]
    else:
        # Wide framing includes branches on the left and a high peak on the right.
        left, right = sky[:86, 860:985], sky[:86, 1550:1740]
    sky = np.hstack([left, right])
    shade = sky[-10:].mean() - sky[:10].mean()
    # Compare a cloud with its two flanks on the same scanline. This cancels
    # vertical gradients and linear ramps, and discounts the broad halo.
    def texture(strip):
        return np.abs(strip[:, 20:-20] - (strip[:, :-40] + strip[:, 40:]) / 2)

    clouds = np.percentile(np.hstack([texture(left), texture(right)]), 99)
    # A star is brighter than its surroundings in every direction. A smooth
    # gradient or a long cloud edge has at least one equally bright neighbour.
    def peak(strip):
        ring = [strip[3+y:strip.shape[0]-3+y, 3+x:strip.shape[1]-3+x]
                for x, y in ((0, 3), (0, -3), (3, 0), (-3, 0))]
        return (strip[3:-3, 3:-3] - np.maximum.reduce(ring)).max()

    dot = max(peak(left), peak(right))
    if width > 390:
        # Check the wide stretch above the lower peaks for stars as well.
        upper = np.asarray(image.convert('L'), dtype=float)[4:52]
        dot = max(dot, peak(upper[:, 400:645]), peak(upper[:, 865:1150]),
                  peak(upper[:, 1470:1900]))
    print(f'{path.name} luminance={sky.mean():.1f} shading={shade:.1f} '
          f'cloud contrast={clouds:.1f} peak={dot:.1f}')
    assert (15 < sky.mean() < 100 if night else 110 < sky.mean() < 235), path
    assert shade > 20, f'{path}: flat sky'
    assert clouds >= 3, f'{path}: missing cloud texture'
    assert dot < 12, f'{path}: isolated bright dot'
    assert sky.max() < 250, f'{path}: white sky pixels'


for size, width, height in [('phone', 390, 780), ('desktop', 1911, 864)]:
    for night, theme in enumerate(('day', 'night')):
        check(Path(sys.argv[1]) / f'{size}-{theme}.png', width, height + night, night)
