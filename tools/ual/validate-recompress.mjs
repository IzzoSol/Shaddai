// tools/ual/validate-recompress.mjs — prove a recompressed body GLB renders identically (2026-11-27).
// Structural checks (skins, clips, tris, textures pixel-exact) + three.js skinning equivalence:
// bind-pose and idle-pose skinned world positions, original vs recompressed, through the real GLTFLoader+MeshoptDecoder path.
//   node tools/ual/validate-recompress.mjs <orig.glb> <new.glb> [<orig> <new> ...]
import { createRequire } from 'module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const rootRequire = createRequire(new URL('../../package.json', import.meta.url));
const sharp = rootRequire('sharp');
const { NodeIO } = rootRequire('@gltf-transform/core');
const { ALL_EXTENSIONS } = rootRequire('@gltf-transform/extensions');
const { MeshoptDecoder: GTDecoder, MeshoptEncoder } = rootRequire('meshoptimizer');
await GTDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': GTDecoder, 'meshopt.encoder': MeshoptEncoder });

function dequant(acc) {
  const arr = acc.getArray(), ct = acc.getComponentType();
  if (!acc.getNormalized()) return Float64Array.from(arr);
  const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[ct] || 1;
  const out = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) out[i] = arr[i] / max;
  return out;
}
function maxDelta(a, b) {
  if (a.length !== b.length) return Infinity;
  let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
}
// Meshopt reorders vertices, so skinned positions must be compared as point sets via nearest-neighbor
// matching (lexicographic sort pairing is unstable when quantization perturbs near-equal coordinates).
function maxDeltaPointSet(a, b) {
  if (a.length !== b.length) return Infinity;
  const CELL = 0.02, grid = new Map();
  const key = (x, y, z) => x + ',' + y + ',' + z;
  for (let i = 0; i < b.length; i += 3) {
    const k = key(Math.floor(b[i] / CELL), Math.floor(b[i + 1] / CELL), Math.floor(b[i + 2] / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  let m = 0;
  for (let i = 0; i < a.length; i += 3) {
    const cx = Math.floor(a[i] / CELL), cy = Math.floor(a[i + 1] / CELL), cz = Math.floor(a[i + 2] / CELL);
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const cell = grid.get(key(cx + dx, cy + dy, cz + dz));
      if (!cell) continue;
      for (const j of cell) {
        const d = Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2]));
        if (d < best) best = d;
      }
    }
    if (best > m) m = best;
  }
  return m;
}
async function skinnedPositions(glbPath, poseTime) {
  // Strip textures for the Node parse (no DOM image decode); geometry/skin/clips untouched.
  const doc = await io.read(glbPath);
  for (const m of doc.getRoot().listMaterials()) {
    m.setBaseColorTexture(null); m.setMetallicRoughnessTexture(null); m.setNormalTexture(null);
    m.setEmissiveTexture(null); m.setOcclusionTexture(null);
  }
  const bin = await io.writeBinary(doc);
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gl = await loader.parseAsync(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), '');
  const scene = gl.scene;
  let mesh = null;
  scene.traverse(o => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  if (!mesh) throw new Error('no SkinnedMesh in ' + glbPath);
  if (poseTime != null) {
    const clip = gl.animations.find(c => c.name === 'idle') || gl.animations[0];
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play(); mixer.update(poseTime);
  }
  scene.updateMatrixWorld(true); mesh.skeleton.update();
  const pos = mesh.geometry.attributes.position, v = new THREE.Vector3(), out = new Float64Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); mesh.applyBoneTransform(i, v); v.applyMatrix4(mesh.matrixWorld);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  const bones = mesh.skeleton.bones.map(b => { const p = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld); return [b.name, p.x, p.y, p.z]; });
  return { positions: out, bones, clips: gl.animations.map(c => c.name) };
}

let allPass = true;
for (let i = 2; i < process.argv.length; i += 2) {
  const [fa, fb] = [process.argv[i], process.argv[i + 1]];
  const checks = [];
  const ok = (name, cond, detail) => checks.push({ name, pass: !!cond, detail });
  const A = await io.read(fa), B = await io.read(fb);
  const ra = A.getRoot(), rb = B.getRoot();

  const ja = ra.listSkins().map(s => s.listJoints().map(n => n.getName()));
  const jb = rb.listSkins().map(s => s.listJoints().map(n => n.getName()));
  ok('skins+joints identical', JSON.stringify(ja) === JSON.stringify(jb), `joints ${ja[0]?.length}->${jb[0]?.length}`);

  const prims = d => d.getRoot().listMeshes().flatMap(m => m.listPrimitives());
  const pa = prims(A), pb = prims(B);
  const tris = ps => ps.reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : p.getAttribute('POSITION').getCount() / 3), 0);
  ok('triangles equal', tris(pa) === tris(pb), `${tris(pa)} -> ${tris(pb)}`);
  ok('vertices equal', pa[0].getAttribute('POSITION').getCount() === pb[0].getAttribute('POSITION').getCount(),
    `${pa[0].getAttribute('POSITION').getCount()} -> ${pb[0].getAttribute('POSITION').getCount()}`);

  const aa = ra.listAnimations(), ab = rb.listAnimations();
  ok('animation names equal', JSON.stringify(aa.map(a => a.getName())) === JSON.stringify(ab.map(a => a.getName())), `${aa.length} clips`);
  let chOk = true, durD = 0, rotD = 0, trD = 0, inD = 0;
  for (let k = 0; k < aa.length; k++) {
    const ca = aa[k].listChannels(), cb = ab[k].listChannels();
    if (ca.length !== cb.length) chOk = false;
    const byTarget = new Map(cb.map(c => [(c.getTargetNode() ? c.getTargetNode().getName() : '') + '|' + c.getTargetPath(), c]));
    for (const chA of ca) {
      const chB = byTarget.get((chA.getTargetNode() ? chA.getTargetNode().getName() : '') + '|' + chA.getTargetPath());
      if (!chB) { chOk = false; continue; }
      const sa = chA.getSampler(), sb = chB.getSampler();
      inD = Math.max(inD, maxDelta(dequant(sa.getInput()), dequant(sb.getInput())));
      durD = Math.max(durD, Math.abs(sa.getInput().getMax([])[0] - sb.getInput().getMax([])[0]));
      const oa = dequant(sa.getOutput()), ob = dequant(sb.getOutput());
      let d = maxDelta(oa, ob);
      if (chA.getTargetPath() === 'rotation' && d > 1e-3) {
        // Quaternion sign flips (q == -q) are equivalent rotations; measure per-keyframe sign-insensitively.
        d = 0;
        for (let q = 0; q < oa.length; q += 4) {
          let same = 0, flip = 0;
          for (let j = 0; j < 4; j++) { same = Math.max(same, Math.abs(oa[q + j] - ob[q + j])); flip = Math.max(flip, Math.abs(oa[q + j] + ob[q + j])); }
          d = Math.max(d, Math.min(same, flip));
        }
      }
      if (chA.getTargetPath() === 'rotation') rotD = Math.max(rotD, d); else trD = Math.max(trD, d);
    }
  }
  ok('animation channels equal', chOk, '');
  ok('animation durations equal', durD === 0, `max delta ${durD}`);
  ok('animation inputs exact', inD === 0, `max delta ${inD}`);
  ok('animation rotations within int16 quantization', rotD <= 1e-3, `max delta ${rotD.toExponential(2)}`);
  ok('animation translations within quantization', trD <= 0.5, `max delta ${trD.toExponential(2)} (source units; Hips translations are cm-scale, so 0.5 = 5mm)`);

  const ta = ra.listTextures(), tb = rb.listTextures();
  let texOk = ta.length === tb.length, texDetail = `${ta.length} textures`;
  for (let k = 0; k < ta.length; k++) {
    const ia = Buffer.from(ta[k].getImage()), ib = Buffer.from(tb[k].getImage());
    const ma = await sharp(ia).metadata(), mb = await sharp(ib).metadata();
    if (ma.width !== mb.width || ma.height !== mb.height) { texOk = false; texDetail = `dims ${ma.width}x${ma.height} -> ${mb.width}x${mb.height}`; continue; }
    const same = (await sharp(ia).ensureAlpha().raw().toBuffer()).equals(await sharp(ib).ensureAlpha().raw().toBuffer());
    if (!same) { texOk = false; texDetail = `pixels differ ${ma.format}->${mb.format}`; }
    else texDetail = `${ma.format}->${mb.format} ${ma.width}x${ma.height} pixels exact`;
  }
  ok('textures pixel-exact at full res', texOk, texDetail);

  const extB = rb.listExtensionsUsed().map(e => e.extensionName);
  ok('meshopt+quantization present', extB.includes('EXT_meshopt_compression') && extB.includes('KHR_mesh_quantization'), extB.join(','));

  const bindA = await skinnedPositions(fa, null), bindB = await skinnedPositions(fb, null);
  const bindD = maxDeltaPointSet(bindA.positions, bindB.positions);
  ok('bind-pose skinned positions match (three.js)', bindD <= 0.005, `max delta ${bindD.toExponential(2)} m over ${bindA.positions.length / 3} verts (point-set compare; meshopt reorders vertices)`);
  const poseA = await skinnedPositions(fa, 0.5), poseB = await skinnedPositions(fb, 0.5);
  const poseD = maxDeltaPointSet(poseA.positions, poseB.positions);
  ok('idle-pose skinned positions match (three.js)', poseD <= 0.01, `max delta ${poseD.toExponential(2)} m`);
  const boneD = Math.max(...bindA.bones.map((b, k) => Math.hypot(b[1] - bindB.bones[k][1], b[2] - bindB.bones[k][2], b[3] - bindB.bones[k][3])));
  ok('bone world positions match', boneD <= 0.005, `max delta ${boneD.toExponential(2)} m`);

  const pass = checks.every(c => c.pass);
  allPass = allPass && pass;
  console.log(`\n${fb.split('/').pop()}: ${pass ? 'PASS' : 'FAIL'}`);
  for (const c of checks) console.log(`  ${c.pass ? 'ok ' : 'BAD'} ${c.name} ${c.detail}`);
}
console.log(allPass ? '\nALL PASS' : '\nSOME FAILED');
process.exit(allPass ? 0 : 1);
