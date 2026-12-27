"""Verify complete synchronized clips before publishing the local review page."""
import json
import subprocess
from pathlib import Path

src = Path(__file__).parent
out = Path.home() / 'Documents/Inner Breeze/Movement'
script = (src / 'movement.js').read_text()
# One second of the previous pose and one second of the hold bracket the step.
subprocess.run([
    'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '2', '-ss', '31', '-i', out / 'sun.mp4',
    '-frames:v', '240', '-c:v', 'libx264', '-crf', '15', '-threads', '2', '-g', '15', out / '.plank.tmp.mp4'
], check=True)
(out / '.plank.tmp.mp4').replace(out / 'plank.mp4')
for name, frames in dict(sun=3120, portrait=240, plank=240, horse=660, crane=159, squat=208, jacks=171, push=193).items():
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
