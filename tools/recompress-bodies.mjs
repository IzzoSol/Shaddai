// tools/recompress-bodies.mjs — recompress rigged body GLBs to the ORACLE profile (2026-11-27):
// EXT_meshopt_compression + KHR_mesh_quantization (house bits from tools/glb-pack.mjs: position 14, normal 10,
// colour 16, texcoord 12) + lossless WebP for PNG/JPEG textures at FULL resolution (no resize, no lossy step,
// no weld, no simplification — geometry, skin and clips are preserved; only encoding changes).
// Writes ONLY to --out <dir>; never edits in place. Validate with the lane validator before replacing originals.
//   node tools/recompress-bodies.mjs --out <dir> <file.glb> [...]
import fs from 'fs'; import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const oi = args.indexOf('--out');
if (oi < 0 || !args[oi + 1]) { console.error('usage: node tools/recompress-bodies.mjs --out <dir> <file.glb> [...]'); process.exit(2); }
const OUT = args[oi + 1], files = args.filter((a, i) => i !== oi && i !== oi + 1);
fs.mkdirSync(OUT, { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const f of files) {
  const before = fs.statSync(f).size;
  const doc = await io.read(f);
  // Lossless WebP only where the source is not already WebP (existing WebP textures stay byte-identical).
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', lossless: true, formats: /png|jpeg/ }));
  await doc.transform(dedup(), meshopt({
    encoder: MeshoptEncoder, level: 'high',
    quantizePosition: 14, quantizeNormal: 10, quantizeColor: 16, quantizeTexcoord: 12,
  }));
  const out = Buffer.from(await io.writeBinary(doc));
  const dest = path.join(OUT, path.basename(f));
  fs.writeFileSync(dest, out);
  console.log(path.basename(f), before, '->', out.length, 'bytes', '(' + (100 * (1 - out.length / before)).toFixed(1) + '% smaller)', out.length < before ? '' : 'NOT SMALLER');
}
