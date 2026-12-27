#!/usr/bin/env python3
"""Check the canonical native figures under private Xvfb displays.

Run through desktop_run with the shared Breeze lock and nice -n 15.
Only build outputs and isolated test data go in --output; no source tree or
module cache is copied. Joint/contact continuity and the historical failure
check live in figure/workout-transition-check.py. Workout pictures intentionally
change as the figure now leaves its previous exercise before entering the next.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path)
options = parser.parse_args()
practice = Path(__file__).resolve().parents[1]
sdk = practice.parents[1] / 'ziran/ziran'
output = (options.output or Path(tempfile.mkdtemp(prefix='practice-figures-'))).resolve()
output.mkdir(parents=True, exist_ok=True)
print('Artifacts:', output, flush=True)
env = dict(os.environ, MAKEFLAGS='-j1', OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1',
           XMODIFIERS='@im=none', HARMONY_DESKTOP_RECOVERY='0', LC_ALL='C.UTF-8')
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS',
            'ZIRAN_RUN_CONFIG_FD', 'ZIRAN_RUN_CONFIG', 'PRACTICE_FIGURE_MAN',
            'PRACTICE_FIGURE_SHORT'):
    env.pop(key, None)
native_sources = json.loads((practice/'native.json').read_text())['sources']
sources = [*(practice/p for p in native_sources), *practice.glob('figure/*.h'),
           *practice.glob('runners/*.tsx'), practice/'runners/workout_rules.ts',
           practice/'native.json', practice/'tests/figure-frames-native.c',
           practice/'figure-frames.test.tsx']


def hashes():
    return {str(p.relative_to(practice)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sources}


source_hashes = hashes()
report = {'practice_head': subprocess.check_output(['git', 'rev-parse', 'HEAD'],
           cwd=practice, text=True).strip(), 'source_hashes': source_hashes,
          'jobs': [], 'cases': {}, 'phone_verified': False, 'installed': False}


def save_report():
    (output/'report.json').write_text(json.dumps(report, indent=2)+'\n')


def run(name, command, cwd=practice, run_env=None, timeout=900):
    started = time.monotonic()
    command = list(map(str, command))
    with subprocess.Popen(command, cwd=cwd, env=run_env or env,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, start_new_session=True) as process:
        try:
            stdout, stderr = process.communicate(timeout=timeout)
        except BaseException:
            # Stop the private display and compiler children too, including
            # when a timeout or interrupted verification exits the wrapper.
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.communicate()
            raise
        result = subprocess.CompletedProcess(command, process.returncode, stdout, stderr)
    (output/(name+'.stdout')).write_text(result.stdout)
    (output/(name+'.stderr')).write_text(result.stderr)
    report['jobs'].append({'name': name, 'command': command, 'code': result.returncode,
                           'elapsed_seconds': time.monotonic()-started})
    save_report()
    print(name, result.returncode, flush=True)
    if result.returncode:
        print(result.stdout[-2000:]+result.stderr[-3500:], flush=True)
        raise SystemExit(result.returncode)
    return result


run('app-check', [sdk/'build/ziran-compile', 'check', 'app.tsx'])
package = output/'package'
run('package', ['sh', sdk/'tools/native-env', sdk/'build/ziran-compile',
                'package', 'figure-frames.test.tsx', '-o', package])
# The runner resolves the packaged HTML provider beside its executable.
native = package/'native'
run('build-harness', ['sh', sdk/'tools/native-env', 'make', '-s', '-j1', '-f',
                      practice/'tests/figure-frames.mk',
                      'PRACTICE_FIGURE_TEST='+str(native), native], cwd=sdk)
providers = json.loads((package/'launch.json').read_text())
providers['root'] = str(practice)
providers['aot'] = str(package/providers['aot'])
for library in providers['libraries']:
    if 'path' in library:
        library['path'] = str(package/library['path'])
provider_path = output/'providers.json'
provider_path.write_text(json.dumps(providers))
env['ZIRAN_RUN_CONFIG'] = str(provider_path)
cases = [(runner, compact, 0, 0) for runner in ('salutation', 'taichi')
         for compact in (0, 1)]
cases += [('workout', compact, man, short) for short in (0, 1)
          for man in (0, 1) for compact in (0, 1)]
for runner, compact, man, short in cases:
    name = f'{runner}-{compact}-man{man}-short{short}'
    storage = output/'cases'/name
    shots = storage/'shots'
    for directory in (shots, storage/'namespace', storage/'data', storage/'config'):
        directory.mkdir(parents=True, exist_ok=True)
    case_env = dict(env, XDG_DATA_HOME=str(storage/'data'),
                    XDG_CONFIG_HOME=str(storage/'config'),
                    ZX_NAMESPACE_ROOT=str(storage/'namespace'),
                    PRACTICE_FIGURE_SHOTS=str(shots))
    if man:
        case_env['PRACTICE_FIGURE_MAN'] = '1'
    if short:
        case_env['PRACTICE_FIGURE_SHORT'] = '1'
    result = run(name, [sdk/'tools/refuse-user-data', 'xvfb-run', '-a', native, package/'figure-frames.test.zx',
                       runner, '0', compact], run_env=case_env, timeout=180)
    rows = [json.loads(line) for line in result.stdout.splitlines() if line.startswith('{')]
    assert len(rows) == (216 if runner == 'workout' and not short else 125), name
    assert all(row['pixels'] != '14695981039346656037' for row in rows), name+' readback'
    assert len({row['pixels'] for row in rows}) > 1, name+' frozen pixels'
    assert len({row['scene'] for row in rows[:121]}) > 1, name+' frozen figure'
    primary = re.search(r'frames=120 rebuilds=(\d+) moving=(\d+)', result.stderr)
    roots = re.search(r'Primary actual root builds=(\d+) thread_cpu_ns=(\d+)', result.stderr)
    assert primary and roots, name
    assert int(primary[1]) < 10 and primary[1] == roots[1] and int(primary[2]) > 0, name
    if runner == 'workout':
        assert 'Workout final departure: pause/resume and result passed' in result.stderr
    pngs = []
    for ppm in sorted(shots.glob('*.ppm')):
        with Image.open(ppm) as picture:
            assert picture.getextrema() != ((0, 0), (0, 0), (0, 0)), name+' black frame'
            png = ppm.with_suffix('.png')
            picture.save(png)
            pngs.append(str(png))
    assert len(pngs) == (12 if runner == 'workout' and not short else 8), name
    report['cases'][name] = {'samples': len(rows), 'root_builds': int(roots[1]),
                             'thread_cpu_ns': int(roots[2]), 'pictures': pngs}
    save_report()
    print('PASS presented pixels, retained frames, pause/resume, resize and picture:', name,
          flush=True)
report['sources_stable'] = source_hashes == hashes()
assert report['sources_stable'], 'Practice sources changed during verification'
save_report()
print('PASS canonical native figures: all 12 private-display cases.', flush=True)
