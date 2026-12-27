"""Tap through the session pages on a private display: minimize-button (default), settings-back or start-ahead."""
import argparse
import os
import select
import time
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('test', nargs='?', default='minimize-button')
parser.add_argument('--image', type=Path, help='Run a separately compiled native test')
args = parser.parse_args()
test = args.test
root = Path(__file__).resolve().parents[1]
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
    env.pop(key, None)
with tempfile.TemporaryDirectory(prefix='practice-minimize-') as data:
    image = args.image.resolve() if args.image else Path(data) / 'minimize'
    if not args.image:
        subprocess.run(['../../ziran/ziran/ziran', 'build', test + '.test.tsx', '--target', 'native',
                        '-o', image], cwd=root, env=env, check=True)
    marker = Path(data) / 'ziran/practice/isolated-test'
    marker.parent.mkdir(parents=True)
    marker.write_text('1')
    env.update(HOME=data, XDG_CONFIG_HOME=data, XDG_DATA_HOME=data, XDG_CACHE_HOME=data,
               XDG_RUNTIME_DIR=data, XMODIFIERS='@im=none')
    with subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '1024x900x24',
                           '-nolisten', 'tcp'], env=env, stdout=subprocess.PIPE, text=True) as display:
        try:
            env['DISPLAY'] = ':' + str(int(display.stdout.readline()))
            with subprocess.Popen(['../../ziran/ziran/tools/refuse-user-data', 'unshare', '-Urn', 'stdbuf', '-oL', image], cwd=root,
                                  env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as app:
                try:
                    deadline = time.monotonic() + 240
                    output, clicked = b'', 0
                    while time.monotonic() < deadline and b'DONE all' not in output:
                        if not select.select([app.stdout], [], [], .2)[0]:
                            continue
                        chunk = os.read(app.stdout.fileno(), 4096)
                        if not chunk:
                            break
                        output += chunk
                        lines = [line for line in output.split(b'\n')[:-1] if line.startswith(b'CLICK ')]
                        for line in lines[clicked:]:
                            x, y = line.split()[-2:]
                            subprocess.run(['xdotool', 'mousemove', x, y, 'mousedown', '1'],
                                           env=env, check=True)
                            time.sleep(.1)
                            subprocess.run(['xdotool', 'mouseup', '1'], env=env, check=True)
                        clicked = len(lines)
                    print('\n'.join(l for l in output.decode(errors='replace').split('\n') if not l.startswith('CLICK'))[-2500:])
                    if b'DONE all' not in output:
                        raise AssertionError(f'The {test} test did not complete')
                finally:
                    app.terminate()
        finally:
            display.terminate()
