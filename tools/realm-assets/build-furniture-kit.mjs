// Builds public/assets/kits/shaddai_furniture_cc0_v01.glb from Poly Haven CC0 models: gap-fillers only (512 px textures).
// Same node contract as the Blender kit (world-furniture.js): furn_<kind>, metres, origin at the floor
// centre of the footprint, front = +z. Models keep real-world scale and are only scaled DOWN to fit the
// interior footprint. Textures -> WebP 512, geometry -> meshopt (gltfpack).
//   cd tools/realm-assets && npm ci && node build-furniture-kit.mjs
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, textureCompress, dedup, prune, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.resolve(HERE, '../../public/assets/kits/shaddai_furniture_cc0_v01.glb');
const CACHE = path.join(HERE, '.dl');            // gitignored download cache
// kind -> [Poly Haven id, footprint w, footprint d, max height] (footprints from world-interiors-v3.js FALLBACK)
// Only kinds the realm's own furniture kit lacks (it keeps its art direction; this set fills gaps).
export const KIT = {
  'crate': ['wooden_crate_02', 1.0, 1.0, 1.0],
};

async function fetchModel(id) {
  const dir = path.join(CACHE, id);
  const meta = await (await fetch('https://api.polyhaven.com/files/' + id)).json();
  const g = meta.gltf['1k'].gltf;
  fs.mkdirSync(dir, { recursive: true });
  const get = async (url, rel) => { const f = path.join(dir, rel); if (fs.existsSync(f)) return; fs.mkdirSync(path.dirname(f), { recursive: true }); const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); };
  const main = path.basename(new URL(g.url).pathname);
  await get(g.url, main);
  for (const [rel, f] of Object.entries(g.include || {})) await get(f.url, rel);
  return path.join(dir, main);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = new (await import('@gltf-transform/core')).Document();
const scene = doc.createScene('furniture');
doc.createBuffer();
for (const [kind, [id, fw, fd, fh]] of Object.entries(KIT)) {
  const src = await io.read(await fetchModel(id));
  const map = mergeDocuments(doc, src);
  const srcScene = src.getRoot().getDefaultScene() || src.getRoot().listScenes()[0];
  const root = doc.createNode('furn_' + kind);
  for (const n of srcScene.listChildren()) root.addChild(map.get(n));
  // scale down to the footprint, then sit the origin at the floor centre
  const tmp = doc.createScene('tmp'); tmp.addChild(root);
  const b = getBounds(tmp);
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
  const s = Math.min(1, fw / sx, fd / sz, fh / sy);
  const wrap = doc.createNode('furn_' + kind);
  root.setName(kind + '_model');
  root.setScale([s, s, s]);
  root.setTranslation([-(b.min[0] + b.max[0]) / 2 * s, -b.min[1] * s, -(b.min[2] + b.max[2]) / 2 * s]);
  tmp.removeChild(root); wrap.addChild(root); scene.addChild(wrap); tmp.dispose();
  console.log(kind, id, 'size m', sx.toFixed(2), sy.toFixed(2), sz.toFixed(2), 'scale', s.toFixed(2));
}
for (const sc of doc.getRoot().listScenes()) if (sc !== scene) sc.dispose();
doc.getRoot().setDefaultScene(scene);
await doc.transform(unpartition(), dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 86, resize: [512, 512] }));
const tmpOut = OUT + '.tmp.glb';
await io.write(tmpOut, doc);
execFileSync(process.execPath, [require.resolve('gltfpack/cli.js'), '-i', tmpOut, '-o', OUT, '-c', '-kn', '-km', '-noq'], { stdio: 'inherit' });
fs.rmSync(tmpOut);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB');
