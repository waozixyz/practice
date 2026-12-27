"""Real native pointer input on the production WHM runner, private Xvfb/HOME/network."""
import argparse
import json
import os
from pathlib import Path
import select
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--artifacts', required=True, type=Path)
parser.add_argument('--image', type=Path, help='Explicit image reuse for input-runner development')
args = parser.parse_args()
artifacts = args.artifacts.resolve()
if artifacts == root or root in artifacts.parents:
    parser.error('Artifacts must be outside the checkout')
artifacts.mkdir(parents=True, exist_ok=True)
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
    env.pop(key, None)


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)


image = args.image.resolve() if args.image else artifacts / 'hold-gesture'
if not args.image:
    subprocess.run(['../../ziran/ziran/ziran', 'build', 'hold-gesture.test.tsx', '--target',
                    'native', '-o', image], cwd=root, env=env, check=True)
with tempfile.TemporaryDirectory(prefix='practice-hold-') as temporary:
    env.update(HOME=temporary, XDG_DATA_HOME=temporary + '/data',
               XDG_CONFIG_HOME=temporary + '/config', XDG_CACHE_HOME=temporary + '/cache')
    with subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '900x1000x24',
                           '-nolisten', 'tcp'], stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, env=env) as display:
        try:
            env['DISPLAY'] = ':' + display.stdout.readline().strip()
            with (artifacts / 'state.log').open('wb') as log, subprocess.Popen(
                ['../../ziran/ziran/tools/refuse-user-data', 'unshare', '-Urn', 'stdbuf', '-oL', image], cwd=root, env=env,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            ) as app:
                try:
                    state, pending = {}, b''

                    def wait(predicate, description, timeout=15, required=True):
                        global state, pending
                        deadline = time.monotonic() + timeout
                        while time.monotonic() < deadline:
                            if predicate(state):
                                return state
                            if not select.select([app.stdout], [], [], .05)[0]:
                                continue
                            chunk = os.read(app.stdout.fileno(), 16384)
                            if not chunk:
                                break
                            log.write(chunk)
                            log.flush()
                            pending += chunk
                            while b'\n' in pending:
                                line, pending = pending.split(b'\n', 1)
                                if line.startswith(b'HOLD_STATE '):
                                    state = json.loads(line[11:])
                        assert app.poll() is None, f'runner exited: {app.returncode}'
                        if required:
                            raise AssertionError(f'{description}: {state}')
                        return state

                    def xdo(*arguments):
                        return subprocess.check_output(['xdotool', *map(str, arguments)],
                                                       env=env, text=True).strip()

                    wait(lambda s: 'practice-home-carousel' in s.get('visible', {}), 'local home opens')
                    window = xdo('search', '--name', '^Practice isolated hold gesture$').splitlines()[0]

                    def point(element, fraction=.5):
                        box = state['visible'][element]
                        return (round(box['x'] + box['width'] * fraction),
                                round(box['y'] + box['height'] * .5))

                    def click(element, fraction=.5):
                        xdo('mousemove', '--window', window, *point(element, fraction), 'click', 1)

                    def start():
                        generation = state['generation']
                        click('fixture-restart')
                        wait(lambda s: s.get('generation', 0) > generation, 'restart completes')
                        click('practice-whm-next')
                        click('practice-whm-next')
                        wait(lambda s: s.get('waiting'), 'retention starts')

                    def retained():
                        # Drain resulting events before asserting a negative.
                        wait(lambda _: False, 'drain', timeout=.1, required=False)
                        assert state['waiting'], state

                    def pair():
                        click('practice-whm-stage', .25)
                        retained()
                        click('practice-whm-stage', .75)
                        wait(lambda s: not s.get('waiting', True), 'second tap ends retention')

                    start()
                    pair()
                    print('PASS single tap ignored; distant second tap ends retention', flush=True)
                    for preceding in (False, True):
                        start()
                        if preceding:
                            click('practice-whm-stage')
                        x, y = point('practice-whm-stage')
                        xdo('mousemove', '--window', window, x, y, 'mousedown', 1,
                            'mousemove', '--window', window, x + 80, y,
                            'sleep', '.05', 'mousemove', '--window', window, x, y, 'mouseup', 1)
                        retained()
                        pair()
                    print('PASS out-and-back pan rejected before/between taps', flush=True)
                    start()
                    xdo('mousemove', '--window', window, *point('practice-whm-stage'),
                        'mousedown', 1, 'sleep', '.65', 'mouseup', 1)
                    retained()
                    pair()
                    print('PASS long press cannot seed a pair', flush=True)
                    start()
                    click('practice-whm-stage')
                    click('practice-whm-pause-session')
                    wait(lambda s: not s.get('waiting', True), 'pause owns session')
                    click('practice-whm-pause-session')
                    wait(lambda s: s.get('waiting'), 'resume retention')
                    pair()
                    print('PASS pause/resume discards first tap', flush=True)
                    start()
                    click('practice-whm-breath')
                    wait(lambda s: not s.get('waiting', True), 'manual breath remains usable')
                    print('PASS manual breath remains usable', flush=True)
                finally:
                    stop(app)
        finally:
            stop(display)
