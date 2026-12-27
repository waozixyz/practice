"""Tai Chi unlocks and narration downloads against a private Mesh node.

Run it inside waozi/grants' private node, which owns the network namespace,
the node and its dummy accounts and Dew:

    cd ../grants && unshare -rn python3 -I tests/private_node.py --mesh <mesh binary> \\
        --practice-packs ~/.local/share/inbe/packages \\
        --then python3 -I ../practice/tests/taichi-unlock.py

It builds taichi-unlock.test.tsx and runs it on a private Xvfb display with
an empty data folder. ZIRAN names another compiler command.
"""
import os
from pathlib import Path
import select
import shlex
import signal
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[1]
if subprocess.run(["ip", "route", "get", "1.1.1.1"], capture_output=True).returncode == 0:
    raise SystemExit("run inside the private node's network namespace (see the docstring)")
compiler = shlex.split(os.environ.get("ZIRAN", str(root.parents[1] / "ziran/ziran/ziran")))
env = dict(os.environ, HARMONY_DESKTOP_RECOVERY="0")
for key in ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS"):
    env.pop(key, None)
done = b"PASS Tai Chi unlock and narration delivery against the private node"
with tempfile.TemporaryDirectory(prefix="practice-taichi-unlock-", dir=os.environ.get("TMPDIR")) as data:
    image = Path(data) / "taichi-unlock"
    subprocess.run([*compiler, "build", "taichi-unlock.test.tsx", "--target", "native", "-o", str(image)],
                   cwd=root, env=env, check=True)
    marker = Path(data) / "ziran/practice/isolated-taichi-unlock"
    marker.parent.mkdir(parents=True)
    marker.write_text("1")
    env.update(HOME=data, XDG_CONFIG_HOME=data, XDG_DATA_HOME=data, XDG_CACHE_HOME=data,
               XDG_RUNTIME_DIR=data, XMODIFIERS="@im=none")
    with subprocess.Popen(["Xvfb", "-displayfd", "1", "-screen", "0", "420x800x24", "-nolisten", "tcp"],
                          env=env, stdout=subprocess.PIPE, text=True) as display:
        try:
            env["DISPLAY"] = ":" + str(int(display.stdout.readline()))
            with subprocess.Popen(["../../ziran/ziran/tools/refuse-user-data", "dbus-run-session", "--", "stdbuf", "-oL", str(image)], cwd=root, env=env,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  start_new_session=True) as app:
                try:
                    deadline = time.monotonic() + 300
                    output = b""
                    while time.monotonic() < deadline and app.poll() is None:
                        if not select.select([app.stdout], [], [], 0.2)[0]:
                            continue
                        chunk = os.read(app.stdout.fileno(), 4096)
                        if not chunk:
                            break
                        print(chunk.decode(errors="replace"), end="", flush=True)
                        output += chunk
                        if done in output:
                            break
                    if done not in output:
                        raise SystemExit("Tai Chi unlock did not complete")
                finally:
                    # The session bus and the app share this process group; stop all of
                    # it before the data folder is removed.
                    os.killpg(app.pid, signal.SIGTERM)
                    try:
                        app.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        os.killpg(app.pid, signal.SIGKILL)
                        app.wait()
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline:
                        try:
                            os.killpg(app.pid, 0)
                        except ProcessLookupError:
                            break
                        time.sleep(0.1)
        finally:
            display.terminate()
            display.wait(timeout=10)
