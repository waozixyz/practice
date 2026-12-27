#!/usr/bin/env python3
"""Check the real Practice actions at phone and desktop widths, privately."""
import os
from pathlib import Path
import select
import signal
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0', XMODIFIERS='@im=none', LC_ALL='C.UTF-8')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
    env.pop(key, None)
with tempfile.TemporaryDirectory(prefix='practice-actions-') as data:
    image = Path(data) / 'actions'
    subprocess.run(['../../ziran/ziran/ziran', 'build', 'home-actions.test.tsx', '--target', 'native', '-o', str(image)], cwd=root, env=env, check=True)
    env.update(HOME=data, XDG_CONFIG_HOME=data, XDG_DATA_HOME=data, XDG_CACHE_HOME=os.environ.get('XDG_CACHE_HOME', str(Path.home() / '.cache')))
    with subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '1024x800x24', '-nolisten', 'tcp'], env=env, stdout=subprocess.PIPE, text=True) as display:
        app = None
        try:
            env['DISPLAY'] = ':' + display.stdout.readline().strip()
            app = subprocess.Popen(['../../ziran/ziran/tools/refuse-user-data', 'stdbuf', '-oL', str(image)], cwd=root, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
            output = bytearray()
            def until(marker):
                deadline = time.monotonic() + 180
                while time.monotonic() < deadline:
                    if select.select([app.stdout], [], [], .1)[0]:
                        chunk = os.read(app.stdout.fileno(), 8192)
                        if not chunk: break
                        output.extend(chunk)
                    if marker in output: return
                    if app.poll() is not None: break
                raise AssertionError(output.decode(errors='replace')[-5000:])
            until(b'PASS actions 320')
            window = subprocess.check_output(['xdotool', 'search', '--onlyvisible', '--name', '^Practice action layout test$'], env=env, text=True).splitlines()[0]
            for width in (320, 392, 720):
                if width != 320:
                    subprocess.run(['xdotool', 'windowsize', window, str(width), '600'], env=env, check=True)
                    until(('PASS actions ' + str(width)).encode())
                if os.environ.get('PRACTICE_TEST_ARTIFACTS'):
                    target = Path(os.environ['PRACTICE_TEST_ARTIFACTS'])
                    target.mkdir(parents=True, exist_ok=True)
                    subprocess.run(['import', '-window', window, str(target / f'actions-{width}.png')], env=env, check=True)
            print('PASS Practice actions: five locales at 320, 392 and 720px')
        finally:
            if app is not None:
                try: os.killpg(app.pid, signal.SIGTERM)
                except ProcessLookupError: pass
                app.wait(timeout=10)
            display.terminate()
            display.wait(timeout=10)
