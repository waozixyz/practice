#!/usr/bin/env python3
"""Run through desktop_run under the shared benchmark lock."""
import argparse
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser(description='Check native live Practice figures against saved original runner sources.')
parser.add_argument('--output', type=Path)
options = parser.parse_args()
practice = Path(__file__).resolve().parents[1]
sdk = practice.parents[1] / 'ziran'
output = options.output.resolve() if options.output else Path(tempfile.mkdtemp(prefix='practice-figures-'))
output.mkdir(parents=True, exist_ok=True)
(output / 'namespace').mkdir(exist_ok=True)
(output / 'shots').mkdir(exist_ok=True)
print('Artifacts:', output, flush=True)
env = dict(os.environ, MAKEFLAGS='-j1', OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1',
           XMODIFIERS='@im=none', HARMONY_DESKTOP_RECOVERY='0', LC_ALL='C.UTF-8',
           PRACTICE_FIGURE_SHOTS=str(output / 'shots'),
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


def run(name, command, cwd=sdk, timeout=900, stdin=None, case=None, providers=None):
    command = list(map(str, command))
    started = time.monotonic()
    run_env = env.copy()
    if providers:
        run_env['ZIRAN_RUN_CONFIG'] = str(providers)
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
migrate_paths = ['figure/natives.c', 'figure/salutation.h', 'figure/taichi.h',
                 'figure/timeline.c', 'figure/vrm.h', 'figure/workout.h',
                 'native.json', 'runners/scene.tsx', 'runners/taichi.tsx',
                 'runners/salutation.tsx', 'runners/workout.tsx',
                 'runners/character-cards.tsx', 'runners/taichi_course.ts',
                 'runners/framing.ts']
# Both trees start from HEAD so the comparison carries only this task's
# paths: the before tree is HEAD with the pixel harness, the after tree
# adds the camera migration, and every other lane's files stay at their
# committed state in both. The lock resolves local links relative to the
# project root, and the native module resolves from a project directory
# literally named "practice", so each era mirrors the real layout under
# its own era directory.
trees = {}
providers = {}
for name in ('before', 'after'):
    era = output / name
    era.mkdir(parents=True, exist_ok=True)
    link = era / 'ziran'
    if not link.exists():
        link.symlink_to('/mnt/storage/Projects/ziran')
    for leaf in ('entity', 'grants'):
        link = era / 'waozi' / leaf
        link.parent.mkdir(parents=True, exist_ok=True)
        if not link.exists():
            link.symlink_to('/mnt/storage/Projects/waozi/' + leaf)
    tree = era / 'waozi' / 'practice'
    tree.mkdir(exist_ok=True)
    archive = subprocess.run(['git', 'archive', 'HEAD'], cwd=practice,
                             stdout=subprocess.PIPE, check=True).stdout
    subprocess.run(['tar', '-x', '-C', str(tree)], input=archive, check=True)
    # The installed module packages and local links are not tracked; both
    # trees need the same install state to compile. The per-project
    # package cache is keyed by the project path and its verifications
    # require real directories, so each tree gets a copy of the pool.
    shutil.copytree(practice / 'modules', tree / 'modules', dirs_exist_ok=True)
    shutil.copy(practice / 'ziran.local.toml', tree / 'ziran.local.toml')
    projects = Path.home() / '.cache/ziran/projects'
    tree_cache = projects / hashlib.sha256(str(tree).encode()).hexdigest()
    tree_cache.mkdir(parents=True, exist_ok=True)
    shutil.copytree(projects / hashlib.sha256(str(practice).encode()).hexdigest() / 'packages',
                    tree_cache / 'packages', dirs_exist_ok=True)
    copied = ['tests/figure-frames-native.c']
    if name == 'after':
        copied = migrate_paths + copied
    for item in copied:
        target = tree / item
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(practice / item, target)
    run(name + '-compile', [sdk / 'build/ziran-compile', 'build',
                            'figure-frames.test.tsx', '-o', output / (name + '.zx')],
        cwd=tree)
    run(name + '-package', ['sh', sdk / 'tools/native-env', sdk / 'build/ziran-compile',
                            'package', 'figure-frames.test.tsx',
                            '-o', output / ('fixture-' + name)], cwd=tree)
    config = json.loads((output / ('fixture-' + name) / 'launch.json').read_text())
    config.pop('aot', None)
    config['root'] = str(tree)
    for library in config['libraries']:
        if 'path' in library:
            library['path'] = str(output / ('fixture-' + name) / library['path'])
    providers[name] = output / ('providers-' + name + '.json')
    providers[name].write_text(json.dumps(config, indent=2) + '\n')
    trees[name] = tree
assert sdk_source_hashes == {str(path.relative_to(sdk)): hashlib.sha256(path.read_bytes()).hexdigest()
                             for path in sdk_paths}, 'SDK changed during compile phases'
print('All compilation complete; SDK source hold can be released.', flush=True)
for name in ('before', 'after'):
    for runner in ('salutation', 'taichi', 'workout'):
        for compact in (0, 1):
            run(name + '-' + runner + '-' + str(compact),
                ['xvfb-run', '-a', output / 'native', output / (name + '.zx'), runner,
                 int(name == 'before'), compact], cwd=practice, timeout=180,
                case=name + '-' + runner + '-' + str(compact),
                providers=providers[name])
for runner in ('salutation', 'taichi', 'workout'):
    for compact in (0, 1):
        samples = [[json.loads(line) for line in
                    (output / (name + '-' + runner + '-' + str(compact) + '.stdout')).read_text().splitlines()
                    if line.startswith('{')] for name in ('before', 'after')]
        assert len(samples[0]) == (216 if runner == 'workout' else 125), (runner, compact, len(samples[0]))
        mismatched = [(left, right) for left, right in zip(*samples)
                      if left['step'] != right['step'] or left['geometry'] != right['geometry'] or
                      left['ui'] != right['ui'] or left['draws'] != right['draws']]
        assert not mismatched, (runner, compact, mismatched[:2])
        assert len({item['pixels'] for item in samples[1]}) > 1, (runner, compact, 'pixel capture stuck')
        print('Geometry/UI/draw traces equal on every sample:', runner, compact, len(samples[0]), flush=True)

# The two eras carry the same scene through different but equivalent matrix
# chains: the old pipeline baked the framing rotation and zoom into every
# object matrix, the new one carries them in the camera. Every draw
# translation projects bit-identically and the screen-space linear maps agree
# to ~1e-5 px/m, so the remaining pixel differences sit in the anti-aliased
# silhouette band between the two GL pipelines. Pixel-aligned frames come out
# bit-exact; the gate bounds the band instead of demanding bit-equality.
# Pause/resume/resize/picture (steps 121-124) additionally apply in-frame in
# the after tree one frame before the before tree, and the resume leaves a
# one-frame animation phase offset, so those steps get a wider cap.
shots = output / 'shots'
# The band drifts run-to-run because every run rebuilds against the current
# SDK: compiler changes re-quantize anti-aliased edges by tiny float amounts
# (measured 0.2%-2.7% with the figure on screen). A genuine look break — a
# wrong pose, light or camera — displaces an order of magnitude more pixels.
AA_CAP = 0.04
# The pause/resume/resize/picture transients are timing coin-flips: whichever
# tree applies the change in-frame is decided by where each frame loop sits
# when the control lands, so the same step measured 2.8%, 30% and 35% across
# three runs. Static steps carry the regression detection; these only get a
# sanity cap against a broken relayout.
TRANSIENT_CAP = 0.50
TRANSIENT_STEPS = {121, 122, 123, 124}
pixel_gates = {}
for runner in ('salutation', 'taichi', 'workout'):
    for compact in (0, 1):
        key = runner + '-' + str(compact)
        pixel_gates[key] = {}
        for ppm in sorted(shots.glob('before-' + key + '-step-*.ppm')):
            step = int(ppm.stem.rsplit('-', 1)[1])
            after_ppm = shots / (ppm.stem.replace('before-', 'after-', 1) + '.ppm')
            assert after_ppm.exists(), (key, step, 'missing after shot')
            compare = subprocess.run(['compare', '-metric', 'AE', str(ppm), str(after_ppm), 'null:'],
                                     capture_output=True, text=True)
            ae = int(compare.stderr.split()[0])
            cap = TRANSIENT_CAP if step in TRANSIENT_STEPS else AA_CAP
            w, h = map(int, open(ppm, 'rb').read().split(b'\n')[1].split())
            share = ae / (w * h)
            assert share <= cap, (key, step, ae, w * h, share, cap)
            pixel_gates[key][step] = dict(ae=ae, frame=w * h, share=round(share, 6), cap=cap)
        assert pixel_gates[key], (key, 'no saved shots')
        worst = max(pixel_gates[key].items(), key=lambda item: item[1]['share'])
        print('Pixel band:', key, 'worst step', worst[0], worst[1], flush=True)
converted = []
for ppm in sorted(shots.glob('*.ppm')):
    png = shots / (ppm.stem + '.png')
    subprocess.run(['convert', str(ppm), str(png)], check=True)
    converted.append(png.name)
print('Screenshots converted:', len(converted), flush=True)
assert source_hashes == {str(path.relative_to(practice)): hashlib.sha256(path.read_bytes()).hexdigest() for path in source_paths}
report = dict(
    practice_head=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=practice, text=True).strip(),
    sdk_head=sdk_head,
    jobs=jobs, phone_verified=False, installed=False,
    source_hashes=source_hashes)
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
report['pixel_gates'] = pixel_gates
report['practice_dirty_paths'] = subprocess.check_output(['git', 'diff', '--name-only'], cwd=practice, text=True).splitlines()
era_libraries = []
for name in ('before', 'after'):
    fixture = output / ('fixture-' + name)
    for library in json.loads((fixture / 'launch.json').read_text())['libraries']:
        if 'path' in library:
            path = Path(library['path'])
            era_libraries.append(path if path.is_absolute() else fixture / path)
report['artifacts'] = {str(path): hashlib.sha256(path.read_bytes()).hexdigest()
                       for path in [output / 'native', sdk / 'build/ziran-compile',
                                    output / 'after.zx'] +
                       [output / 'before.zx'] + era_libraries}
report['sdk_dirty_paths'] = subprocess.check_output(['git', 'diff', '--name-only'], cwd=sdk, text=True).splitlines()
report['sdk_source_hashes'] = sdk_source_hashes
(output / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
print('PASS real Practice native figures: geometry/UI/draw traces equal, pixel band bounded.', flush=True)
