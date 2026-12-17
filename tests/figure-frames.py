#!/usr/bin/env python3
"""Run through desktop_run under the shared benchmark lock."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser(description='Check native live Practice figures against saved original runner sources.')
parser.add_argument('--output', type=Path)
parser.add_argument('--before', type=Path, required=True)
options = parser.parse_args()
practice = Path(__file__).resolve().parents[1]
sdk = practice.parents[1] / 'ziran'
output = options.output.resolve() if options.output else Path(tempfile.mkdtemp(prefix='practice-figures-'))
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
sdk_paths = [sdk / item for item in ('Makefile', 'src/zx/frames.c',
    'src/zx/ui/tree.c', 'src/zx/ui/view.c', 'src/zx/ui/internal.h', 'src/zx/runner.c',
    'src/zx/runtime.h', 'src/ui/scene3d_layout.c', 'modules/three/canvas.c',
    'modules/three/model.c')]
sdk_source_hashes = {str(path.relative_to(sdk)): hashlib.sha256(path.read_bytes()).hexdigest()
                     for path in sdk_paths}
sdk_head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=sdk, text=True).strip()
source_paths = [practice / ('runners/' + name + '.tsx') for name in
                ('scene', 'figure', 'salutation', 'taichi', 'workout', 'character-cards', 'controls')]
source_hashes = {str(path.relative_to(practice)): hashlib.sha256(path.read_bytes()).hexdigest()
                 for path in source_paths}
(output / 'start-source-hashes.json').write_text(json.dumps(source_hashes, indent=2) + '\n')


def run(name, command, cwd=sdk, timeout=900, stdin=None, case=None):
    command = list(map(str, command))
    started = time.monotonic()
    run_env = env.copy()
    if case:
        storage = output / 'cases' / case
        (storage / 'namespace').mkdir(parents=True, exist_ok=True)
        run_env.update(XDG_DATA_HOME=str(storage / 'data'), XDG_CONFIG_HOME=str(storage / 'config'),
                       ZX_NAMESPACE_ROOT=str(storage / 'namespace'))
    result = subprocess.run(command, cwd=cwd, env=run_env, capture_output=True, text=True,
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


run('app-check', [sdk / 'build/ziran-compile', 'check', 'app.tsx'], cwd=practice)
run('build-harness', ['sh', 'tools/native-env', 'make', '-s', '-j1', '-f',
                     practice / 'tests/figure-frames.mk',
                     'PRACTICE_FIGURE_TEST=' + str(output / 'native'), output / 'native'])
run('fixture-package', ['sh', sdk / 'tools/native-env', sdk / 'build/ziran-compile',
                        'package', practice / 'figure-frames.test.tsx', '-o', output / 'fixture-package'], cwd=practice)
config = json.loads((output / 'fixture-package/launch.json').read_text())
config.pop('aot', None)
config['root'] = str(practice)
for library in config['libraries']:
    if 'path' in library:
        library['path'] = str(output / 'fixture-package' / library['path'])
(output / 'providers.json').write_text(json.dumps(config, indent=2) + '\n')
for name in ('before', 'after'):
    command = [sdk / 'build/ziran-compile', 'build', practice / 'figure-frames.test.tsx',
               '-o', output / (name + '.zx')]
    overlay = None
    if name == 'before':
        command.append('--overlay-stdin')
        overlay = json.dumps({str(practice / ('runners/' + item + '.tsx')):
            (options.before / (item + '.before.tsx')).read_text()
            for item in ('scene', 'figure', 'salutation', 'taichi', 'workout', 'character-cards')})
    run(name + '-compile', command, cwd=practice, stdin=overlay)
assert sdk_source_hashes == {str(path.relative_to(sdk)): hashlib.sha256(path.read_bytes()).hexdigest()
                             for path in sdk_paths}, 'SDK changed during compile phases'
print('All compilation complete; SDK source hold can be released.', flush=True)
for name in ('before', 'after'):
    for runner in ('salutation', 'taichi', 'workout'):
        for compact in (0, 1):
            run(name + '-' + runner + '-' + str(compact),
                ['xvfb-run', '-a', output / 'native', output / (name + '.zx'), runner,
                 int(name == 'before'), compact], cwd=practice, timeout=180,
                case=name + '-' + runner + '-' + str(compact))
for runner in ('salutation', 'taichi', 'workout'):
    for compact in (0, 1):
        samples = [[json.loads(line) for line in
                    (output / (name + '-' + runner + '-' + str(compact) + '.stdout')).read_text().splitlines()
                    if line.startswith('{')] for name in ('before', 'after')]
        assert len(samples[0]) == (216 if runner == 'workout' else 125) and samples[0] == samples[1], (runner, compact,
            [(left, right) for left, right in zip(*samples) if left != right][:2])
        print('Exact scene/skin/UI/ARIA match:', runner, compact, len(samples[0]), flush=True)
assert source_hashes == {str(path.relative_to(practice)): hashlib.sha256(path.read_bytes()).hexdigest() for path in source_paths}
report = dict(
    practice_head=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=practice, text=True).strip(),
    sdk_head=sdk_head,
    jobs=jobs, phone_verified=False, installed=False,
    source_hashes=source_hashes,
    reference_source_hashes={path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                             for path in options.before.glob('*.before.tsx')})
report['cases'] = {}
for runner in ('salutation', 'taichi', 'workout'):
    for compact in (0, 1):
        key = runner + '-' + str(compact)
        report['cases'][key] = {}
        for name in ('before', 'after'):
            text = (output / (name + '-' + key + '.stderr')).read_text()
            match = re.search(r'frames=120 rebuilds=(\d+) moving=(\d+)', text)
            assert match, (name, key, text)
            report['cases'][key][name] = dict(frames=120, rebuilds=int(match[1]),
                                              moving=int(match[2]), samples=216 if runner == 'workout' else 125)
            inventory = re.search(r'Body inventory: modules=(\d+) image_functions=(\d+) compiled_functions=(\d+) registered_natives=(\d+)', text)
            assert inventory
            report['cases'][key][name]['body_inventory'] = dict(zip(
                ('modules', 'image_functions', 'compiled_functions', 'registered_natives'), map(int, inventory.groups())))
            roots = re.search(r'Primary actual root builds=(\d+) thread_cpu_ns=(\d+)', text)
            assert roots, (name, key, text)
            report['cases'][key][name].update(root_builds=int(roots[1]), thread_cpu_ns=int(roots[2]))
            report['cases'][key][name]['frame_cpu_ns'] = [dict(step=int(step), time=float(timestamp), cpu_ns=int(ns))
                for step, timestamp, ns in re.findall(r'frame_cpu_ns (\d+) ([^ ]+) (\d+)', text)]
            assert len(report['cases'][key][name]['frame_cpu_ns']) == 120
            wall = re.search(r'wall transition: 90 frames rebuilds=(\d+) translucent=(\d+)', text)
            if wall:
                report['cases'][key][name]['wall'] = dict(frames=90, rebuilds=int(wall[1]),
                                                         translucent=int(wall[2]))
report['compared_samples'] = sum(item['after']['samples'] for item in report['cases'].values())
report['practice_dirty_paths'] = subprocess.check_output(['git', 'diff', '--name-only'], cwd=practice, text=True).splitlines()
report['artifacts'] = {str(path): hashlib.sha256(path.read_bytes()).hexdigest()
                       for path in [output / 'native', sdk / 'build/ziran-compile',
                                    output / 'after.zx'] +
                       [output / 'before.zx'] +
                       [Path(library['path']) for library in config['libraries'] if 'path' in library]}
report['sdk_dirty_paths'] = subprocess.check_output(['git', 'diff', '--name-only'], cwd=sdk, text=True).splitlines()
report['sdk_source_hashes'] = sdk_source_hashes
(output / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
print('PASS real Practice native figures, exact scene/skin/UI/ARIA traces.', flush=True)
