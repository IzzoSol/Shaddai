// node tools/tests/world-realm-kits-colliders.test.mjs — Pass 5 (2026-11-28) collider regression:
// GLB-measured SOLID_R fixes in world-realm-kits.js — rune_stone / reef_ruin / dead_tree are solid,
// rune_arch is pass-through (a centre collider blocked the gateway). Fake kits, no browser.
import * as THREE from '../../public/vendor/three/three.module.js';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.window = globalThis; globalThis.WORLD_LAYOUT = { realmColliders: [] }; globalThis.buildWorldCollision = () => {};
require('../../public/world-realm-kits.js'); const K = globalThis.WorldRealmKits;
let pass = 0; const t = async (n, fn) => { await fn(); pass++; console.log('  ok ', n); };
const PM = 7 / 1.8;

function node(name) { const g = new THREE.Group(); g.name = name; g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())); return g; }
function station(id, realm, x, z) { const g = new THREE.Group(); g.position.set(x, 0, z); return { id, realm, onRing: true, group: g }; }
const transit = { stations: [station('darkvault', 'darkforest', 0, 0), station('harbor', 'ocean', 10000, 0), station('meadow', 'meadow', 20000, 0), station('forestst', 'forest', 30000, 0)] };
class Loader {
  load(url, ok, _p, err) {
    url = url.split('?')[0];
    if (url.endsWith('shaddai_realm_props_v01.glb')) { const s = new THREE.Group();
      ['darkforest_rune_stone', 'ocean_reef_ruin', 'meadow_rune_arch', 'swamp_dead_tree'].forEach((n) => s.add(node('prop_' + n))); return ok({ scene: s }); }
    err(new Error('404 ' + url)); // buildings missing on purpose: props + their colliders must still register
  }
}

const r = await K.build({ THREE, GLTFLoader: Loader, scene: new THREE.Scene(), transit, heightAt: () => 0, autoUpdate: false });
const cols = globalThis.WORLD_LAYOUT.realmColliders;
const find = (re) => cols.filter((c) => re.test(c.label));

await t('rune_stone is solid (was walk-through 7.5 m slab)', () => {
  const c = find(/rune_stone/); assert.strictEqual(c.length, 2); // two stones on the darkvault approach
  assert.strictEqual(c[0].r, Math.round(3.4 * PM * 1));
});
await t('reef_ruin is solid (was walk-through 16 m wall)', () => {
  const c = find(/reef_ruin/); assert.strictEqual(c.length, 2);
  assert.strictEqual(c[0].r, Math.round(2.5 * PM * 1.2));
});
await t('dead_tree is solid (was missing from SOLID_R)', () => {
  const c = find(/dead_tree/); assert.strictEqual(c.length, 2);
  assert.strictEqual(c[0].r, Math.round(2.3 * PM * 1.7));
});
await t('rune_arch is pass-through (centre collider removed, arch law)', () => {
  assert.strictEqual(find(/rune_arch/).length, 0);
  const ims = []; r.group.traverse((o) => { if (o.isInstancedMesh) ims.push(o); });
  assert.ok(ims.some((m) => /rune_arch/.test(m.name)), 'arch still renders, just not solid');
});
console.log(`${pass} passed, 0 failed`);
