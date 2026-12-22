// world-bookshelf-detail.test.cjs — 4-colour bookshelf/book micro-detail: palette,
// deterministic placement, exclusion/no-anchor guards, opt-in, instanced build (stub THREE).
// Run: node tools/tests/world-bookshelf-detail.test.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const D = require('../../public/world-bookshelf-detail.js');

let pass = 0;
function check(name, cond) { assert.ok(cond, name); pass++; console.log('PASS', name); }

// ── palette: exactly the four directed colours, no other hex literal in source ──
assert.deepStrictEqual(D.PALETTE, { obsidian: 0x0B1020, cyan: 0x00D4FF, gold: 0xD4AF37, magenta: 0xFF2E9E });
check('palette exact 4 colours', D.PALETTE_NAMES.length === 4);
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-bookshelf-detail.js'), 'utf8');
const hexes = [...new Set((src.match(/0x[0-9A-Fa-f]{6}\b/g) || []).map((h) => h.toLowerCase()))].sort();
assert.deepStrictEqual(hexes, ['0x00d4ff', '0x0b1020', '0xd4af37', '0xff2e9e']);
check('source contains only the 4 palette hex literals', true);
check('no rgb()/hsl() colour literals', !/\b(rgb|rgba|hsl|hsla)\s*\(/.test(src));

// ── quality density monotone, junk reads MEDIUM ──
const q = ['POTATO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map((n) => D.countsForQuality(n).booksPerLevel);
check('quality density monotone ' + q.join('<'), q.every((v, i) => i === 0 || v > q[i - 1]));
check('junk quality = MEDIUM', D.countsForQuality('bogus').booksPerLevel === 16 && D.countsForQuality(null).booksPerLevel === 16);

// ── opt-in parsing ──
check('opt-in default off', D.parseOptIn('', undefined) === false && D.parseOptIn('?x=1', false) === false);
check('opt-in enabled flag', D.parseOptIn('', true) === true);
check('opt-in ?bookshelf=1 forces on', D.parseOptIn('?bookshelf=1', false) === true);
check('opt-in ?bookshelf=0 kill switch', D.parseOptIn('?bookshelf=0', true) === false);

// ── pulse bounded ──
for (const t of [-10, 0, 1.5, 100, NaN]) {
  const s = D.pulseState(t);
  check('pulse bounded t=' + t, s.opacity >= 0.25 && s.opacity <= 0.6 && s.phase >= 0 && s.phase <= 1);
}

// ── plan: host anchors only, deterministic, four colours, gold frames, cyan strips ──
const baseOpts = {
  seed: 42, quality: 'MEDIUM',
  shelves: [
    { x: 100, z: 40, rot: 0, width: 6, levels: 4, baseY: 2 },
    { x: 120, z: 40, rot: Math.PI / 2, width: 8, levels: 3, baseY: 2 },
    { x: 0, z: 0, rot: 0, width: 6, levels: 4 } // inside exclusion: dropped whole
  ],
  exclude: [{ x: 0, z: 0, r: 55 }]
};
const plan = D.planDetail(baseOpts);
check('plan deterministic (same seed)', JSON.stringify(plan) === JSON.stringify(D.planDetail(baseOpts)));
check('plan differs with seed', JSON.stringify(plan.spine) !== JSON.stringify(D.planDetail({ ...baseOpts, seed: 7 }).spine));
console.log('plan counts', Object.fromEntries(
  ['frame', 'spine', 'lean', 'cap', 'strip'].map((k) => [k, plan[k].length])), 'total', plan.total);
check('frames gold only', plan.frame.length > 0 && plan.frame.every((i) => i.color === 'gold'));
check('strips cyan only, one per kept shelf', plan.strip.length === 2 && plan.strip.every((i) => i.color === 'cyan'));
check('caps gold, two per kept shelf', plan.cap.length === 4 && plan.cap.every((i) => i.color === 'gold'));
check('spines placed', plan.spine.length > 40);
check('leaning books tilted', plan.lean.every((i) => i.tilt > 0));
check('all item colours in palette',
  ['frame', 'spine', 'lean', 'cap', 'strip'].every((k) => plan[k].every((i) => D.PALETTE_NAMES.includes(i.color))));
check('excluded shelf contributes nothing',
  ['frame', 'spine', 'lean', 'cap', 'strip'].every((k) => plan[k].every((i) => Math.hypot(i.x, i.z) >= 55)));
check('no NaN placement',
  ['frame', 'spine', 'lean', 'cap', 'strip'].every((k) =>
    plan[k].every((i) => [i.x, i.y, i.z, i.sx, i.sy, i.sz].every(Number.isFinite))));
check('total under hard cap', plan.total <= 2400);
check('magenta is a rare accent', plan.spine.filter((i) => i.color === 'magenta').length < plan.spine.length / 3);

// ── guards: no anchors / junk never invents shelves, never throws ──
check('no anchors = empty plan', D.planDetail({}).total === 0 && D.planDetail().total === 0);
check('junk anchors dropped', D.planDetail({ shelves: [null, {}, { x: NaN, z: 1 }, 'x'] }).total === 0);
const many = D.planDetail({ shelves: Array.from({ length: 200 }, (_, i) => ({ x: i * 20, z: 500, width: 14, levels: 6 })) });
check('shelf count + instance hard cap bounded', many.total <= 2400 && many.strip.length <= 48);

// ── build: opt-in gate + stub THREE instancing + update/dispose ──
function stubTHREE() {
  class Obj3D {
    constructor() { this.position = { set() {} }; this.rotation = { set() {} }; this.scale = { set() {} }; this.matrix = {}; }
    updateMatrix() {}
  }
  class Group { constructor() { this.children = []; this.visible = true; } add(c) { c.parent = this; this.children.push(c); } remove(c) { this.children = this.children.filter((x) => x !== c); } }
  class InstancedMesh {
    constructor(geo, mat, count) { this.geometry = geo; this.material = mat; this.count = count; this.instanceMatrix = {}; }
    setMatrixAt() {}
  }
  class Mat { constructor(o) { Object.assign(this, o); } dispose() { this.disposed = true; } }
  class Geo { constructor() {} dispose() { this.disposed = true; } }
  return { Group, InstancedMesh, Object3D: Obj3D, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, BoxGeometry: Geo, IcosahedronGeometry: Geo, DoubleSide: 2 };
}
const scene = { added: null, add(g) { this.added = g; g.parent = this; }, remove() { this.added = null; } };
check('build default off returns null', D.build({ THREE: stubTHREE(), scene, shelves: baseOpts.shelves }) === null && scene.added === null);
const built = D.build({ THREE: stubTHREE(), scene, enabled: true, ...baseOpts });
check('build enabled returns group+stats', !!built && scene.added === built.group && built.stats.total === plan.total);
check('draw calls bounded (<=14)', built.stats.drawCalls > 0 && built.stats.drawCalls <= 14);
const instanced = built.group.children.reduce((n, m) => n + m.count, 0);
check('instanced counts sum to plan total', instanced === plan.total);
check('material colours all in palette',
  built.group.children.every((m) => Object.values(D.PALETTE).includes(m.material.color)));
built.update(1.5); built.setVisible(false); built.update(2); built.setVisible(true);
check('update/setVisible no throw', true);
built.dispose();
check('dispose detaches group', scene.added === null || built.group.parent === scene);

console.log('\n' + pass + ' passed, 0 failed');
