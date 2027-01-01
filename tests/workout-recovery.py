#!/usr/bin/env python3
"""An interrupted workout asks in a dialog: close, discard and resume, privately."""
import os
import select
import sys
import signal
import subprocess
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY='0', XMODIFIERS='@im=none', LC_ALL='C.UTF-8')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS'):
    env.pop(key, None)


def run(image, data, display_env, mode):
    (data / 'ziran/practice/recovery-test').write_text(mode)
    if mode in ('finish', 'finish-full'):
        display_env = dict(display_env, ZIRAN_FRAME_TIMING='1')
    app = subprocess.Popen(['../../ziran/ziran/tools/refuse-user-data', 'stdbuf', '-oL', str(image)], cwd=root, env=display_env,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        output, handled, window = b'', 0, None
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            if select.select([app.stdout], [], [], .1)[0]:
                chunk = os.read(app.stdout.fileno(), 8192)
                if not chunk:
                    break
                output += chunk
            lines = output.decode(errors='replace').split('\n')[:-1]
            for line in lines[handled:]:
                words = line.split()
                if not words or words[0] not in ('CLICK', 'KEY', 'SCROLL', 'DONE'):
                    continue
                if window is None and words[0] != 'DONE':
                    window = subprocess.check_output(
                        ['xdotool', 'search', '--sync', '--onlyvisible', '--name', '^Practice workout recovery test$'],
                        env=display_env, text=True).split()[0]
                if os.getenv('PRACTICE_SHOTS') and window:
                    shot = Path(os.environ['PRACTICE_SHOTS']) / (mode + '-' + words[1] + '.png')
                    subprocess.run(['import', '-window', window, shot], env=display_env, check=True)
                if words[0] == 'DONE':
                    if mode in ('finish', 'finish-full'):
                        receipt = lines[lines.index('RECEIPT') + 1:lines.index('REVEALED')]
                        phases = [row.split()[1] for row in receipt if row.startswith('ZX_UI_WORK\t')]
                        if 'tree' in phases or not any(phase.startswith('request-layout-') for phase in phases):
                            raise AssertionError(f'Expected one retained Results update, got {phases}')
                    print(line, flush=True)
                    return
                if words[0] == 'KEY':
                    subprocess.run(['xdotool', 'windowfocus', '--sync', window, 'key', words[1]],
                                   env=display_env, check=True)
                elif words[0] == 'SCROLL':
                    subprocess.run(['xdotool', 'mousemove', '--window', window, words[1], words[2],
                                    'click', '--repeat', '12', '--delay', '40', '5'], env=display_env, check=True)
                else:
                    subprocess.run(['xdotool', 'mousemove', '--window', window, words[2], words[3], 'click', '1'],
                                   env=display_env, check=True)
            handled = len(lines)
        raise AssertionError(mode + ': ' + output.decode(errors='replace')[-3000:])
    finally:
        try:
            os.killpg(app.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        app.wait(timeout=10)


with tempfile.TemporaryDirectory(prefix='practice-recovery-', ignore_cleanup_errors=True) as folder:
    data = Path(folder)
    appearance = '--appearance' in sys.argv
    source = 'figure-appearance.test.tsx' if appearance else 'workout-recovery.test.tsx'
    image = data / 'recovery'
    subprocess.run(['../../ziran/ziran/ziran', 'build', source, '--target', 'native',
                    '-o', str(image)], cwd=root, env=env, check=True)
    (data / 'ziran/practice').mkdir(parents=True)
    env.update(HOME=folder, XDG_CONFIG_HOME=folder, XDG_DATA_HOME=folder, XDG_CACHE_HOME=folder,
               XDG_RUNTIME_DIR=folder)
    # A missing session address lets GTK autolaunch a detached bus per run.
    # These private pointer tests use neither session services nor accessibility.
    env.update(DBUS_SESSION_BUS_ADDRESS='disabled:', NO_AT_BRIDGE='1', GTK_A11Y='none')
    with subprocess.Popen(['Xvfb', '-displayfd', '1', '-screen', '0', '1024x800x24', '-nolisten', 'tcp'],
                          env=env, stdout=subprocess.PIPE, text=True) as display:
        try:
            display_env = dict(env, DISPLAY=':' + display.stdout.readline().strip())
            if appearance:
                for mode in ('workout', 'workout-short', 'workout-custom', 'taichi', 'sunsalutation'):
                    profile = data / mode
                    (profile / 'ziran/practice').mkdir(parents=True)
                    isolated = dict(display_env, HOME=str(profile), XDG_DATA_HOME=str(profile),
                                    XDG_CONFIG_HOME=str(profile), XDG_CACHE_HOME=str(profile))
                    run(image, profile, isolated, mode)
                    run(image, profile, isolated, "restore-" + mode)
            else:
                for mode in ('start', 'old-draft', 'close', 'short', 'resume', 'finish', 'restart', 'finish-full', 'customize'):
                    run(image, data, display_env, mode)
                print('PASS interrupted workout: close keeps, discard removes, resume continues, a finished one is saved once')
        finally:
            display.terminate()
            display.wait(timeout=10)
