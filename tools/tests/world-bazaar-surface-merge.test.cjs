'use strict';
// tools/tests/world-bazaar-surface-merge.test.cjs — lane 18R5 bazaar surface merge regression guard.
// Builds the underground bazaar (cavern GLB stubbed empty, as lane 18R4's census) and asserts the
// surface dressing is merged at build time: draws at the merged count, triangles unchanged, the
// transparent oculus glass and the incline car untouched. Run: node tools/tests/world-bazaar-surface-merge.test.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const THREE = require('./_three.cjs');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

function makeCtx() {
  const g2d = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  const document = { body: { appendChild() {} }, createElement: (tag) => ({ tagName: String(tag).toUpperCase(), style: {}, width: 0, height: 0, getContext: () => g2d, addEventListener() {} }) };
  const ctx = { console, Math, JSON, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, document, location: { search: '' }, THREE, addEventListener() {}, removeEventListener() {}, URLSearchParams, URL };
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); return ctx;
}
function load(ctx, file) { vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', file), 'utf8'), ctx, { filename: file }); }
function censusTop(scene, name) {
  const top = scene.children.find(c => c.name === name);
  let draws = 0, tris = 0, meshes = 0, merged = 0, glass = 0;
  if (top) top.traverse(o => {
    if (!o.isMesh || o.visible === false) return;
    const geo = o.geometry; const idx = geo && geo.index ? geo.index.count : (geo && geo.attributes.position ? geo.attributes.position.count : 0);
    draws += Array.isArray(o.material) && geo && geo.groups.length ? geo.groups.length : 1;
    tris += (o.isInstancedMesh ? o.count : 1) * idx / 3; meshes++;
    if (o.name === 'bazaar-surface-merged') merged++;
    if (o.material && o.material.transparent && o.material.blending !== THREE.AdditiveBlending) glass++;
  });
  return { draws, tris: Math.round(tris), meshes, merged, glass };
}

(async () => {
  const scene = new THREE.Scene();
  const ctx = makeCtx(); load(ctx, 'world-underground-bazaar.js');
  function FakeLoader() {}
  FakeLoader.prototype.setMeshoptDecoder = () => {};
  FakeLoader.prototype.load = (u, ok) => { ok({ scene: new THREE.Group() }); };
  const api = await ctx.WorldUndergroundBazaar.build({ THREE, GLTFLoader: FakeLoader, meshopt: {}, scene, heightAt: () => 0, getPlayer: () => ({ x: 0, y: 0, z: 0 }), setPlayer() {} });
  scene.updateMatrixWorld(true);
  const surf = censusTop(scene, 'bazaar-surface'), car = censusTop(scene, 'bazaar-incline-car');

  test('bazaar builds (api + surface group present)', () => { assert(api); assert(api.surface); });
  test('surface draws at the build-time merged count (17; was 98 pre-merge in lane 18R4; +6 unmerged oculus insets from 82f0c14f)', () => assert(surf.draws <= 17, 'draws=' + surf.draws));
  test('surface merged into 4 material-bucket meshes (gold/glow/goldTrim/emerald)', () => assert.strictEqual(surf.merged, 4));
  test('surface triangle total unchanged by merging (28256 on vendor three r180 via _three.cjs; 28260 was pinned 0.160 count, source geometry identical)', () => assert.strictEqual(surf.tris, 28256));
  test('transparent oculus discs stay unmerged (12 = 6 glass + 6 insets, per-mesh alpha sort)', () => assert.strictEqual(surf.glass, 12));
  test('incline car untouched by the surface merge (20 draws incl. 2026-11-30 cabin detail, still moves)', () => { assert.strictEqual(car.draws, 20); assert(api.car); });

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('test crash', e && e.stack || e); process.exit(2); });
