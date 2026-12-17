/* world-furniture-kit-meta.test.cjs — furniture kit library meta/build fail closed (2026-12-06).
 * Prototype-named kinds read as absent (never Object.prototype members), and kit nodes with
 * absurd/non-finite measured sizes are not registered, so interiors keep the fallback build.
 * Run: node tools/tests/world-furniture-kit-meta.test.cjs */
'use strict';
const assert = require('assert');
const path = require('path');
require(path.join(__dirname, '../../public/world-furniture.js'));
const F = globalThis.SHADDAI_FURNITURE;

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }
async function ta(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

t('before load: prototype-named kinds are absent, not Object.prototype members', () => {
  ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'].forEach(k => {
    assert.strictEqual(F.meta(k), null, k + ' meta must be null');
    assert.strictEqual(F.build(k), null, k + ' build must be null, not a throw');
  });
  assert.strictEqual(F.meta('sofa'), null);
  assert.strictEqual(F.build('sofa'), null);
});

function fakeNode(name, size) {
  return { name, _size: size, parent: null, position: { set() {} }, updateMatrixWorld() {},
    traverse(fn) { fn(this); }, clone() { return { clonedFrom: name }; } };
}
class FakeBox3 { setFromObject(o) { this._s = o._size; } getSize(v) { v.x = this._s[0]; v.y = this._s[1]; v.z = this._s[2]; return v; } }
class FakeVector3 {}
class FakeLoader {
  load(url, ok) {
    const nodes = [fakeNode('furn_sofa', [2.2, 0.8, 0.9]), fakeNode('furn_huge', [500, 1, 1]),
      fakeNode('furn_nan', [NaN, 1, 1]), fakeNode('furn_constructor', [1, 1, 1]), fakeNode('furn_flat', [1, 0, 1])];
    ok({ scene: { traverse(fn) { nodes.forEach(fn); } } });
  }
}

(async () => {
  await ta('load registers only sane measured sizes; a real furn_constructor node still works', async () => {
    const THREE = { Box3: FakeBox3, Vector3: FakeVector3 };
    const n = await F.load(THREE, FakeLoader);
    assert.ok(F.kinds.includes('sofa'), 'sofa registered: ' + F.kinds.join(','));
    assert.ok(!F.kinds.includes('huge'), '500 m node must not register');
    assert.ok(!F.kinds.includes('nan'), 'NaN-size node must not register');
    assert.ok(!F.kinds.includes('flat'), 'zero-height node must not register');
    assert.deepStrictEqual(F.meta('sofa'), { footprint_m: [2.2, 0.9], height_m: 0.8 });
    assert.strictEqual(F.meta('huge'), null);
    assert.strictEqual(F.meta('toString'), null, 'unregistered prototype names stay absent after load');
    assert.strictEqual(F.build('toString'), null);
    assert.deepStrictEqual(F.meta('constructor'), { footprint_m: [1, 1], height_m: 1 }, 'own furn_constructor entry wins over Object.prototype');
    assert.deepStrictEqual(F.build('constructor'), { clonedFrom: 'furn_constructor' });
    assert.ok(n >= 2, 'kind count reported: ' + n);
  });
  console.log('\nworld-furniture-kit-meta: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
