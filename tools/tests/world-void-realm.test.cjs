'use strict';
/** world-void-realm.test.cjs — Deep Void surface dressing + camps (real three, flat height stub). */
const path = require('path'); const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const THREE = require('./_three.cjs');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'world-void-realm.js'), 'utf8'), { window, Math, console }, { filename: 'world-void-realm.js' });
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); } }

const scene = new THREE.Scene();
const layout = { biomes: [{ id: 'void', center: [0, -1340], radius: 460 }] };
let api;
test('builds and adds group', () => {
  api = window.buildWorldVoidRealm({ THREE, scene, heightAt: () => 12, layout });
  assert.ok(api && api.group && api.group.parent === scene);
  const s = api.stats(); console.log('       ' + JSON.stringify(s));
  assert.ok(s.crystals > 100 && s.rocks > 60 && s.beacons >= 12 && s.markers > 8 && s.pools > 5, 'dressing census');
});
test('camps use existing mob kinds at rim anchors', () => {
  assert.strictEqual(api.camps.length, 3);
  const kinds = api.camps.map(c => c.kind);
  assert.ok(kinds.includes('shade') && kinds.includes('shadow_wraith') && kinds.includes('cultist'));
  api.camps.forEach(c => { assert.ok(isFinite(c.x) && isFinite(c.z) && c.n >= 1); const d = Math.hypot(c.x, c.z + 1340); assert.ok(d < 460, 'inside biome ' + c.id); });
});
test('polish census: clusters, collars, contact shadows', () => {
  const s = api.stats();
  assert.ok(s.crystals > 200, 'clustered shards ' + s.crystals);
  assert.ok(s.clusters > 40, 'hero clusters ' + s.clusters);
  assert.ok(s.shadows > 100, 'grounding shadows ' + s.shadows);
  assert.ok(s.markers >= 20, 'paired approach markers ' + s.markers);
});
test('update tolerates bad dt and pulses', () => {
  api.update(0, NaN); api.update(0, -1); api.update(0, Infinity); api.update(1, 0.016); api.update(2, 5);
});
test('steep ground rejects seating, flat fallback centre works', () => {
  const s2 = new THREE.Scene();
  const steep = window.buildWorldVoidRealm({ THREE, scene: s2, heightAt: (x) => x * 10, layout: null });
  assert.ok(steep.stats().rejected > 0);
  assert.strictEqual(steep.stats().center[0], 0); assert.strictEqual(steep.stats().center[1], -1340);
});
test('missing deps return null, dispose removes group', () => {
  assert.strictEqual(window.buildWorldVoidRealm({}), null);
  api.dispose(); assert.strictEqual(api.group.parent, null);
});
console.log(`\nworld-void-realm: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
