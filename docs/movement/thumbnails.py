"""Run python3 docs/movement/thumbnails.py from the Practice root (see README)."""
import argparse
import json
from pathlib import Path
import subprocess

import moderngl as gl
import numpy as np
from PIL import Image
from render import Figure


# Frame at 30 Hz, view height, vertical center, horizontal shift (metres), yaw.
# Keep the solver's camera direction unless it hides a limb or support.
SHOTS = {
    'jumping_jacks': (24, 2.08, .92, 0, -.20),
    'wall_sit': (24, 1.50, .66, -.22, None),
    'push_ups': (24, 1.80, .30, -.10, -1.20),
    'crunches': (24, 1.65, .31, -.08, None),
    'step_ups': (19, 2.00, .84, .07, -1.24),
    'squats': (24, 1.48, .66, .13, None),
    'triceps_dips': (24, 1.46, .53, -.13, -1.27),
    'plank': (24, 1.87, .25, -.04, -1.29),
    'high_knees': (29, 1.84, .83, .06, None),
    'lunges': (24, 1.47, .62, 0, -1.14),
    'push_up_rotation': (99, 1.66, .53, -.07, None),
    'side_plank': (24, 1.88, .65, -.09, None),
    'step_jacks': (29, 1.86, .83, .08, None),
    'mini_squats': (49, 1.70, .74, .06, None),
    'heel_raises': (39, 1.92, .87, 0, -1.24),
    'easy_march': (29, 1.83, .83, .04, None),
    'side_reaches': (29, 1.84, .83, .12, None),
    'back_taps': (79, 1.84, .83, -.05, -.96),
}


def sample(item, frame):
    # Mode 4 plays a single exercise with its equipment. Advance at 30 Hz
    # from the start so the solver has the full hair and contact history.
    rows = subprocess.check_output(['build/movement/thumbnail-poses', '4', str(item),
                                    str(frame + 1), '1']).splitlines()
    values = np.fromstring(rows[-1].decode(), sep=' ')
    return rows[0].decode().split(), values[:114], values[114:]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--device', type=int, default=0, help='EGL device index')
    args = parser.parse_args()
    Path('build/movement').mkdir(parents=True, exist_ok=True)
    subprocess.run(['cc', '-std=c99', '-O2', '-Ifigure', 'docs/movement/poses.c',
                    'figure/solve.c', 'figure/timeline.c', 'figure/vrm.c', 'figure/workout.c',
                    'figure/salutation.c', 'figure/course.c', '-lm', '-o',
                    'build/movement/thumbnail-poses'], check=True)
    rules = Path('runners/workout_rules.ts').read_text()
    exercises = json.loads(rules.split('export const exerciseNames = ')[1].split(';')[0])
    assert set(exercises) == SHOTS.keys() and len(exercises) == 18
    ctx = gl.create_standalone_context(backend='egl', device_index=args.device)
    ctx.enable(gl.DEPTH_TEST)
    ctx.depth_func = '<='
    model = Figure(ctx)
    size = 216
    fbo = ctx.simple_framebuffer((size, size), components=3, samples=4)
    screen = ctx.simple_framebuffer((size, size), components=3)
    fbo.use()
    for item, name in enumerate(exercises):
        frame, height, center, shift, yaw = SHOTS[name]
        bones, pose, props = sample(item, frame)
        assert np.isfinite(pose).all() and len(props) == 2 + 7 * props[1]
        if name in ('wall_sit', 'step_ups', 'triceps_dips'):
            assert props[0] == 1 and props[1] > 0
        camera = pose.copy()
        if yaw is not None:
            camera[4] = yaw
        camera[6:8] += shift * np.array([np.cos(camera[4]), -np.sin(camera[4])])
        camera[8:10] = height, center
        fbo.clear()
        # Figure.draw uses a 6:5 projection. Center that viewport on the square.
        ctx.viewport = (-22, 0, 260, size)
        model.draw(4, bones, pose, camera, proposed=True, seconds=frame/30,
                   portrait=False, props=props)
        ctx.copy_framebuffer(screen, fbo)
        image = Image.frombytes('RGB', screen.size, screen.read(), 'raw', 'RGB', 0, -1)
        image.save(f"content/lessons/workout-{name.replace('_', '-')}.webp", quality=95)


if __name__ == '__main__':
    main()
