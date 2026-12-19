// tools/ual/validate-ktx2.mjs — structural + texture-fidelity validation for KTX2/meshopt
// recompressed GLBs (prep for muse/3-ktx2-meshopt, 2026-12-06).
//   node tools/ual/validate-ktx2.mjs <origDir> <outDir>
// Expects in <outDir>: <name>.ktx2.glb (shipped file) and <name>.decomp.glb
// (same file with KTX2 textures decoded back to PNG via `gltf-transform ktxdecompress`,
// for pixel comparison — sharp cannot read KTX2 directly).
// Checks per file: meshes/primitives/triangles/vertices/skins/animations/materials/
// textures equal; three.js (GLTFLoader + MeshoptDecoder, textures stripped) bounding
// box within 2mm of the original; KHR_texture_basisu + EXT_meshopt_compression +
// KHR_mesh_quantization present on the shipped file (basisu only when the file has
// textures). Texture fidelity (ETC1S/UASTC are lossy by design) is REPORTED per
// texture — mean abs diff, max diff, % pixels >10, PSNR — not gated.
// Exit 0 only if every structural check passes.
//   node tools/ual/validate-ktx2.mjs <origDir> <outDir>
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder as GTDecoder, MeshoptEncoder as GTEncoder } from 'meshoptimizer';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

await GTDecoder.ready; await GTEncoder.ready;
const rootRequire = createRequire(new URL('../../package.json', import.meta.url));
const sharp = rootRequire('sharp');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': GTDecoder, 'meshopt.encoder': GTEncoder });

const [origDir, outDir] = process.argv.slice(2);
if (!origDir || !outDir) { console.error('usage: node tools/ual/validate-ktx2.mjs <origDir> <outDir>'); process.exit(2); }
let checks = 0, passed = 0;
const ok = (name, cond, detail = '') => { checks++; if (cond) passed++; console.log(`  ${cond ? 'ok ' : 'BAD'} ${name} ${detail}`); };

function meshStats(root) {
  let tris = 0, verts = 0, prims = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    prims++;
    const pos = p.getAttribute('POSITION');
    const idx = p.getIndices();
    verts += pos ? pos.getCount() : 0;
    tris += idx ? idx.getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
  }
  return { meshes: root.listMeshes().length, prims, tris, verts };
}

// Bounding box through the real three.js load path (GLTFLoader + MeshoptDecoder),
// textures stripped (no DOM image decode in Node) — this is what actually renders.
async function threeBBox(glbPath) {
  const doc = await io.read(glbPath);
  for (const m of doc.getRoot().listMaterials()) {
    m.setBaseColorTexture(null); m.setMetallicRoughnessTexture(null); m.setNormalTexture(null);
    m.setEmissiveTexture(null); m.setOcclusionTexture(null);
  }
  const bin = await io.writeBinary(doc);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gl = await loader.parseAsync(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), '');
  const box = new THREE.Box3();
  gl.scene.traverse(o => { if (o.isMesh || o.isSkinnedMesh) { o.updateWorldMatrix(true, false); box.expandByObject(o); } });
  return box;
}

for (const f of readdirSync(origDir).sort()) {
  if (!f.endsWith('.glb')) continue;
  const name = f.slice(0, -4);
  const orig = await io.read(join(origDir, f));
  const conv = await io.read(join(outDir, name + '.ktx2.glb'));
  const decomp = await io.read(join(outDir, name + '.decomp.glb'));
  const ro = orig.getRoot(), rc = conv.getRoot(), rd = decomp.getRoot();
  const so = meshStats(ro), sc = meshStats(rc);
  const extC = rc.listExtensionsUsed().map(e => e.extensionName);
  const sizeO = statSync(join(origDir, f)).size, sizeC = statSync(join(outDir, name + '.ktx2.glb')).size;
  console.log(`\n== ${name}: ${sizeO} -> ${sizeC} bytes (${((1 - sizeC / sizeO) * 100).toFixed(1)}% smaller)`);
  ok('meshes equal', so.meshes === sc.meshes, `${so.meshes}->${sc.meshes}`);
  ok('primitives equal', so.prims === sc.prims, `${so.prims}->${sc.prims}`);
  ok('triangles equal', so.tris === sc.tris, `${so.tris}->${sc.tris}`);
  ok('vertices equal', so.verts === sc.verts, `${so.verts}->${sc.verts}`);
  ok('skins equal', ro.listSkins().length === rc.listSkins().length, `${ro.listSkins().length}->${rc.listSkins().length}`);
  ok('animations equal', ro.listAnimations().length === rc.listAnimations().length, `${ro.listAnimations().length}->${rc.listAnimations().length}`);
  ok('materials equal', ro.listMaterials().length === rc.listMaterials().length, `${ro.listMaterials().length}->${rc.listMaterials().length}`);
  ok('texture count equal', ro.listTextures().length === rc.listTextures().length, `${ro.listTextures().length}->${rc.listTextures().length}`);
  ok('KHR_texture_basisu present', ro.listTextures().length === 0 || extC.includes('KHR_texture_basisu'), extC.join(','));
  ok('EXT_meshopt_compression present', extC.includes('EXT_meshopt_compression'), extC.join(','));
  ok('KHR_mesh_quantization present', extC.includes('KHR_mesh_quantization'), extC.join(','));
  const bo = await threeBBox(join(origDir, f)), bc = await threeBBox(join(outDir, name + '.ktx2.glb'));
  const bboxD = Math.max(...bo.min.toArray().map((v, i) => Math.abs(v - bc.min.toArray()[i])), ...bo.max.toArray().map((v, i) => Math.abs(v - bc.max.toArray()[i])));
  // int16 quantization error scales with model extent: 1 step = maxExtent/32767.
  // Allow 1.5 steps (floor 2mm for small models like agents).
  const extent = Math.max(...bo.getSize(new THREE.Vector3()).toArray());
  const bboxTol = Math.max(0.002, 1.5 * extent / 32767);
  ok('three.js bbox within tolerance', bboxD <= bboxTol, `max delta ${bboxD.toExponential(2)} m (extent ${extent.toFixed(1)} m, tol ${(bboxTol * 1000).toFixed(1)} mm)`);
  const to = ro.listTextures(), td = rd.listTextures();
  for (let k = 0; k < to.length; k++) {
    const a = Buffer.from(to[k].getImage()), b = Buffer.from(td[k].getImage());
    const ma = await sharp(a).metadata(), mb = await sharp(b).metadata();
    if (ma.width !== mb.width || ma.height !== mb.height) { console.log(`  tex[${k}] DIMS DIFFER ${ma.width}x${ma.height} -> ${mb.width}x${mb.height}`); continue; }
    const ra = await sharp(a).ensureAlpha().raw().toBuffer();
    const rb = await sharp(b).ensureAlpha().raw().toBuffer();
    let sum = 0, max = 0, bad = 0; const n = ra.length;
    let mse = 0;
    for (let i = 0; i < n; i++) { const d = Math.abs(ra[i] - rb[i]); sum += d; if (d > max) max = d; if (d > 10) bad++; }
    for (let i = 0; i < n; i += 4) for (let c = 0; c < 3; c++) { const d = ra[i + c] - rb[i + c]; mse += d * d; }
    mse /= (n / 4 * 3);
    const psnr = mse === 0 ? Infinity : 10 * Math.log10(255 * 255 / mse);
    console.log(`  tex[${k}] ${to[k].getName() || '(unnamed)'} ${ma.format}->${mb.format} ${ma.width}x${ma.height} meanAbsDiff=${(sum / n).toFixed(2)} maxDiff=${max} px>10=${(100 * bad / n).toFixed(2)}% PSNR=${psnr === Infinity ? 'inf' : psnr.toFixed(1)}dB`);
  }
}
console.log(`\nSTRUCTURAL: ${passed}/${checks} passed`);
process.exit(passed === checks ? 0 : 1);
