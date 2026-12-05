// tools/recompress-glbs.mjs — recompress GLBs without visual downgrade (2026-11-28 compression lane).
// Modes:
//   meshopt   lossless WebP (PNG/JPEG only, full res) + dedup + meshopt high, house bits (pos14/nrm10/col16/uv12).
//             Requires a loader with MeshoptDecoder (agentBodyLoader, townsfolk, realm-dress, colosseum, model-viewer).
//   quantize  lossless WebP + dedup + KHR_mesh_quantization at the same house bits, NO meshopt.
//             Loads on every GLTFLoader (quantization is core-supported); for satellite kit loaders without a decoder.
//   textures  lossless WebP only (for files already meshopt+quantized, e.g. canon-v4 PNG textures).
//   meshopt-notex  dedup + meshopt only, textures byte-identical (JPEG sources where lossless WebP grows the file).
// No weld, no simplification, no resize, no lossy step. Writes ONLY to --out <dir>; validate before replacing.
//   node tools/recompress-glbs.mjs --mode meshopt|quantize|textures --out <dir> <file.glb> [...]
import fs from 'fs'; import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, quantize, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const oi = args.indexOf('--out'), mi = args.indexOf('--mode');
if (oi < 0 || !args[oi + 1] || mi < 0 || !['meshopt', 'quantize', 'textures', 'meshopt-notex'].includes(args[mi + 1])) {
  console.error('usage: node tools/recompress-glbs.mjs --mode meshopt|quantize|textures|meshopt-notex --out <dir> <file.glb> [...]'); process.exit(2);
}
const OUT = args[oi + 1], MODE = args[mi + 1];
const files = args.filter((a, i) => i !== oi && i !== oi + 1 && i !== mi && i !== mi + 1);
fs.mkdirSync(OUT, { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const BITS = { quantizePosition: 14, quantizeNormal: 10, quantizeColor: 16, quantizeTexcoord: 12 };
// Column-major mat4 helpers (glTF convention).
function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function invert(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  det = 1 / det;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det,
    (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
    (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det,
    (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
    (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det,
    (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
    (a11 * b07 - a10 * b09 - a13 * b06) * det, (a00 * b09 - a01 * b07 + a03 * b06) * det,
    (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det,
  ];
}

for (const f of files) {
  const before = fs.statSync(f).size;
  const doc = await io.read(f);
  // Record authored node transforms: quantization writes its dequantization transform onto mesh
  // nodes, which would move named nodes (props/hooks) and break consumers that instance geometry
  // relative to a named node (e.g. world-realm-kits inv(node.matrixWorld)). Restore them below.
  const authored = new Map();
  for (const n of doc.getRoot().listNodes()) authored.set(n, { t: n.getTranslation(), r: n.getRotation(), s: n.getScale(), m: n.getMatrix(), mesh: n.getMesh() });
  if (MODE !== 'meshopt-notex') await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', lossless: true, formats: /png|jpeg/ }));
  if (MODE === 'meshopt' || MODE === 'meshopt-notex') await doc.transform(dedup(), meshopt({ encoder: MeshoptEncoder, level: 'high', ...BITS }));
  else if (MODE === 'quantize') await doc.transform(dedup(), quantize({ ...BITS }));
  if (MODE !== 'textures') {
    for (const [n, o] of authored) {
      if (!o.mesh || n.getSkin() || !n.getMesh()) continue;
      const t = n.getTranslation(), r = n.getRotation(), s = n.getScale();
      const flat = [...t, ...r, ...s], orig = [...o.t, ...o.r, ...o.s];
      if (!flat.some((v, i) => Math.abs(v - orig[i]) > 1e-9)) continue;
      // Child carries inv(authored) * quantized so world geometry is unchanged once the
      // named node is restored to its authored transform (quantized transform already
      // incorporates the authored one; applying it raw would double-apply it).
      const child = doc.createNode();
      child.setMatrix(multiply(invert(o.m), n.getMatrix())).setMesh(n.getMesh());
      n.setMesh(null).setTranslation(o.t).setRotation(o.r).setScale(o.s);
      n.addChild(child);
    }
  }
  const out = Buffer.from(await io.writeBinary(doc));
  const dest = path.join(OUT, path.basename(f));
  fs.writeFileSync(dest, out);
  console.log(path.basename(f), MODE, before, '->', out.length, '(' + (100 * (1 - out.length / before)).toFixed(1) + '% smaller)', out.length < before ? '' : 'NOT SMALLER');
}
