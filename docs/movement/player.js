// The private review runs directly from disk. Only load the selected timeline.
import { Matrix4, Vector3, Quaternion, BoxGeometry } from 'three';
import vertex from './figure.vert';
import fragment from './figure.frag';
import stage from './stage.frag';

async function read(key) {
  const tag = document.createElement('script');
  tag.src = `library/${key}.js`;
  try {
    await new Promise((resolve, reject) => {
      tag.onload = resolve;
      tag.onerror = () => reject(new Error(`Could not read ${key}`));
      document.head.append(tag);
    });
    const stream = new Blob([tag.payload]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  } finally { tag.remove(); }
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + source.replace('#version 330', ''));
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const locations = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
    locations[name] = gl.getUniformLocation(p, name);
  }
  return {p, ...locations};
}

async function studio(canvas, boneNames) {
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true});
  if (!gl) throw Error('WebGL 2 is required for the 3D lesson library.');
  const mesh = program(gl, vertex, fragment);
  const backdrop = program(gl, `out vec2 xy;
    void main(){xy=vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.; gl_Position=vec4(xy,.999,1.);}`, stage);
  const box = program(gl, `in vec3 xyz; uniform mat4 camera; uniform vec3 low, high;
    void main(){gl_Position=camera*vec4(mix(low,high,xyz+.5),1.);}`,
    `uniform vec4 paint; out vec4 frag; void main(){frag=paint;}`);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const file = await read('guide');
  const length = new DataView(file).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length)));
  const base = length + 28;
  const nodes = doc.nodes.map(n => ({matrix:new Matrix4(), at:new Vector3(...(n.translation || [0,0,0])), q:new Quaternion()}));
  const order = [];
  function visit(i, parent) {
    order.push([nodes[i], parent]);
    for (const child of doc.nodes[i].children || []) visit(child, nodes[i].matrix);
  }
  const root = new Matrix4();
  for (const i of doc.scenes[0].nodes) visit(i, root);
  const rig = Object.fromEntries(doc.extensions.VRM.humanoid.humanBones.map(b => [b.bone,nodes[b.node]]));
  const joints = boneNames.map(name => rig[name] || nodes[doc.nodes.findIndex(n => n.name === name)]);
  const buffers = new Map();
  function bind(target, data, key) {
    if (!buffers.has(key)) {
      const obj = gl.createBuffer();
      buffers.set(key, obj);
      gl.bindBuffer(target, obj);
      gl.bufferData(target, data, gl.STATIC_DRAW);
    } else gl.bindBuffer(target, buffers.get(key));
  }
  function bytes(view) {return new Uint8Array(file,base+(view.byteOffset || 0),view.byteLength);}
  const textures = await Promise.all([...doc.textures, null].map(async t => {
    let img;
    if (t) {
      const image = doc.images[t.source];
      img = await createImageBitmap(new Blob([bytes(doc.bufferViews[image.bufferView])], {type:image.mimeType}),{colorSpaceConversion:'none'});
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    if (img) {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      img.close();
    } else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }));
  const skins = doc.skins.map(s => {
    const a = doc.accessors[s.inverseBindMatrices];
    const v = doc.bufferViews[a.bufferView];
    const data = new Float32Array(file, base+(v.byteOffset || 0)+(a.byteOffset || 0),16*a.count);
    return {palette:new Float32Array(16*a.count), bones:s.joints.map((i,j) => [nodes[i].matrix, new Matrix4().fromArray(data,16*j)])};
  });
  const parts = [];
  for (const node of doc.nodes) {
    if (node.mesh === undefined) continue;
    const model = doc.meshes[node.mesh];
    for (const p of model.primitives) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      for (const [key, attr, size] of [['position','POSITION',3],['normal','NORMAL',3],['uv','TEXCOORD_0',2],['joints','JOINTS_0',4],['weights','WEIGHTS_0',4]]) {
        const a = doc.accessors[p.attributes[attr]], v = doc.bufferViews[a.bufferView];
        bind(gl.ARRAY_BUFFER,bytes(v),a.bufferView);
        const index = gl.getAttribLocation(mesh.p,key);
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index,size,a.componentType,!!a.normalized,v.byteStride || 0,a.byteOffset || 0);
      }
      const indices = doc.accessors[p.indices];
      bind(gl.ELEMENT_ARRAY_BUFFER,bytes(doc.bufferViews[indices.bufferView]),indices.bufferView);
      const mat = doc.materials[p.material].pbrMetallicRoughness;
      parts.push({name:model.name,skin:skins[node.skin],vao,indices,mat:p.material,tint:mat.baseColorFactor.slice(0,3),texture:textures[mat.baseColorTexture?.index ?? doc.textures.length]});
    }
  }
  const cube = new BoxGeometry(), boxArray = gl.createVertexArray();
  gl.bindVertexArray(boxArray);
  bind(gl.ARRAY_BUFFER,cube.attributes.position.array,'cube');
  const xyz = gl.getAttribLocation(box.p,'xyz');
  gl.enableVertexAttribArray(xyz);
  gl.vertexAttribPointer(xyz,3,gl.FLOAT,false,0,0);
  bind(gl.ELEMENT_ARRAY_BUFFER,cube.index.array,'cube-index');
  const hidden = [new Set(['Body.baked','PracticeClothing','PracticeSkirt','PracticeWrapFacings','PracticeTaiChiTrousers']),new Set(['PracticeSkirt','PracticeTrainingBody'])];
  const unit = new Vector3(1,1,1), local = new Matrix4(), camera = new Matrix4();
  const contacts = ['leftFoot','rightFoot','leftToes','rightToes','leftHand','rightHand'].map(name=>rig[name].matrix);
  return (clip,data,frame) => {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const [yaw,tilt,x,z,height,offset] = data.subarray(frame*114+4,frame*114+10);
    const eye = new Vector3(Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt));
    const right = new Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const up = new Vector3().crossVectors(eye,right);
    const center = new Vector3(x,0,z).addScaledVector(up,offset);
    camera.makeScale(2/(height*1.2),2/height,-.25).multiply(local.makeBasis(right,up,eye).transpose()).multiply(local.makeTranslation(-center.x,-center.y,-center.z));
    const props = clip.boxes.findLast(([at])=>at<=frame)?.[1];
    for (let side=0;side<2;side++) {
      gl.viewport(side*720,0,720,600);
      const at = (frame + side*clip.frames)*114, scale = data[at+3];
      root.makeScale(clip.tai ? scale : -scale,scale,-scale).setPosition(clip.tai ? 2*x-data[at] : data[at],data[at+1],data[at+2]);
      joints.forEach((node,i) => node.q.fromArray(data,at+10+4*i).normalize());
      for (const [node,parent] of order) node.matrix.multiplyMatrices(parent,local.compose(node.at,node.q,unit));
      gl.bindVertexArray(null);
      gl.useProgram(backdrop.p);
      for (const [attr,value] of [['rightAxis',right],['upAxis',up],['center',center],['eye',eye]]) gl.uniform3fv(backdrop[attr],value.toArray());
      gl.uniform1f(backdrop.height,height);
      gl.uniform1i(backdrop.proposed,side);
      gl.uniform3fv(backdrop.contacts,contacts.flatMap(m=>m.elements.slice(12,15)));
      gl.drawArrays(gl.TRIANGLES,0,3);
      if (props?.[1]) {
        gl.useProgram(box.p);
        gl.bindVertexArray(boxArray);
        gl.uniformMatrix4fv(box.camera,false,camera.elements);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        for(let i=2;i<props.length;i+=7) {
          const rgb = props[i+6];
          gl.uniform3fv(box.low,props.slice(i,i+3));
          gl.uniform3fv(box.high,props.slice(i+3,i+6));
          gl.uniform4f(box.paint,(rgb>>16)/255,(rgb>>8&255)/255,(rgb&255)/255,props[0]);
          gl.drawElements(gl.TRIANGLES,36,gl.UNSIGNED_SHORT,0);
        }
        gl.disable(gl.BLEND);
      }
      gl.useProgram(mesh.p);
      gl.uniformMatrix4fv(mesh.camera,false,camera.elements);
      gl.uniform3fv(mesh.eye,eye.toArray());
      gl.uniform1i(mesh.proposed,side);
      let active;
      for (const part of parts) {
        if (hidden[+clip.tai].has(part.name)) continue;
        if (part.skin !== active) {
          active = part.skin;
          active.bones.forEach(([joint,inverse],i)=>local.multiplyMatrices(joint,inverse).toArray(active.palette,16*i));
          gl.uniformMatrix4fv(mesh.bones,false,active.palette);
        }
        gl.uniform1i(mesh.material,part.mat);
        gl.uniform3fv(mesh.tint,part.tint);
        gl.bindTexture(gl.TEXTURE_2D,part.texture);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES,part.indices.count,part.indices.componentType,part.indices.byteOffset || 0);
      }
    }
  };
}

let render;
window.loadMotion = async (canvas, clip) => {
  render ??= studio(canvas,window.motionLibrary.bones);
  const [draw,bytes] = await Promise.all([render,read(clip.key)]);
  const data = new Float32Array(bytes);
  if (data.length !== clip.frames*228) throw Error('Incomplete movement data');
  return frame => draw(clip, data, frame);
};
