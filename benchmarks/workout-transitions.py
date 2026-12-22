#!/usr/bin/env python3
"""Run through desktop_run with the shared Breeze lock and nice -n 15.

Compiles in TMPDIR, streams the original C source from Git, and measures
alternating baseline/current process CPU. This is a scene CPU microbenchmark,
not GPU completion, frame latency, or phone performance.
"""
import hashlib
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
before = 'e10bf5f3'
sources = ['benchmarks/workout-transitions.c', 'figure/solve.c',
           'figure/course.c', 'figure/timeline.c']
tracked = [*sources, 'figure/workout.c', 'figure/workout.h']
source_hashes = {name: hashlib.sha256((root/name).read_bytes()).hexdigest()
                 for name in tracked}
compiler = os.environ.get('CC', 'cc')
with tempfile.TemporaryDirectory(prefix='practice-transition-cpu-') as folder:
    current, baseline = (str(Path(folder)/name) for name in ('current', 'baseline'))
    common = [compiler, '-std=c99', '-O2', '-Ifigure', *sources]
    subprocess.run([*common, 'figure/workout.c', '-lm', '-o', current], cwd=root, check=True)
    with subprocess.Popen(['git', 'show', before+':figure/workout.c'], cwd=root,
                          stdout=subprocess.PIPE) as original:
        subprocess.run([*common, '-DWORKOUT_BENCH_BASELINE', '-x', 'c', '-',
                        '-lm', '-o', baseline], stdin=original.stdout, cwd=root, check=True)
        original.stdout.close()
        assert original.wait() == 0
    phases = {}
    for mode in ('normal', 'work', 'rest', 'skip'):
        phase = {'baseline_ns': [], 'current_ns': []}
        for _ in range(5):
            for name, binary in [('baseline_ns', baseline), ('current_ns', current)]:
                line = subprocess.check_output([binary, mode], text=True).split()
                phase[name].append(float(line[0]))
        phase['baseline_median_ns'] = statistics.median(phase['baseline_ns'])
        phase['current_median_ns'] = statistics.median(phase['current_ns'])
        phases[mode] = phase
    results = dict(phases['normal'], phase_results=phases)
    results['scenarios'] = {
        'normal': 'Repeated long preset: 10 seconds rest and 30 seconds work.',
        'work': 'All 18 movements, active frames only, one cache initialization per block.',
        'rest': 'All 18 movements, rest frames only, one cache initialization per block.',
        'skip': 'Skip through all 18 movements every 15 seconds; current work waits for entry. '
                'The original renderer jumps directly to the next movement.'}
    results['baseline_revision'] = before
    results['samples_per_run'] = 240000
    results['host'] = {'system': platform.system(), 'machine': platform.machine(),
                       'processor': platform.processor(),
                       'compiler': subprocess.check_output([compiler, '--version'],
                                   text=True).splitlines()[0]}
    assert source_hashes == {name: hashlib.sha256((root/name).read_bytes()).hexdigest()
                             for name in tracked}, 'Sources changed during benchmark'
    results['source_sha256'] = source_hashes
    target = root/'benchmarks/workout-transitions.json'
    target.write_text(json.dumps(results, indent=2)+'\n')
    print(json.dumps(results, indent=2), flush=True)
