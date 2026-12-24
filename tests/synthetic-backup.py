"""Run inside private-app. Give the silent WAV a private, hardware-free output."""
import os
from pathlib import Path
import subprocess
import sys
import time

runtime = Path(os.environ['XDG_RUNTIME_DIR'])
if runtime == Path('/run/user') / str(os.getuid()) or not os.environ.get('ZX_NAMESPACE_ROOT'):
    raise RuntimeError('Run with ziran/tools/private-app')
os.environ['PULSE_SERVER'] = 'unix:' + str(runtime / 'pulse/native')
os.environ["GIO_USE_VFS"] = "local"
os.environ["GSETTINGS_BACKEND"] = "memory"
servers = []
try:
    for program, socket in [('pipewire', 'pipewire-0'), ('pipewire-pulse', 'pulse/native')]:
        servers.append(subprocess.Popen([program]))
        for _ in range(100):
            if (runtime / socket).is_socket():
                break
            time.sleep(.02)
        else:
            raise RuntimeError(program + ' did not start')
    servers.append(subprocess.Popen(["wireplumber", "--profile", "policy"]))
    subprocess.run(['pactl', 'load-module', 'module-null-sink', 'sink_name=synthetic'], check=True)
    os.environ['PULSE_SINK'] = 'synthetic'
    with subprocess.Popen(['stdbuf', '-oL', sys.argv[1]], stdout=subprocess.PIPE, text=True) as app:
        try:
            for line in app.stdout:
                print(line, end='', flush=True)
                if line.startswith('PICK '):
                    # This display belongs to private-app. Only the picker gets keys.
                    wid = subprocess.check_output(
                        ['xdotool', 'search', '--sync', '--onlyvisible', '--name', '^Add sound$'],
                        text=True, timeout=8).split()[0]
                    time.sleep(1.5)
                    subprocess.run(['xdotool', 'windowfocus', '--sync', wid, 'key', 'ctrl+l'], check=True)
                    time.sleep(.5)
                    subprocess.run(['xdotool', 'type', '--delay', '12', line[5:].strip()], check=True)
                    time.sleep(.6)
                    subprocess.run(['xdotool', 'key', 'Return'], check=True)
                if line.startswith('FAIL '):
                    sys.exit(1)
                if 'Practice backup OK' in line:
                    sys.exit(0)
            sys.exit(1)
        finally:
            app.terminate()
finally:
    for server in reversed(servers):
        server.terminate()
        server.wait(timeout=5)
