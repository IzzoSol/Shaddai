'use strict';
/* tools/tests/world-realmprops-volcano.test.cjs — Pass 5 (2026-11-28) regression:
 * world-realmprops.js must seat realm models ON the terrain. Layout y is the volcano
 * shelf lift that only the animated volcano-dragon keeps (world-volcano.js mountModel
 * semantics); applying it to every model floated fortress/tower/ritual-circle 6.6u.
 * Map v4 drops the static volcano-dragon; ?volcano=1 hands volcano models to
 * world-volcano.js (no double-mount). Minimal THREE stub: Box3 reflects model scale.
 * Run: node tools/tests/world-realmprops-volcano.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-realmprops.js'), 'utf8');
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };

class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class Box3 {
  setFromObject(m) { const b = m.userData.box, s = m.scale.v;
    this.min = new V3(b.min.x * s, b.min.y * s, b.min.z * s); this.max = new V3(b.max.x * s, b.max.y * s, b.max.z * s); return this; }
  getSize(out) { out.x = this.max.x - this.min.x; out.y = this.max.y - this.min.y; out.z = this.max.z - this.min.z; return out; }
}
class Group { constructor() { this.children = []; this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.rotation = { y: 0 }; }
  add(o) { this.children.push(o); } }
const THREE = { Group, Box3, Vector3: V3, SRGBColorSpace: 'srgb',
  Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.position = { y: 0 }; } },
  BoxGeometry: class {}, MeshStandardMaterial: class {} };
const BASE_BOX = { min: { x: -1, y: -0.5, z: -1 }, max: { x: 1, y: 0.5, z: 1 } }; // w=20 -> scale 10 -> yOff 5
function model() { return { userData: { box: BASE_BOX }, scale: { v: 1, multiplyScalar(s) { this.v *= s; } },
  position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, rotation: { y: 0 }, name: '', traverse() {} }; }
const loader = { load(url, ok) { ok({ scene: model() }); } };
const MODELS = [
  { id: 'hero-fortress', realm: 'volcano', x: 10, z: 20, w: 20, y: 6.6, ry: 0, url: '/assets/models/fal/hero-fortress.glb' },
  { id: 'volcano-dragon', realm: 'volcano', x: 30, z: 40, w: 20, y: 60, ry: 0, anim: 'dragon', url: '/assets/models/volcano-dragon.glb' },
  { id: 'volcano-bridge', realm: 'volcano', x: 50, z: 60, w: 20, y: 0, ry: 0, url: '/assets/models/volcano-bridge.glb' },
];
function build(mapVersion, search) {
  global.window = global; global.location = { search: search || '' };
  eval(SRC);
  const layout = { mapVersion, biomes: [{ id: 'volcano', center: [0, 0], radius: 100 }],
    realmModelsFor: (r) => MODELS.filter((m) => m.realm === r) };
  const scene = new Group();
  const api = global.buildWorldRealmProps({ THREE, scene, layout, loader, heightAt: () => 100 });
  const byName = {}; api.group.children.forEach((c) => { byName[c.name] = c; });
  return { api, byName };
}

t('v4: fortress seats on terrain (layout y=6.6 shelf lift NOT applied)', () => {
  const { byName } = build('v4');
  assert.strictEqual(byName['realm-volcano-hero-fortress'].position.y, 105); // heightAt 100 + yOff 5, not 111.6
});
t('v4: static volcano-dragon is not mounted (real dragons replace it)', () => {
  const { api, byName } = build('v4');
  assert.ok(!byName['realm-volcano-volcano-dragon']); assert.strictEqual(api.count(), 2);
});
t('v3: animated volcano-dragon keeps its y=60 lift; fortress still grounds', () => {
  const { byName } = build('v3');
  assert.strictEqual(byName['realm-volcano-volcano-dragon'].position.y, 165); // 100 + 60 + 5
  assert.strictEqual(byName['realm-volcano-hero-fortress'].position.y, 105);
});
t('?volcano=1: volcano models are left to world-volcano.js (no double-mount)', () => {
  const { api } = build('v4', '?volcano=1');
  assert.strictEqual(api.count(), 0);
});
console.log(pass + ' passed, 0 failed');
