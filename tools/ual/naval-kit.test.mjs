// node tools/ual/naval-kit.test.mjs — Blender K24 boats (galleon / skimmer / nautilus) used by the naval battle game (REAL GLB + GLTFLoader)
import * as THREE from 'three';
import { GLTFLoader as GL } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import fs from 'node:fs'; import assert from 'node:assert'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const el = () => { const e = { style: {}, innerHTML: '', textContent: '', dataset: {}, onclick: null, remove() { }, addEventListener() { }, appendChild() { }, closest: () => null }; e.querySelector = () => el(); e.querySelectorAll = () => []; return e; };
globalThis.window = globalThis; globalThis.addEventListener = () => { }; globalThis.removeEventListener = () => { }; globalThis.document = { createElement: el, body: { appendChild() { } }, activeElement: null, addEventListener() { }, removeEventListener() { } };
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
require('../../public/world-naval.js'); require('../../public/world-naval-view.js');
class Loader { setMeshoptDecoder(d) { this._dec = d; } load(url, ok, _p, err) { const clean = String(url).split('?')[0]; let b; try { b = fs.readFileSync(new URL('../../public' + clean, import.meta.url)); } catch (e) { return err(e); } const gl = new GL(); gl.setMeshoptDecoder(this._dec || MeshoptDecoder); gl.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', ok, err); } }
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };
const U = 7 / 1.8;
const n = await window.WorldNavalGame.loadKit(THREE, Loader);
t('three Blender boats load', () => assert.strictEqual(n, 3));
const root = new THREE.Group(); root.scale.setScalar(U); const arena = { root, dims: { A: 62, B: 44 }, floors: { autoBattle: true, state: {} }, fields: { setField() { }, include: [] } };
const N = window.WorldNavalGame.create({ THREE, getArena: () => arena });
for (const cls of ['galleon', 'skimmer', 'nautilus']) t(cls + ': every boat in the battle uses its Blender model, team trim re-tinted per team', () => {
  assert(N.start({ mode: 'fleet', cls }));
  const grp = root.getObjectByName('naval-play'), boats = N.game().state().boats; assert.strictEqual(grp.children.length, boats.length);
  boats.forEach((b, i) => {
    let kit = null; grp.children[i].traverse((o) => { if (/^naval_(galleon|skimmer|nautilus)$/.test(o.name)) kit = o; }); assert(kit && kit.name === 'naval_' + b.cls, 'kit model for ' + b.cls);
    // statics are merged into the boat body (the kit node itself is emptied by the merge),
    // so the team-trim check runs over the merged body meshes
    let trims = 0; grp.children[i].traverse((o) => { if (o.isMesh && o.material && !/naval_trim/.test(o.material.name) && o.material.emissive && o.material.emissive.getHex() === o.material.color.getHex() && o.material.color.getHex() !== 0) trims++; });
    assert(trims > 0, 'team trim material applied');
  });
  root.updateMatrixWorld(true);
  const body0 = grp.children[0].children[0], box = new THREE.Box3().setFromObject(body0), sz = box.getSize(new THREE.Vector3());
  const want = { galleon: [4, 7.5, 10, 17], skimmer: [2.5, 4.5, 4.5, 8], nautilus: [3, 5, 6, 10] }[cls];
  assert(sz.x / U > want[0] && sz.x / U < want[1] && sz.z / U > want[2] && sz.z / U < want[3], cls + ' footprint ' + (sz.x / U).toFixed(1) + 'x' + (sz.z / U).toFixed(1) + ' m (dequantized merge keeps GLB scale)');
  const hull = grp.children[0].userData.hull; assert(hull && Math.abs(hull.len - sz.z / U) < 0.6 && Math.abs(hull.beam - sz.x / U) < 0.6, cls + ' physics hull dims measured: ' + JSON.stringify(hull));
  const draftY = grp.children[0].userData.draftY, bottomY = box.min.y / U, waterlineAboveBottom = -draftY - bottomY;
  assert(waterlineAboveBottom > 0.05 && waterlineAboveBottom < sz.y / U * 0.8, cls + ' draft puts the waterline on the hull: ' + waterlineAboveBottom.toFixed(2) + ' m above the keel');
  N.stop();
});
console.log(`${pass} passed, 0 failed`); process.exit(0);
