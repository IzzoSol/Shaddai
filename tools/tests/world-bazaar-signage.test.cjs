'use strict';
// tools/tests/world-bazaar-signage.test.cjs — bazaar text signage guard (2026-12-16 polish pass).
// Stall sign boxes were blank cream geometry and the Colosseum/Undersea line names existed
// only in ride overlay text. Asserts in-world text panels now carry every stall name and
// both line names. Run: node tools/tests/world-bazaar-signage.test.cjs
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

(async () => {
  const scene = new THREE.Scene();
  const ctx = makeCtx();
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'world-underground-bazaar.js'), 'utf8'), ctx, { filename: 'world-underground-bazaar.js' });
  function FakeLoader() {}
  FakeLoader.prototype.setMeshoptDecoder = () => {};
  FakeLoader.prototype.load = (u, ok) => {
    const s = new THREE.Group();
    ['hook_line_colosseum', 'hook_line_undersea'].forEach((n, i) => {
      const h = new THREE.Object3D(); h.name = n; h.position.set(-200, 1.3, i ? 20 : -20); s.add(h);
    });
    ok({ scene: s });
  };
  const api = await ctx.WorldUndergroundBazaar.build({ THREE, GLTFLoader: FakeLoader, meshopt: {}, scene, heightAt: () => 0, getPlayer: () => ({ x: 0, y: 0, z: 0 }), setPlayer() {} });
  scene.updateMatrixWorld(true);
  const signs = [];
  scene.traverse(o => { if (o.name === 'bazaar-text-sign') signs.push(o.userData.signText); });

  test('bazaar builds with signage', () => assert(api));
  test('10 text signs (8 stalls + 2 lines)', () => assert.strictEqual(signs.length, 10, 'signs=' + signs.length + ' ' + signs.join('|')));
  ['TEAL DOME GOODS', 'GOLD RING TEXTILES', 'CANAL SPICE', 'LANTERN WORKS',
   'SKY GLASS', 'REEF PEARLS', 'CAPSTONE CURIOS', 'STATION SUNDRIES'].forEach(n =>
    test('stall board: ' + n, () => assert(signs.includes(n), 'missing ' + n)));
  test('line sign: COLOSSEUM LINE', () => assert(signs.includes('COLOSSEUM LINE')));
  test('line sign: UNDERSEA LINE', () => assert(signs.includes('UNDERSEA LINE')));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('test crash', e && e.stack || e); process.exit(2); });
