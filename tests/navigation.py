"""Exercise native navigation and peer account changes without network access."""
import os
import select
import time
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
    env.pop(key, None)
with tempfile.TemporaryDirectory(prefix='practice-navigation-') as data:
    image = Path(data) / 'navigation'
    subprocess.run(['../../ziran/ziran/ziran', 'build', 'navigation.test.tsx', '--target', 'native',
                    '-o', image], cwd=root, env=env, check=True)
    marker = Path(data) / 'ziran/practice/isolated-test'
    marker.parent.mkdir(parents=True)
    marker.write_text('1')
    env.update(HOME=data, XDG_CONFIG_HOME=data, XDG_DATA_HOME=data, XDG_CACHE_HOME=data,
               XDG_RUNTIME_DIR=data, XMODIFIERS='@im=none')
    with subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '1024x800x24',
                           '-nolisten', 'tcp'], env=env, stdout=subprocess.PIPE, text=True) as display:
        try:
            env['DISPLAY'] = ':' + str(int(display.stdout.readline()))
            with subprocess.Popen(['../../ziran/ziran/tools/refuse-user-data', 'unshare', '-Urn', 'stdbuf', '-oL', image], cwd=root,
                                  env=env, stdout=subprocess.PIPE, text=True) as app:
                try:
                    deadline = time.monotonic() + 40
                    output = b''
                    while time.monotonic() < deadline:
                        if not select.select([app.stdout], [], [], .2)[0]:
                            continue
                        chunk = os.read(app.stdout.fileno(), 4096)
                        if not chunk:
                            break
                        print(chunk.decode(errors="replace"), end="", flush=True)
                        output += chunk
                        if b'PASS navigation and account isolation' in output:
                            break
                    if b'PASS navigation and account isolation' not in output:
                        raise AssertionError('Native navigation did not complete')
                finally:
                    app.terminate()
        finally:
            display.terminate()
