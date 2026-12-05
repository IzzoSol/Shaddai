// fbx-to-char-glb — Meshy FBX character -> served chars GLB set (body/walk/run/action).
// Pipeline: three FBXLoader parse (Node shims) -> gltf-transform Document -> weld/simplify/webp/quantize/meshopt.
// Output convention matches public/assets/models/chars/*.glb: meters, 24 joints, own-body clips.
// Usage: NAME=leadr OUT_DIR=<dir> node fbx-to-char-glb.mjs   (run from repo root)
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, prune, dedup, textureCompress, quantize, meshopt, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;

globalThis.window = globalThis;
class FakeImg { addEventListener() {} removeEventListener() {} set src(v) {} }
globalThis.document = { createElementNS: () => new FakeImg(), createElement: () => new FakeImg() };
const captured = [];
URL.createObjectURL = (blob) => { captured.push(blob); return 'blob:captured-' + captured.length; };
const NM = path.resolve('tools/ual/node_modules');
const T = await import(pathToFileURL(NM + '/three/build/three.module.js').href);
const { FBXLoader } = await import(pathToFileURL(NM + '/three/examples/jsm/loaders/FBXLoader.js').href);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const NAME = process.env.NAME || 'leadr';
const OUT = process.env.OUT_DIR || 'public/assets/models/chars';
const MAXTRIS = +(process.env.MAXTRIS || 30000);
const SRC = `fal-assets/characters/${NAME}`;
fs.mkdirSync(OUT, { recursive: true });

async function parseFBX(file) {
  captured.length = 0;
  const buf = fs.readFileSync(file);
  const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  obj.updateMatrixWorld(true);
  let mesh = null;
  obj.traverse(o => { if (o.isSkinnedMesh) mesh = o; });
  if (!mesh) throw new Error('no skinned mesh in ' + file);
  const tex = captured.length ? Buffer.from(await captured[0].arrayBuffer()) : null;
  return { obj, mesh, skeleton: mesh.skeleton, animations: obj.animations || [], tex };
}

// Build skeleton nodes (meters) mirroring the three hierarchy exactly: bone-local TRS
// (animation tracks are bone-local) + non-bone ancestor chain (e.g. Armature axis conversion).
function buildSkeleton(doc, buf, skeleton) {
  const bones = skeleton.bones;
  const boneSet = new Set(bones);
  const nodes = new Map();
  const nodeFor = (o) => {
    if (nodes.has(o)) return nodes.get(o);
    const n = doc.createNode(o.name || 'node');
    n.setTranslation([o.position.x * 0.01, o.position.y * 0.01, o.position.z * 0.01]);
    n.setRotation([o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w]);
    n.setScale([o.scale.x, o.scale.y, o.scale.z]);
    nodes.set(o, n);
    return n;
  };
  const byName = new Map();
  for (const b of bones) { const n = nodeFor(b); byName.set(b.name, n); }
  let armature = null;
  for (const b of bones) {
    let child = nodeFor(b), p = b.parent;
    while (p && p.parent) { // stop below the FBX root group
      const pn = nodeFor(p);
      if (!pn.listChildren().includes(child)) pn.addChild(child);
      child = pn; p = p.parent;
    }
    if (child !== nodeFor(b)) armature = child;
  }
  if (!armature) { armature = doc.createNode('Armature'); for (const b of bones) if (!boneSet.has(b.parent)) armature.addChild(nodeFor(b)); }
  // IBMs: three boneInverses are inverse(bone world) in cm; meters: rotation same, translation x0.01
  const ibmArr = new Float32Array(bones.length * 16);
  skeleton.boneInverses.forEach((m, i) => { const e = m.elements; for (let k = 0; k < 16; k++) ibmArr[i * 16 + k] = e[k]; ibmArr[i * 16 + 12] *= 0.01; ibmArr[i * 16 + 13] *= 0.01; ibmArr[i * 16 + 14] *= 0.01; });
  const ibm = doc.createAccessor().setArray(ibmArr).setType('MAT4').setBuffer(buf);
  const skin = doc.createSkin().setInverseBindMatrices(ibm);
  for (const b of bones) skin.addJoint(byName.get(b.name));
  return { nodes: byName, armature, skin, bones };
}

function addClip(doc, buf, nodes, clip) {
  const name = clip.name.replace(/^Armature\|Armature\|/, 'Armature|');
  const anim = doc.createAnimation(name);
  let ch = 0;
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const node = nodes.get(tr.name.slice(0, dot));
    const prop = tr.name.slice(dot + 1);
    if (!node) continue;
    const pathMap = { position: 'translation', quaternion: 'rotation', scale: 'scale' };
    if (!pathMap[prop]) continue;
    const vals = new Float32Array(tr.values);
    if (prop === 'position') for (let i = 0; i < vals.length; i++) vals[i] *= 0.01;
    const inp = doc.createAccessor().setArray(new Float32Array(tr.times)).setType('SCALAR').setBuffer(buf);
    const out = doc.createAccessor().setArray(vals).setType(prop === 'quaternion' ? 'VEC4' : 'VEC3').setBuffer(buf);
    const smp = doc.createAnimationSampler().setInput(inp).setOutput(out).setInterpolation('LINEAR');
    anim.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(pathMap[prop]).setSampler(smp));
    ch++;
  }
  return { name, channels: ch, dur: clip.duration };
}

function bodyPrimitive(doc, buf, mesh, jointIndexByBone) {
  const g = mesh.geometry;
  const pos = new Float32Array(g.attributes.position.array); for (let i = 0; i < pos.length; i++) pos[i] *= 0.01;
  const prim = doc.createPrimitive().setMode(4);
  prim.setAttribute('POSITION', doc.createAccessor().setArray(pos).setType('VEC3').setBuffer(buf));
  prim.setAttribute('NORMAL', doc.createAccessor().setArray(new Float32Array(g.attributes.normal.array)).setType('VEC3').setBuffer(buf));
  const uv = new Float32Array(g.attributes.uv.array); for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]; // FBX UV origin is bottom-left; glTF is top-left
  prim.setAttribute('TEXCOORD_0', doc.createAccessor().setArray(uv).setType('VEC2').setBuffer(buf));
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const joints = new Uint16Array(si.count * 4), weights = new Float32Array(sw.count * 4);
  const bones = mesh.skeleton.bones;
  for (let i = 0; i < si.count; i++) {
    for (let k = 0; k < 4; k++) { joints[i * 4 + k] = jointIndexByBone.get(bones[si.getComponent(i, k)]); weights[i * 4 + k] = sw.getComponent(i, k); }
    // renormalize (FBXLoader may drop >4 influences)
    const s = weights[i * 4] + weights[i * 4 + 1] + weights[i * 4 + 2] + weights[i * 4 + 3];
    if (s > 1e-6) for (let k = 0; k < 4; k++) weights[i * 4 + k] /= s; else weights[i * 4] = 1;
  }
  prim.setAttribute('JOINTS_0', doc.createAccessor().setArray(joints).setType('VEC4').setBuffer(buf));
  prim.setAttribute('WEIGHTS_0', doc.createAccessor().setArray(weights).setType('VEC4').setBuffer(buf));
  const n = g.attributes.position.count;
  const idx = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
  prim.setIndices(doc.createAccessor().setArray(idx).setType('SCALAR').setBuffer(buf));
  return prim;
}

async function finish(doc, outFile, { simplifyTo = 0 } = {}) {
  const trisOf = () => { let t = 0; doc.getRoot().listMeshes().forEach(m => m.listPrimitives().forEach(p => { const i = p.getIndices(); t += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; })); return Math.round(t); };
  await doc.transform(weld());
  const t0 = trisOf();
  if (simplifyTo && t0 > simplifyTo) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: simplifyTo / t0, error: 0.01, lockBorder: true }));
  }
  await doc.transform(prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 84 }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(outFile, doc);
  return { trisBefore: t0, trisAfter: trisOf(), bytes: fs.statSync(outFile).size };
}

async function buildBody(fbxFile, outFile, { simplifyTo = MAXTRIS } = {}) {
  const { mesh, skeleton, animations, tex } = await parseFBX(fbxFile);
  const doc = new Document();
  const buf = doc.createBuffer();
  const { nodes, armature, skin, bones } = buildSkeleton(doc, buf, skeleton);
  const jointIndexByBone = new Map(bones.map((b, i) => [b, i]));
  const prim = bodyPrimitive(doc, buf, mesh, jointIndexByBone);
  if (tex) {
    const texture = doc.createTexture('texture_0').setImage(tex).setMimeType('image/png');
    const mat = doc.createMaterial('Material_1').setBaseColorTexture(texture).setEmissiveTexture(texture).setEmissiveFactor([1, 1, 1]).setMetallicFactor(1).setRoughnessFactor(1).setDoubleSided(true);
    prim.setMaterial(mat);
  }
  const meshNode = doc.createNode(mesh.name || 'char1').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin);
  const scene = doc.createScene();
  scene.addChild(armature); scene.addChild(meshNode);
  const clipInfo = animations.length ? addClip(doc, buf, nodes, animations[0]) : null;
  const fin = await finish(doc, outFile, { simplifyTo });
  return { clipInfo, bones: bones.length, ...fin };
}

async function buildArmature(fbxFile, outFile) {
  const { skeleton, animations } = await parseFBX(fbxFile);
  const doc = new Document();
  const buf = doc.createBuffer();
  const { nodes, armature, skin, bones } = buildSkeleton(doc, buf, skeleton);
  // placeholder mesh from the Meshy *_armature.glb when present (rescaled cm->m, joints remapped by name)
  const armGlb = `${SRC}/${NAME}-walking_armature.glb`;
  let prim = null;
  if (fs.existsSync(armGlb)) {
    const src = await io.read(armGlb);
    const sp = src.getRoot().listMeshes()[0].listPrimitives()[0];
    const get = (sem) => { const a = sp.getAttribute(sem); const arr = new Float32Array(a.getCount() * a.getElementSize()); const v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); arr.set(v.slice(0, a.getElementSize()), i * a.getElementSize()); } return arr; };
    const pos = get('POSITION'); for (let i = 0; i < pos.length; i++) pos[i] *= 0.01;
    const srcJoints = src.getRoot().listSkins()[0].listJoints().map(j => j.getName());
    const sj = sp.getAttribute('JOINTS_0'), sw = sp.getAttribute('WEIGHTS_0');
    const joints = new Uint16Array(sj.getCount() * 4); const v = [];
    for (let i = 0; i < sj.getCount(); i++) { sj.getElement(i, v); for (let k = 0; k < 4; k++) joints[i * 4 + k] = bones.findIndex(b => b.name === srcJoints[v[k]]); }
    prim = doc.createPrimitive().setMode(4);
    prim.setAttribute('POSITION', doc.createAccessor().setArray(pos).setType('VEC3').setBuffer(buf));
    prim.setAttribute('JOINTS_0', doc.createAccessor().setArray(joints).setType('VEC4').setBuffer(buf));
    prim.setAttribute('WEIGHTS_0', doc.createAccessor().setArray(get('WEIGHTS_0')).setType('VEC4').setBuffer(buf));
    const si = sp.getIndices(); const idx = new Uint32Array(si.getCount()); for (let i = 0; i < si.getCount(); i++) idx[i] = si.getScalar(i);
    prim.setIndices(doc.createAccessor().setArray(idx).setType('SCALAR').setBuffer(buf));
  } else {
    prim = doc.createPrimitive().setMode(4);
    prim.setAttribute('POSITION', doc.createAccessor().setArray(new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0])).setType('VEC3').setBuffer(buf));
    prim.setAttribute('JOINTS_0', doc.createAccessor().setArray(new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).setType('VEC4').setBuffer(buf));
    prim.setAttribute('WEIGHTS_0', doc.createAccessor().setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])).setType('VEC4').setBuffer(buf));
    prim.setIndices(doc.createAccessor().setArray(new Uint32Array([0, 1, 2])).setType('SCALAR').setBuffer(buf));
  }
  const meshNode = doc.createNode('Armature_mesh').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin);
  armature.addChild(meshNode);
  const scene = doc.createScene(); scene.addChild(armature);
  const clipInfo = animations.length ? addClip(doc, buf, nodes, animations[0]) : null;
  const fin = await finish(doc, outFile, {});
  return { clipInfo, bones: bones.length, ...fin };
}

const jobs = [
  ['body', () => buildBody(`${SRC}/${NAME}-walking.fbx`, `${OUT}/${NAME}.glb`)],
  ['walk', () => buildArmature(`${SRC}/${NAME}-walking.fbx`, `${OUT}/${NAME}-walk.glb`)],
  ['run', () => buildArmature(`${SRC}/${NAME}-running.fbx`, `${OUT}/${NAME}-run.glb`)],
  ['action', () => buildBody(`${SRC}/${NAME}-action.fbx`, `${OUT}/${NAME}-action.glb`, { simplifyTo: 0 })],
];
for (const [label, fn] of jobs) {
  const fbx = label === 'body' || label === 'walk' ? `${SRC}/${NAME}-walking.fbx` : label === 'run' ? `${SRC}/${NAME}-running.fbx` : `${SRC}/${NAME}-action.fbx`;
  if (!fs.existsSync(fbx)) { console.log(label, 'SKIP missing', fbx); continue; }
  const r = await fn();
  console.log(label, JSON.stringify(r));
}
