"""Offscreen render of the Practice VRM with its production motion solvers."""
import argparse
import base64
import io
import json
import struct
import subprocess
from pathlib import Path

from lotus import comb
import moderngl as gl
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d
from scipy.spatial.transform import Rotation

SRC = Path(__file__).parent
OUT = Path.home() / 'Documents/inner-breeze/Movement'
W, H = 720, 600
# name, runner, item, seconds of choreography, playback rate
CLIPS = [('portrait', 0, 0, 8, 1), ('sun', 0, 0, 104, 1), ('horse', 1, 21, 22, 1), ('crane', 1, 24, 5.3, 1),
         ('squat', 2, 5, 90/13, 1), ('jacks', 2, 0, 120/21, 1), ('push', 2, 2, 90/14, 1),
         ('move-3-1', 3, 1, 180, 1), ('move-3-0', 3, 0, 420, 1)]


def choreography(kind, item, duration, speed):
    course = base64.urlsafe_b64decode(Path('taichi/course.txt').read_bytes().strip() + b'==')
    frames = round(duration * 30 / speed)
    cmd = ['build/movement/poses', str(kind), str(item), str(frames), str(speed)]
    names, raw = subprocess.check_output(cmd, input=course).split(b'\n', 1)
    a = np.loadtxt(io.BytesIO(raw), usecols=range(114))
    assert a.shape == (frames, 114) and np.isfinite(a).all()
    if kind in (2, 3):
        # The workout solver owns the clock, support contacts and hair.
        boxes = None
        if kind == 3:
            boxes = [np.fromstring(row.split(maxsplit=114)[114], sep=' ') for row in raw.splitlines()]
            assert all(len(props) == 2 + 7*props[1] for props in boxes)
        return names.decode().split(), a, a, boxes
    # Keep position, feet and hands on the same solved path. Warp the clock
    # before interpolation, never blend different foot supports independently.
    x = np.arange(frames, dtype=float)
    if kind == 0:
        step = 8 * 30 / speed
        start = np.floor(x / step) * step
        start[start == 5 * step] = 4 * step
        phase = (x - start) / step
        phase = np.where(phase < .875, phase * .75 / .875, .75 + 2 * (phase - .875))
        x = np.where((start == 0) | (start == 4 * step) | (start == 9 * step) | (start == 10 * step), x, start + step * phase)
    elif kind == 1:
        x -= .22 * 30 * np.sin(2 * np.pi * x / frames * (3 if item == 21 else 1))
    q = a[:, 10:].reshape(frames, -1, 4)
    # Quaternion signs can flip while the orientation stays continuous.
    sign = np.where(np.sum(q[1:] * q[:-1], axis=2) < 0, -1, 1)
    q[1:] *= np.cumprod(sign, axis=0)[:, :, None]
    b = np.column_stack([np.interp(x, np.arange(frames), v) for v in a.T])
    # Very short follow-through on hair and wrists, never on a supporting hand.
    rot = b[:, 10:].reshape(frames, -1, 4)
    for j in ([9, 13] if kind == 1 else []) + [23, 24, 25]:
        delay = max(1, j - 22) if j > 22 else 2
        rot[:, j] = gaussian_filter1d(rot[np.maximum(0, np.arange(frames)-delay), j], 1.4, axis=0)
    assert np.all(np.diff(x) >= 0) and np.all(np.linalg.norm(rot, axis=2) > .8)
    return names.decode().split(), a, b, None


class Figure:
    def __init__(self, ctx):
        with open('assets/figure/woman.vrm', 'rb') as model:
            model.seek(12)
            length, tag = struct.unpack('<II', model.read(8))
            self.doc = d = json.loads(model.read(length))
            model.seek(8, 1)
            self.blob = model.read()
        self.nodes = nodes = d['nodes']
        self.bones = {b['bone']: b['node'] for b in d['extensions']['VRM']['humanoid']['humanBones']}
        self.bones.update({n['name']: i for i, n in enumerate(nodes) if n['name'].startswith('Ponytail')})
        self.local = np.tile(np.eye(4), (len(nodes), 1, 1))
        self.order = []
        def visit(i):
            n = nodes[i]
            assert n.get('rotation', [0,0,0,1]) == [0,0,0,1]
            self.local[i,:3,3] = n.get('translation', [0,0,0])
            for child in n.get('children', []):
                self.order.append((i, child))
                visit(child)
        for i in d['scenes'][0]['nodes']:
            visit(i)
        self.skins = [(s['joints'], self.array(s['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)) for s in d['skins']]
        self.mesh = ctx.program(vertex_shader=(SRC/'figure.vert').read_text(),fragment_shader=(SRC/'figure.frag').read_text())
        self.stage = ctx.program(vertex_shader='''#version 330
        out vec2 xy;
        void main(){xy=vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.;gl_Position=vec4(xy,.999,1.);}''', fragment_shader=(SRC/'stage.frag').read_text())
        self.quad = ctx.vertex_array(self.stage, [])
        self.ctx = ctx
        self.box = ctx.program(vertex_shader='''#version 330
            in vec3 xyz;
            uniform mat4 camera;
            uniform vec3 low, high;
            void main(){gl_Position=camera*vec4(mix(low,high,xyz),1.);}''', fragment_shader='''#version 330
            uniform vec4 paint;
            out vec4 frag;
            void main(){frag=paint;}''')
        corners = np.array([[i & 1, (i >> 1) & 1, i >> 2] for i in range(8)], 'f4')
        faces = np.array([[0,1,3,2],[4,5,7,6],[0,4,6,2],[1,5,7,3],[0,1,5,4],[2,3,7,6]], 'u4')
        self.cube = ctx.vertex_array(self.box, [(ctx.buffer(corners.tobytes()), '3f', 'xyz')],
                                     ctx.buffer(faces[:, [0,1,2,0,2,3]].tobytes()))
        self.parts = []
        self.expressions = []
        textures = {None: ctx.texture((1,1), 4, b'\xff'*4)}
        buffers = {}
        for node in nodes:
            if 'mesh' not in node: continue
            mesh = d['meshes'][node['mesh']]
            for p in mesh['primitives']:
                attrs = p['attributes']
                key = tuple(attrs[k] for k in ('POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'))
                if key not in buffers:
                    values = np.column_stack([self.array(k) for k in key]).astype('f4')
                    buffers[key] = ctx.buffer(values.tobytes())
                    if mesh['name'] == 'Face.baked':
                        def morph(suffix):
                            labels = p['extras']['targetNames']
                            target = next(t for t, label in zip(p['targets'], labels) if label.endswith(suffix))
                            return np.column_stack([self.array(target[k]) for k in ('POSITION', 'NORMAL')])
                        smile = .56 * morph('MTH_Up') + .19 * morph('BRW_Fun')
                        self.expressions.append((buffers[key], values, smile, morph('EYE_Close')))
                index = ctx.buffer(self.array(p['indices']).astype('u4').tobytes())
                vao = ctx.vertex_array(self.mesh, [(buffers[key], '3f 3f 2f 4f 4f', 'position','normal','uv','joints','weights')], index)
                mat = p['material']
                props = d['materials'][mat]['pbrMetallicRoughness']
                tex = props.get('baseColorTexture',{}).get('index')
                if tex not in textures:
                    data = d['images'][d['textures'][tex]['source']]
                    view = d['bufferViews'][data['bufferView']]
                    start = view.get('byteOffset',0)
                    image = Image.open(io.BytesIO(self.blob[start:start+view['byteLength']])).convert('RGBA')
                    texture = ctx.texture(image.size, 4, image.tobytes())
                    texture.build_mipmaps()
                    textures[tex] = texture
                self.parts.append((mesh['name'],node['skin'],mat,tuple(props['baseColorFactor'][:3]),textures[tex],vao))

        if any(node.get('name') == 'Lotus' for node in nodes):
            return  # The production rig already carries its own comb.
        hair = next(node['skin'] for node in nodes if node.get('name') == 'Hair001')
        verts, triangles = comb(d['skins'][hair]['joints'].index(self.bones['head']))
        vao = ctx.vertex_array(self.mesh, [(ctx.buffer(verts.tobytes()), '3f 3f 2f 4f 4f',
                                'position', 'normal', 'uv', 'joints', 'weights')], ctx.buffer(triangles.tobytes()))
        self.parts.append(('Lotus', hair, 23, (1., 1., 1.), textures[None], vao))

    def array(self, index):
        a = self.doc['accessors'][index]
        view = self.doc['bufferViews'][a['bufferView']]
        offset = view.get('byteOffset',0)+a.get('byteOffset',0)
        width = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        dtype = np.dtype({5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']])
        return np.ndarray((a['count'], width),dtype,self.blob,offset,(view.get('byteStride',width*dtype.itemsize),dtype.itemsize))

    def equipment(self, props, camera):
        opacity, count = props[:2]
        if not count or opacity <= 0: return
        self.box['camera'].write(camera)
        self.ctx.enable(gl.BLEND)
        self.ctx.blend_func = gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA
        for box in props[2:].reshape(int(count), 7):
            self.box['low'].value = tuple(box[:3])
            self.box['high'].value = tuple(box[3:6])
            rgb = int(box[6])
            self.box['paint'].value = ((rgb >> 16)/255, ((rgb >> 8) & 255)/255, (rgb & 255)/255, opacity)
            self.cube.render()
        self.ctx.disable(gl.BLEND)

    def draw(self, kind, names, pose, reference, proposed, seconds, portrait, props=None):
        # The model supplies separate lip, brow and eyelid shapes. Avoid closing
        # the eyes on a fixed metronome or disturbing the underlying head pose.
        t = seconds % 8
        blink = max(np.exp(-((t - at) / .092)**2) for at in (2.2, 6.8))
        for buffer, neutral, smile, close in self.expressions:
            face = neutral.copy()
            if proposed:
                face[:, :6] += smile * (.87 + .13 * np.cos(t * np.pi / 2)) + close * blink
            buffer.write(face.tobytes())
        tree = self.local.copy()
        tree[[self.bones[n] for n in names],:3,:3] = Rotation.from_quat(pose[10:].reshape(-1,4)).as_matrix()
        transform = np.diag([-pose[3],pose[3],-pose[3],1.])
        transform[:3,3] = pose[:3]
        if kind == 1:
            transform[0] *= -1
            transform[0,3] += 2 * reference[6]
        for root in self.doc['scenes'][0]['nodes']:
            tree[root] = transform @ tree[root]
        for parent, child in self.order:
            tree[child] = tree[parent] @ tree[child]
        yaw, tilt, x, z, height, offset = reference[4:10]
        if portrait:
            yaw, tilt = .91 * np.sin(t * np.pi / 4), .065
            height = .55
        eye = np.array([np.sin(yaw)*np.cos(tilt),np.sin(tilt),np.cos(yaw)*np.cos(tilt)])
        right = np.array([np.cos(yaw),0,-np.sin(yaw)])
        up = np.cross(eye,right)
        center = np.array([x,0,z]) + up * offset
        if portrait:
            center = tree[self.bones['head'], :3, 3] + np.array([0., .034, -.02])
        camera = np.eye(4)
        camera[:3,:3] = [right*2/(height*1.2),up*2/height,-eye*.25]
        camera[:3,3] = -camera[:3,:3] @ center
        s, m = self.stage, self.mesh
        s['rightAxis'].value, s['upAxis'].value, s['center'].value = tuple(right),tuple(up),tuple(center)
        s['eye'].value = m['eye'].value = tuple(eye)
        s['height'].value, s['yoga'].value = height, kind == 0
        s['proposed'].value = m['proposed'].value = proposed
        targets = ['leftFoot','rightFoot','leftToes','rightToes','leftHand','rightHand']
        s['contacts'].write(tree[[self.bones[k] for k in targets],:3,3].astype('f4').tobytes())
        self.quad.render(vertices=3)
        projection = camera.T.astype('f4').tobytes()
        if props is not None: self.equipment(props, projection)
        m['camera'].write(projection)
        hidden = {'PracticeSkirt','PracticeTrainingBody'} if kind == 1 else {'Body.baked','PracticeClothing','PracticeSkirt','PracticeWrapFacings','PracticeTaiChiTrousers'}
        active = None
        for name, index, mat, tint, texture, vao in self.parts:
            if name in hidden or (name == 'Lotus' and not proposed): continue
            if active != index:
                joints, inverse = self.skins[index]
                palette = np.zeros((124,4,4),'f4')
                palette[:len(joints)] = (tree[joints] @ inverse).transpose(0,2,1)
                m['bones'].write(palette.tobytes())
                active = index
            m['material'].value, m['tint'].value = mat,tint
            texture.use()
            vao.render()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--stills',action='store_true')
    parser.add_argument('--sun-baseline', type=Path)
    parser.add_argument('--workout-baseline', type=Path)
    parser.add_argument('--squat-baseline', type=Path)
    parser.add_argument('--device',type=int,default=0)
    parser.add_argument('clips',nargs='*')
    args = parser.parse_args()
    ctx = gl.create_standalone_context(backend='egl',device_index=args.device)
    ctx.enable(gl.DEPTH_TEST)
    ctx.depth_func = '<='
    model = Figure(ctx)
    fbo = ctx.simple_framebuffer((W*2,H),components=3,samples=4)
    screen = ctx.simple_framebuffer((W*2,H),components=3)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, kind, item, duration, speed in CLIPS:
        if args.clips and name not in args.clips: continue
        names, poses, improved, boxes = choreography(kind,item,duration,speed)
        if name == 'portrait':
            # Loop within the standing hold, keeping both hands in prayer.
            hold = np.rint(50 + 93 * (1 - np.cos(np.arange(len(poses)) * 2*np.pi/len(poses)))).astype(int)
            poses, improved = poses[hold], improved[hold]
        if kind in (2, 3) and args.workout_baseline:
            source = 3 if kind == 3 else 4
            poses = np.load(args.workout_baseline / f'original-{source}-{item}.npy')
            if kind == 2: poses = poses[:len(improved)]
            assert poses.shape == improved.shape
        if name == 'squat' and args.squat_baseline:
            poses = np.loadtxt(args.squat_baseline, skiprows=1, max_rows=len(poses))
            assert poses.shape == improved.shape
        if name == 'sun' and args.sun_baseline:
            baseline = np.loadtxt(args.sun_baseline, skiprows=1)
            assert baseline.shape == poses.shape
            poses = baseline
        if args.stills:
            frames = [int(len(poses) * u) for u in (.105,.3,.57,.84)]
            if name == 'portrait': frames = [0, 33, 60, 66, 180]
            if name == 'sun': frames = range(960, 1141, 9)
        else:
            frames = range(len(poses))
            encoder = subprocess.Popen(['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{2*W}x{H}','-r','30','-i','-','-vf','vflip','-threads','2','-c:v','libx264','-preset','veryfast' if kind == 3 else 'medium','-crf','16','-g','15','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/f'.{name}.tmp.mp4')],stdin=subprocess.PIPE)
        try:
            for i in frames:
                if kind == 3 and i % 900 == 0: print(name, i, '/', len(poses), flush=True)
                fbo.use()
                fbo.clear()
                for side, track in enumerate((poses,improved)):
                    ctx.viewport = (W*side,0,W,H)
                    model.draw(kind,names,track[i],poses[i],bool(side),i/30,name == 'portrait',
                               boxes[i] if boxes is not None else None)
                ctx.copy_framebuffer(screen,fbo)
                raw = screen.read(components=3)
                if args.stills:
                    Image.frombytes('RGB',(2*W,H),raw).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(f'build/movement/{name}-{i}.png')
                else:
                    encoder.stdin.write(raw)
        finally:
            if not args.stills:
                encoder.stdin.close()
                if encoder.wait(): raise RuntimeError(name)
        if not args.stills:
            (OUT/f'.{name}.tmp.mp4').replace(OUT/f'{name}.mp4')
        print(name,len(frames),flush=True)

if __name__ == '__main__':
    main()
