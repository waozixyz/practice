"""Generate the periodic scalar lookup table for the sky and lake shaders."""
from pathlib import Path
from random import Random
from PIL import Image

# Duplicate the first row and column at the far edges for bilinear sampling.
random = Random(737)
rows = []
for _ in range(128):
    row = random.randbytes(128)
    rows.append(row + row[:1])
Image.frombytes('L', (129, 129), b''.join(rows + rows[:1])).save(Path(__file__).with_suffix('.png'))
