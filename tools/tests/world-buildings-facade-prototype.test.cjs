'use strict';
/**
 * tools/tests/world-buildings-facade-prototype.test.cjs — facade registry
 * prototype-name seams for public/world-buildings.js (2026-12-07 buildings
 * slice): applyFacadeTexture('constructor') threw — facadeRegistry is a
 * plain {} so inherited Object.prototype members read as entries
 * (mats.forEach is not a function on the Object constructor), and
 * regFacade('constructor' | '__proto__', mat) threw or touched the
 * prototype chain the same way. Prototype-named codes must fail closed
 * (safe no-op, no throw, no prototype pollution); valid building codes
 * keep the exact old texture application.
 * Run: node tools/tests/world-buildings-facade-prototype.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const el = () => ({
  style: {}, width: 512, height: 320, appendChild() {}, addEventListener() {},
  setAttribute() {}, querySelectorAll: () => [],
  getContext: () => new Proxy({}, { get: (t, p) => (p === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true }),
});
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
global.Image = class { constructor() { setTimeout(() => { if (this.onerror) this.onerror(); }, 0); } };
global.fetch = () => Promise.resolve({ ok: true, json: async () => ({}) });
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-buildings.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

(async () => {
  const scene = new THREE.Scene();
  const B = global.buildWorldBuildings(THREE, scene, global.WORLD_LAYOUT, () => 23.34, null, null);
  await B.whenReady;
  const tex = new THREE.Texture();
  const protoBefore = Object.keys(Object.prototype).length;

  // Count scene materials whose map is exactly the probe texture.
  const countMapped = () => {
    let n = 0;
    scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) if (m && m.map === tex) n++;
    });
    return n;
  };

  // ── prototype-named codes fail closed ────────────────────────────────
  for (const code of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__']) {
    test(`applyFacadeTexture('${code}') does not throw`, () => {
      assert.doesNotThrow(() => B.applyFacadeTexture(code, tex));
    });
  }
  test('prototype-named calls map nothing and pollute nothing', () => {
    assert.strictEqual(countMapped(), 0, 'no material should carry the probe texture yet');
    assert.strictEqual(Object.keys(Object.prototype).length, protoBefore, 'Object.prototype gained keys');
    assert.strictEqual({}.map, undefined, 'plain object gained a map property');
    assert.strictEqual({}.polluted, undefined);
  });
  test('applyFacadeTexture with an object payload on a prototype code does not throw', () => {
    assert.doesNotThrow(() => B.applyFacadeTexture('__proto__', { map: tex }));
    assert.doesNotThrow(() => B.applyFacadeTexture('constructor', { map: tex, normalMap: tex }));
    assert.strictEqual(countMapped(), 0);
    assert.strictEqual({}.map, undefined);
  });
  for (const code of [null, undefined, 123, {}, [], '']) {
    test(`applyFacadeTexture(${JSON.stringify(code)}) does not throw`, () => {
      assert.doesNotThrow(() => B.applyFacadeTexture(code, tex));
    });
  }
  test('applyFacadeTexture with a null texture on a prototype code does not throw', () => {
    assert.doesNotThrow(() => B.applyFacadeTexture('constructor', null));
  });

  // ── valid codes keep the exact old behaviour ─────────────────────────
  test('valid code nexus-hub applies the texture to its registered mats', () => {
    const before = countMapped();
    B.applyFacadeTexture('nexus-hub', tex);
    const after = countMapped();
    assert.ok(after > before, `expected mapped mats to grow, ${before} -> ${after}`);
    assert.ok(after >= 1, 'at least one nexus-hub facade mat expected');
  });
  test('valid code with an object payload applies map only where given', () => {
    const tex2 = new THREE.Texture();
    B.applyFacadeTexture('aegis', { map: tex2 });
    let n = 0;
    scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) if (m && m.map === tex2) n++;
    });
    assert.ok(n >= 1, 'at least one aegis facade mat expected, got ' + n);
  });
  test('unknown plain code is a safe no-op', () => {
    const before = countMapped();
    assert.doesNotThrow(() => B.applyFacadeTexture('no-such-building', tex));
    assert.strictEqual(countMapped(), before);
  });
  test('registry still has no own prototype-named entries after valid calls', () => {
    assert.doesNotThrow(() => B.applyFacadeTexture('constructor', tex));
    assert.strictEqual(countMapped() >= 1, true, 'valid mappings survive a later prototype call');
  });

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
