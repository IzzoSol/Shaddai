// world-colosseum-detail.test.cjs — 4-colour colosseum seat/railing micro-detail: palette,
// deterministic placement, exclusion/no-anchor guards, opt-in, instanced build (stub THREE).
// Run: node tools/tests/world-colosseum-detail.test.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const D = require('../../public/world-colosseum-detail.js');

let pass = 0;
function check(name, cond) { assert.ok(cond, name); pass++; console.log('PASS', name); }

// ── palette: exactly the four directed colours, no other hex literal in source ──
assert.deepStrictEqual(D.PALETTE, { obsidian: 0x0B1020, cyan: 0x00D4FF, gold: 0xD4AF37, magenta: 0xFF2E9E });
check('palette exact 4 colours', D.PALETTE_NAMES.length === 4);
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-colosseum-detail.js'), 'utf8');
const hexes = [...new Set((src.match(/0x[0-9A-Fa-f]{6}\b/g) || []).map((h) => h.toLowerCase()))].sort();
assert.deepStrictEqual(hexes, ['0x00d4ff', '0x0b1020', '0xd4af37', '0xff2e9e']);
check('source contains only the 4 palette hex literals', true);
check('no rgb()/hsl() colour literals', !/\b(rgb|rgba|hsl|hsla)\s*\(/.test(src));

// ── quality density monotone, junk reads MEDIUM ──
const q = ['POTATO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map((n) => D.countsForQuality(n).seatsPerTier);
check('quality density monotone ' + q.join('<'), q.every((v, i) => i === 0 || v > q[i - 1]));
check('junk quality = MEDIUM', D.countsForQuality('bogus').seatsPerTier === 64 && D.countsForQuality(null).seatsPerTier === 64);

// ── opt-in parsing ──
check('opt-in default off', D.parseOptIn('', undefined) === false && D.parseOptIn('?x=1', false) === false);
check('opt-in enabled flag', D.parseOptIn('', true) === true);
check('opt-in ?colosseum=1 forces on', D.parseOptIn('?colosseum=1', false) === true);
check('opt-in ?colosseum=0 kill switch', D.parseOptIn('?colosseum=0', true) === false);

// ── pulse bounded ──
for (const t of [-10, 0, 1.5, 100, NaN]) {
  const s = D.pulseState(t);
  check('pulse bounded t=' + t, s.opacity >= 0.25 && s.opacity <= 0.6 && s.phase >= 0 && s.phase <= 1);
}

// ── plan: host anchors only, deterministic, four colours, gold rails, cyan strips ──
const baseOpts = {
  seed: 42, quality: 'MEDIUM',
  rings: [
    { x: 200, z: 80, baseY: 2, radius: 42, tiers: 3 },
    { x: 0, z: 0, baseY: 0, radius: 42, tiers: 3 } // inside exclusion: dropped whole
  ],
  exclude: [{ x: 0, z: 0, r: 55 }]
};
const plan = D.planDetail(baseOpts);
check('plan deterministic (same seed)', JSON.stringify(plan) === JSON.stringify(D.planDetail(baseOpts)));
check('plan differs with seed', JSON.stringify(plan.seat) !== JSON.stringify(D.planDetail({ ...baseOpts, seed: 7 }).seat));
console.log('plan counts', Object.fromEntries(
  ['seat', 'back', 'post', 'rail', 'strip', 'marker'].map((k) => [k, plan[k].length])), 'total', plan.total);
check('rails+posts gold only', plan.rail.length > 0 && plan.post.length > 0 &&
  plan.rail.every((i) => i.color === 'gold') && plan.post.every((i) => i.color === 'gold'));
check('strips cyan only', plan.strip.length > 0 && plan.strip.every((i) => i.color === 'cyan'));
check('markers magenta only, aisle count at tier 0', plan.marker.length === 4 &&
  plan.marker.every((i) => i.color === 'magenta'));
check('seats+backs paired, aisles leave gaps', plan.seat.length === plan.back.length &&
  plan.seat.length === 3 * (64 - 4));
check('backs tilted', plan.back.every((i) => i.tilt < 0));
check('all item colours in palette',
  ['seat', 'back', 'post', 'rail', 'strip', 'marker'].every((k) =>
    plan[k].every((i) => D.PALETTE_NAMES.includes(i.color))));
check('all item coords finite',
  ['seat', 'back', 'post', 'rail', 'strip', 'marker'].every((k) =>
    plan[k].every((i) => [i.x, i.y, i.z, i.sx, i.sy, i.sz, i.rot].every(Number.isFinite))));
check('total = sum of kinds', plan.total ===
  ['seat', 'back', 'post', 'rail', 'strip', 'marker'].reduce((n, k) => n + plan[k].length, 0));

// ── guards: no anchors / junk anchors invent nothing ──
check('no rings = empty plan', D.planDetail({}).total === 0 && D.planDetail({ rings: [] }).total === 0);
check('junk rings dropped', D.planDetail({ rings: [null, { x: 'a', z: 0 }, 42] }).total === 0);
check('excluded ring dropped whole', D.planDetail({
  rings: [{ x: 0, z: 0, radius: 42, tiers: 3 }], exclude: [{ x: 0, z: 0, r: 55 }]
}).total === 0);

// ── hard cap under extreme input ──
const huge = D.planDetail({
  quality: 'ULTRA',
  rings: Array.from({ length: 20 }, (_, i) => ({ x: 500 + i * 200, z: 500, radius: 160, tiers: 6 }))
});
check('hard cap 3600 respected', huge.total <= 3600 && huge.total > 0);

// ── build: opt-in gate + stub-THREE instancing ──
function stubTHREE() {
  class Group { constructor() { this.children = []; this.visible = true; } add(c) { c.parent = this; this.children.push(c); } remove(c) { this.children = this.children.filter((x) => x !== c); } }
  class Object3D {
    constructor() { this.position = { set() {} }; this.rotation = { set() {} }; this.scale = { set() {} }; this.matrix = {}; }
    updateMatrix() {}
  }
  class InstancedMesh {
    constructor(geo, mat, count) { this.geometry = geo; this.material = mat; this.count = count; this.instanceMatrix = {}; }
    setMatrixAt() {}
  }
  class Mat { constructor(o) { Object.assign(this, o); } dispose() { this.disposed = true; } }
  class Geo { dispose() { this.disposed = true; } }
  return { Group, Object3D, InstancedMesh, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, BoxGeometry: Geo };
}
const THREE = stubTHREE();
function stubScene() { return { added: [], add(g) { this.added.push(g); g.parent = this; }, remove(g) { this.added = this.added.filter((x) => x !== g); } }; }

let scene = stubScene();
check('build default off returns null, adds nothing',
  D.build({ THREE, scene, rings: baseOpts.rings }) === null && scene.added.length === 0);
check('build without THREE/scene returns null',
  D.build({ enabled: true, rings: baseOpts.rings }) === null);

scene = stubScene();
const built = D.build({ THREE, scene, enabled: true, ...baseOpts });
check('build enabled adds one group', !!built && scene.added.length === 1 && built.group.name === 'world-colosseum-detail');
const instanced = built.group.children.reduce((n, m) => n + m.count, 0);
check('instance counts sum to plan total', instanced === plan.total && built.stats.total === plan.total);
check('draw calls bounded <=16', built.stats.drawCalls > 0 && built.stats.drawCalls <= 16 &&
  built.group.children.length === built.stats.drawCalls);
const matColors = new Set(built.group.children.map((m) => m.material.color));
check('material colours subset of palette',
  [...matColors].every((c) => Object.values(D.PALETTE).includes(c)));
built.update(1.5);
check('update keeps strip opacity bounded', built.group.children
  .filter((m) => m.name.includes('strip'))
  .every((m) => m.material.opacity >= 0.25 && m.material.opacity <= 0.6));
built.setVisible(false);
check('setVisible(false) hides group', built.group.visible === false);
built.setVisible(true);
built.dispose();
check('dispose removes group from scene', scene.added.length === 0);

console.log(`\n${pass} passed, 0 failed`);
