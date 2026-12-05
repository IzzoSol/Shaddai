'use strict';
// tools/tests/world-train-draws.test.cjs — lane 18R train draw-call regression guard.
// Builds transit + the v2 trainset through the in-world path and asserts the merged draw count,
// intact door/corridor panels, and unchanged triangle totals. Run: node tools/tests/world-train-draws.test.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

function makeCtx() {
  const g2d = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  const document = { body: { appendChild() {} }, createElement: (tag) => ({ tagName: String(tag).toUpperCase(), style: {}, width: 0, height: 0, getContext: () => g2d, addEventListener() {} }) };
  const ctx = { console, Math, JSON, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, document, location: { search: '' }, THREE, addEventListener() {}, removeEventListener() {}, URLSearchParams, URL };
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); return ctx;
}
function load(ctx, file) { vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', file), 'utf8'), ctx, { filename: file }); }
function census(scene) {
  let draws = 0, tris = 0, doorMeshes = 0, corridorMeshes = 0, multiMat = 0, tickerMeshes = 0, terminalMeshes = 0, boards = 0;
  scene.traverse(o => {
    if (!o.isMesh || o.visible === false) return;
    const geo = o.geometry; const idx = geo && geo.index ? geo.index.count : (geo && geo.attributes.position ? geo.attributes.position.count : 0);
    draws += Array.isArray(o.material) && geo && geo.groups.length ? geo.groups.length : 1;
    tris += (o.isInstancedMesh ? o.count : 1) * idx / 3;
    const ud = o.userData || {};
    if (ud.doorIdx != null) doorMeshes++;
    if (ud.corridorDoorIdx != null) corridorMeshes++;
    if (Array.isArray(o.material)) multiMat++;
    if (ud.tickerBand) tickerMeshes++;
    if (ud.terminal) terminalMeshes++;
    if (o.name === 'name-boards-atlas') boards++;
  });
  return { draws, tris: Math.round(tris), doorMeshes, corridorMeshes, multiMat, tickerMeshes, terminalMeshes, boards };
}

const scene = new THREE.Scene();
const ctx = makeCtx(); load(ctx, 'world-layout.js'); load(ctx, 'world-transit.js'); load(ctx, 'world-train-v2.js');
const api = ctx.window.buildWorldTransit({ THREE, scene, heightAt: () => 0 });
const tv2 = ctx.window.buildMaglevTrainV2({ THREE }); api.setTrainModel(tv2, tv2.userData.lengthM, 1);
scene.updateMatrixWorld(true);
const c = census(scene);

test('train venue draws at or below the lane-18R result (176; was 257 before the skin split)', () => assert(c.draws <= 176, 'draws=' + c.draws));
test('no multi-material skin meshes survive mergeStatic (split per material group)', () => assert.strictEqual(c.multiMat, 0));
test('door panels stay separate (48 panel+window meshes across 2 trainsets)', () => assert.strictEqual(c.doorMeshes, 48));
test('corridor panels stay separate (72 panel+trim+edge meshes across 2 trainsets)', () => assert.strictEqual(c.corridorMeshes, 72));
test('ticker bands merged to one mesh per trainset, terminals likewise', () => { assert.strictEqual(c.tickerMeshes, 2); assert.strictEqual(c.terminalMeshes, 2); });
test('name boards render through one atlas mesh', () => assert.strictEqual(c.boards, 1));
// finish loop R2 2026-11-30: +1512 deliberate tris (proud door kick plates + pull handles in the
// existing panel meshes, corridor kick plates, terminal keyboard ledges; draws unchanged at <=176
// and the per-trainset 40k budget still passes at 39978). 350866 + 1512 = 352378.
test('triangle total (352388; was 352378 before lane10 two-sided name boards +10 tris)', () => assert.strictEqual(c.tris, 352388));
test('trains still tick after the merge (update runs, doors ease)', () => { api.update(1, 0.05); api.update(2, 0.05); assert(api._frames >= 2); });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
