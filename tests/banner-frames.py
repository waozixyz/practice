#!/usr/bin/env python3
"""Exercise real banner scenes and breathing sessions through desktop_run."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser(description='Check native Banner frames and Workout checkpoints.')
parser.add_argument('--output', type=Path)
parser.add_argument('--before-banner', type=Path)
parser.add_argument('--before-workout', type=Path)
parser.add_argument('--breathing-only', action='store_true', help='Check retained breathing images without timing banners')
parser.add_argument('--parallax-only', action='store_true', help='Check fixed geometry and sky movement without benchmarks')
options = parser.parse_args()
practice = Path(__file__).resolve().parents[1]
sdk = practice.parents[1] / 'ziran/ziran'
output = options.output.resolve() if options.output else Path(tempfile.mkdtemp(prefix='practice-frames-'))
output.mkdir(parents=True, exist_ok=True)
(output / 'namespace').mkdir(exist_ok=True)
print('Artifacts:', output, flush=True)
env = dict(os.environ, MAKEFLAGS='-j1', OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1',
           XMODIFIERS='@im=none', HARMONY_DESKTOP_RECOVERY='0', LC_ALL='C.UTF-8',
           ZIRAN_RUN_CONFIG=str(output / 'providers.json'), ZX_NAMESPACE_ROOT=str(output / 'namespace'),
           XDG_DATA_HOME=str(output / 'data'), XDG_CONFIG_HOME=str(output / 'config'))
for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'ZIRAN_RUN_CONFIG_FD'):
    env.pop(key, None)
jobs = []


def run(name, command, cwd=sdk, timeout=900, stdin=None):
    command = list(map(str, command))
    started = time.monotonic()
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True,
                            timeout=timeout, input=stdin)
    (output / (name + '.stdout')).write_text(result.stdout)
    (output / (name + '.stderr')).write_text(result.stderr)
    jobs.append(dict(name=name, command=command, code=result.returncode,
                     elapsed=time.monotonic() - started))
    (output / 'jobs.json').write_text(json.dumps(jobs, indent=2) + '\n')
    print(name, result.returncode, flush=True)
    if result.returncode:
        print(result.stdout[-2000:] + result.stderr[-3500:], flush=True)
        raise SystemExit(result.returncode)
    return result.stdout


run('build-harness', ['sh', 'tools/native-env', 'make', '-s', '-j1', '-f',
                     practice / 'tests/banner-frames.mk',
                     'PRACTICE_FRAME_TEST=' + str(output / 'native'), output / 'native'])
fixture = 'breathing-frames.test.tsx' if options.breathing_only else 'banner-frames.test.tsx'
run('fixture-package', ['sh', sdk / 'tools/native-env', sdk / 'build/ziran-compile',
                        'package', practice / fixture, '-o', output / 'fixture-package'], cwd=practice)
config = json.loads((output / 'fixture-package/launch.json').read_text())
config.pop('aot', None)
config['root'] = str(practice)
for library in config['libraries']:
    if 'path' in library:
        library['path'] = str(output / 'fixture-package' / library['path'])
(output / 'providers.json').write_text(json.dumps(config, indent=2) + '\n')
if options.breathing_only or options.parallax_only:
    # The native harness loads the packaged DOM provider next to its executable.
    html = output / 'zx-html.so'
    if (output / "fixture-package/zx-html.so").is_file() and not html.exists():
        html.symlink_to('fixture-package/zx-html.so')
    if options.parallax_only:
        run('pack-models', ['python3', practice / 'figure/pack-models.py',
                            practice / 'assets/figure', output / 'assets/figure'], cwd=practice)
        env['ZIRAN_ASSETS_BESIDE_EXECUTABLE'] = '1'
        for mode in (5, 4, 0, 2):
            print(run('parallax-' + str(mode), [sdk / 'tools/refuse-user-data', 'xvfb-run', '-a',
                      output / 'native', output / 'fixture-package' / config['image'], mode], cwd=practice))
        raise SystemExit(0)
    command = [sdk / 'tools/refuse-user-data', 'xvfb-run', '-a', 'unshare', '-Urn',
               output / 'native', output / 'fixture-package' / config['image'], 3]
    with tempfile.TemporaryDirectory(dir=output) as data:
        env['XDG_DATA_HOME'] = data
        print(run('breathing', command, cwd=practice))
        # A pre-upgrade Lotus profile with the ring hidden skips paints on holds.
        # Keep the real database schema created by the first session.
        legacy = {'active': 0, 'looks': [{'style': 3, 'center': 1}]}
        db = sqlite3.connect(Path(data) / 'ziran/practice/data.db')
        try:
            db.execute('INSERT OR REPLACE INTO app_state VALUES(?,?,?,?,?)',
                       ('main', 'breathing_skins_v1', 1, 0, json.dumps(legacy)))
            db.commit()
        finally:
            db.close()
        held = run('breathing-holds', command, cwd=practice)
        paints = int(held.split('(')[-1].split()[0])
        assert 900 < paints < 1100, held
        print(held)
    raise SystemExit(0)
for name in (['before', 'after'] if options.before_banner else ['after']):
    command = [sdk / 'build/ziran-compile', 'build', practice / 'banner-frames.test.tsx',
               '-o', output / (name + '.zx')]
    overlay = None
    if name == 'before':
        command.append('--overlay-stdin')
        overlay = json.dumps({str(practice / 'banner.tsx'): options.before_banner.read_text()})
    run(name + '-compile', command, cwd=practice, stdin=overlay)
    run(name + '-frames', [sdk / 'tools/refuse-user-data', 'xvfb-run', '-a', output / 'native', output / (name + '.zx'),
                          int(name == 'before')], cwd=practice, timeout=120)
print(run('rebuild', [sdk / 'tools/refuse-user-data', 'xvfb-run', '-a',
                      output / 'native', output / 'after.zx', 4], cwd=practice))
# Isolate the first visit from the animation tests that visit every card.
switches = run('carousel', [sdk / 'tools/refuse-user-data', 'xvfb-run', '-a',
                output / 'native', output / 'after.zx', 2], cwd=practice, timeout=120)
samples = [line.split() for line in switches.splitlines() if line.startswith('switch ')]
assert len(samples) == 36 and len({row[1] for row in samples}) == 9
worst = max(samples, key=lambda row: float(row[3]))
print(f'36 switches across 9 banners, slowest {worst[1]} {worst[3]} ms', flush=True)
if options.before_banner:
    hashes = [[line for line in (output / (name + '-frames.stdout')).read_text().splitlines()
               if line.startswith(('image_hash ', 'pointer_hash ', 'return_hash '))] for name in ('before', 'after')]
    assert len(hashes[0]) == 6 and hashes[0] == hashes[1], hashes
run('workout-hotpath', ['node', practice / 'tests/workout-hotpath.mjs'] +
    ([options.before_workout] if options.before_workout else []), cwd=practice)
run('app-check', [sdk / 'ziran', 'check', 'app.tsx'], cwd=practice)
report = dict(
    switches=[dict(banner=row[1], elapsed_ms=float(row[3])) for row in samples],
    practice_head=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=practice, text=True).strip(),
    sdk_head=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=sdk, text=True).strip(),
    jobs=jobs, phone_verified=False, installed=False,
    source_hashes={str(path.relative_to(practice)): hashlib.sha256(path.read_bytes()).hexdigest()
                   for path in (practice / 'banner.tsx', practice / 'runners/workout.tsx')})
report['artifacts'] = {str(path): hashlib.sha256(path.read_bytes()).hexdigest()
                       for path in [output / 'native', sdk / 'build/ziran-compile',
                                    output / 'after.zx'] +
                       ([output / 'before.zx'] if options.before_banner else []) +
                       [Path(library['path']) for library in config['libraries'] if 'path' in library]}
report['sdk_dirty_paths'] = subprocess.check_output(['git', 'diff', '--name-only'], cwd=sdk, text=True).splitlines()
report['sdk_source_hashes'] = {str(path.relative_to(sdk)): hashlib.sha256(path.read_bytes()).hexdigest()
                               for path in [sdk / item for item in ('Makefile', 'src/zx/frames.c',
                                  'src/zx/ui/tree.c', 'src/zx/ui/view.c', 'src/zx/runner.c', 'src/zx/runtime.h')]}
for name in (['before', 'after'] if options.before_banner else ['after']):
    report[name] = [json.loads(line) for line in (output / (name + '-frames.stdout')).read_text().splitlines()
                    if line.startswith('{')]
(output / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
print('PASS actual Banner native frame regression and Practice app check.', flush=True)
