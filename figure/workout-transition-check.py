#!/usr/bin/env python3
"""Standalone 60 Hz checks and offscreen solved-rig picture strips.

Run from desktop_run:
  flock /home/wao/.cache/ziran/breeze.lock nice -n 15 \
    python3 figure/workout-transition-check.py --output /tmp/practice-transitions

No app, display or device is opened. Diagnostic pictures project the actual
workout_scene solved rig and equipment with its live orthographic framing.
They deliberately expose joints/contact rather than retargeting an avatar.
Exact grounded heel/ball/toe contact permits <=2 mm/frame, <=5 mm total slip.
A separate 1 mm near-surface band permits <=5 mm/frame and <=5 mm total,
covering low-clearance lift/landing and soft IK without accepting floor drag.
--baseline streams the original workout.c to cc stdin; it makes no source/tree copy.
"""
import argparse
import hashlib
import itertools
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BASELINE_REVISION = 'e10bf5f3'

def run(command, **kwargs):
    return subprocess.run(list(map(str, command)), cwd=ROOT, check=True, **kwargs)

def strip(binary, output, name, prior, next_, duration, custom):
    command = [binary, '--side-switch'] if name == 'side-switch' else [binary, '--strip', custom, prior, next_, duration]
    data = run(command, capture_output=True, text=True).stdout
    (output / (name + '.jsonl')).write_text(data)
    frames = [json.loads(line) for line in data.splitlines()]
    width, height = 220, 230
    image = Image.new('RGB', (width * 7, height * 2 + 36), '#f0f5f2')
    draw = ImageDraw.Draw(image)
    draw.text((12, 8), name + ' | solved rig, scene camera and props | 60 Hz regression samples', fill='#153f3a')
    for index, frame in enumerate(frames):
        ox, oy = (index % 7) * width, (index // 7) * height + 32
        draw.rectangle((ox, oy, ox+width-1, oy+height-1), outline='#cad9d2')
        yaw, tilt = frame['yaw'], frame['tilt']
        scale = 190 / frame['height']
        def project(v):
            x,y,z = [v[i] - frame['camera'][i] for i in range(3)]
            xx = math.cos(yaw)*x - math.sin(yaw)*z
            zz = math.sin(yaw)*x + math.cos(yaw)*z
            yy = math.cos(tilt)*(y-frame['center']) - math.sin(tilt)*zz
            return (ox+width/2+xx*scale, oy+height/2-yy*scale)
        for z in (-1,0,1):
            draw.line([project((-1,0,z)), project((1,0,z))], fill='#d3ded7')
        opacity = frame['opacity']
        for lo, hi, color in frame['boxes']:
            verts = [project(v) for v in itertools.product(*zip(lo,hi))]
            rgb = tuple(round(((color >> shift)&255)*opacity + 240*(1-opacity)) for shift in (16,8,0))
            for face in ((0,1,3,2),(4,5,7,6),(0,1,5,4),(2,3,7,6),(0,2,6,4),(1,3,7,5)):
                draw.polygon([verts[j] for j in face], fill=rgb, outline='#b5c5b9')
        p = [project(v) for v in frame['points']]
        edges = [(0,1),(1,2),(2,3),(3,4),(4,5),(6,16),(10,20)]
        for base in (6,16):
            edges += [(3,base),(base,base+1),(base+1,base+2),(base+2,base+3),
                      (0,base+4),(base+4,base+5),(base+5,base+6),
                      (base+6,base+7),(base+7,base+8),(base+8,base+9)]
        for a,b in edges:
            draw.line([p[a],p[b]], fill='#21776d', width=5)
        for x,y in p:
            draw.ellipse((x-2,y-2,x+2,y+2), fill='#153f3a')
        draw.text((ox+8,oy+8), f"{frame['ms']/1000:.2f}s  yaw {math.degrees(yaw):.1f}", fill='#153f3a')
    path = output / (name+'.png')
    image.save(path)
    print('Strip:', path, flush=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--baseline',action='store_true')
    args=parser.parse_args()
    output=args.output.resolve() if args.output else Path(tempfile.mkdtemp(prefix='practice-transitions-'))
    output.mkdir(parents=True,exist_ok=True)
    print('Artifacts:', output, flush=True)
    binary=output/'transition-test'
    sources=['figure/workout-transition-test.c','figure/workout.c','figure/solve.c','figure/timeline.c','figure/course.c','figure/vrm.c']
    hashes={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in sources+['figure/workout.h']}
    command=[os.environ.get('CC','cc'),'-std=c99','-O2','-Wall','-Wextra',sources[0],sources[1],sources[2],sources[3],sources[4],sources[5],'-lm','-o',binary]
    run(command)
    result=subprocess.run([binary],cwd=ROOT,capture_output=True,text=True)
    (output/'current.log').write_text(result.stdout+result.stderr)
    print(result.stdout+result.stderr,flush=True)
    for name,a,b,duration in [('floor-to-standing',2,5,10000),('standing-to-chair',5,6,10000),('wall-sit',0,1,10000),('side-plank',5,11,15000)]:
        strip(binary,output,name,a,b,duration,0)
        strip(binary,output,name+'-custom',a,b,access(a)+1000+access(b),1)
    strip(binary,output,'side-switch',11,11,30000,0)
    report={'sources':hashes,'current_code':result.returncode,
            'revision':run(['git','rev-parse','HEAD'],capture_output=True,text=True).stdout.strip()}
    if args.baseline:
        before=output/'baseline-test'
        report['baseline_revision']=BASELINE_REVISION
        # Stream the historical source into the compiler; no source checkout.
        with subprocess.Popen(['git','show',BASELINE_REVISION+':figure/workout.c'],cwd=ROOT,stdout=subprocess.PIPE) as source:
            run([command[0],'-std=c99','-O2','-DWORKOUT_TEST_BASELINE','-Ifigure',sources[0],sources[2],sources[3],sources[4],sources[5],'-x','c','-','-lm','-o',before],stdin=source.stdout)
            source.stdout.close()
            if source.wait():raise RuntimeError('git show failed')
        old=subprocess.run([before],cwd=ROOT,capture_output=True,text=True)
        (output/'baseline.log').write_text(old.stdout+old.stderr)
        report['baseline_code']=old.returncode
        print('Baseline:',old.stdout,flush=True)
        if old.returncode==0:
            raise AssertionError('Original workout must fail the transition regression')
    report['sources_stable']=hashes=={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in hashes}
    (output/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    print('Artifacts:',output,flush=True)
    return result.returncode or (0 if report['sources_stable'] else 2)

def access(e):
    return 8000 if e in (1,3) else 7000 if e in (2,7,10) else 10000 if e==11 else 6000 if e==6 else 2000

if __name__=='__main__':
    raise SystemExit(main())
