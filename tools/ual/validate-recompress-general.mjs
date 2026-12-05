// tools/ual/validate-recompress-general.mjs — prove a recompressed GLB renders identically (2026-11-28).
// Generalizes validate-recompress.mjs beyond skinned bodies: static props/kits, multi-mesh scenes,
// and animation-only libraries. Structural checks (skins, clips, tris, morphs, textures pixel-exact)
// + three.js world-space position equivalence (bind pose, plus first-clip pose when clips exist)
// through the real GLTFLoader+MeshoptDecoder path. Position bound is scale-aware: house quantization
// is 14-bit over the mesh extent, so the bound is max(5mm, one quantization step = extent/16384).
//   node tools/ual/validate-recompress-general.mjs --expect meshopt|quantize|textures <orig> <new> [...]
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

const argv = process.argv.slice(2);
const ei = argv.indexOf('--expect');
const EXPECT = ei >= 0 ? argv[ei + 1] : 'meshopt';
const pairs = argv.filter((a, i) => i !== ei && i !== ei + 1);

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
function maxDeltaPointSet(a, b, cell = 0.05) {
  if (a.length !== b.length) return Infinity;
  if (a.length === 0) return 0;
  const CELL = cell, grid = new Map();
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
async function worldPositions(glbPath, poseTime) {
  const doc = await io.read(glbPath);
  for (const m of doc.getRoot().listMaterials()) {
    m.setBaseColorTexture(null); m.setMetallicRoughnessTexture(null); m.setNormalTexture(null);
    m.setEmissiveTexture(null); m.setOcclusionTexture(null);
  }
  const bin = await io.writeBinary(doc);
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gl = await loader.parseAsync(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), '');
  const scene = gl.scene;
  if (poseTime != null && gl.animations.length) {
    const clip = gl.animations.find(c => c.name === 'idle') || gl.animations[0];
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play(); mixer.update(poseTime);
  }
  scene.updateMatrixWorld(true);
  const chunks = []; let total = 0;
  scene.traverse(o => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    const pos = o.geometry.attributes.position, v = new THREE.Vector3();
    const arr = new Float64Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
      v.applyMatrix4(o.matrixWorld);
      arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
    }
    chunks.push(arr); total += arr.length;
  });
  const out = new Float64Array(total);
  let off = 0; for (const c of chunks) { out.set(c, off); off += c.length; }
  let extent = 0;
  if (total) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < total; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], out[i + k]); mx[k] = Math.max(mx[k], out[i + k]); }
    extent = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  }
  const named = new Map();
  scene.traverse(o => { if (o.name && !named.has(o.name)) { const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); named.set(o.name, [p.x, p.y, p.z]); } });
  return { positions: out, extent, clips: gl.animations.map(c => c.name), named };
}

let allPass = true;
for (let i = 0; i < pairs.length; i += 2) {
  const [fa, fb] = [pairs[i], pairs[i + 1]];
  const checks = [];
  const ok = (name, cond, detail) => checks.push({ name, pass: !!cond, detail });
  const A = await io.read(fa), B = await io.read(fb);
  const ra = A.getRoot(), rb = B.getRoot();

  const ja = ra.listSkins().map(s => s.listJoints().map(n => n.getName()));
  const jb = rb.listSkins().map(s => s.listJoints().map(n => n.getName()));
  ok('skins+joints identical', JSON.stringify(ja) === JSON.stringify(jb), `skins ${ja.length}->${jb.length} joints ${ja[0]?.length ?? 0}->${jb[0]?.length ?? 0}`);

  // gltf-transform may split a multi-primitive mesh into an extra UNNAMED node when primitives need
  // separate quantization volumes; named nodes (hooks, joints, anchors) must all survive by name.
  const countNames = ns => { const m = new Map(); for (const n of ns) if (n) m.set(n, (m.get(n) || 0) + 1); return m; };
  const ca = countNames(ra.listNodes().map(n => n.getName())), cb = countNames(rb.listNodes().map(n => n.getName()));
  let namesOk = ca.size === cb.size;
  for (const [k, v] of ca) if (cb.get(k) !== v) namesOk = false;
  ok('named nodes preserved', namesOk, `${ca.size} named nodes (${ra.listNodes().length} -> ${rb.listNodes().length} total)`);

  const prims = d => d.getRoot().listMeshes().flatMap(m => m.listPrimitives());
  const pa = prims(A), pb = prims(B);
  const tris = ps => ps.reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : p.getAttribute('POSITION').getCount() / 3), 0);
  const verts = ps => ps.reduce((s, p) => s + p.getAttribute('POSITION').getCount(), 0);
  ok('primitives equal', pa.length === pb.length, `${pa.length} -> ${pb.length}`);
  ok('triangles equal', tris(pa) === tris(pb), `${tris(pa)} -> ${tris(pb)}`);
  ok('vertices equal', verts(pa) === verts(pb), `${verts(pa)} -> ${verts(pb)}`);
  const morphs = ps => ps.reduce((s, p) => s + p.listTargets().length, 0);
  ok('morph targets equal', morphs(pa) === morphs(pb), `${morphs(pa)} -> ${morphs(pb)}`);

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
  ok('animation translations within quantization', trD <= 0.5, `max delta ${trD.toExponential(2)} (source units)`);

  const ta = ra.listTextures(), tb = rb.listTextures();
  let texOk = ta.length === tb.length, texDetail = `${ta.length} textures`;
  for (let k = 0; k < Math.min(ta.length, tb.length); k++) {
    const ia = Buffer.from(ta[k].getImage()), ib = Buffer.from(tb[k].getImage());
    const ma = await sharp(ia).metadata(), mb = await sharp(ib).metadata();
    if (ma.width !== mb.width || ma.height !== mb.height) { texOk = false; texDetail = `dims ${ma.width}x${ma.height} -> ${mb.width}x${mb.height}`; continue; }
    const same = (await sharp(ia).ensureAlpha().raw().toBuffer()).equals(await sharp(ib).ensureAlpha().raw().toBuffer());
    if (!same) { texOk = false; texDetail = `pixels differ ${ma.format}->${mb.format}`; }
    else texDetail = `${ma.format}->${mb.format} ${ma.width}x${ma.height} pixels exact`;
  }
  ok('textures pixel-exact at full res', texOk, texDetail);

  const extB = rb.listExtensionsUsed().map(e => e.extensionName);
  if (EXPECT === 'meshopt') ok('meshopt present (+quantization when geometry exists)', extB.includes('EXT_meshopt_compression') && (pa.length === 0 || extB.includes('KHR_mesh_quantization')), extB.join(','));
  else if (EXPECT === 'quantize') ok('quantization present, no meshopt', extB.includes('KHR_mesh_quantization') && !extB.includes('EXT_meshopt_compression'), extB.join(','));
  else ok('no new geometry extensions (textures mode)', !extB.includes('EXT_meshopt_compression') || ra.listExtensionsUsed().some(e => e.extensionName === 'EXT_meshopt_compression'), extB.join(','));

  if (pa.length) {
    const bindA = await worldPositions(fa, null), bindB = await worldPositions(fb, null);
    const bindBound = Math.max(0.005, bindA.extent / 16384);
    const bindD = maxDeltaPointSet(bindA.positions, bindB.positions, Math.max(0.05, bindA.extent / 8192));
    ok('bind-pose positions match (three.js)', bindD <= bindBound, `max delta ${bindD.toExponential(2)} bound ${bindBound.toExponential(2)} extent ${bindA.extent.toFixed(2)} verts ${bindA.positions.length / 3}`);
    // Compare only true glTF node names from the original document (three.js auto-names
    // per-primitive meshes <mesh>_<i>; their origins legitimately move to the dequantization node).
    let nodeD = 0, nodeMissing = 0;
    for (const name of ca.keys()) {
      const p = bindA.named.get(name), q = bindB.named.get(name);
      if (!p || !q) { nodeMissing++; continue; }
      nodeD = Math.max(nodeD, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }
    ok('named node world positions match', nodeMissing === 0 && nodeD <= bindBound, `max delta ${nodeD.toExponential(2)} missing ${nodeMissing}`);
    if (aa.length) {
      const poseA = await worldPositions(fa, 0.5), poseB = await worldPositions(fb, 0.5);
      const poseBound = Math.max(0.01, bindA.extent / 8192);
      const poseD = maxDeltaPointSet(poseA.positions, poseB.positions, Math.max(0.05, bindA.extent / 4096));
      ok('clip-pose positions match (three.js)', poseD <= poseBound, `max delta ${poseD.toExponential(2)} bound ${poseBound.toExponential(2)}`);
    }
  } else {
    ok('animation-only file (no geometry to compare)', pb.length === 0, 'no primitives either side');
  }

  const pass = checks.every(c => c.pass);
  allPass = allPass && pass;
  console.log(`\n${fb.split('/').pop()} [${EXPECT}]: ${pass ? 'PASS' : 'FAIL'}`);
  for (const c of checks) console.log(`  ${c.pass ? 'ok ' : 'BAD'} ${c.name} ${c.detail}`);
}
console.log(allPass ? '\nALL PASS' : '\nSOME FAILED');
process.exit(allPass ? 0 : 1);
