// world-detail-4color.test.cjs — 4-colour terrain/water micro-detail: palette, deterministic
// placement, exclusion/water guards, opt-in, instanced build + ripple update (stub THREE, no GPU).
// Run: node tools/tests/world-detail-4color.test.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const D = require('../../public/world-detail-4color.js');

let pass = 0;
function check(name, cond) { assert.ok(cond, name); pass++; console.log('PASS', name); }

// ── palette: exactly the four directed colours, and no other hex literal in the source ──
assert.deepStrictEqual(D.PALETTE, { obsidian: 0x0B1020, cyan: 0x00D4FF, gold: 0xD4AF37, magenta: 0xFF2E9E });
check('palette exact 4 colours', D.PALETTE_NAMES.length === 4);
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-detail-4color.js'), 'utf8');
const hexes = [...new Set((src.match(/0x[0-9A-Fa-f]{6}\b/g) || []).map((h) => h.toLowerCase()))].sort();
assert.deepStrictEqual(hexes, ['0x00d4ff', '0x0b1020', '0xd4af37', '0xff2e9e']);
check('source contains only the 4 palette hex literals', true);
check('no rgb()/hsl() colour literals', !/\b(rgb|rgba|hsl|hsla)\s*\(/.test(src));

// ── quality budgets: monotone, capped, junk reads MEDIUM ──
const q = ['POTATO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map((n) => D.countsForQuality(n).total);
check('quality totals monotone ' + q.join('<'), q.every((v, i) => i === 0 || v > q[i - 1]));
check('MEDIUM budget 1180', D.countsForQuality('MEDIUM').total === 1180);
check('junk quality = MEDIUM', D.countsForQuality('bogus').total === 1180 && D.countsForQuality(null).total === 1180);

// ── opt-in parsing ──
check('opt-in default off', D.parseOptIn('', undefined) === false && D.parseOptIn('?x=1', false) === false);
check('opt-in enabled flag', D.parseOptIn('', true) === true);
check('opt-in ?detail4=1 forces on', D.parseOptIn('?detail4=1', false) === true);
check('opt-in ?detail4=0 kill switch', D.parseOptIn('?detail4=0', true) === false);

// ── ripple state bounded + cyclic ──
for (const t of [-10, 0, 1.5, 100, NaN]) {
  const s = D.rippleState(t, 0.3);
  check('ripple bounded t=' + t, s.phase >= 0 && s.phase < 1 && s.scale >= 0.35 && s.scale <= 2 && s.opacity >= 0 && s.opacity <= 0.5);
}
check('ripple grows+fades', D.rippleState(0, 0).scale < D.rippleState(2, 0).scale &&
  D.rippleState(0, 0).opacity > D.rippleState(2, 0).opacity);

// ── synthetic terrain: radial island, waterLevel 0, dry centre, wet rim ──
const heightAt = (x, z) => 26 - Math.hypot(x, z) * 0.09 + Math.sin(x * 0.05) * 1.2;
const baseOpts = {
  seed: 42, center: [0, 0], radius: 380, waterLevel: 0, heightAt, quality: 'MEDIUM',
  canals: [{ path: [[-160, 60], [0, 40], [160, 60]], width: 12 }],
  exclude: [{ x: 0, z: 0, r: 55 }] // e.g. council plaza: never decorated over
};
const plan = D.planDetail(baseOpts);
const plan2 = D.planDetail(baseOpts);
check('plan deterministic (same seed)', JSON.stringify(plan) === JSON.stringify(plan2));
check('plan differs with seed', JSON.stringify(plan.pebble) !== JSON.stringify(D.planDetail({ ...baseOpts, seed: 7 }).pebble));
console.log('plan counts', Object.fromEntries(
  ['contour', 'pebble', 'tuft', 'tip', 'canalStone', 'foam', 'ripple'].map((k) => [k, plan[k].length])),
  'total', plan.total);
check('contour rings placed', plan.contour.length > 40);
check('pebbles placed', plan.pebble.length > 200);
check('tufts placed', plan.tuft.length > 150);
check('magenta tips placed', plan.tip.length > 0 && plan.tip.every((i) => i.color === 'magenta'));
check('foam at water edge', plan.foam.length > 20 && plan.foam.every((i) => Math.abs(i.y - 0.14) < 1e-9));
check('ripples on water', plan.ripple.length > 20 && plan.ripple.every((i) => heightAt(i.x, i.z) < -0.3));
check('total under hard cap', plan.total <= 2600);
check('all item colours in palette',
  ['contour', 'pebble', 'tuft', 'tip', 'canalStone', 'foam', 'ripple']
    .every((k) => plan[k].every((i) => D.PALETTE_NAMES.includes(i.color))));
check('land detail dry + outside exclusion',
  ['contour', 'pebble', 'tuft'].every((k) => plan[k].every((i) =>
    heightAt(i.x, i.z) > 0 && Math.hypot(i.x, i.z) >= 55)));
check('no NaN placement',
  ['contour', 'pebble', 'tuft', 'tip', 'canalStone', 'foam', 'ripple']
    .every((k) => plan[k].every((i) => [i.x, i.y, i.z, i.s].every(Number.isFinite))));

// canal stones: both banks of the polyline, gold markers present, none in exclusion
check('canal stones both banks + gold markers', plan.canalStone.length > 40 &&
  plan.canalStone.some((i) => i.color === 'gold') &&
  plan.canalStone.some((i) => i.z > 50) && plan.canalStone.some((i) => i.z < 50));
check('canal stones outside exclusion', plan.canalStone.every((i) => Math.hypot(i.x, i.z) >= 55));

// junk / hostile inputs never throw and never invent water detail on dry land
const dry = D.planDetail({ heightAt: () => 50, radius: 100, waterLevel: 0 });
check('all-dry terrain: no foam/ripple invented', dry.foam.length === 0 && dry.ripple.length === 0);
const junk = D.planDetail({ heightAt: () => { throw new Error('boom'); }, center: 'x', radius: -1, canals: [null, { path: [[0, 0]] }], exclude: [{}] });
check('throwing heightAt + junk opts: empty safe plan', junk.total === 0);
check('no opts at all: safe', D.planDetail().total === 0);
const explicit = D.planDetail({ heightAt: () => 50, shorePoints: [[10, 10], [20, 20]], ripplePoints: [[5, 5]] });
check('explicit shore/ripple points honoured', explicit.foam.length === 2 && explicit.ripple.length === 1);

// ── build with a minimal stub THREE ──
function StubGroup() { this.children = []; this.visible = true; this.parent = null; }
StubGroup.prototype.add = function (c) { c.parent = this; this.children.push(c); };
StubGroup.prototype.remove = function (c) { this.children = this.children.filter((x) => x !== c); };
function StubMesh(geo, mat, count) {
  this.geometry = geo; this.material = mat; this.count = count;
  this.instanceMatrix = { needsUpdate: false }; this.matrices = [];
}
StubMesh.prototype.setMatrixAt = function (i, m) { this.matrices[i] = m.slice(); };
function StubObject3D() {
  this.position = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  this.rotation = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  this.scale = { set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
}
StubObject3D.prototype.updateMatrix = function () {
  this.matrix = [this.position.x, this.position.y, this.position.z, this.scale.x, this.rotation.x];
};
const geo = (name) => function () { this.kind = name; this.disposed = false; this.dispose = () => { this.disposed = true; }; };
const THREE = {
  Group: StubGroup, InstancedMesh: StubMesh, Object3D: StubObject3D, DoubleSide: 2,
  RingGeometry: geo('ring'), IcosahedronGeometry: geo('ico'),
  DodecahedronGeometry: geo('dodeca'), ConeGeometry: geo('cone'),
  MeshBasicMaterial: function (o) { Object.assign(this, o); this.dispose = () => { this.disposed = true; }; },
  MeshStandardMaterial: function (o) { Object.assign(this, o); this.dispose = () => { this.disposed = true; }; }
};
const scene = new StubGroup();

check('build opt-in off adds nothing', D.build({ THREE, scene, ...baseOpts }) === null && scene.children.length === 0);
check('build junk THREE/scene null', D.build({ enabled: true }) === null);

const api = D.build({ THREE, scene, enabled: true, ...baseOpts });
check('build returns api + group in scene', !!api && scene.children.length === 1 && scene.children[0] === api.group);
console.log('build stats', api.stats);
check('stats total = plan total', api.stats.total === plan.total);
check('draw calls bounded (<=15, one per kind x colour)', api.stats.drawCalls > 0 && api.stats.drawCalls <= 15 &&
  api.group.children.length === api.stats.drawCalls);
check('instance counts sum to total',
  api.group.children.reduce((s, m) => s + m.count, 0) === api.stats.total);
check('every material colour in palette',
  api.group.children.every((m) => Object.values(D.PALETTE).includes(m.material.color)));
check('all meshes instanced + frustumCulled off',
  api.group.children.every((m) => m instanceof StubMesh && m.frustumCulled === false));

const rippleMesh = api.group.children.find((m) => m.name.startsWith('detail4-ripple-'));
check('ripple mesh present', !!rippleMesh);
const before = JSON.stringify(rippleMesh.matrices);
api.update(1.25);
check('update(t) animates ripple matrices', JSON.stringify(rippleMesh.matrices) !== before);
api.setVisible(false);
const hidden = JSON.stringify(rippleMesh.matrices);
api.update(9);
check('hidden: update is a no-op', JSON.stringify(rippleMesh.matrices) === hidden && api.group.visible === false);
api.setVisible(true);
api.dispose();
check('dispose removes group from scene', scene.children.length === 0);

console.log(`world-detail-4color: ${pass} passed, 0 failed`);
