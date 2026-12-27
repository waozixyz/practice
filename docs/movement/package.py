"""Verify complete synchronized clips before publishing the local review page."""
import json
import os
import subprocess
from pathlib import Path

src = Path(__file__).parent
out = Path.home() / 'Documents/inner-breeze/Movement'
script = (src / 'movement.js').read_text()
# One second of the previous pose and one second of the hold bracket the step.
for name, start in [('plank', 31), ('return', 71)]:
    tmp = out / f'.{name}.tmp.mp4'
    subprocess.run([
        'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '2', '-ss', str(start), '-i', out / 'sun.mp4',
        '-frames:v', '240', '-c:v', 'libx264', '-crf', '15', '-threads', '2', '-g', '15', tmp
    ], check=True)
    tmp.replace(out / f'{name}.mp4')
if not Path('build/movement/catalog.json').exists():
    raise FileNotFoundError('Run docs/movement/library.py first')
catalog = Path('build/movement/catalog.json').read_text()
entries = json.loads(catalog)['clips']
routines = {e['key']: e for e in entries if e.get('video')}
assert set(routines) == {'move-3-0', 'move-3-1'}, 'Rebuild the workout catalog'
modules = Path('../../ziran/ziran/node_modules').resolve()
subprocess.run([modules / '.bin/esbuild', src / 'player.js', '--bundle', '--minify',
                '--loader:.vert=text', '--loader:.frag=text', '--outfile=' + str(out / 'library/player.js')],
               env={**os.environ, 'NODE_PATH': str(modules)}, check=True)
videos = dict({'return': 240}, sun=3120, portrait=240, plank=240, horse=660, crane=159, squat=208, jacks=171, push=193)
for key, duration, rest, interval in [('move-3-0', 420, 10, 35), ('move-3-1', 180, 5, 30)]:
    routine = routines[key]
    assert routine['video'] == f'{key}.mp4' and routine['frames'] == duration * 30
    assert routine['start'] == rest
    assert [at for at, _ in routine['chapters']] == [0, *range(rest, duration, interval)]
    videos[key] = routine['frames']
for name, frames in videos.items():
    clip = out / f'{name}.mp4'
    probe = subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', clip
    ])
    stream = json.loads(probe)['streams'][0]
    actual = tuple(stream[k] for k in ('width', 'height', 'codec_name', 'r_frame_rate', 'nb_frames'))
    if actual != (1440, 600, 'h264', '30/1', str(frames)) or (name not in routines and f"['{name}'," not in script):
        raise ValueError((name, actual))
    if name in routines:
        # The local player must be able to seek without scanning the movie.
        with clip.open('rb') as f:
            header = f.read(4096)
        if b'moov' not in header or b'mdat' in header.split(b'moov')[0]:
            raise ValueError(f'{name} needs faststart')
        for at, title in routines[name]['chapters']:
            sample = subprocess.check_output([
                'ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-threads', '1', '-ss', str(at),
                '-i', clip, '-frames:v', '1', '-threads', '1', '-vf', 'scale=144:60',
                '-pix_fmt', 'gray', '-f', 'rawvideo', '-'
            ])
            if len(sample) != 144 * 60 or max(sample) - min(sample) < 30:
                raise ValueError(f'{name} has an empty frame at {title}')
    print(name, frames, 'frames')
page = (src / 'index.html').read_text().replace('<script src="movement.js"></script>', f'<script>\n{script}</script>')
for path, text in [(out / 'library/catalog.js', 'window.motionLibrary = ' + catalog + ';\n'),
                   (out / 'index.html', page)]:
    tmp = path.with_suffix('.tmp')
    tmp.write_text(text)
    tmp.replace(path)
print(out / 'index.html')
