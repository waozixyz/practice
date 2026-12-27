"""Verify complete synchronized clips before publishing the local review page."""
import json
import os
import subprocess
from pathlib import Path

src = Path(__file__).parent
out = Path.home() / 'Documents/Inner Breeze/Movement'
script = (src / 'movement.js').read_text()
# One second of the previous pose and one second of the hold bracket the step.
for name, start in [('plank', 31), ('return', 71)]:
    tmp = out / f'.{name}.tmp.mp4'
    subprocess.run([
        'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '2', '-ss', str(start), '-i', out / 'sun.mp4',
        '-frames:v', '240', '-c:v', 'libx264', '-crf', '15', '-threads', '2', '-g', '15', tmp
    ], check=True)
    tmp.replace(out / f'{name}.mp4')
if not (out / 'library/catalog.js').exists():
    raise FileNotFoundError('Run docs/movement/library.py first')
modules = Path('../../ziran/ziran/node_modules').resolve()
subprocess.run([modules / '.bin/esbuild', src / 'player.js', '--bundle', '--minify',
                '--loader:.vert=text', '--loader:.frag=text', '--outfile=' + str(out / 'library/player.js')],
               env={**os.environ, 'NODE_PATH': str(modules)}, check=True)
for name, frames in dict({'return': 240}, sun=3120, portrait=240, plank=240, horse=660, crane=159, squat=208, jacks=171, push=193).items():
    clip = out / f'{name}.mp4'
    probe = subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', clip
    ])
    stream = json.loads(probe)['streams'][0]
    actual = tuple(stream[k] for k in ('width', 'height', 'codec_name', 'r_frame_rate', 'nb_frames'))
    if actual != (1440, 600, 'h264', '30/1', str(frames)) or f"['{name}'," not in script:
        raise ValueError((name, actual))
    print(name, frames, 'frames')
page = (src / 'index.html').read_text().replace('<script src="movement.js"></script>', f'<script>\n{script}</script>')
(out / 'index.html').write_text(page)
print(out / 'index.html')
