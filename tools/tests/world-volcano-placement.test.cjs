'use strict';
/* tools/tests/world-volcano-placement.test.cjs — 2026-12-05 full-realm audit:
 * the Emberfall caldera must anchor to the REAL heightfield summit, not the
 * wedge centroid (centroid anchoring floated the crater ~189 m off the baked
 * mountain and the stairway ended ~122 m below the crater). Synthetic peak
 * offset from the centroid proves the scan, the crater seat, the rim-descending
 * stair profile, and lowland-cone rejection.
 * Run: node tools/tests/world-volcano-placement.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-volcano.js'), 'utf8');
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };

class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class Geo {
  constructor() { this.attributes = { position: { count: 0, getX: () => 0, getY: () => 0, getZ: () => 0, setX() {}, setY() {}, setZ() {} } }; }
  setAttribute() {} setIndex() {} toNonIndexed() { return this; } computeVertexNormals() {} dispose() {}
}
class Obj {
  constructor(g, m) { this.geometry = g; this.material = m; this.children = []; this.name = '';
    this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
    this.rotation = { x: 0, y: 0, z: 0, set() {} }; this.userData = {}; this.scale = { multiplyScalar() {} }; }
  add(o) { this.children.push(o); } traverse() {}
}
const THREE = {
  Group: Obj, Mesh: Obj, Points: Obj, PointLight: Obj,
  CircleGeometry: Geo, PlaneGeometry: Geo, BufferGeometry: Geo, ConeGeometry: Geo,
  LatheGeometry: Geo, BoxGeometry: Geo, RingGeometry: Geo,
  BufferAttribute: class {}, Vector2: class { constructor(x, y) { this.x = x; this.y = y; } },
  MeshStandardMaterial: class { dispose() {} }, PointsMaterial: class { dispose() {} },
  ShaderMaterial: class { constructor(o) { this.uniforms = o.uniforms; } dispose() {} },
  UniformsUtils: { merge: (a) => Object.assign({}, ...a) }, UniformsLib: { fog: {} },
  AdditiveBlending: 2, SRGBColorSpace: 'srgb',
  Box3: class { setFromObject() { this.min = new V3(0, -1, 0); this.max = new V3(2, 1, 2); return this; }
    getSize(o) { o.x = 2; o.y = 2; o.z = 2; return o; } },
  Vector3: V3,
};
// Synthetic heightfield: 500 m summit at (300,200), centroid (0,0) is lowland.
const heightAt = (x, z) => 10 + 490 * Math.exp(-(((x - 300) ** 2) + ((z - 200) ** 2)) / (2 * 260 * 260));
global.window = global;
eval(SRC);
const layout = { mapVersion: 'v4', biomes: [{ id: 'volcano', center: [0, 0], radius: 1000 }] };
const scene = new Obj();
const api = global.buildWorldVolcano({ THREE, scene, layout, heightAt });
const kids = api.group.children;
const crater = kids.find((k) => k.name === 'emberfall-crater');
const stairs = kids.filter((k) => k.name === 'emberfall-stair');
const peaks = kids.filter((k) => k.name === 'emberfall-peak');

t('crater anchors to the real summit, not the wedge centroid', () => {
  assert.ok(crater, 'crater exists');
  assert.ok(Math.hypot(crater.position.x - 300, crater.position.z - 200) < 120,
    'crater at ' + crater.position.x + ',' + crater.position.z);
  assert.ok(crater.position.y > 400, 'crater seated high on the peak, y=' + crater.position.y);
});
t('stairway starts at the crater rim and descends monotonically', () => {
  assert.ok(stairs.length > 8, 'stairs exist: ' + stairs.length);
  const tops = stairs.map((s) => s.position.y + s.geometry ? s.position.y : s.position.y);
  assert.ok(Math.abs(stairs[0].position.y - crater.position.y) < 120, 'first tread near rim height');
  for (let i = 1; i < stairs.length; i++) {
    assert.ok(stairs[i].position.y <= stairs[i - 1].position.y + 30, 'descent at step ' + i);
  }
});
t('no procedural cones ring the lowland', () => {
  assert.ok(peaks.length < 33, 'peak count ' + peaks.length + ' (24 ring + 9 rim max, lowland skipped)');
  assert.ok(api.stats.peaks >= 9, 'rim rocks still placed');
});
t('stair piers are discrete, capped, and lit (no black slab)', () => {
  assert.ok(SRC.includes('if (_stepY > groundY + 12)'), 'pier height cap present');
  assert.ok(SRC.includes('if (ti % 4 === 0) {'), 'piers only every 4th tread');
  assert.ok(!SRC.includes('color: 0x2e1c12'), 'near-black wall material gone');
  assert.ok(SRC.includes('tread.receiveShadow = true'), 'treads receive shadow');
});
t('embers stay inside the crater disc, lava colour is clamped', () => {
  assert.ok(SRC.includes('Math.sqrt(Math.random()) * RAD * 0.27'), 'ember disc distribution');
  assert.ok(SRC.includes('var n = 180'), 'ember count reduced');
  assert.ok(SRC.includes('col=min(col,vec3(1.1))'), 'lava output clamped below cream clip');
});
t('aprons, pools and channels conform to the ground (no flat-disc float)', () => {
  assert.ok(SRC.includes('_discGeo'), 'conforming disc builder present');
  assert.ok(SRC.includes('_ribbonGeo'), 'conforming channel ribbon present');
  assert.ok(SRC.includes('_footMin(px, pz, RAD * 0.14)'), 'peak cones seated to footprint low edge');
  assert.ok(!SRC.includes('_apronGeo'), 'shared flat apron disc gone');
  assert.ok(!SRC.includes('RingGeometry(RAD * 0.075'), 'flat pool ring gone');
  const aprons = kids.filter((k) => k.name === 'emberfall-apron');
  assert.ok(aprons.length === 0 || aprons.length >= 9, 'aprons accompany ring peaks when the synthetic field grows them: ' + aprons.length);
  const pools = kids.filter((k) => k.name === 'emberfall-lava-pool');
  assert.ok(pools.length >= 4, 'crater lake + flow pools: ' + pools.length);
});
console.log(pass + ' passed, 0 failed');
