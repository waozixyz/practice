"""Assert that the embedded host is connected before the first layout."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--image', type=Path)
    args = parser.parse_args()
    image = args.image.resolve() if args.image else root / 'build/hosted-launch'
    if not args.image:
        image.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['../../ziran/ziran/ziran', 'build', 'hosted-launch.test.tsx',
                        '--target', 'native', '-o', str(image)], cwd=root, check=True)
    with tempfile.TemporaryDirectory(prefix='practice-hosted-launch-') as temporary:
        profile = Path(temporary)
        store = profile / 'ziran/practice'
        store.mkdir(parents=True)
        (store / 'isolated-hosted-launch').write_text('1')
        env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0')
        for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
            env.pop(key, None)
        env.update(HOME=str(profile), XDG_CONFIG_HOME=str(profile), XDG_DATA_HOME=str(profile),
                   XDG_CACHE_HOME=str(profile), XDG_RUNTIME_DIR=str(profile), XMODIFIERS='@im=none')
        display = subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '360x800x24',
                                    '-nolisten', 'tcp'], env=env, stdout=subprocess.PIPE, text=True)
        try:
            env['DISPLAY'] = ':' + str(int(display.stdout.readline()))
            app = subprocess.Popen(['../../ziran/ziran/tools/refuse-user-data', 'unshare', '-Urn', 'stdbuf', '-oL', str(image)],
                                   cwd=root, env=env, stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, text=True)
            try:
                time.sleep(3)
                assert app.poll() is None, app.communicate()[0]
            finally:
                stop(app)
            output = app.communicate()[0]
            assert 'PASS hosted before first layout' in output, output
            assert 'PASS hosted banner layout' in output, output
            print('PASS hosted before first layout', flush=True)
        finally:
            stop(display)


if __name__ == '__main__':
    main()
