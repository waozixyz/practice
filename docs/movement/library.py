"""Package the private movement catalog for file:// playback without a server."""
import argparse
import base64
import gzip
import io
import json
import subprocess
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

OUT = Path.home() / 'Documents/inner-breeze/Movement/library'
SAMPLER = 'build/movement/poses'


def pack(name, data):
    # A local page may load a sibling script but cannot fetch binary files.
    # Deflate each track independently. The VRM stays one unmodified GLB.
    zipped = gzip.compress(data, compresslevel=3, mtime=0)
    words = np.frombuffer(zipped + b'\0' * (-len(zipped) % 4), '<u4')
    tmp = OUT / (name + '.tmp')
    with tmp.open('w') as f:
        f.write('document.currentScript.payload = new Uint32Array([\n')
        for i in range(0, len(words), 1024):
            f.write(','.join(map(str, words[i:i+1024].tolist())) + ',\n')
        f.write(f']).buffer.slice(0,{len(zipped)});\n')
    tmp.replace(OUT / (name + '.js'))


def text(path):
    return dict(line.split('|', 1) for line in Path(path).read_text().splitlines() if '|' in line)


def export(course, old_squat, baseline, capture):
    labels = text('i18n/en.txt')
    workouts = text('runners/workout_text/en.txt')
    rules = Path('runners/workout_rules.ts').read_text().split('export const exerciseNames = ')[1]
    exercises = [workouts['workout_name_' + key] for key in json.loads(rules.split(';')[0])]
    catalog = subprocess.check_output([SAMPLER, '1', '-2', '0', '1'], input=course).decode()
    clips = []
    for line in catalog.splitlines():
        index, duration, group, title, version = line.split('\t')
        name = labels[title] + (' · ' + labels[version] if version else '')
        clips.append((1, int(index), float(duration), labels[group], name))
    for index, title in enumerate(exercises):
        clips.append((4, index, 30, 'Exercises', title))
    clips.extend([(3, 0, 480, 'Routines', labels['exercise_workout']),
                  (3, 1, 180, 'Routines', workouts['exercise_workout_short'])])
    manifest = []
    for kind, item, duration, group, title in clips:
        frames = round(duration * 30)
        key = f'move-{kind}-{item}'
        if kind == 3:
            # Each block begins with preparation or recovery. Jump
            # straight to the work interval, retaining the entire timeline.
            rest = 5 if item else 10
            titles = exercises[12:] if item else exercises[:12]
            chapters = [[0, 'Setup']] + [[duration // len(titles) * i + rest, name] for i, name in enumerate(titles)]
            manifest.append(dict(key=key, group=group, title=title, frames=frames, tai=False,
                                 video=f'{key}.mp4', chapters=chapters, start=rest))
            if not capture:
                continue
        raw = subprocess.check_output([SAMPLER, str(kind), str(item), str(frames), '1'], input=course)
        names, samples = raw.split(b'\n', 1)
        pose = np.loadtxt(io.BytesIO(samples), usecols=range(114))
        assert pose.shape == (frames, 114) and np.isfinite(pose).all()
        if capture and kind != 1:
            np.save(capture / f'original-{kind}-{item}.npy', pose.astype('<f4'))
        if kind == 3:
            continue
        boxes = []
        if kind != 1:
            for frame, row in enumerate(samples.splitlines()):
                props = list(map(float, row.split(maxsplit=114)[114].split()))
                assert len(props) == 2 + 7 * props[1]
                if not boxes or props != boxes[-1][1]:
                    boxes.append([frame, props])
        after = pose.copy()
        if kind == 4 and baseline:
            pose = np.load(baseline / f'original-{kind}-{item}.npy')
            assert pose.shape == after.shape
        # Only Tai Chi uses preview follow-through. Workouts use the app solver.
        for bone in ([9, 13, 23, 24, 25] if kind == 1 else []):
            start = 10 + bone*4
            q = pose[:, start:start+4].copy()
            q[1:] *= np.cumprod(np.where(np.sum(q[1:]*q[:-1], axis=1) < 0, -1, 1))[:, None]
            delay = bone - 22 if bone >= 23 else 2
            values = gaussian_filter1d(q[np.maximum(0, np.arange(frames)-delay)], 1.4, axis=0)
            after[:, start:start+4] = values / np.linalg.norm(values, axis=1, keepdims=True)
        if kind == 4 and item == 5 and old_squat:
            pose = np.loadtxt(old_squat, skiprows=1)
            assert pose.shape == after.shape
        data = np.stack([pose, after]).astype('<f4')
        assert np.isfinite(data).all()
        pack(key, data.tobytes())
        manifest.append(dict(key=key, group=group, title=title, frames=frames, tai=kind == 1, boxes=boxes))
    assert len(exercises) == 18 and len(set(x['key'] for x in manifest)) == len(clips)
    # Publish chapter targets only after package.py verifies all videos.
    Path('build/movement/catalog.json').write_text(json.dumps(dict(bones=names.decode().split(), clips=manifest)))
    print(len(clips)-20, 'Tai Chi entries, 18 exercises, 2 complete workouts,', sum(x['frames'] for x in manifest), 'frames')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--course', type=Path, help='Original private course.tch studio export')
    parser.add_argument('--squat-baseline', type=Path)
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--workout-baseline', type=Path)
    source.add_argument('--save-workout-baseline', type=Path)
    args = parser.parse_args()
    if args.save_workout_baseline:
        args.save_workout_baseline.mkdir(parents=True, exist_ok=False)
    course = args.course.read_bytes() if args.course else base64.urlsafe_b64decode(Path('taichi/course.txt').read_bytes().strip() + b'==')
    OUT.mkdir(parents=True, exist_ok=True)
    pack('guide', Path('assets/figure/woman.vrm').read_bytes())
    export(course, args.squat_baseline, args.workout_baseline, args.save_workout_baseline)
