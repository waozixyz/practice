"""Run inside private-app. The test window stays open after its last frame."""
import subprocess
import sys

with subprocess.Popen(['stdbuf', '-oL', sys.argv[1]], stdout=subprocess.PIPE, text=True) as app:
    try:
        for line in app.stdout:
            print(line, end='', flush=True)
            if line.startswith('FAIL '):
                sys.exit(1)
            if 'Practice backup OK' in line:
                sys.exit(0)
        sys.exit(1)
    finally:
        app.terminate()
