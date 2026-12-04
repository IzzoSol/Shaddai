// Realm asset pipeline: shrink the GLBs the 3D realm loads.
//   1. textures -> WebP (1024 px max; 2048 for hero agents)        (@gltf-transform/functions + sharp)
//   2. geometry -> EXT_meshopt_compression,  vertex-cache / overdraw / fetch ordering
//                                            (gltfpack, meshoptimizer)
// Originals are never touched: output goes to public/assets/_opt/<same path> plus
// public/assets/_opt/manifest.json, which the realm's GLTFLoader patch reads
// (public/world-asset-opt.js). Names, materials and extras are kept (-kn -km -ke) and
// quantization is off (-noq) so code that reads node names / raw positions is unaffected.
//
//   cd tools/realm-assets && npm ci && node optimize.mjs [--list realm-glbs.txt] [--force]
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const PUB = path.resolve(HERE, '../../public');
const OUT = path.join(PUB, 'assets/_opt');
const args = process.argv.slice(2);
const listFile = args.includes('--list') ? args[args.indexOf('--list') + 1] : path.join(HERE, 'realm-glbs.txt');
const force = args.includes('--force');
const MIN_BYTES = 150 * 1024;
const GLTFPACK = require.resolve('gltfpack/cli.js');

function extensionsOf(file) {
  const b = fs.readFileSync(file);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8')).extensionsUsed || [];
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const manifestPath = path.join(OUT, 'manifest.json');
const manifest = fs.existsSync(manifestPath) && !force ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { version: 1, files: {} };
let before = 0, after = 0;

for (const rel of fs.readFileSync(listFile, 'utf8').split(/\s+/).filter(Boolean)) {
  const src = path.join(PUB, rel);
  if (!fs.existsSync(src) || !rel.endsWith('.glb') || rel.startsWith('assets/_opt/')) continue;
  const size = fs.statSync(src).size;
  if (size < MIN_BYTES) continue;
  const ext = extensionsOf(src);
  if (ext.some(e => /meshopt|draco/i.test(e))) continue;             // already compressed
  const dst = path.join(OUT, rel.replace(/^assets\//, ''));
  if (!force && manifest.files['/' + rel] && fs.existsSync(dst)) { before += size; after += fs.statSync(dst).size; continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const tmp = dst + '.tmp.glb';
  const doc = await io.read(src);
  const hero = /^assets\/agents\//.test(rel);   // hero pieces (playable agents) keep 2K, everything else 1K
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 86, resize: hero ? [2048, 2048] : [1024, 1024] }));
  await io.write(tmp, doc);
  execFileSync(process.execPath, [GLTFPACK, '-i', tmp, '-o', dst, '-c', '-kn', '-km', '-ke', '-noq'], { stdio: 'pipe' });
  fs.rmSync(tmp);
  const out = fs.statSync(dst).size;
  if (out >= size * 0.9) { fs.rmSync(dst); continue; }               // not worth it
  manifest.files['/' + rel] = { opt: '/assets/_opt/' + rel.replace(/^assets\//, ''), bytes: size, optBytes: out };
  before += size; after += out;
  console.log(`${(size / 1e6).toFixed(2)} MB -> ${(out / 1e6).toFixed(2)} MB  ${rel}`);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
console.log(`total ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB, ${Object.keys(manifest.files).length} files`);
